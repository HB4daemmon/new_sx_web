import { Container, Sprite, Text } from 'pixi.js';
import { BOSS_KINDS, isAloft, isDiving, isFurnaceOverheat, type Battle, type Enemy, type Projectile } from '../core/battle.js';
import { BANNER_CAST, FIRE_MIN_Z, FOX_DASH, LANTERN, SIPHON } from '../core/content.js';
import { ENEMIES as BASE_ENEMIES } from '../core/data.js';
import { isPassiveSlot, type SlotIndex } from '../core/slots.js';
import type { AffixId, ArtId, BossSkillId } from '../core/ids.js';
import type { Run, RunEvent } from '../core/run.js';
import type { Sound } from '../platform/types.js';
import {
  blade, breakSlash, dizzyStars, fireLane, flashMark, greatsword, ImpactField, impactStreaks, ParticleBudget, lightning,
  clayBead, runeShield, shockwave, smashArc, spiritOrb, summonPortal, enemyOrb, lotusGuard, reflectedOrb, remainingMs,
  spriteEffect, timeCompass, type ImpactKind,
} from '../render/effects.js';
import { Lights } from '../render/lights.js';
import { CLAY_IMPACTS, clayImpactPose } from '../render/clay-impact.js';
import { project } from '../ui/layout.js';
import { C, M, TIER_APEX } from '../ui/theme.js';
import { cloudRow, contact, image, label, pop, type Art, type Box, type Point } from './components/index.js';
import { COPY, format } from './copy.js';
import type { Stage } from './layout.js';
import { battleHelp, hasRotated, isOpeningLesson, swipeDemo } from './onboarding.js';
import { batch, WheelView } from './wheel.js';
import { bossCastBar } from './components/index.js';
import {
  CLAY_BREAK_LANDINGS, CLAY_BREAK_SECONDS, CLAY_PHASE_BOSSES, batMotion, clayBaseFrame, clayBreakMotion, clayMotion,
  clayPose, clayStepDust, clayTextureId, isClayMonster, type ClayPose, type ClayStep,
} from './clay-motion.js';

const CLAY_PHASES = new Set<string>(CLAY_PHASE_BOSSES);

const SIZE: Record<Enemy['kind'], number> = {
  crow: BASE_ENEMIES.crow.size, bat: BASE_ENEMIES.bat.size, fox: BASE_ENEMIES.fox.size,
  golem: BASE_ENEMIES.golem.size, banner: BASE_ENEMIES.banner.size, boss: BASE_ENEMIES.boss.size,
  furnace: 96, caveKing: 190, heartDemon: 170, spiritboy: 88, lanternGhost: 90, burrower: 98,
};
const RAIN_LAND_US = 390_000;
const RAIN_DRUM_LEFT_US = RAIN_LAND_US - 80_000;
const SWORD_LAND_US = 200_000;
/** The field dims this long before the great sword lands, on the hero's wind-up peak. */
const SWORD_DARKEN_US = 60_000;
/** Camera shake in px for a trauma of 0..1; mid-weight blows read at 2–3px, the heaviest stay at 6px. */
const SHAKE_PX = 7, SHAKE_MAX_PX = 6;
/** Hit-recoil (px at lane scale 1) and its decay time constant (s): about 120ms back to rest. */
const RECOIL_PX = 5, RECOIL_DECAY = .04;
/** Kills resolved in one batch that earn a hit-stop (s): [kills, stop]. */
const MULTI_KILL: readonly (readonly [number, number])[] = [[6, .09], [3, .06]];
/** Combo count thresholds and their number styles. */
const COMBO_STYLE: readonly (readonly [number, number, string])[] = [[20, 35, '#ff7a4d'], [10, 35, '#ffb347'], [5, 31, '#fff0a0'], [0, 27, C.gold]];
const ORB_SECONDS = .42;
const HP_VISIBLE_SECONDS = 1.2;
const HP_FADE_SECONDS = .25;
/** Presentation-only pose holds (s): the release smash and the hit reaction. */
const RELEASE_HOLD = .3;
/** Spawn pop-in (s) and the stagger between members of one summoned squad (s). */
const ENTRANCE_SECONDS = .34;
const SQUAD_STAGGER = .045;
const FURNACE_HEAVE_Z = .9;
const PORTAL_SECONDS = .75;
const SKILL_FX_SECONDS = .95;
/** Local pose hold at the instant a boss smash connects (s); never stalls the simulation. */
const IMPACT_HOLD = .07;
/** Ground rune colours per summon source. */
const PORTAL_TONE: Record<BossSkillId | 'banner' | 'boss' | 'caveKing' | 'heartDemon', string> = {
  rockFortify: '#d9a548', demonBanner: '#9274b8', tribulationOrb: '#b9a3d4', banner: '#8fd9c4',
  mountainWave: '#d9a548', venomVolley: '#8fb86a', soulRend: '#c4564a',
  tigerPounce: '#d9a548', broodCocoon: '#8fb86a', fateCloud: '#b9a3d4', stormBrand: '#b9a3d4',
  boss: '#d9a548', caveKing: '#9274b8', heartDemon: '#b9a3d4',
};
/** Status line and danger tones stay within gold, jade and cinnabar. */
const TONE = { gold: C.gold, jade: C.jadeShield, cinnabar: '#f08a6c' } as const;
/** Seals: one at a time, at most this large, and at least this far apart unless a more important one lands. */
const STAMP_MAX = 64;
const STAMP_GAP = 1.5;
/** Light (<40) hits on one target within this window add up in a single number. */
const NUMBER_MERGE = .25;
/** Clay pose frames are 384px with ~16px transparent foot padding (import-clay-motion.mjs). */
const CLAY_FOOT = .958;
const JADE = '#70edbc';
const IMPACT: Partial<Record<Projectile['src'], [kind: ImpactKind, color: string]>> = {
  sword: ['slash', JADE], splitSword: ['slash', JADE],
  thunder: ['lightning', '#d2a5ff'], lightning: ['lightning', '#d2a5ff'], zixiao: ['lightning', '#d2a5ff'],
  arcRing: ['lightning', '#d2a5ff'], thunderArc: ['lightning', '#d2a5ff'], greatsword: ['greatsword', '#ffcf6a'], fire: ['fire', '#ff9c58'],
  bell: ['bell', '#89eed7'], pearl: ['frost', '#a6e9f3'], stamp: ['stamp', '#ffcf6a'],
  furnace: ['fire', '#ff6b24'],
  wenPill: ['ring', '#f0c35a'], wuPill: ['fire', '#d4553a'],
  guiyuan: ['ring', '#9affd6'], qinglian: ['qinglian', '#75ffdb'], wanfa: ['wanfa', '#ffe378'],
  swordGleam: ['slash', JADE], swordShard: ['slash', JADE], swordRain: ['slash', '#b8ffd9'],
  dragBolt: ['lightning', '#d2a5ff'], heavenBolt: ['lightning', '#e6c8ff'], thunderPool: ['lightning', '#d2a5ff'],
  sealQuake: ['ring', '#ffcf6a'], turtleRecoil: ['ring', '#84fbff'],
};
const SWORDLIKE = new Set<string>(['sword', 'splitSword', 'swordGleam', 'swordShard', 'swordRain']);
const PASSIVE_LEVEL = ['', '', '', '三', '', '五', '', '', '八'];
type Contact = Extract<RunEvent, { type: 'hit' | 'kill' | 'furnaceBlast' }>;
type Strike = { art: 'greatsword' | 'guiyuan'; point: Point; tier: number; remaining: number; drum: boolean; contacts: Contact[];
  /** Landing size of the blade (already depth- and boss-capped) and whether the player released it by hand. */
  size: number; manual: boolean };
const INK_TINT: Record<Enemy['kind'], string> = {
  crow: '#5a3c7a', bat: '#9a5ce0', fox: '#ff7a2a', golem: '#8a8f9e', banner: '#e8e2d6',
  furnace: '#ff6b24', boss: '#ff9a2a', caveKing: '#ab75c7', heartDemon: '#ee6248',
  spiritboy: '#8d6bb5', lanternGhost: '#e9573f', burrower: '#b9834f',
};
/** Clay tokens of the elite affixes: one glazed bead per affix, told apart by colour and a tiny inlay. */
const AFFIX_TONE: Record<AffixId, string> = {
  thick: '#8d99ab', swift: '#58c2b0', split: '#b98ad6', guard: '#e6b04c', mend: '#7fbf63',
};
function affixToken(g: ReturnType<typeof batch>, x: number, y: number, r: number, affix: AffixId, alpha: number) {
  clayBead(g, x, y, r, AFFIX_TONE[affix], alpha);
  const ink = { color: '#3a2a22', alpha: .82 * alpha }, d = r * .42;
  if (affix === 'thick') g.roundRect(x - d, y - d * .8, d * 2, d * 1.6, d * .4).fill(ink);
  else if (affix === 'swift') g.poly([x - d, y - d, x + d, y, x - d, y + d], true).fill(ink);
  else if (affix === 'split') g.circle(x - d * .6, y, d * .5).fill(ink).circle(x + d * .6, y, d * .5).fill(ink);
  else if (affix === 'guard') g.poly([x - d, y - d * .7, x + d, y - d * .7, x, y + d], true).fill(ink);
  else g.circle(x, y + d * .2, d * .62).fill(ink).poly([x - d * .5, y, x, y - d, x + d * .5, y], true).fill(ink);
}
type EnemySprite = { sprite: Sprite; kind: Enemy['kind']; entrance: number; hpTime: number; trailingHp: number; squeeze: number; force: number; flash: number;
  /** Presentation-only knock-back along screen −y (px), springing home. */
  recoil: number;
  tumble: number; kick: number; hurt: number; hurtMax: number; release: number; ascended: boolean; transform: number;
  wasDashing: boolean; wasFrozen: boolean;
  /** Lantern ghost altitude, eased 1 (aloft) → 0 (diving). */
  alt: number;
  /** Battle ms when a break/interrupt stagger began (presentation only); −∞ when none. */
  staggerMs: number; staggerSide: number; castSkill: BossSkillId | null; releaseSkill: BossSkillId | null;
  /** Local impact hold (s) and whether this release still owes one. */
  hold: number; holdArmed: boolean;
  /** Smoothed forward speed (z per battle ms) for planting stomps. */
  lateral: number; lastZ: number; lastMs: number; vz: number };
type Portal = { uid: number; summoner: number | null; lane: number; color: string; age: number; x: number; y: number; r: number; puffed: boolean };
type SkillFx = { skill: BossSkillId; uid: number; age: number; x: number; y: number; w: number; h: number; side: number };
type Orb = Point & { age: number; wave: number; color: string };
type NumberFx = Point & { heavy: boolean; side: number; age: number; text: Text;
  /** Target and running total of a light (<40) number that later light hits on the same target merge into. */
  uid: number; sum: number };
type Leg = SlotIndex | 'dantian' | 'pipe' | 'abacus';
type Bead = { from: Leg; to: Leg; age: number; received: number; voided: number; fast: boolean; cue: boolean };
type CloudTarget = Box & { index: number };
type Target = Box & { uid: number };

export class BattleView {
  readonly root = new Container();
  private readonly world = new Container();
  private readonly shadows = batch();
  private readonly fireAge = [1, 1, 1];
  /** Rolling sculpted fire puffs over burning lanes; separate from clayFx impact sprites. */
  private readonly firePuffs = new Container<Sprite>();
  private readonly trails = new Container<Sprite>();
  private readonly mobs = new Container();
  /** Translucent iceblock encasing each frozen enemy; separate from clayFx impact sprites. */
  private readonly iceCages = new Container<Sprite>();
  private readonly ink = batch();
  private readonly effectsLayer = new Container();
  private readonly clayFx = new Container<Sprite>();
  private readonly magic = batch();
  private readonly puzzleMark = batch();
  private readonly vitals = batch();
  private readonly swords: Sprite[] = [];
  private bladeCount = 0;
  private readonly glow = batch();
  private readonly lights: Lights;
  private readonly rainLights: Lights;
  private readonly shade = batch();
  private readonly domains = batch();
  private readonly budget = new ParticleBudget();
  private readonly cinematicLayer = new Container();
  private readonly bars = batch();
  private readonly border = batch();
  private readonly cutMask = batch();
  private readonly rain = batch();
  private readonly rainGlow = batch();
  private readonly beadLayer = batch();
  private readonly shades = new Container();
  private readonly cloudLayer = new Container();
  private readonly clouds: Sprite[];
  private readonly background: Sprite;
  private readonly hero: Sprite;
  private readonly cut: Sprite;
  readonly wheel: WheelView;
  private readonly hint: Text;
  private readonly intro: Text;
  private readonly subtitle: Text;
  private readonly ice = spriteEffect({ ice: .38 });
  private readonly white = spriteEffect();
  private readonly foes = new Map<number, EnemySprite>();
  private readonly effects = new ImpactField();
  private readonly orbs: Orb[] = Array.from({ length: 18 }, () => ({ x: 0, y: 0, age: 1, wave: 1, color: JADE }));
  private readonly numbers: NumberFx[];
  private readonly comboText: Text;
  private nextOrb = 0;
  private nextNumber = 0;
  private rainActive = false;
  private simple = false;
  /** prefers-reduced-motion. Unlike the low-spec `simple` mode, this also stills sprite hops and tilts. */
  private reduced = false;
  /** Presentation clock for enemy gaits and shot spin; held still during 紫霄时停. */
  private gaitClock = 0;
  private readonly portals: Portal[] = [];
  private readonly skillFx: SkillFx[] = [];
  /** Entrance delay (s) for members of a summoned squad, keyed by uid until their sprite exists. */
  private readonly entranceDelay = new Map<number, number>();
  /** 九转开炉: crucible ring age and the spirit beads flying from its victims to the gate shield. */
  private crucible = 9;
  private readonly crucibleBeads: (Point & { age: number })[] = [];
  private readonly beads: Bead[] = Array.from({ length: 24 }, () =>
    ({ from: 0, to: 0, age: 1, received: 0, voided: 0, fast: false, cue: false }));
  private nextBead = 0;
  private danTotal = 0;
  private pipeTotal = 0;
  private danReady = false;
  private seal?: { node: Container; age: number; value: string; ultimate: boolean };
  private sinceStamp = 9;
  private stampRank = 0;
  /** Which single line of text owns the strip above the wheel (3 break, 2 status, 1 passive banner, 0 hint). */
  private lineKind = 0;
  private lineAge = 9;
  private lineText = '';
  private bannerCloud?: Sprite;
  private help = '';
  private comboPulse = 0;
  private cutAge = 2;
  private flash = 0;
  private flashColor: string = C.paperHi;
  private darken = 0;
  private vignette = 0;
  private readonly screenFx = batch();
  private recoil = 0;
  private manualPose = false;
  private lastPulse = -1;
  private kickTime = 0;
  private kickStrength = 0;
  private trauma = 0;
  private clock = 0;
  private clearSlow = 0;
  private combo = 0;
  private comboClock = 0;
  private stage!: Stage;
  private original?: Battle;
  /** Hit-stop request (s), consumed by the game loop as simulation stall debt right after the frame that raised it. */
  freeze = 0;
  private lastKillFrame = -1000;
  private comboTier = 0;
  private lastOrbPulse = -1;
  private readonly passiveBanner: Text;
  private readonly castTag: Text;
  private readonly statusPill: Text;
  private bannerAge = 9;
  private apex = 0;
  private readonly graceClock = [0, 0, 0, 0, 0];
  enemies: Target[] = [];
  cloudTargets: CloudTarget[] = [];

  constructor(private atlas: Art, private run: Run, private play: (sound: Sound, heavy?: boolean, ms?: number, rate?: number) => void) {
    const act = run.state.actIndex;
    this.background = image(this.world, atlas, ['bg-dusk', 'bg-cave', 'bg-peak'][act - 1], 0, 0, 1, 1, true);
    this.clouds = cloudRow(this.cloudLayer, atlas, run.battle?.clouds.length ?? 0, { x: 0, y: 0, w: 360, h: 48 });
    this.hero = image(this.world, atlas, 'hero', 0, 0, 121, 121);
    this.lights = new Lights(atlas, 30);
    this.rainLights = new Lights(atlas, 13);
    this.glow.blendMode = 'add';
    this.glow.alpha = .5;
    this.world.addChild(this.cloudLayer, this.shadows, this.firePuffs, this.trails, this.mobs, this.iceCages, this.ink, this.hero, this.shade, this.domains, this.lights.root, this.glow, this.magic);
    this.world.addChild(this.clayFx);
    this.numbers = Array.from({ length: 12 }, () => {
      const text = label(this.world, '', 0, 0, { size: 25, kai: true, color: C.gold, outline: 5 });
      text.anchor.y = .5;
      text.visible = false;
      return { text, heavy: false, side: 0, age: 1, x: 0, y: 0, uid: -1, sum: 0 };
    });
    this.wheel = new WheelView(atlas, this.budget);
    this.root.addChild(this.world, this.wheel.root, this.effectsLayer);
    this.wheel.attachFlow(this.beadLayer);
    this.rainGlow.blendMode = 'add';
    this.rainGlow.alpha = .5;
    this.effectsLayer.addChild(this.rainLights.root, this.rainGlow, this.rain);

    this.root.addChild(this.screenFx);
    this.comboText = label(this.root, '', 0, 0, { size: 27, kai: true, color: C.gold, outline: 6 });
    this.comboText.anchor.set(1, .5);
    this.hint = label(this.root, '', 0, 0, { size: 13, color: C.paperHi, outline: true, wrap: 284 });
    this.intro = label(this.root, '', 0, 0, { size: 29, kai: true, color: C.gold, outline: true });
    this.subtitle = label(this.root, '', 0, 0, { size: 13, outline: true, wrap: 284 });
    // 被动 5 / 8 阶突破：轮盘上方横幅 1.2 秒。
    this.passiveBanner = label(this.root, '', 0, 0, { size: 19, kai: true, color: C.gold, outline: 5 });
    this.passiveBanner.anchor.y = .5;
    this.passiveBanner.visible = false;
    // Keep health and cast strips above combat effects.
    this.world.addChild(this.shades, this.puzzleMark, this.vitals);
    this.castTag = label(this.world, '', 0, 0, { size: 13, kai: true, color: '#fff3ae', outline: 4 });
    this.castTag.anchor.set(.5, 0);
    this.castTag.visible = false;
    this.statusPill = label(this.root, '', 0, 0, { size: 13, kai: true, color: C.gold, outline: 4 });
    this.statusPill.anchor.set(.5, .5);
    this.statusPill.visible = false;
    // One final, opaque inset over every world sprite, held victim, damage label, stamp and rain blade.
    this.root.addChild(this.cinematicLayer);
    this.cinematicLayer.addChild(this.bars);
    this.cut = image(this.cinematicLayer, atlas, 'hero-cut', 0, 0, 476, 155, true);
    this.cinematicLayer.addChild(this.cutMask, this.border);
    this.cut.mask = this.cutMask;
    this.cut.visible = false;
    const node = run.currentNode && COPY.nodes[run.currentNode.id];
    this.intro.text = run.battle?.spec.title ?? node?.banner ?? node?.title ?? '';
    const affairs = run.state.worldState.unfinishedAffairs.map(a => a.kind === 'ambush' ? '守墓伏兵来袭' :
      a.kind === 'debt' ? '商盟催债' : a.kind === 'escort_vow' ? '客剑驰援' : '山野献礼');
    this.subtitle.text = run.battle?.spec.title ? '' : affairs.join(' · ') || node?.bannerSub || '';
    this.original = run.battle ?? undefined;
    this.danTotal = run.battle?.wheel.dantianTotalMilli ?? 0;
    this.danReady = !!run.battle?.wheel.canUseUltimate;
    if (run.currentNode?.id === 'n10_heartDemon') {
      for (const art of run.heartDemonSilhouettes) {
        const icon = image(this.shades, atlas, `ic-${art}`, 0, 0, 42, 42);
        icon.tint = C.nightLine;
      }
    }
  }

  get diagnostics() {
    const landed = this.effects.newestAge('greatsword');
    return { impactCount: this.effects.activeImpacts, particleCount: this.effects.activeParticles, swordRain: this.rainActive && this.cutAge < 1.09,
      cutIn: this.cut.visible, rainAge: this.cutAge, greatswordAge: landed === null ? null : landed + SWORD_LAND_US / 1e6, stamp: this.seal?.value ?? null, stampAge: this.seal?.age, killOrbs: this.orbs.filter(orb => orb.age < ORB_SECONDS).length };
  }

  setEffects(simple: boolean) { this.simple = simple; }
  setReducedMotion(reduced: boolean) { this.reduced = reduced; }

  /** Seals mark the player's own moves and key beats only: manual releases, ultimates, breaks, boss kills, clears. */
  private stamp(value: string, size: number, ultimate = false, important = false) {
    if (!ultimate && this.seal?.ultimate && this.cutAge < .7) return;
    const rank = ultimate ? 2 : important ? 1 : 0;
    if (!ultimate && this.sinceStamp < STAMP_GAP && rank <= this.stampRank) return;
    this.sinceStamp = 0;
    this.stampRank = rank;
    size = Math.min(STAMP_MAX, size);
    this.seal?.node.destroy({ children: true });
    const node = this.effectsLayer.addChild(new Container());
    const burst = node.addChild(batch());
    const r = size * .61;
    for (let i = 1; i <= 3; i++) {
      burst.circle(0, 0, r * (.75 + .3 * i)).fill({ color: '#ffb648', alpha: .13 - i * .03 });
    }
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + .4;
      flashMark(burst, Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.2, 6 + i % 2 * 3, C.gold);
    }
    const font = Math.min(size, 119 / value.length);
    const shadow = label(node, value, 1, 4, { size: font, kai: true, color: C.cinnabarDeep, outline: 12 });
    const front = label(node, value, 0, -1, { size: font, kai: true, color: C.gold, outline: 6 });
    shadow.anchor.y = front.anchor.y = .5;
    shadow.skew.x = front.skew.x = -.15;
    node.rotation = -.17;
    this.seal = { node, age: 0, value, ultimate };
  }

  private shake(amount: number, stop = 0) {
    this.trauma = Math.max(this.trauma, amount);
    this.freeze = Math.max(this.freeze, stop);
  }

  /** The wheel committed a new top slot: the frame locks, the slot seats and the hero starts a cast pose. */
  turned(slot: SlotIndex) {
    this.wheel.pulseFrame();
    this.wheel.receive(slot);
    if (this.recoil <= 0) {
      this.manualPose = false;
      this.recoil = .17;
    }
  }

  /** A tap the wheel refused (seal not full): the slot shakes its head. */
  rejectSlot(slot: SlotIndex) {
    if (!this.reduced && !this.simple) this.wheel.reject(slot);
  }

  /** Several kills resolved in the same instant earn one shared hit-stop and buzz. */
  private multiKill(kills: number) {
    const tier = MULTI_KILL.find(([count]) => kills >= count);
    if (!tier) return;
    this.shake(tier[0] >= 6 ? .5 : .4, tier[1]);
    this.play('kill', true, 40);
  }

  private screen(color: string, alpha: number) {
    if (alpha < this.flash) return;
    this.flashColor = color;
    this.flash = alpha;
  }

  /** The core resolves these strikes immediately. Keep the victim on screen until the blade lands. */
  private readonly pending: Strike[] = [];
  private readonly held = new Set<number>();
  private clearPending = false;

  get nextBeat() {
    let us = Infinity;
    for (const strike of this.pending) {
      us = Math.min(us, strike.drum ? strike.remaining - RAIN_DRUM_LEFT_US : strike.remaining);
    }
    return us;
  }

  /** Driven by the same integer time budget as simStall, including time spent in hit-stop. */
  advanceFeedback(us: number) {
    if (this.cutAge < 1.1) this.cutAge += us / 1e6;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const strike = this.pending[i];
      strike.remaining -= us;
      if (strike.art === 'greatsword' && strike.remaining <= SWORD_DARKEN_US) {
        this.darken = Math.max(this.darken, .07 + strike.tier * .045);
      }
      if (strike.drum && strike.remaining <= RAIN_DRUM_LEFT_US) {
        strike.drum = false;
        this.play('drum', true, 60);
      }
      if (strike.remaining > 0) continue;
      this.pending.splice(i, 1);
      const { tier, point, art } = strike;
      if (art === 'greatsword') {
        this.shake([0, .57, .71, .84][tier], [0, .06, .085, .12][tier]);
        this.effects.burst(point, strike.size, art, C.gold, true, this.simple);
        if (strike.manual && tier >= 2) this.stamp(tier >= 3 ? COPY.arts.greatsword.verb : COPY.stamps.breakThrough[0], tier >= 3 ? 64 : 55);
        this.play('greatsword', true, 30 + tier * 25);
        this.play('sword');
      } else {
        this.shake(.84, .085);
        this.screen('#ffe575', .11);
        this.stamp(COPY.ults.guiyuan.verb, 85, true);
        this.play('ultimate', true, 140);
      }
      let kills = 0;
      for (const event of strike.contacts) {
        if (event.type === 'kill') { this.held.delete(event.uid); kills++; }
        this.contact(event, true);
      }
      this.multiKill(kills);
    }
    if (!this.pending.length && this.clearPending) this.clearBattle();
  }

  private clearBattle() {
    this.clearPending = false;
    this.clearSlow = Math.max(this.clearSlow, .9);
    this.play('clear', true, 120);
    if (!this.seal) this.stamp(COPY.stamps.clear, 64, false, true);
  }

  private contact(event: Contact, delayed = false) {
    const vis = this.foes.get(event.uid);
    const p = project(this.stage.layout, event.lane, event.z);
    const x = vis?.sprite.x ?? p.x;
    const y = vis ? vis.sprite.y - vis.sprite.height * .46 : p.y - 20;
    const at = { x, y };
    // Contact effects shrink with the target: a far crow is a third the size of one at the gate.
    const near = Math.max(.55, p.s);
    if (event.type === 'furnaceBlast') {
      if (event.fizzled) {
        this.effects.burst(at, 42, 'ring', '#b8f4ff', false, this.simple);
        if (!this.simple) this.effects.scatter(at, 'dust', 7, '#e4faff', 65, 5, -Math.PI / 2);
      } else {
        this.effects.burst(event.friendlyFire ? at : p, 115, 'fire', '#ff6b24', true, this.simple);
        this.shake(.55, .045);
        this.play('fire', true, 60);
        this.stamp(event.friendlyFire ? COPY.stamps.furnaceBlast : COPY.stamps.furnaceGate, 52, false, true);
      }
      return;
    }
    if (event.type === 'kill') {
      const boss = event.kind === 'boss' || event.kind === 'caveKing' || event.kind === 'heartDemon';
      const elite = boss || event.kind === 'golem' || event.kind === 'banner';
      if (vis) {
        if (vis.wasFrozen && !this.simple) {
          this.effects.scatter(at, 'shard', 8, '#b8f3ff', 230, 4.5);
          this.effects.scatter(at, 'spark', 4, C.paperHi, 200, 3);
        }
        vis.wasFrozen = false;
        if (isClayMonster(event.kind) && event.kind !== 'burrower') {
          vis.sprite.texture = this.atlas.get(clayTextureId(event.kind, 'hurt', vis.ascended)) ??
            this.atlas.get(clayTextureId(event.kind, 'hurt')) ?? vis.sprite.texture;
        }
        if (event.src === 'jiuzhuan' && this.crucibleBeads.length < 6) this.crucibleBeads.push({ x, y, age: 0 });
        vis.tumble = event.kind === 'furnace' ? 0 : .75;
        vis.kick = (event.uid % 2 ? 1 : -1) * (delayed || event.src === 'thunder' ? 1.5 : 1);
      }
      if (!this.simple && event.kind !== 'furnace') {
        this.effects.scatter(at, 'ink', elite ? 12 : 4, INK_TINT[event.kind], elite ? 320 : 200, 4 * Math.max(.6, p.s) + 1);
        this.effects.scatter(at, 'spark', elite ? 5 : 2, C.paperHi, 320, 2.5);
        if (event.kind === 'golem') this.effects.scatter(at, 'shard', 10, '#8a8f9e', 260, 6);
      }
      if (!boss) {
        const orb = this.orbs[this.nextOrb];
        this.nextOrb = (this.nextOrb + 1) % this.orbs.length;
        Object.assign(orb, { x, y, age: 0, wave: event.uid % 2 ? 1 : -1, color: JADE });
      }
      if (!delayed && !elite && event.kind !== 'furnace' && this.run.state.frame - this.lastKillFrame > 90) this.shake(.28, .018);
      this.combo = this.run.state.frame - this.lastKillFrame > 90 ? 1 : this.combo + 1;
      // Each kill of a chain rings a step higher.
      this.play('kill', false, 0, 1 + Math.min(this.combo - 1, 12) * .04);
      const [comboTier, comboSize, comboColor] = COMBO_STYLE.find(([count]) => this.combo >= count)!;
      if (comboTier !== this.comboTier) {
        this.comboTier = comboTier;
        this.comboText.style.fontSize = comboSize;
        this.comboText.style.fill = comboColor;
      }
      this.lastKillFrame = this.run.state.frame;
      this.comboClock = .9;
      this.comboPulse = 1;
      if (boss) {
        this.shake(1, .13);
        this.screen('#ffdc73', .13);
        this.clearSlow = 1.2;
        this.stamp(COPY.stamps.defeat, 72, false, true);
        this.play('greatsword', true, 120);
      } else if (elite) {
        this.shake(.6, .07);
        this.effects.burst(at, 70 * near, 'ring', C.gold, true, this.simple);
        this.play('drum', true, 30);
      }
      return;
    }
    const h = event.damage >= 220 ? 3 : event.armorBroken || event.damage >= 100 ? 2 : event.damage >= 40 ? 1 : 0;
    if (event.shieldRemaining !== undefined) {
      const broken = event.shieldRemaining === 0;
      this.effects.burst(at, (broken ? 55 : 26) * near, 'ring', '#7bc8af', false, this.simple);
      if (!this.simple) this.effects.scatter(at, 'spark', broken ? 15 : 5, broken ? C.gold : '#7bc8af', 260, 4);
      if (broken) this.play('clank');
    }
    if (vis) {
      vis.hpTime = HP_VISIBLE_SECONDS;
      // Chip damage squeezes the body only; the white flash is kept for hits that matter.
      if (h >= 1) vis.flash = .055;
      // Only heavy hits swap to the hurt pose. Rapid light hits squeeze the current pose, so a flight of swords
      // never cancels a boss's charge or smash.
      const heavy = h >= 2 || event.armorBroken;
      if (heavy) vis.hurt = vis.hurtMax = .28;
      // Pearl / 镇碑 freeze is ice, not a stagger, even when it also breaks a cast in the same instant.
      if (event.src === 'pearl' || event.src === 'sealCrush') vis.staggerMs = -Infinity;
      if (vis.kind === 'golem' && !this.simple) {
        // Celadon rune chips when a shield layer shatters; bronze stone when the armor itself breaks.
        if (event.shieldRemaining === 0) this.effects.scatter(at, 'shard', 9, '#7fe3c4', 240, 4.5, -Math.PI / 2);
        if (event.armorBroken) this.effects.scatter(at, 'shard', 10, '#b79d69', 265, 5, -Math.PI / 2);
      }
      vis.squeeze = .17;
      const lively = !this.reduced && !this.simple;
      vis.force = heavy ? Math.min(1, .62 + h * .22) : lively ? .32 + h * .1 : .18 + h * .08;
      // Every hit, however light, visibly knocks its victim back.
      if (lively) vis.recoil = Math.max(vis.recoil, RECOIL_PX * p.s);
      if (h >= 2) {
        vis.tumble = .32;
        vis.kick = event.lane === 0 ? -1 : event.lane === 2 ? 1 : event.uid % 2 ? -1 : 1;
      }
    }
    const [kind, color] = IMPACT[event.src] ?? ['ring', C.paperHi];
    if (!this.simple) this.effects.scatter(at, 'spark', 2 + 3 * h, color, 310 + 84 * h, 3 + h * .55,
      event.src === 'sword' || event.src === 'fire' ? -Math.PI / 2 + (event.lane - 1) * .46 : undefined);
    if (kind === 'slash' || kind === 'lightning') {
      this.effects.burst(at, (kind === 'slash' ? 26 : 38) * near, kind, color, false, this.simple);
    } else if (event.src === 'guiyuan') {
      this.effects.burst(p, 60, 'ring', C.gold, true, this.simple);
    }
    if (!delayed) {
      // One camera impulse per volley. Incidental hits never stack into a full-screen shake.
      if (h >= 2) {
        this.trauma = Math.max(this.trauma, .2 + .1 * h);
        this.freeze = Math.max(this.freeze, .018 * h);
      }
      if (event.damage && this.clock - this.lastPulse >= .115) {
        this.kickStrength = this.simple ? 0 : 1.4 + h * .85;
        this.kickTime = .095;
        this.lastPulse = this.clock;
        this.play('hit', h >= 2, h >= 2 ? 32 : 0);
      } else this.play(!event.damage ? 'clank' : 'hit', h >= 2);
    }
    const heavy = h >= 2;
    if (!heavy && (this.simple || !event.damage)) return;
    // Rapid chip hits on one target read as a single growing number instead of a column of small ones.
    if (h === 0) for (const n of this.numbers) {
      if (n.uid !== event.uid || !n.sum || n.age >= NUMBER_MERGE) continue;
      n.sum += event.damage;
      n.text.text = String(Math.round(n.sum));
      return;
    }
    let sameWeight = 0;
    for (const n of this.numbers) {
      if (n.age >= .36) continue;
      if (n.heavy === heavy && ++sameWeight >= 2) return;
      if ((!heavy || n.heavy) && Math.abs(n.x - x) < 61 && Math.abs(n.y - y) < 34) return;
    }
    const number = this.numbers[this.nextNumber];
    this.nextNumber = (this.nextNumber + 1) % this.numbers.length;
    number.heavy = heavy;
    number.side = event.lane === 0 ? -1 : event.lane === 2 ? 1 : event.uid % 2 ? 1 : -1;
    number.text.style.stroke = { color: '#92502e', width: heavy ? 3.3 : 2, join: 'round' };
    number.text.style.dropShadow = { color: '#713722', blur: 2, distance: 2.5, angle: Math.PI / 2, alpha: .82 };
    number.text.style.fill = heavy ? '#ffdb3d' : h ? '#fff4b0' : C.paperHi;
    number.text.style.fontSize = event.armorBroken ? 29 : heavy ? 26 : h ? 21 : 17;
    number.text.rotation = number.side * .09;
    // Give a boss's cast and health strips their own space above its head.
    if (vis && BOSS_KINDS.includes(vis.kind)) {
      number.side = x < this.stage.layout.cx - 35 ? 1 : -1;
      number.x = x + number.side * Math.min(70, vis.sprite.width * .53);
    } else number.x = x;
    number.y = y;
    number.age = 0;
    number.uid = event.uid;
    number.sum = h === 0 ? event.damage : 0;
    number.text.text = event.damage ? String(Math.round(event.damage)) : COPY.stamps.broken;
  }

  events(events: readonly RunEvent[]) {
    if (!this.stage) return;
    const L = this.stage.layout;
    const beat = this.run.battle ?? this.original;
    let strike: Strike | undefined;
    let blastStrike: Strike | undefined;
    let kills = 0;
    for (const event of events) {
      switch (event.type) {
        case 'furnaceBlast':
          // 重剑落地时才播放被它引爆的连环炸炉。
          blastStrike = this.held.has(event.uid) ? strike : undefined;
          if (blastStrike) blastStrike.contacts.push(event);
          else this.contact(event);
          break;
        case 'hit': case 'kill': {
          const delayed = event.src === 'furnace' ? blastStrike : event.src === strike?.art ? strike : undefined;
          if (delayed) {
            delayed.contacts.push(event);
            if (event.type === 'kill') this.held.add(event.uid);
          } else {
            this.contact(event);
            if (event.type === 'kill') kills++;
          }
          break;
        }
        case 'onGather':
          this.bead(event.slotIdx, 'dantian', 0, event.amountMilli, 0, false);
          break;
        case 'onTierUp':
          if (beat?.wheel.slots[event.slotIdx].art) {
            this.wheel.rise(event.slotIdx);
            this.play(event.tier === 3 ? 'tier3' : event.tier === 2 ? 'tier2' : 'tier1', event.tier === 3, 20);
          }
          break;
        case 'setProc': {
          // 成套效果本场第一次起效：只在拨盘上方亮一行字，配一声 2 阶音，不加光效。
          const set = COPY.sets[event.set];
          this.passiveBanner.text = format(COPY.build.proc, { set: set.name, name: (event.tier === 3 ? set.three : set.two).name });
          this.passiveBanner.style.fill = C.gold;
          this.bannerAge = 0;
          this.play('tier2', false, 20);
          break;
        }
        case 'onPassiveTier': {
          const art = beat?.wheel.slots[event.slotIdx].art;
          if (!art) break;
          if (event.lost) {
            if (event.milestone) {
              this.wheel.loseMilestone(event.slotIdx, event.milestone);
              this.play('clank', false, 12);
            }
            break;
          }
          this.wheel.rise(event.slotIdx);
          if (event.milestone) this.wheel.milestone(event.slotIdx, event.milestone);
          if (event.milestone === 8) {
            this.passiveHeadline(art, 8);
            this.apex = .6; // 金红暗角，不停帧、不震屏
            this.play('greatsword', true, 90);
            this.play('bell', true);
          } else if (event.milestone === 5) {
            this.passiveHeadline(art, 5);
            this.play('bell', true, 40);
            this.play('tier3', true);
          } else if (event.milestone === 3) {
            this.play('tier2', false, 20);
            this.play('bead');
          } else this.play('tier1');
          break;
        }
        case 'onPassiveGrace':
          this.graceClock[event.slotIdx] = 0;
          this.play('tooth', false, 10);
          break;
        case 'onOverflowHop':
          this.bead(event.from, event.to, event.hop, event.receivedMilli, event.voidedMilli,
            beat?.wheel.slots[event.from].mod === 'wellspring' && !event.relay);
          break;
        case 'onCast': {
          strike = undefined;
          const manual = event.castKind === 'player_manual';
          if (manual || !this.manualPose || this.recoil <= 0) {
            this.manualPose = manual;
            this.recoil = manual ? .26 : .17;
          }
          const { art } = event, tier = Math.max(1, event.tier);
          if (manual) {
            this.wheel.unseal(event.slotIdx);
            this.play('seal', false, 25);
          }
          const target = events.find(e => e.type === 'hit' && e.src === art);
          const foe = target?.type === 'hit' ? target : beat?.primary();
          const body = foe && this.foes.get(foe.uid)?.sprite;
          const p = body ? { x: body.x, y: body.y } :
            foe ? project(L, foe.lane, foe.z) : { x: L.cx, y: L.lineY - 35 };
          // Only a hand-released seal earns a stamp; the wheel's own automatic casts stay quiet.
          if (manual && art !== 'greatsword') this.stamp(COPY.arts[art].verb, tier === 3 ? 60 : 50);
          if (art === 'greatsword') {
            if (!manual) this.play('seal');
            strike = { art, point: p, tier, remaining: SWORD_LAND_US, drum: false, contacts: [],
              size: this.castSize('greatsword', 70 + tier * 40, foe, 84), manual };
            this.pending.push(strike);
          } else if (art === 'thunder') {
            this.darken = Math.max(this.darken, tier === 3 ? .7 : .25);
            this.shake(.08 + tier * .05);
            if (tier === 3) this.screen('#fff6b0', .25);
            // One cloud per cast, over the primary target; every struck enemy only gets a small hoop.
            this.effects.burst(p, this.castSize('lightning', 54, foe, 40), 'lightning', '#d2a5ff', true, this.simple);
            this.play('thunder', true);
          } else if (art === 'bell') {
            const mid = { x: L.cx, y: (L.horizonY + L.lineY) * .58 };
            this.effects.burst(foe ? p : mid, this.castSize('bell', 73 + tier * 9, foe), 'bell', '#89eed7', true, this.simple);
            if (tier === 3) this.shake(.35);
            this.play('bell');
          } else if (art === 'sword') this.play('sword');
          else if (art === 'fire') {
            if (target) this.effects.burst(p, this.castSize('fire', 40 + tier * 8, foe), 'fire', '#ffab32', false, this.simple);
          } else if (art === 'stamp') {
            const mid = { x: L.cx, y: (L.horizonY + L.lineY) * .58 };
            this.effects.burst(foe ? p : mid, this.castSize('stamp', 84 + tier * 8, foe), 'stamp', C.gold, true, this.simple);
            this.play('bell', true);
          } else if (art === 'pearl' || manual) {
            const [kind, color] = IMPACT[art] ?? ['ring', C.gold];
            this.effects.burst(p, this.castSize(kind, 76, foe), kind, color, true, this.simple);
          }
          break;
        }
        case 'spawn': {
          const summoner = event.summonerUid ?? null;
          if (event.source === 'boss' || event.source === 'banner' || event.source === 'reinforce') {
            const caller = summoner === null ? undefined : beat?.enemies.find(enemy => enemy.uid === summoner);
            const tone = event.skill ? PORTAL_TONE[event.skill] : event.source === 'banner' ? PORTAL_TONE.banner :
              caller && caller.kind in PORTAL_TONE ? PORTAL_TONE[caller.kind as 'boss'] : PORTAL_TONE.boss;
            const squad = this.portals.filter(portal => portal.summoner === summoner && portal.age === 0).length;
            this.entranceDelay.set(event.uid, squad * SQUAD_STAGGER);
            if (this.portals.length >= 10) this.portals.shift();
            this.portals.push({ uid: event.uid, summoner, lane: event.lane, color: tone, age: 0, x: NaN, y: NaN, r: 0, puffed: false });
          }
          break;
        }
        case 'interruptReward':
          this.staggerStart(event.uid, beat);
          this.stamp(COPY.statuses.breakReward, 52, false, true);
          this.shake(.55, .07);
          this.screen('#ffe575', .16);
          this.play('greatsword', true, 70);
          break;
        case 'bossSkill': {
          const vis = this.foes.get(event.uid);
          if (vis) vis.castSkill = event.skill;
          this.play('drum', true, 30);
          break;
        }
        case 'bossPhase': {
          // 转阶段：题字、震屏、一声鼓；首领本体的换相与光圈在逐帧绘制里。
          this.stamp(COPY.bossPhases[event.tribulation ? 'tribulation' : event.kind as 'boss'], 50, false, true);
          this.shake(.6, .09);
          this.screen(event.tribulation ? '#cdb8ff' : '#ffd9a0', .18);
          this.play('drum', true, 60);
          const vis = this.foes.get(event.uid);
          if (vis && !this.simple) {
            this.effects.scatter({ x: vis.sprite.x, y: vis.sprite.y - 6 }, 'dust', 14, '#e0b07a', 240, 6, -Math.PI / 2);
          }
          break;
        }
        case 'bossLunge': {
          const at = project(L, event.lane, 1);
          if (event.hit) {
            this.shake(.55, .05);
            this.effects.burst({ x: at.x, y: at.y - 8 }, 70, 'ring', event.blocked ? C.jadeShield : '#ff8a3a', true, this.simple);
            if (!this.simple) this.effects.scatter(at, 'dust', 12, '#e0b07a', 230, 6, -Math.PI / 2);
            this.play('wall', true, 50);
          } else if (!this.simple) this.effects.scatter(at, 'dust', 5, '#e2c9a0', 110, 4, -Math.PI / 2);
          break;
        }
        case 'surface': {
          const vis = this.foes.get(event.uid);
          const at = project(L, event.lane, event.z);
          if (vis) {
            vis.release = RELEASE_HOLD;
            vis.hold = 0;
            if (event.forced) vis.hurt = vis.hurtMax = .5;
          }
          this.effects.scatter({ x: at.x, y: at.y - 4 }, 'shard', this.simple ? 4 : 9, '#b9834f', 250, 5 * Math.max(.6, at.s), -Math.PI / 2);
          if (!this.simple) this.effects.scatter({ x: at.x, y: at.y - 2 }, 'dust', 8, '#e2c9a0', 150, 5, -Math.PI / 2);
          this.play('clank');
          break;
        }
        case 'lanternBurst': {
          const at = project(L, event.lane, event.z);
          const p = { x: at.x, y: at.y - (event.gate ? 10 : 24 * at.s) };
          this.effects.burst(p, event.gate ? 60 : 54 * Math.max(.6, at.s), 'fire', '#ff7a3a', false, this.simple);
          if (!this.simple) this.effects.scatter(p, 'ember', 9, '#ffb24a', 210, 4);
          break;
        }
        case 'affixMend': {
          const at = project(L, event.lane, event.z);
          this.effects.scatter({ x: at.x, y: at.y - 20 * at.s }, 'spark', this.simple ? 4 : 8, AFFIX_TONE.mend, 200, 4);
          for (const uid of event.healed) {
            const vis = this.foes.get(uid);
            if (!vis) continue;
            vis.hpTime = HP_VISIBLE_SECONDS;
            this.effects.burst({ x: vis.sprite.x, y: vis.sprite.y - vis.sprite.height * .5 }, 26, 'ring', AFFIX_TONE.mend, false, this.simple);
          }
          break;
        }
        case 'enemyRelease': {
          const vis = this.foes.get(event.uid);
          if (vis && (isClayMonster(vis.kind) || vis.kind === 'bat')) {
            vis.release = RELEASE_HOLD;
            vis.hold = 0;
            const skill = event.skill ?? vis.castSkill;
            vis.castSkill = null;
            vis.releaseSkill = skill ?? null;
            vis.holdArmed = BOSS_KINDS.includes(vis.kind);
            if (isClayMonster(vis.kind)) {
              vis.sprite.texture = this.atlas.get(clayTextureId(vis.kind, 'smash', vis.ascended)) ?? vis.sprite.texture;
            }
            if (skill) this.releaseSkill(skill, event.uid, vis);
          }
          break;
        }
        case 'waveAdvance':
          // 清场即拉下波：只给一声轻响，不盖章、不停帧。
          this.play('tier2');
          break;
        case 'bossRout':
          this.stamp('首领伏诛 · 群妖溃散', 56, false, true);
          break;
        case 'daoBreak':
          this.effects.burst({ x: L.cx, y: L.lineY - 60 }, 130, 'ring', event.hitShield ? '#7bc8af' : C.gold, true, this.simple);
          this.play('drum', true, 30);
          break;
        case 'fireField':
          for (const lane of event.lanes) this.fireAge[lane] = 0;
          this.play('fire');
          break;
        case 'enemyImpact': {
          const p = project(L, event.lane, event.z);
          // Terracotta tones: jade when the gate shield eats it, cinnabar when it lands.
          const color = event.blocked ? '#8fd9c4' : C.cinnabar;
          const venom = event.projectile === 'venom' && !event.blocked;
          this.effects.burst(p, 62, venom ? 'venom' : 'ring', venom ? '#67c954' : color, true, this.simple);
          if (!this.simple) this.effects.scatter(p, 'spark', 14, color, 290, 4);
          if (event.blocked) this.play('clank');
          break;
        }
        case 'onProjectileFire':
          if ('effect' in event && (event.effect === 'dragBolt' || event.effect === 'heavenBolt' || event.effect === 'thunderPool')) {
            const pool = event.effect === 'thunderPool';
            const target = events.find(e => e.type === 'hit' && e.src === event.effect);
            const at = target?.type === 'hit' ? project(L, target.lane, target.z) :
              project(L, event.effect === 'dragBolt' ? event.slotIdx % 3 : 1, .7);
            this.effects.burst(at, pool ? 90 : 44, 'lightning', '#e6c8ff', pool, this.simple);
            if (pool) { this.screen('#efe0ff', .14); this.shake(.12); }
            this.play('thunder', pool);
          } else if ('effect' in event && event.effect === 'sealQuake') {
            this.effects.burst({ x: L.cx, y: L.lineY - 40 }, 96, 'ring', '#ffcf6a', true, this.simple);
            this.play('drum', true, 30);
          } else if ('effect' in event && event.effect === 'sealCrush') {
            this.effects.burst({ x: L.cx, y: L.horizonY + 40 }, 120, 'frost', '#a6e9f3', true, this.simple);
          } else if ('effect' in event && (event.effect === 'turtleShield' || event.effect === 'turtleMend')) {
            this.effects.burst({ x: L.cx, y: L.lineY - 18 }, 70, 'bell', '#84fbff', false, this.simple);
            this.play(event.effect === 'turtleMend' ? 'orb' : 'bell');
          } else if ('effect' in event && event.effect === 'turtleRecoil') {
            this.effects.burst(project(L, Math.round((event.amountMilli ?? 0) / 1000), 1), 64, 'ring', '#84fbff', true, this.simple);
            this.play('drum', true, 25);
          } else if ('effect' in event && event.effect === 'swordRain') {
            this.screen('#e6fff3', .08);
            this.play('sword', true);
          }
          if ('effect' in event && event.effect in COPY.ults) {
            const key = event.effect as keyof typeof COPY.ults;
            this.wheel.release();
            this.cutAge = 0;
            this.rainActive = key === 'guiyuan';
            this.play('seal', true, 40);
            if (key === 'guiyuan') {
              this.shake(0, RAIN_LAND_US / 1e6);
              strike = { art: key, point: { x: L.cx, y: L.lineY }, tier: 3, remaining: RAIN_LAND_US, drum: true, contacts: [],
                size: 0, manual: true };
              this.pending.push(strike);
            } else {
              if (key === 'qinglian') {
                this.effects.burst({ x: L.cx, y: L.lineY - 25 }, 135, 'qinglian', '#75ffdb', true, this.simple);
                this.screen('#a8ffe8', .14);
              } else if (key === 'wanfa') {
                this.effects.burst({ x: L.cx, y: L.wheelY - 12 }, 150, 'wanfa', C.gold, true, this.simple);
                this.screen('#fff09a', .18);
              } else if (key === 'zixiao') {
                this.screen('#e3c8ff', .14);
              } else if (key === 'jiuzhuan') {
                // 九转开炉: a golden-cinnabar crucible ring bursts over the field.
                this.crucible = 0;
                this.effects.burst({ x: L.cx, y: (L.horizonY + L.lineY) * .55 }, 140, 'fire', '#ff9c38', true, this.simple);
                this.screen('#ffd08a', .14);
              }
              this.shake(.55, .08);
              this.play('ultimate', true);
              this.stamp(COPY.ults[key].verb, 85, true);
            }
          }
          break;
        case 'break':
          this.staggerStart(event.uid, beat);
          this.stamp(COPY.stamps.breakThrough, 66, false, true);
          this.shake(.7);
          break;
        case 'wall': {
          const p = project(L, event.lane, 1);
          this.vignette = .7;
          this.shake(.3);
          if (!this.simple) this.effects.scatter(p, 'ink', 14, INK_TINT.crow, 260, 5);
          this.effects.burst(p, 50, 'ring', C.cinnabar, false, this.simple);
          this.play('wall', true, 50);
          break;
        }
        case 'cloudSlash': {
          const cloud = this.clouds[event.index];
          if (cloud && strike?.art === 'greatsword') strike.point = { x: cloud.x, y: cloud.y };
          break;
        }
        case 'cloud':
          this.effects.burst(this.clouds[event.index] ?? { x: L.cx, y: L.horizonY }, 48, 'ring', C.gold, true, this.simple);
          this.shake(.3, .045);
          this.play('hit', true);
          break;
        case 'finished':
          if (event.outcome === 'won') {
            if (this.pending.length) this.clearPending = true;
            else this.clearBattle();
          }
          break;
      }
    }
    this.multiKill(kills);
  }

  /** Size of a cast's own impact: it shrinks with the target's depth and covers at most 60% of a boss's width. */
  private castSize(kind: ImpactKind, size: number, foe: { uid: number; lane: number; z: number } | null | undefined, floor = 0) {
    if (!foe) return size;
    let scaled = size * Math.max(.55, project(this.stage.layout, foe.lane, foe.z).s);
    const vis = this.foes.get(foe.uid);
    if (vis && BOSS_KINDS.includes(vis.kind) && vis.sprite.width > 1) {
      scaled = Math.min(scaled, vis.sprite.width * .6 / (kind === 'lightning' ? 1.7 : CLAY_IMPACTS[kind].scale));
    }
    return Math.max(floor, scaled);
  }

  /** Break / interrupt: a dizzy stagger, never an ice block. A pearl hit in the same batch cancels it. */
  private staggerStart(uid: number, beat: Battle | null | undefined) {
    const vis = this.foes.get(uid);
    const now = beat?.elapsedMs ?? 0;
    if (!vis || now - vis.staggerMs < 50) return;
    vis.staggerMs = now;
    vis.staggerSide = uid % 2 ? -1 : 1;
    vis.flash = Math.max(vis.flash, .09);
    vis.hurt = vis.release = 0;
    if (!this.simple) {
      const at = { x: vis.sprite.x, y: vis.sprite.y - vis.sprite.height * .46 };
      this.effects.scatter(at, 'spark', 8, '#e8fbff', 340, 3.5);
    }
  }

  /** Release-instant cues of the six boss skills; their timed visuals are drawn from `skillFx`. */
  private releaseSkill(skill: BossSkillId, uid: number, vis: EnemySprite) {
    const { sprite } = vis;
    const fx: SkillFx = { skill, uid, age: 0, x: sprite.x, y: sprite.y, w: sprite.width, h: sprite.height,
      side: uid % 2 ? -1 : 1 };
    if (this.skillFx.length >= 6) this.skillFx.shift();
    this.skillFx.push(fx);
    const body = { x: fx.x, y: fx.y - fx.h * .5 };
    if (skill === 'mountainWave') {
      this.shake(.42);
      if (!this.simple) this.effects.scatter({ x: fx.x, y: fx.y }, 'dust', 12, '#e0b07a', 210, 6, -Math.PI / 2);
    } else if (skill === 'rockFortify') {
      this.effects.scatter(body, 'dust', 6, '#d9aa6c', 110, 4);
      this.play('clank');
    } else if (skill === 'venomVolley') {
      this.effects.burst(body, 64, 'venom', '#67c954', false, this.simple);
    } else if (skill === 'demonBanner') {
      this.effects.scatter(body, 'ink', 6, '#996399', 125, 4);
    } else if (skill === 'soulRend') {
      if (!this.simple) this.effects.scatter(body, 'ink', 8, '#911130', 220, 4);
    } else if (skill === 'tigerPounce') {
      this.shake(.3);
      if (!this.simple) this.effects.scatter({ x: fx.x, y: fx.y }, 'dust', 10, '#e0b07a', 200, 6, -Math.PI / 2);
    } else if (skill === 'broodCocoon') {
      this.effects.scatter(body, 'ink', 6, '#5fae4d', 120, 4);
    } else {
      this.effects.scatter(body, 'spark', 5, '#e9bd78', 140, 3);
    }
  }

  /** Summon portals, the timed visuals of released boss skills and the 九转开炉 crucible. Returns trail sprites used. */
  private drawSummons(g: ReturnType<typeof batch>, glow: ReturnType<typeof batch>, ground: ReturnType<typeof batch>,
    dt: number, L: Stage['layout'], ghosts: number) {
    const beat = this.run.battle;
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const portal = this.portals[i];
      portal.age += dt;
      const t = portal.age / PORTAL_SECONDS;
      if (t >= 1) { this.portals.splice(i, 1); continue; }
      const enemy = beat?.enemies.find(foe => foe.uid === portal.uid);
      if (enemy || Number.isNaN(portal.x)) {
        const at = project(L, enemy?.lane ?? portal.lane, enemy?.z ?? .15);
        portal.x = at.x;
        portal.y = at.y;
        portal.r = Math.max(20, SIZE[enemy?.kind ?? 'crow'] * at.s * .55);
      }
      summonPortal(ground, glow, portal.x, portal.y, portal.r, t, portal.color, this.simple ? 0 : this.budget.take(3), this.simple);
      const caller = portal.summoner === null ? undefined : this.foes.get(portal.summoner);
      if (caller && t < .45) {
        // An energy wisp from the summoner down to the rune.
        const fx0 = caller.sprite.x, fy0 = caller.sprite.y - caller.sprite.height * .6;
        const a = 1 - t / .45, mx = (fx0 + portal.x) / 2, my = Math.min(fy0, portal.y) - 30;
        g.moveTo(fx0, fy0).quadraticCurveTo(mx, my, portal.x, portal.y - 6)
          .stroke({ color: portal.color, width: 1.1, alpha: .85 * a, cap: 'round' })
          .moveTo(fx0, fy0).quadraticCurveTo(mx, my, portal.x, portal.y - 6)
          .stroke({ color: C.paperHi, width: .5, alpha: a, cap: 'round' });
      }
      if (!portal.puffed && t >= .22) {
        portal.puffed = true;
        if (!this.simple) this.effects.scatter({ x: portal.x, y: portal.y - 3 }, 'dust', 6, '#e2c9a0', 120, 4, -Math.PI / 2);
      }
    }
    for (let i = this.skillFx.length - 1; i >= 0; i--) {
      const fx = this.skillFx[i];
      fx.age += dt;
      if (fx.age >= SKILL_FX_SECONDS) { this.skillFx.splice(i, 1); continue; }
      const vis = this.foes.get(fx.uid);
      if (vis) Object.assign(fx, { x: vis.sprite.x, y: vis.sprite.y, w: vis.sprite.width, h: vis.sprite.height });
      const { x, y, w, h, age, side } = fx, life = 1 - age / SKILL_FX_SECONDS, cy = y - h * .48;
      switch (fx.skill) {
        case 'mountainWave': {
          // Scheme 1: four-layer cinnabar-gold arc, contact flash, burst lines and a ground shockwave.
          smashArc(g, x, y, h, age / .5, side);
          const k = h / 202, ix = x - 45 * k * side, iy = y + 18 * k;
          const hit = (age - .15) / .6;
          if (hit >= 0 && hit < 1) {
            const a = Math.sqrt(hit);
            if (!this.simple) glow.circle(ix, iy - 8, w * .4).fill({ color: '#ff7c00', alpha: Math.max(0, 1 - hit * 2) * .6 });
            shockwave(ground, ix, iy, w * (.3 + 1.1 * a), .24, '#ff8010', 1 - hit, 7);
            impactStreaks(g, ix, iy - 6, 8, w * (.55 + .5 * a), this.simple ? 8 : 8 + this.budget.take(10), '#ffeda3',
              Math.max(0, 1 - hit * 3));
            if (hit < .3) flashMark(g, ix, iy - 10, 26 * k + 8, '#ffffe2', 1 - hit / .3);
          }
          break;
        }
        case 'rockFortify': {
          // Small earthen plates converge under the paws, leaving the face clear.
          const u = Math.min(1, age / .46);
          for (const side of [-1, 1]) for (let j = 0; j < 3; j++) {
            const dx = w * (.13 + .1 * j + .29 * (1 - u) ** 2);
            clayBead(ground, x + side * dx, y - h * (.1 + Math.sin(u * Math.PI) * .14) + j * 3,
              w * (.06 - .009 * j), j % 2 ? '#c37e43' : '#edbd69', life);
          }
          break;
        }
        case 'venomVolley': {
          const bubbles = this.simple ? 5 : 5 + this.budget.take(9);
          for (let j = 0; j < bubbles; j++) {
            const u = (age * 1.7 + j / bubbles) % 1, hand = j % 2 ? -1 : 1;
            const bx = x + hand * w * .28 + Math.sin(j * 3 + u * 6) * w * .07, by = y - h * .5 - u * h * .38;
            const r = (2.5 + 3.5 * Math.sin(u * Math.PI)) * Math.max(.7, h / 160);
            g.circle(bx, by, r).fill({ color: '#3f9a3a', alpha: .75 * (1 - u) * life })
              .circle(bx - r * .3, by - r * .3, r * .35).fill({ color: '#d7f27a', alpha: (1 - u) * life });
          }
          break;
        }
        case 'demonBanner': {
          const u = Math.min(1, age / .65);
          shockwave(ground, x, y - 4, w * (.28 + u), .26, '#a95e65', .65 * (1 - u), 3);
          break;
        }
        case 'soulRend': {
          // Twin translucent mirror clones split outward from the body.
          if (vis) for (const dir of [-1, 1]) {
            const clone = this.trails.children[ghosts++] ?? this.trails.addChild(new Sprite(vis.sprite.texture));
            clone.texture = vis.sprite.texture;
            clone.anchor.set(.5, vis.sprite.anchor.y);
            clone.position.set(x + dir * w * .55 * Math.min(1, age / .4) ** .7, y - 4 * Math.sin(Math.min(1, age / .4) * Math.PI));
            clone.scale.set(vis.sprite.scale.x * (dir < 0 ? -1 : 1), vis.sprite.scale.y);
            clone.rotation = dir * .08;
            clone.tint = dir < 0 ? '#c23a5a' : '#7c4bd8';
            clone.alpha = .5 * life;
            clone.visible = true;
          }
          if (age < .25) impactStreaks(g, x, cy, w * .15, w * .45, 6, '#ff4d56', 1 - age / .25, fx.uid);
          break;
        }
        case 'broodCocoon': {
          // Silk beads wind inward around the body.
          const u = Math.min(1, age / .6);
          for (let j = 0; j < 6; j++) {
            const a = j * 1.05 + u * 2.4, r = w * (.62 - .3 * u);
            clayBead(g, x + Math.cos(a) * r, cy + Math.sin(a) * r * .55, 3.4 - .2 * j, j % 2 ? '#cfe6a8' : '#7fbf63', life);
          }
          break;
        }
        case 'fateCloud':
        case 'stormBrand':
        case 'tribulationOrb': {
          const snap = Math.min(1, age / .35), r = w * (1.4 - .9 * snap * snap * (3 - 2 * snap));
          for (let j = 0; j < 4; j++) {
            const side = j % 2 ? 1 : -1;
            clayBead(g, x + side * r * (.56 + .06 * j), cy - h * (.3 * snap + .08 * j),
              4 - .4 * j, j % 2 ? '#bca5d9' : '#e8b15b', life);
          }
          // A golden-violet beam links the boss to the thunder cloud it just hastened.
          const clouds = beat?.clouds ?? [];
          let target: Sprite | undefined, soonest = Infinity;
          clouds.forEach((cloud, j) => {
            if (cloud.status === 'gathering' && cloud.strikeMs < soonest && this.clouds[j]?.visible) {
              soonest = cloud.strikeMs;
              target = this.clouds[j];
            }
          });
          if (target && age < .8) {
            const a = 1 - age / .8, tx = target.x, ty = target.y + 12, hx = x, hy = y - h * .92;
            const mx = (tx + hx) / 2 + Math.sin(age * 40) * 6, my = (ty + hy) / 2;
            g.moveTo(hx, hy).lineTo(mx, my).lineTo(tx, ty).stroke({ color: '#ffd46a', width: 1.7, alpha: a, cap: 'round', join: 'round' })
              .moveTo(hx, hy).lineTo(mx, my).lineTo(tx, ty).stroke({ color: C.paperHi, width: .6, alpha: a, cap: 'round', join: 'round' });
            flashMark(g, tx, ty, 10 + 8 * a, '#ffe7a0', a);
          }
          break;
        }
      }
    }
    if (this.crucible < .8) {
      // 九转开炉: a golden-cinnabar crucible ring bursts open over the field.
      const u = this.crucible / .8, cx = L.cx, cy = (L.horizonY + L.lineY) * .55;
      // One hoop, within 45% of the screen width.
      shockwave(g, cx, cy, 30 + 58 * Math.sqrt(u), .42, '#e8843c', 1 - u, 7);
      this.crucible += dt;
    }
    const gate = { x: L.cx, y: L.lineY - 8 };
    for (let i = this.crucibleBeads.length - 1; i >= 0; i--) {
      const bead = this.crucibleBeads[i];
      bead.age += dt;
      const t = bead.age / .55;
      if (t >= 1) {
        this.crucibleBeads.splice(i, 1);
        this.effects.burst(gate, 34, 'ring', '#ffcf6a', false, this.simple);
        continue;
      }
      // Warm spirit beads arc down to the gate shield.
      const arc = Math.sin(t * Math.PI), e = t * t * (3 - 2 * t);
      const bx = bead.x + (gate.x - bead.x) * e + (bead.x < gate.x ? -1 : 1) * 26 * arc, by = bead.y + (gate.y - bead.y) * e - 40 * arc;
      if (!this.simple) this.lights.add(bx, by, 40, 40, '#ffb24a', .8);
      g.circle(bx, by, 6).fill({ color: '#ff9c38', alpha: .45 }).circle(bx, by, 3.6).fill('#ffe59a');
      flashMark(g, bx, by, 8, C.paperHi, .9);
    }
    return ghosts;
  }

  private passiveHeadline(art: ArtId, milestone: 5 | 8) {
    const copy = COPY.arts[art];
    const name = copy.passive?.names[milestone === 8 ? 2 : 1] ?? '';
    this.passiveBanner.text = format(COPY.ui.passiveBanner, { art: copy.short, tier: PASSIVE_LEVEL[milestone], name });
    this.passiveBanner.style.fill = milestone === 8 ? TIER_APEX.edge : C.gold;
    this.bannerAge = 0;
  }

  /** 战场法相：被动 5 阶以上持续显示，8 阶以上放大，都在小道长或阵门附近，不挡路线。 */
  private avatars(fx: ReturnType<typeof batch>, glow: ReturnType<typeof batch>, stage: Stage) {
    const beat = this.run.battle;
    if (!beat) return;
    const L = stage.layout;
    for (const slot of beat.wheel.slots) {
      if (!isPassiveSlot(slot)) continue;
      const tier = beat.wheel.passiveTier(slot.index);
      if (tier < 5) continue;
      const big = tier >= 8;
      const t = this.clock;
      switch (slot.art) {
        case 'swordStele': {
          // A still row of jade clay beads at the hero's feet, like the rune-shield charges.
          const count = big ? 6 : 3;
          for (let i = 0; i < count; i++) {
            clayBead(fx, L.heroX - 5 + (i - (count - 1) / 2) * 9, L.heroY + 60 + Math.abs(i - (count - 1) / 2) * -1.2, 3.3, '#63b29c');
          }
          break;
        }
        case 'thunderBanner': {
          const y = L.horizonY + (L.lineY - L.horizonY) * .18;
          const w = big ? 1.35 : 1;
          // One small sculpted cloud instead of translucent violet ovals.
          const texture = this.atlas.get(CLAY_IMPACTS.lightning.id);
          if (texture) {
            const cloud = this.bannerCloud ??= this.world.addChildAt(new Sprite(texture), this.world.getChildIndex(this.domains));
            cloud.texture = texture;
            cloud.anchor.set(.5);
            cloud.position.set(L.cx, y + (this.reduced ? 0 : Math.sin(t * 2) * 2));
            cloud.scale.set(58 * w / texture.orig.width);
            cloud.alpha = .9;
            cloud.visible = true;
          }
          if (Math.sin(t * 7.3) > .93) lightning(fx, glow, L.cx - 4, y + 8, L.cx + 6, y + 40, Math.floor(t * 10), 1.3, .7, this.simple);
          break;
        }
        case 'turtleShell': {
          const y = L.lineY - 6;
          const alpha = (big ? .32 : .22) + .06 * Math.sin(t * 3);
          for (let i = -3; i <= 3; i++) {
            const x = L.cx + i * 34, py = y + i * i;
            fx.ellipse(x, py + 2, 16, 7).fill({ color: '#614125', alpha })
              .ellipse(x, py, 15, 7).fill({ color: '#478f7d', alpha: alpha * 1.6 })
              .ellipse(x - 3, py - 3, 8, 2).fill({ color: '#ffe5a1', alpha });
          }
          break;
        }
        // 镇碑的底印由轮盘绘制。
      }
    }
  }

  bead(from: Leg, to: Leg, hop: number, received: number, voided: number, fast: boolean, cue = false) {
    const bead = this.beads[this.nextBead];
    this.nextBead = (this.nextBead + 1) % this.beads.length;
    Object.assign(bead, { from, to, age: -hop * (fast ? .075 : .13), received, voided, fast, cue });
  }

  /** `stalled`: the simulation is paying hit-stop debt, so gaits and hit poses hold while particles, numbers and the
   *  camera keep moving. */
  draw(stage: Stage, dt: number, lift: number, drag: number | null, active: boolean, order?: readonly SlotIndex[], stalled = false) {
    this.stage = stage;
    const raw = dt;
    if (this.clearSlow > 0 && active) {
      this.clearSlow = Math.max(0, this.clearSlow - dt);
      dt *= .3;
    }
    this.clock += dt;
    // 紫霄时停 holds every gait and shot spin mid-pose.
    if (!stalled && !remainingMs(this.run.battle, 'timeStopUntil')) this.gaitClock += dt;
    /** Seconds the monsters' own pose timers advance this frame. */
    const poseDt = stalled ? 0 : dt;
    this.trauma = Math.max(0, this.trauma - raw * 3.3);
    this.flash = Math.max(0, this.flash - raw * 5);
    this.darken = Math.max(0, this.darken - raw * 1.2);
    this.vignette = Math.max(0, this.vignette - raw * 2.2);
    this.comboPulse = Math.max(0, this.comboPulse - dt * 6.7);
    this.recoil = Math.max(0, this.recoil - dt);
    if (dt) this.comboClock = Math.max(0, this.comboClock - dt);
    if (!this.comboClock) this.combo = 0;
    const L = stage.layout;
    const beat = this.run.battle;
    this.puzzleMark.clear();
    this.vitals.clear();
    this.background.tint = active ? '#dbd7cd' : '#b5dcd9';
    // Crop the extra sky while keeping enough overscan below the wheel for camera shake.
    const gate = .25;
    const bgHeight = Math.max(stage.height + 30, (stage.height + 15 - L.horizonY) / (1 - gate));
    this.background.position.set(stage.width / 2, stage.height + 15 - bgHeight / 2);
    this.background.width = stage.width + 35;
    this.background.height = bgHeight;
    this.hero.visible = active;
    this.effectsLayer.visible = this.screenFx.visible = active;
    if (!active) {
      // A reward screen may retain the last battlefield for the wheel lift, never its enemies or impact effects.
      for (const child of this.world.children) child.visible = child === this.background;
      this.world.position.set(0, 0);
      this.comboText.visible = this.hint.visible = this.intro.visible = this.subtitle.visible = this.cinematicLayer.visible = false;
      this.passiveBanner.visible = this.castTag.visible = this.statusPill.visible = false;
      this.beadLayer.clear();
      return this.wheel.draw(stage, this.run, this.clock, dt, lift, null, { order, flow: false, simple: this.simple });
    }
    const shake = this.reduced ? 0 : Math.min(SHAKE_MAX_PX, this.trauma ** 1.5 * SHAKE_PX) * (this.simple ? 1 / 3 : 1);
    const kickPhase = 1 - this.kickTime / .095;
    const impulse = this.reduced ? 0 : this.kickStrength * Math.cos(kickPhase * Math.PI * 1.5) * (1 - kickPhase) ** 2;
    this.kickTime = Math.max(0, this.kickTime - raw);
    this.world.position.set(Math.sin(this.clock * 211) * shake, Math.cos(this.clock * 173) * shake + impulse);
    const pose = 1 - this.recoil / (this.manualPose ? .26 : .17);
    const kick = Math.sin(Math.PI * pose) * (this.manualPose ? 1.4 : 1);
    const lean = kick * Math.sin((pose - .26) * Math.PI * 1.8);
    const scale = 106 / this.hero.texture.orig.width;
    this.hero.position.set(L.heroX + lean * 12, L.heroY + Math.sin(this.clock * 4) * 4 - lean * 9);
    this.hero.scale.set(scale * (1 + kick * .08), scale * (1 - kick * .054));
    this.hero.rotation = .034 * Math.sin(this.clock * 3) + lean * .17;
    this.lights.clear();
    this.shade.clear();
    if (this.darken) this.shade.rect(-18, -18, stage.width + 36, L.lineY + 46)
      .fill({ color: '#08060e', alpha: Math.min(.55, this.darken) });
    if (beat && active) {
      const wheel = beat.wheel;
      if (wheel.dantianTotalMilli > this.danTotal) {
        this.wheel.gather();
        // Direct taps fill the pipe without emitting an overflow hop.
        if (wheel.pipeMilli > this.pipeTotal && !this.beads.some(b => b.to === 'pipe' && b.age <= 0)) {
          this.bead(wheel.top, 'pipe', 0, wheel.dantianTotalMilli - this.danTotal, 0, false, true);
        }
      }
      if (wheel.canUseUltimate && !this.danReady) {
        this.play('ready', true, 40);
        this.wheel.ready();
      }
      this.pipeTotal = wheel.pipeMilli;
      this.danTotal = wheel.dantianTotalMilli;
      this.danReady = wheel.canUseUltimate;
    }
    // Reserve moving beads/orbs even if their first draw is delayed. Burst events precede draw().
    const blades = this.rainActive && this.cutAge <= 1.09 ? (this.simple ? 12 : 27) : 0;
    this.budget.reset(this.effects.activeParticles + this.orbs.length + this.beads.length + blades);
    while (this.bladeCount) this.swords[--this.bladeCount].visible = false;
    const glow = this.glow.clear();
    const fx = this.magic.clear();
    const domains = this.domains.clear();
    const invincible = remainingMs(beat, 'invincibleUntil');
    const timeStop = remainingMs(beat, 'timeStopUntil');
    const omniCharge = remainingMs(beat, 'omniChargeUntil');
    const swordDomain = remainingMs(beat, 'swordDomainUntil');
    if (timeStop) timeCompass(domains, L, this.clock, this.simple);
    if (invincible) lotusGuard(domains, L, this.clock, this.simple);
    if (swordDomain) {
      // One sword stands guard over each lane near the gate with a slow bob; nothing orbits the field.
      for (let lane = 0; lane < 3; lane++) {
        const at = project(L, lane, .9);
        this.sword(this.world, at.x, at.y - 44 + (this.reduced ? 0 : Math.sin(this.clock * 2.2 + lane * 2.1) * 3), Math.PI / 2, 36);
      }
    }
    let clayCount = 0;
    const clayCap = this.simple ? 4 : 6;
    const hudTop = stage.safe.y + 78 - this.world.y;
    for (const strike of this.pending) {
      if (strike.art !== 'greatsword') continue;
      const windup = strike.remaining / SWORD_LAND_US;
      const travel = 420 * windup ** 2;
      const clayBlade = clayCount < clayCap ? this.atlas.get(CLAY_IMPACTS.greatsword.id) : undefined;
      const rot = this.simple ? -.2 : -.22;
      const landPose = clayImpactPose('greatsword', strike.size, 0, 0, this.simple);
      const landScale = clayBlade ? landPose.width / clayBlade.orig.width : 0;
      const landAbove = clayBlade
        ? clayBlade.orig.height * landScale * landPose.scaleY * CLAY_IMPACTS.greatsword.anchorY * Math.abs(Math.cos(rot)) +
          clayBlade.orig.width * landScale * landPose.scaleX * .5 * Math.abs(Math.sin(rot))
        : 0;
      const landY = clayBlade ? Math.max(hudTop + landAbove, strike.point.y) : strike.point.y;
      // Descend along the landing slant (-0.22 rad) straight into the clamped landing point.
      const bx = strike.point.x - travel * .21, by = landY - travel;
      if (!this.simple) {
        for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
          const ox = bx + side * (16 + i * 13), oy = by - 40 - i * 22;
          const reach = 34 + 40 * (1 - windup);
          const topY = Math.max(hudTop, oy - reach);
          if (oy <= topY + 2) continue;
          const span = oy - topY;
          fx.moveTo(ox, oy).lineTo(ox + span * .21, topY)
            .stroke({ color: C.gold, width: 4 - i, alpha: .7 * (1 - windup), cap: 'round' })
            .moveTo(ox, oy).lineTo(ox + span * .1, oy - span * .5)
            .stroke({ color: C.paperHi, width: 1.4, alpha: .8 * (1 - windup), cap: 'round' });
        }
      }
      if (clayBlade) {
        const sprite = this.clayFx.children[clayCount++] ?? this.clayFx.addChild(new Sprite(clayBlade));
        sprite.texture = clayBlade;
        sprite.anchor.set(.5, CLAY_IMPACTS.greatsword.anchorY);
        sprite.position.set(bx, by);
        sprite.scale.set(landScale);
        sprite.rotation = rot;
        sprite.alpha = 1;
        sprite.visible = true;
      } else {
        greatsword(fx, bx, by, 1, this.simple);
      }
    }
    this.cinematic(stage);
    const geometry = this.wheel.draw(stage, this.run, this.clock, dt, lift, drag, { order, simple: this.simple, battle: true });
    const g = this.ink.clear();
    const shadows = this.shadows.clear();
    let puffs = 0;
    const puffTexture = this.atlas.get(CLAY_IMPACTS.fire.id);
    for (let lane = 0; lane < 3; lane++) {
      if (this.fireAge[lane] >= .5) continue;
      const age = this.fireAge[lane];
      fireLane(shadows, L, lane, age, this.simple);
      if (puffTexture) for (let i = 0; i < (this.simple ? 2 : 3); i++) {
        // Three staggered puffs roll from the far damage edge towards the hero line.
        const u = Math.max(0, Math.min(1, age / .5 * 1.25 - i * .12));
        const z = FIRE_MIN_Z + (.92 - FIRE_MIN_Z) * ((i / 3 + u * .55) % 1);
        const at = project(L, lane, z);
        const sprite = this.firePuffs.children[puffs++] ?? this.firePuffs.addChild(new Sprite(puffTexture));
        const wobble = this.simple ? 0 : Math.sin(this.clock * 15 + i * 2.1 + lane);
        const grow = Math.min(1, age * 9 - i * .4);
        const w = Math.min(84, 58 * at.s * 1.45) * Math.max(0, grow);
        sprite.texture = puffTexture;
        sprite.anchor.set(.5, .84);
        sprite.position.set(at.x + (this.simple ? 0 : 5 * Math.sin(this.clock * 7 + i + lane)), at.y);
        sprite.scale.set(w / puffTexture.orig.width * (1 - .11 * wobble), w / puffTexture.orig.width * (1 + .14 * wobble));
        sprite.rotation = this.simple ? 0 : .15 * Math.sin(this.clock * 10 + i + lane);
        sprite.alpha = Math.min(1, (.5 - age) * 5) * (grow > 0 ? 1 : 0);
        sprite.visible = w > 1;
        if (!this.simple && i === 1) this.lights.add(at.x, at.y - w * .35, w * 1.4, w * 1.1, '#ff8a3a', .6 * sprite.alpha);
      }
      this.fireAge[lane] += dt;
    }
    for (let i = puffs; i < this.firePuffs.children.length; i++) this.firePuffs.children[i].visible = false;
    contact(shadows, L.heroX - 5, L.heroY + 54, 47, 11);
    const color = C.ink;
    if (active && !this.simple) {
      const motes = this.budget.take(2);
      for (let i = 0; i < motes; i++) {
        const x = (i * 97 + this.clock * (14 + i * 3)) % (stage.width + 30) - 15;
        const y = stage.safe.y + (i * 151 + this.clock * 22) % (L.lineY - stage.safe.y + 25);
        fx.ellipse(x, y, 3.1, 1.5).fill({ color: '#f9866b', alpha: .44 });
      }
    }
    if (active) {
      const cast = this.hero;
      if (!this.simple && this.recoil > 0) {
        const sx = cast.x + 36, sy = cast.y - 18;
        const length = 20 + kick * 22;
        g.moveTo(sx - 15, sy - length).quadraticCurveTo(sx + length, sy - 20, sx - 8, sy + length)
          .quadraticCurveTo(sx + length * .72, sy - 13, sx - 15, sy - length)
          .fill({ color: this.manualPose ? C.gold : C.paperHi, alpha: Math.min(1, kick) });
        flashMark(g, sx, sy, kick * 16, C.gold);
      }
      for (let lane = 0; lane < 3; lane++) {
        const p = project(L, lane, 1);
        g.moveTo(p.x - 36, p.y + 1).lineTo(p.x + 36, p.y + 1);
      }
      g.stroke({ color: C.gold, width: 1.5, alpha: .52 });
    }
    this.cloudTargets = [];
    this.enemies = [];
    const clouds = beat?.clouds ?? [];
    // 首领可以凭空聚云：云位随战斗增长。
    while (this.clouds.length < clouds.length) {
      this.clouds.push(image(this.cloudLayer, this.atlas, 'fx-cloud', 0, 0, 80, 48));
    }
    this.clouds.forEach((sprite, i) => {
      const cloud = clouds[i];
      sprite.visible = !!cloud && cloud.status === 'gathering';
      if (!sprite.visible) return;
      const width = stage.safe.w / this.clouds.length;
      const x = stage.safe.x + width * (i + .5);
      const y = stage.safe.y + 95 + (i % 2 ? 9 : 0) + Math.sin(this.clock * 3 + i) * 3;
      sprite.position.set(x, y);
      sprite.scale.set(Math.min(73, width) / sprite.texture.width);
      const hot = cloud.strikeMs - (beat?.elapsedMs ?? 0) < 2200;
      sprite.tint = hot ? C.warn : C.paperHi;
      this.cloudTargets.push({ x: x - Math.min(width, 64) / 2 + this.world.x, y: y - 23 + this.world.y, w: Math.min(width, 64), h: 46, index: cloud.index });
    });
    const vitals = this.vitals;
    const live = new Set<number>();
    const foes = [...(beat?.enemies ?? [])].sort((a, b) => a.z - b.z);
    const now = beat?.elapsedMs ?? 0;
    const gait = this.gaitClock;
    let ghostCount = 0;
    let cages = 0;
    let flashing = 0;
    this.castTag.visible = false;
    // Fan out coincident arrivals within their lane. Ease back into the lane as the pack separates.
    const laneTail = new Map<number, { z: number; offset: number }>();
    for (const [index, enemy] of foes.entries()) {
      live.add(enemy.uid);
      let vis = this.foes.get(enemy.uid);
      if (!vis) {
        const sprite = image(this.mobs, this.atlas, clayBaseFrame(enemy.kind), 0, 0, 1, 1);
        sprite.anchor.set(.5, 1);
        const delay = this.entranceDelay.get(enemy.uid) ?? 0;
        this.entranceDelay.delete(enemy.uid);
        // Every arrival pops in from zero, wherever it spawns; squads called together land one after another.
        vis = { sprite, kind: enemy.kind, entrance: -delay / ENTRANCE_SECONDS,
          hpTime: enemy.hp < enemy.maxHp ? HP_VISIBLE_SECONDS : 0, trailingHp: enemy.hp / enemy.maxHp,
          squeeze: 0, force: 0, flash: 0, recoil: 0, tumble: 0, kick: 1, hurt: 0, hurtMax: 0, release: 0, ascended: false, transform: 0,
          wasDashing: false, wasFrozen: false, alt: isAloft(enemy) ? 1 : 0, staggerMs: -Infinity, staggerSide: 1, castSkill: enemy.castSkill,
          releaseSkill: null, hold: 0, holdArmed: false, lateral: 0, lastZ: enemy.z, lastMs: now, vz: 0 };
        this.foes.set(enemy.uid, vis);
      }
      const { sprite } = vis;
      const clay = isClayMonster(enemy.kind);
      const controlled = enemy.controlledUntil > now;
      const staggerAge = (now - vis.staggerMs) / 1000;
      const staggering = staggerAge >= 0 && staggerAge < CLAY_BREAK_SECONDS;
      // Only pearl / 镇碑 control is ice. A broken or interrupted enemy staggers instead.
      const frozen = controlled && !staggering;
      const overheat = !frozen && isFurnaceOverheat(enemy);
      const dash = enemy.dashUntil > now;
      let motion: ClayStep | undefined;
      let dust: ReturnType<typeof clayStepDust> | undefined;
      let charging = -1;
      let pose: ClayPose = 'walk';
      if (isClayMonster(enemy.kind)) {
        if (CLAY_PHASES.has(enemy.kind) && enemy.hp <= enemy.maxHp * .5 && !vis.ascended) {
          vis.ascended = true;
          vis.transform = .44;
        }
        if (enemy.kind === 'fox' && vis.wasDashing !== dash && !this.simple) {
          // Kick-up dust on launch and on braking.
          const at = project(L, enemy.lane, enemy.z);
          this.effects.scatter({ x: at.x, y: at.y - 4 }, 'dust', 6, '#e2b27c', dash ? 170 : 120, 4.5 * Math.max(.6, at.s),
            -Math.PI / 2);
        }
        if (enemy.kind === 'fox' && vis.wasDashing && !dash && (frozen || enemy.slowUntil > now)) {
          vis.hurt = vis.hurtMax = .28;
        }
        const chargeProgress = enemy.kind === 'fox' && enemy.breakUntil <= now
          ? 1 - (enemy.nextActionMs - now) / FOX_DASH.windupMs
          : enemy.kind === 'lanternGhost' ? 1 - (enemy.nextActionMs - now) / LANTERN.windupMs
          : (now - enemy.castStartMs) / Math.max(1, enemy.breakUntil - enemy.castStartMs);
        pose = clayPose({ kind: enemy.kind, now, frozen, slow: enemy.slowUntil > now,
          breakUntil: enemy.breakUntil, nextActionMs: enemy.nextActionMs, dashUntil: enemy.dashUntil,
          hit: vis.hurt > 0, release: vis.release > 0, stagger: staggering });
        // 穿山妖：潜行时是半埋的土包（walk 帧），破土后一直用出土的全身（smash 帧）。
        const frame = enemy.kind === 'burrower' ? enemy.hidden ? 'walk' : 'smash' : pose;
        sprite.texture = this.atlas.get(clayTextureId(enemy.kind, frame, vis.ascended)) ??
          this.atlas.get(clayTextureId(enemy.kind, frame)) ?? sprite.texture;
        if (enemy.shiftUntil > now && vis.transform <= 0) vis.transform = .44;
        // 抛身炸炉: over the last stretch to the gate the furnace heaves itself forward into the blast.
        const heave = enemy.kind === 'furnace' && pose === 'walk' && !frozen && enemy.z > FURNACE_HEAVE_Z;
        if (heave) pose = 'smash';
        const progress = heave ? (enemy.z - FURNACE_HEAVE_Z) / (1 - FURNACE_HEAVE_Z) * .35 :
          pose === 'smash' ? isDiving(enemy) ? .35 : dash ? 1 - (enemy.dashUntil - now) / FOX_DASH.durationMs :
          1 - vis.release / RELEASE_HOLD : pose === 'hurt' ? 1 - vis.hurt / Math.max(.001, vis.hurtMax) : chargeProgress;
        // Every clay monster acts every pose procedurally, whether or not it ships a frame for it.
        motion = staggering ? clayBreakMotion(staggerAge, vis.staggerSide, this.reduced)
          : clayMotion(pose, gait, enemy.uid, frozen, this.reduced, enemy.kind, progress, vis.ascended, { overheat });
        dust = clayStepDust(pose, gait, enemy.uid, enemy.kind, frozen, this.reduced, overheat);
        charging = pose === 'charge' ? Math.max(0, Math.min(1, progress)) : -1;
        // A boss smash freezes its own pose for one beat at the moment of contact.
        if (pose === 'smash' && vis.holdArmed && progress >= .35) {
          vis.holdArmed = false;
          vis.hold = IMPACT_HOLD;
        }
      } else if (enemy.kind === 'bat') {
        motion = frozen ? clayMotion('walk', 0, 0, true, true) : batMotion(gait, enemy.uid, this.reduced);
      }
      vis.wasDashing = dash;
      vis.hurt = Math.max(0, vis.hurt - poseDt);
      if (vis.hold > 0) vis.hold = Math.max(0, vis.hold - poseDt);
      else vis.release = Math.max(0, vis.release - poseDt);
      if (this.mobs.getChildIndex(sprite) !== index) this.mobs.setChildIndex(sprite, index);
      const p = project(L, enemy.lane, enemy.z);
      const flying = enemy.kind === 'bat' || enemy.kind === 'crow';
      const size = SIZE[enemy.kind];
      // Pop in once with an elastic overshoot and a small landing hop. Knockback never replays it.
      vis.entrance = Math.min(1, vis.entrance + poseDt / ENTRANCE_SECONDS);
      const e = Math.max(0, vis.entrance);
      const fade = Math.min(1, e * 3.5);
      const popIn = e >= 1 ? 1 : .55 + .45 * (1 + 2.2 * (e - 1) ** 3 + 1.2 * (e - 1) ** 2);
      const landing = e >= 1 || this.reduced ? 0 : e < .62 ? 16 * (1 - e / .62) ** 2 : 4 * Math.sin(Math.PI * (e - .62) / .38);
      sprite.alpha = fade;
      // Clay pose frames stand on their padded foot line and read a touch larger on phones.
      sprite.anchor.set(.5, clay ? CLAY_FOOT : 1);
      const boss = BOSS_KINDS.includes(enemy.kind);
      const depthScale = boss ? 1.05 : size < 100 ? 1.04 + .32 * enemy.z : .96 + .18 * enemy.z;
      const scale = size * p.s * popIn * depthScale *
        (clay ? 1.08 : 1) / sprite.texture.orig.width;
      const width = sprite.texture.orig.width * scale;
      const height = sprite.texture.orig.height * scale;
      // Depth-compensated amplitude: distant hops stay lively instead of shrinking with the lane.
      const motionScale = Math.max(.76, p.s);
      // Plant each stomp: lag the simulated position while a foot is down and catch up in the air (zero net).
      if (now > vis.lastMs) {
        const v = (enemy.z - vis.lastZ) / (now - vis.lastMs);
        vis.vz = vis.vz * .6 + Math.max(0, Math.min(.0004, v)) * .4;
        vis.lastZ = enemy.z;
        vis.lastMs = now;
      }
      const strideZ = !frozen && pose === 'walk' ? (motion?.stride ?? 0) * 1000 * vis.vz : 0;
      const ground = strideZ ? project(L, enemy.lane, Math.max(0, enemy.z + strideZ)) : p;
      // Reach heads down the lane toward the gate with a slight inward angle, never a fixed +X.
      const reach = (motion?.reach ?? 0) * motionScale;
      const last = laneTail.get(enemy.lane);
      const crowd = last && !boss ? Math.max(0, 1 - (enemy.z - last.z) / .17) : 0;
      // The fan stays inside its own lane: narrower far away, where the lanes are close together.
      const offset = (last && last.offset > 0 ? -1 : 1) * crowd * L.laneGap * p.s * Math.min(.43, .26 + .2 * enemy.z);
      laneTail.set(enemy.lane, { z: enemy.z, offset });
      vis.lateral += (offset - vis.lateral) * (1 - Math.exp(-dt * 14));
      const baseX = ground.x + reach * .22 * (1 - enemy.lane) + vis.lateral;
      const baseY = ground.y + reach * .55;
      // Keep markers below the HUD second row (safe.y + 79), mirror icons and clouds while clearing statusPill on notched 393×659.
      const headroom = clouds.length ? 184 : this.shades.children.length ? 173 : 113;
      // The stable ground line. The hop is added on top and is never cancelled by this clamp.
      const floor = stage.safe.y + headroom + height;
      const liftFromHud = Math.max(0, floor - L.horizonY);
      const foot = boss ? Math.max(baseY, floor) :
        Math.max(floor, baseY + liftFromHud * Math.max(0, (L.lineY - ground.y) / (L.lineY - L.horizonY)));
      // The white-flash filter is capped at two a frame. Anyone hit beyond that is shoved and squashed harder instead,
      // so every victim of a sweep visibly reacts.
      if (vis.flash >= .055 && flashing >= 2 && !this.reduced && !this.simple) {
        vis.force = Math.max(vis.force, .5);
        vis.recoil = Math.max(vis.recoil, RECOIL_PX * 1.6 * p.s);
      }
      const flight = vis.tumble > 0 ? Math.sin(Math.PI * (1 - vis.tumble / .32)) : 0;
      const compression = vis.squeeze / .17;
      // 提灯鬼高飞：离地一截，鼓灯时略降，俯冲时贴地。
      const altitude = isAloft(enemy) ? 1 : enemy.kind === 'lanternGhost' && !isDiving(enemy) ? .7 : 0;
      vis.alt += (altitude - vis.alt) * (1 - Math.exp(-dt * 9));
      const hover = (flying ? 22 : 0) * p.s + vis.alt * 64 * Math.max(.7, p.s);
      const hop = Math.max(0, ((motion?.lift ?? 0) + landing) * motionScale);
      const dip = Math.min(0, (motion?.lift ?? 0) * motionScale);
      const wanted = hover + hop + flight * 40 + vis.force * 9 * compression ** 2;
      // A dedicated jump budget above the ground line: the sprite top clears the HUD (and cloud / mirror rows),
      // while a short screen still shows at least 45% of every hop.
      const room = Math.max(0, foot - (stage.safe.y + Math.max(82, headroom - 40) + height));
      const rise = Math.min(wanted, Math.max(room, wanted * .45)) + dip;
      const airborne = Math.min(1, Math.max(0, hop + flight * 40) / 48);
      const spread = 1 + Math.max(0, motion?.stretch ?? 0) * 1.6 - airborne * .38;
      // The contact shadow stays on the ground line and shrinks and fades as the body leaves it.
      contact(shadows, baseX + (motion?.shift ?? 0) * motionScale * .5, foot, width * .45 * spread,
        width * .135 * spread, fade * (flying ? .75 : 1.2) * (1 - airborne * .45) * (1 - vis.alt * .5));
      sprite.position.set(baseX + (motion?.shift ?? 0) * motionScale + flight * vis.kick * 31, foot - rise - vis.recoil);
      const squash = vis.force * .34 * Math.cos((1 - compression) * Math.PI * 2.3) * compression + (motion?.stretch ?? 0);
      vis.squeeze = Math.max(0, vis.squeeze - poseDt);
      vis.recoil *= Math.exp(-poseDt / RECOIL_DECAY);
      if (vis.recoil < .25) vis.recoil = 0;
      sprite.scale.set(scale * (1 + squash), scale * (1 - squash));
      sprite.rotation = (motion?.rotation ?? 0) + flight * vis.kick * .64;
      if (frozen) sprite.tint = '#d8f4ff';
      else if (overheat) {
        // Warm-red furnace heat pulse.
        const k = (.5 + .5 * Math.sin(this.clock * 9 + enemy.uid)) * .42;
        sprite.tint = (255 << 16) | (Math.round(255 - 105 * k) << 8) | Math.round(255 - 150 * k);
      } else sprite.tint = beat?.spec.tribulation && enemy.kind === beat.spec.boss ? '#d6c8ff' : '#ffffff';
      if (vis.flash > 0 && flashing < 2) {
        this.white.flash(Math.min(.4, vis.flash / .07));
        sprite.filters = [this.white.filter];
        flashing++;
      } else {
        sprite.filters = frozen && !flashing ? [this.ice.filter] : null;
        if (frozen && !flashing) flashing++;
      }
      vis.flash = Math.max(0, vis.flash - dt);
      vis.tumble = Math.max(0, vis.tumble - dt);
      const sx = sprite.x, sy = sprite.y;
      const centerY = sy - height * .48;
      if (dust?.active && !this.simple) {
        // Landing puffs synced to the stomp footfall, double-layered for the heavy walkers.
        const u = dust.progress, dx = baseX + dust.side * width * .16;
        const heavy = enemy.kind === 'boss' || enemy.kind === 'golem' || enemy.kind === 'caveKing';
        for (let i = 0; i < (heavy ? 8 : 5); i++) {
          const a = i * 2.4 + enemy.uid, d = (.5 + .5 * Math.abs(Math.sin(i * 17))) * width * (heavy ? .27 : .22) * (.35 + Math.sqrt(u));
          const r = Math.max(1.5, (heavy ? 7 : 6) * motionScale * (1 + .4 * Math.cos(i * 8)) * (1 - u * .6));
          const px = dx + d * Math.cos(a), py = foot - Math.sin(Math.PI * u) * r * 1.2 + d * .12 * Math.sin(a);
          g.circle(px, py + 1, r).fill({ color: '#c7864a', alpha: .5 * (1 - u) * fade })
            .circle(px - r * .15, py - r * .25, r * .7).fill({ color: '#fff2cc', alpha: .6 * (1 - u) * fade });
        }
      }
      const read = charging >= 0 ? charging : (now - enemy.castStartMs) / Math.max(1, enemy.breakUntil - enemy.castStartMs);
      if (enemy.breakUntil > now && BOSS_KINDS.includes(enemy.kind) && !frozen && !this.simple) {
        // Charge cue at the feet only: a warm lacquer hoop, a low pool of light and three rising beads.
        // The body itself keeps its own colours so the pose stays readable.
        const c = Math.max(.15, Math.min(1, read)), ring = width * (.5 + .06 * Math.sin(c * Math.PI * 8));
        this.lights.add(sx, foot - 2, width * .62, height * .18, '#ffb51b', (.36 + .24 * c) * fade);
        shockwave(shadows, sx, foot - 2, ring, .2, '#e8a63c', (.7 + .3 * c) * fade, 3);
        for (let i = 0; i < 3; i++) {
          const u = (c * (1.1 + c) + i * .382 + this.clock * .6) % 1;
          const px = sx + Math.sin(i * 78 + u) * width * .48, py = foot - u * height * 1.02;
          flashMark(g, px, py, (2 + 3.5 * c) * Math.sin(u * Math.PI) * Math.max(.6, p.s), '#ffde56', fade);
        }
      }
      if (enemy.kind === 'golem' && enemy.breakUntil > now && !frozen) {
        // Let the painted shield catch the light as the attack approaches.
        const c = Math.max(0, Math.min(1, read));
        const x = sx + width * (c - .5) * .32, y = sy - height * .51;
        flashMark(g, x, y, 2 + 6 * c, '#ffe4a4', (.3 + c * .65) * fade);
      }
      if (staggering) {
        // Scheme 1 break showcase: white flash (filter above), diagonal slash and streaks, then dizzy stars.
        if (staggerAge < .22) {
          const a = 1 - staggerAge / .22;
          breakSlash(g, sx, centerY - height * .1, width * .75, a);
          impactStreaks(g, sx, centerY, width * .2, width * (.45 + .35 * (1 - a)), 7, '#e8fbff', a, enemy.uid);
        }
        for (const at of CLAY_BREAK_LANDINGS) {
          const u = (staggerAge - at) / .29;
          if (u < 0 || u >= 1 || this.simple) continue;
          for (let i = 0; i < 7; i++) {
            const a = i * 2.4, d = (.73 + .27 * Math.sin(i * 17)) * width * .34 * (.34 + Math.sqrt(u));
            const b = 6 * motionScale * (1 + .48 * Math.cos(i * 8)) * (1 - u * .7);
            g.ellipse(baseX + d * Math.cos(a), foot + d * .16 * Math.sin(a) - Math.sin(Math.PI * u) * b * 1.3, b, b * .68)
              .fill({ color: i % 2 ? '#fff2cc' : '#c7864a', alpha: .72 * (1 - u) * fade });
          }
        }
        if (staggerAge > .28) {
          const a = Math.min(1, (CLAY_BREAK_SECONDS - staggerAge) * 4, (staggerAge - .28) * 8) * fade;
          dizzyStars(g, sx, sy - height * .9, width * .28, height * .045, 9 * motionScale, staggerAge * 8, a);
        }
      }
      if (frozen) {
        // The clay monster stays readable through a translucent sculpted iceblock.
        const cage = this.atlas.get(CLAY_IMPACTS.frost.id);
        if (cage) {
          const block = this.iceCages.children[cages++] ?? this.iceCages.addChild(new Sprite(cage));
          const w = Math.max(width, height) * 1.05;
          block.texture = cage;
          block.anchor.set(.5);
          block.position.set(sx, sy - height * .46);
          block.scale.set(w / cage.orig.width);
          block.rotation = 0;
          block.alpha = .45 * fade;
          block.visible = true;
        }
      }
      // Glossy ice-candy shards when the encasement breaks.
      if (vis.wasFrozen && !frozen && !this.simple) {
        const at = { x: sx, y: sy - height * .46 };
        this.effects.scatter(at, 'shard', 8, '#b8f3ff', 230, 4.5);
        this.effects.scatter(at, 'shard', 4, C.paperHi, 190, 3.5);
      }
      vis.wasFrozen = frozen;
      if (vis.transform > 0) {
        const t = 1 - vis.transform / .44;
        const colors = enemy.kind === 'heartDemon' ? ['#ffcf65', '#8fd9c4', '#9274b8'] :
          enemy.kind === 'caveKing' ? ['#9274b8', '#b9a3d4', '#8fb86a'] : [C.cinnabar, C.goldBtn, '#ffe0aa'];
        for (const [i, color] of colors.entries()) {
          const r = width * (.2 + .64 * t + i * .075);
          shockwave(g, sx, sy - 2 - i * 3, r, .32, color, (1 - t) * .82);
        }
        vis.transform = Math.max(0, vis.transform - dt);
      }
      if (overheat && !this.simple) {
        // Ember glow from the belly and rising sparks.
        const pulse = .55 + .45 * Math.sin(this.clock * 11 + enemy.uid);
        this.lights.add(sx, centerY + height * .08, width * .7, height * .45, '#ff6b24', .55 * pulse * fade);
        for (let i = 0; i < 5; i++) {
          const t = (this.clock * 1.7 + i * .2 + enemy.uid * .37) % 1;
          const x = sx + width * (.27 * Math.sin(i * 4 + enemy.uid) + .05 * Math.sin(t * 8));
          const y = centerY - height * t * .48;
          const alpha = Math.sin(t * Math.PI) * fade;
          g.circle(x, y, 4 * p.s).fill({ color: '#ff6b24', alpha: alpha * .55 })
            .circle(x, y, 2 * p.s).fill({ color: '#fff3a4', alpha });
        }
      }
      if (enemy.kind === 'fox' && dash) {
        // Warm dual flame-trail echoes behind the lunge.
        const phase = 1 - (enemy.dashUntil - now) / FOX_DASH.durationMs;
        for (let j = 1; j <= (this.simple ? 1 : 2); j++) {
          const echo = this.trails.children[ghostCount++] ?? this.trails.addChild(new Sprite(sprite.texture));
          echo.texture = sprite.texture;
          const back = project(L, enemy.lane, enemy.z - FOX_DASH.distance * Math.min(phase, j * .3));
          echo.anchor.set(.5, sprite.anchor.y);
          echo.position.set(sx + back.x - p.x, sy + back.y - p.y);
          echo.scale.set(sprite.scale.x * back.s / p.s, sprite.scale.y * back.s / p.s);
          echo.rotation = sprite.rotation;
          echo.tint = j === 1 ? '#ffb24a' : '#ff5a1e';
          echo.alpha = .55 - j * .17;
          echo.visible = true;
        }
      }
      if (enemy.hitShield > 0) runeShield(g, sx, sy - 5, width * .5, enemy.hitShield, fade);
      if (enemy.affix) {
        // 词缀标记：头顶右侧一枚小陶珠，随呼吸轻轻起伏。
        affixToken(g, sx + width * .32, sy - height * .9 + Math.sin(this.clock * 2.2 + enemy.uid) * 1.5,
          Math.max(5.5, 8 * Math.max(.7, p.s)), enemy.affix, fade);
      }
      if (beat?.guarded(enemy)) clayBead(g, sx - width * .3, sy - height * .86, 3.6, AFFIX_TONE.guard, .9 * fade);
      if (enemy.kind === 'spiritboy' && !frozen && enemy.z >= SIPHON.stopZ - 1e-9) {
        // 牵丝吸灵：一根细丝从法盘牵到钵口，几粒灵珠顺着丝被吸过去。
        const hub = geometry.center, bx = sx, by = sy - height * .86;
        const mx = (hub.x + bx) / 2 + (enemy.lane - 1) * 18, my = (hub.y + by) / 2 - 26;
        g.moveTo(hub.x, hub.y).quadraticCurveTo(mx, my, bx, by).stroke({ color: '#b48be0', width: 1.3, alpha: .55 * fade, cap: 'round' });
        for (let i = 0; i < (this.simple ? 2 : 3); i++) {
          const u = (this.clock * .9 + i / 3 + enemy.uid * .21) % 1, v = 1 - u;
          clayBead(g, v * v * hub.x + 2 * v * u * mx + u * u * bx, v * v * hub.y + 2 * v * u * my + u * u * by,
            2.6, '#cfa8f0', Math.sin(u * Math.PI) * fade);
        }
      }
      if (enemy.regenUntil > now && !this.simple) {
        // 蛊茧回春：青珠自脚下升起。
        for (let i = 0; i < 4; i++) {
          const u = (this.clock * 1.1 + i * .25) % 1;
          clayBead(g, sx + Math.sin(i * 2.4 + enemy.uid) * width * .3, sy - height * (.1 + .7 * u), 3.2, '#7fbf63',
            Math.sin(u * Math.PI) * fade);
        }
      }
      if (enemy.hidden && !this.simple) {
        // 潜行的土垄：身后拖两粒土屑。
        for (let i = 0; i < 2; i++) {
          const u = (this.clock * 2 + i * .5 + enemy.uid * .3) % 1;
          g.circle(sx + (i ? 1 : -1) * width * .22, sy - 2 - u * 9 * p.s, 3 * (1 - u) * Math.max(.6, p.s))
            .fill({ color: '#c7864a', alpha: .6 * (1 - u) * fade });
        }
      }
      const bar = Math.max(26, Math.min(width * .74, 94));
      const hp = Math.max(0, enemy.hp / enemy.maxHp);
      const left = sx - bar / 2;
      const underSpeed = sx + Math.max(bar / 2 + 12, 50) + this.world.x >= stage.safe.x + stage.safe.w - 64;
      const top = Math.max(stage.safe.y + (underSpeed ? 122 : 105) - this.world.y, sy - height - 8);
      const open = enemy.breakUntil > now;
      vis.trailingHp = Math.max(hp, vis.trailingHp - (vis.flash > 0 ? 0 : dt * 1.9));
      if (active && beat?.lockSource === 'manual' && beat.lockId === enemy.uid) {
        const r = Math.max(11, Math.min(22, width * .27));
        const y = sy + 1, depth = r * .38;
        g.moveTo(sx - r, y).quadraticCurveTo(sx, y - depth, sx + r, y)
          .stroke({ color: '#a53d2c', width: 1.2, alpha: .38 * fade, cap: 'round' })
          .moveTo(sx - r, y).quadraticCurveTo(sx, y + depth, sx + r, y)
          .stroke({ color: '#b43b27', width: 2, alpha: .78 * fade, cap: 'round' });
      }
      if (beat?.puzzleTargetUid === enemy.uid) {
        const x = left - 7;
        this.puzzleMark.poly([x, top - 4, x + 4, top + 2, x, top + 8, x - 4, top + 2], true)
          .fill(C.gold).stroke({ color: C.ink, width: 1.5 });
      }
      // Cast warnings remain independent of the brief hit feedback.
      if (vis.hpTime > 0) {
        const alpha = fade * Math.min(1, vis.hpTime / HP_FADE_SECONDS);
        const h = boss || open ? 5 : 3;
        vitals.roundRect(left - 1, top - 1, bar + 2, h + 2, 3).fill({ color: C.ink, alpha });
        if (vis.trailingHp > hp) vitals.roundRect(left, top, bar * vis.trailingHp, h, 2).fill({ color: C.paperHi, alpha });
        if (hp) vitals.roundRect(left, top, bar * hp, h, 2).fill({ color: enemy.armor ? C.goldBtn : '#ed493b', alpha });
        vis.hpTime = Math.max(0, vis.hpTime - raw);
      }
      // A few embers, a jade droplet and a glint keep simultaneous statuses distinct.
      if (enemy.burnUntil > now) {
        for (let i = 0; i < 2; i++) {
          const t = (this.clock * 1.6 + i * .5) % 1;
          clayBead(g, sx + (i ? 1 : -1) * width * .25, sy - height * (.08 + .28 * t),
            4 - t * 2, '#e87934', fade * (1 - t));
        }
      }
      if (enemy.weakenUntil > now) clayBead(g, sx - width * .28, centerY, 4, '#63b29c', fade);
      if (enemy.shockUntil > now) flashMark(g, sx + width * .26, centerY - height * .16, 6, '#dec5f6', .85 * fade);
      if (enemy.frenzyUntil > now && !frozen) {
        sprite.tint = '#ffcab1';
        const fresh = Math.max(0, Math.min(1, (enemy.frenzyUntil - now - 3550) / 450));
        if (fresh > 0) this.lights.add(sx, centerY, width, height, '#e36943', fresh * fade);
      }
      if (open && enemy.castSkill) {
        const span = Math.max(1, enemy.breakUntil - enemy.castStartMs);
        const progress = Math.max(0, Math.min(1, (now - enemy.castStartMs) / span));
        const barW = Math.max(bar + 20, 96);
        const bx = sx - barW / 2, by = top + 9;
        bossCastBar(vitals, bx, by, barW, progress, progress > .72);
        this.castTag.visible = true;
        this.castTag.text = COPY.bossSkills[enemy.castSkill].name;
        this.castTag.position.set(sx, by + 14);
      } else if (open && enemy.kind === 'banner') {
        const charge = Math.max(0, 1 - (enemy.breakUntil - now) / BANNER_CAST.windupMs);
        vitals.roundRect(left - 1, top + 8, bar + 2, 7, 3).fill('#461330');
        if (charge > 0) vitals.roundRect(left, top + 9, bar * charge, 5, 2).fill('#e88257');
        // The soul orb swells and pulses at the flag tip, riding the banner's sway.
        const tip = { x: width * .17, y: -height * .84 };
        const cr = Math.cos(sprite.rotation), sr = Math.sin(sprite.rotation);
        const pulse = 1 + .18 * Math.sin(this.clock * (10 + 12 * charge));
        const ox = sx + tip.x * cr - tip.y * sr, oy = sy + tip.x * sr + tip.y * cr;
        if (!this.simple) this.lights.add(ox, oy, 30 + 40 * charge, 30 + 40 * charge, '#e17c55', (.4 + .5 * charge) * fade);
        spiritOrb(g, ox, oy, (4 + charge * 8) * pulse * Math.max(.7, p.s));
      }
      if (enemy.vulnerableUntil > now) {
        const x = left + bar + 7, y = top + 3;
        g.poly([x - 6, y - 5, x, y - 2, x + 6, y - 5, x, y + 7], true)
          .fill('#b93e2b').stroke({ color: '#f3cd86', width: 1.2 });
      }
      // 潜行中的穿山妖点不到。
      if (enemy.hidden) continue;
      const w = Math.max(44, sprite.width);
      const h = Math.max(44, sprite.height);
      const body = sprite.height * sprite.anchor.y;
      this.enemies.push({ uid: enemy.uid, x: sx - w / 2 + this.world.x, y: sy - (body + h) / 2 + this.world.y, w, h });
    }
    // Drop delays of summons that died before their first draw.
    if (this.entranceDelay.size > 16) this.entranceDelay.clear();
    ghostCount = this.drawSummons(g, glow, shadows, dt, L, ghostCount);
    for (let i = ghostCount; i < this.trails.children.length; i++) this.trails.children[i].visible = false;
    for (let i = cages; i < this.iceCages.children.length; i++) this.iceCages.children[i].visible = false;

    for (const [uid, vis] of this.foes) {
      if (live.has(uid) || this.held.has(uid)) continue;
      if (vis.release > 0 && !vis.tumble && active) {
        vis.release = Math.max(0, vis.release - dt);
        vis.sprite.alpha = Math.min(vis.sprite.alpha, vis.release / RELEASE_HOLD);
      } else if (vis.tumble > 0 && active) {
        vis.release = 0;
        vis.tumble -= dt;
        vis.sprite.filters = vis.tumble > .697 && flashing < 2 ? [this.white.filter] : null;
        if (vis.sprite.filters) { this.white.flash(.64); flashing++; }
        const small = !BOSS_KINDS.includes(vis.kind);
        const travel = small ? .44 : 1;
        vis.sprite.x += vis.kick * 215 * dt * travel;
        vis.sprite.y += (-445 * Math.abs(vis.kick) + (.75 - vis.tumble) * 1420) * dt * travel;
        vis.sprite.rotation += vis.kick * dt * (small ? 6 : 13);
        vis.sprite.alpha = Math.max(0, 1 - ((.75 - vis.tumble) / (small ? .32 : .75)) ** 2);
      } else {
        vis.sprite.destroy();
        this.foes.delete(uid);
      }
    }
    const telegraph = foes.find(enemy => enemy.telegraphedArt)?.telegraphedArt;
    this.shades.children.forEach((child, i) => {
      const sprite = child as Sprite;
      sprite.position.set(L.cx + (i - (this.shades.children.length - 1) / 2) * 47, stage.safe.y + 109);
      const isActive = !!telegraph && sprite.texture === this.atlas.get(`ic-${telegraph}`);
      sprite.tint = isActive ? C.paperHi : C.nightLine;
      sprite.alpha = isActive ? 1 : .78;
      sprite.visible = !!beat && (!!telegraph || beat.wheel.puzzleLockActive || this.clock < 4);
    });
    let trails = 0;
    if (this.bannerCloud) this.bannerCloud.visible = false;
    this.avatars(fx, glow, stage);
    for (const shot of beat?.enemyProjectiles ?? []) {
      const t = (now - shot.bornMs) / Math.max(1, shot.arriveMs - shot.bornMs);
      const head = project(L, shot.lane, shot.z);
      enemyOrb(fx, head.x, head.y - 28 * (1 - t), 7 + t * 4, shot.kind ?? 'normal', this.gaitClock, t);
    }
    for (const shot of beat?.projectiles ?? []) this.projectile(fx, glow, stage, shot, beat!.elapsedMs, trails++ < 5);
    this.effects.draw(fx, glow, dt, L.horizonY, this.simple, this.simple ? undefined : this.lights,
      ({ kind, size, seed, x, y }, progress) => {
        if (clayCount >= clayCap) return false;
        const texture = this.atlas.get(CLAY_IMPACTS[kind].id);
        if (!texture) return false;
        const sprite = this.clayFx.children[clayCount++] ?? this.clayFx.addChild(new Sprite(texture));
        sprite.texture = texture;
        const pose = clayImpactPose(kind, size, progress, seed, this.simple);
        const baseScale = pose.width / texture.orig.width;
        sprite.anchor.set(.5, pose.anchorY);
        sprite.scale.set(baseScale * pose.scaleX, baseScale * pose.scaleY);
        // Only clamp when the rotated sprite's top edge would reach the HUD rows.
        const above = texture.orig.height * baseScale * pose.scaleY * pose.anchorY * Math.abs(Math.cos(pose.rotation)) +
          texture.orig.width * baseScale * pose.scaleX * .5 * Math.abs(Math.sin(pose.rotation));
        const spriteY = Math.max(hudTop + above, y - pose.lift);
        sprite.position.set(x + pose.offsetX, spriteY);
        sprite.rotation = pose.rotation;
        sprite.alpha = pose.alpha;
        sprite.visible = true;
        return { y: spriteY };
      });
    for (let i = clayCount; i < this.clayFx.children.length; i++) this.clayFx.children[i].visible = false;
    const screen = this.screenFx.clear();
    // Speed lines are confined to the edges and disappear before the next input.
    if (!this.simple && this.trauma > .61) {
      const power = (this.trauma - .61) / .39;
      const cy = (L.lineY + L.horizonY) * .5;
      for (let i = 0; i < 6; i++) {
        const x = i % 2 ? stage.width : 0;
        const y = L.horizonY - 48 + (L.lineY - L.horizonY + 40) * (i * 7 % 15) / 15;
        const reach = (.12 + (i % 5) * .054) * power;
        screen.poly([x, y - 2, x + (L.cx - x) * reach, y + (cy - y) * reach, x, y + 4], true)
          .fill({ color: C.gold, alpha: .4 * power });
      }
    }
    // The only full-screen frame: a thin cinnabar edge when the gate is hit.
    if (this.vignette) screen.rect(0, 0, stage.width, stage.height)
      .stroke({ color: C.cinnabar, width: 8, alpha: Math.min(.45, this.vignette) });
    // 被动 8 阶只留横幅，不再画全屏框。
    if (this.apex > 0) this.apex = Math.max(0, this.apex - raw);
    this.sinceStamp += raw;
    // 守境息：每 0.5 秒一声木鱼轻响，不震动。
    if (beat) for (const slot of beat.wheel.slots) {
      if (!slot.passiveGraceTicks) continue;
      this.graceClock[slot.index] += raw;
      if (this.graceClock[slot.index] >= .5) {
        this.graceClock[slot.index] -= .5;
        this.play('tooth', false, 0);
      }
    }
    this.bannerAge += raw;
    this.passiveBanner.visible = this.bannerAge < 1.2 && !this.cut.visible;
    if (this.passiveBanner.visible) {
      const t = this.bannerAge / 1.2;
      this.passiveBanner.position.set(L.cx, L.wheelY - L.ringR - 96 - lift);
      this.passiveBanner.alpha = Math.min(1, t * 8, (1 - t) * 5);
      this.passiveBanner.scale.set(1 + .18 * Math.max(0, 1 - t * 6));
    }
    if (this.flash) screen.rect(0, 0, stage.width, L.lineY).fill({ color: this.flashColor, alpha: this.flash * (this.simple ? .5 : 1) });
    for (const number of this.numbers) {
      number.age += dt;
      const t = number.age / (number.heavy ? .56 : .39);
      number.text.visible = t < 1;
      if (!number.text.visible) continue;
      const rise = Math.sqrt(t) * (number.heavy ? 63 : 44);
      const nx = number.x + number.side * (13 + t * 22);
      const bounce = Math.sin(Math.PI * Math.min(1, t * 3.4));
      number.text.scale.set(1 + bounce * (number.heavy ? .28 : .18), 1 + .31 * bounce);
      const half = number.text.width / 2 + 5;
      const minY = stage.safe.y + (clouds.length || this.shades.children.length ? 164 : 105);
      let ny = Math.max(minY, number.y - 15 - rise);
      // Keep numbers outside the stamp's largest slam silhouette, even on short phones.
      if (this.seal && (this.seal.ultimate ? nx > L.cx - 36 : nx < L.cx + 36)) {
        ny = Math.max(minY, Math.min(ny, L.lineY - 156));
      }
      // Reserve the entire combo column, including its rotation, scale overshoot and shake margin.
      const limit = stage.safe.x + stage.safe.w - (ny < stage.safe.y + (clouds.length ? 277 : 227) ? 149 : 0);
      number.text.position.set(Math.max(half, Math.min(limit - half, nx)), ny);
      number.text.alpha = Math.min(1, (1 - t) * 3);
    }
    this.beadLayer.clear();
    for (const orb of this.orbs) {
      if (orb.age >= ORB_SECONDS) continue;
      orb.age += dt;
      const t = orb.age / ORB_SECONDS;
      if (t >= 1) {
        // Only the first orb of a chain lands on the wheel with a pulse and a chime.
        if (this.clock - this.lastOrbPulse >= .4) {
          this.lastOrbPulse = this.clock;
          this.wheel.pulseFrame();
          if (beat) this.wheel.receive(beat.wheel.top);
        }
        this.play('orb');
        continue;
      }
      const target = geometry.frame;
      this.drawSpirit(orb, { x: target.x, y: target.y - 34 }, t, 8, orb.color, orb.wave * 67, 37);
    }
    const endpoints = (leg: Leg) => typeof leg === 'number' ? geometry.slots[leg] : geometry.center;
    for (const bead of this.beads) {
      const life = bead.fast ? .13 : .22;
      if (bead.age >= life) continue;
      bead.age += dt;
      if (bead.age < 0) continue;
      const t = bead.age / life;
      if (t >= 1) {
        // Routine overflow beads land silently; a tier they complete has its own chime. Only a hand-drawn pour is heard.
        if (bead.received && bead.cue) {
          this.wheel.gather();
          this.play('bead');
        }
        continue;
      }
      const from = endpoints(bead.from), to = endpoints(bead.to);
      if (bead.to === 'dantian') {
        const midX = (from.x + to.x) / 2 + 14, midY = (from.y + to.y) / 2;
        this.beadLayer.moveTo(from.x, from.y).quadraticCurveTo(midX, midY, to.x, to.y)
          .stroke({ color: '#fff0a6', width: 2.5, alpha: .7 * (1 - t) });
        this.drawSpirit(from, to, t, 4.4, '#ffbd37', 7, 0);
        continue;
      }
      const r = Math.min(6, 2 + Math.sqrt((bead.received + bead.voided) / 500));
      this.drawSpirit(from, to, t, r, bead.received ? C.goldBtn : C.mist, Math.sign(to.x - from.x) * 12,
        18, bead.received ? 1 : 1 - t);
    }
    this.comboText.visible = this.combo > 1 && this.cutAge >= .84;
    if (this.comboText.visible) {
      this.comboText.text = format(COPY.ui.combo, { n: this.combo });
      this.comboText.rotation = -.08;
      this.comboText.position.set(stage.safe.x + stage.safe.w - 5, stage.safe.y + (clouds.length ? 176 : 142) - this.comboPulse * 7);
      this.comboText.scale.set(1 + this.comboPulse * .22);
      if (this.comboText.width > 120) this.comboText.scale.set(this.comboText.scale.x * 120 / this.comboText.width);
      this.comboText.alpha = Math.min(1, this.comboClock * 5);
    }
    if (this.seal) {
      this.seal.age += dt;
      const { node, age, ultimate } = this.seal;
      const time = age;
      const t = Math.min(1, time / M.stampIn);
      node.visible = !this.cut.visible;
      const origin = ultimate ? L.cx + 85 : stage.safe.x + 83;
      node.position.set(origin + this.world.x, L.lineY - 57 + this.world.y);
      const slam = 1 + (M.stampScale - 1) * (1 - pop(t));
      const bounce = Math.sin(Math.PI * t);
      node.scale.set(slam + .13 * bounce, slam - .16 * bounce);
      node.rotation = -.14 - .2 * (1 - t);
      node.alpha = Math.max(0, Math.min(1, ((ultimate ? .62 : .54) - time) * 5));
      if (!node.alpha) {
        this.seal.node.destroy({ children: true });
        this.seal = undefined;
      }
    }
    const bannerY = Math.min(L.lineY - 78, Math.max(stage.safe.y + 242, L.horizonY + (L.lineY - L.horizonY) * .42));
    this.intro.position.set(L.cx, bannerY);
    this.subtitle.position.set(L.cx, bannerY + 38);
    this.intro.visible = this.subtitle.visible = this.cutAge >= 1.09 && !this.seal && !this.comboText.visible && !beat?.breakWindow && (beat?.enemies.length ?? 0) < 4;
    this.intro.alpha = this.subtitle.alpha = active ? Math.min(1, Math.max(0, (2.3 - this.clock) * 2.5)) : 0;
    this.help = active ? battleHelp(this.run, this.clock) : '';
    swipeDemo(this.root, active && !!beat && isOpeningLesson(this.run) && !hasRotated(this.run), geometry.center, L, this.clock);
    this.hint.visible = this.cutAge >= .84 && !this.seal;
    this.hint.text = this.help;
    this.hint.position.set(L.cx, L.lineY - 29);
    const pills: string[] = [];
    let pillColor: string = C.gold;
    if (beat) {
      if (beat.buffs.furyUntil > now) pills.push(COPY.statuses.fury);
      if (beat.debuffs.erodeUntil > now) { pills.push(COPY.statuses.erode); pillColor = TONE.jade; }
      if (beat.siphoning) { pills.push(COPY.statuses.siphon); pillColor = TONE.cinnabar; }
      else if (beat.spiritReturnUntil > now) { pills.push(COPY.statuses.spiritReturn); pillColor = TONE.jade; }
      if (beat.debuffs.sealedSlot !== null && beat.debuffs.sealedUntil > now) {
        pills.push(COPY.statuses.sealPulse);
        pillColor = TONE.cinnabar;
        const locked = geometry.slots[beat.debuffs.sealedSlot];
        if (locked) {
          this.beadLayer.circle(locked.x, locked.y, locked.radius * .95)
            .fill({ color: '#1b0d1f', alpha: .46 }).stroke({ color: C.cinnabar, width: 2.5 });
        }
      }
    }
    const timers: string[] = [];
    const timer = (ms: number, title: string, color: string) => {
      if (!ms) return;
      timers.push(title + ' ' + (Math.ceil(ms / 100) / 10).toFixed(1) + 's');
      pillColor = color;
    };
    timer(invincible, COPY.statuses.invincible, TONE.jade);
    timer(timeStop, COPY.statuses.timeStop, TONE.jade);
    timer(omniCharge, COPY.statuses.omniCharge, TONE.gold);
    timer(swordDomain, COPY.statuses.swordDomain, TONE.jade);
    this.statusPill.visible = active && (pills.length > 0 || timers.length > 0) && !this.cut.visible;
    if (this.statusPill.visible) {
      // The stage intro normally occupies the same strip as the timer on short screens.
      this.intro.visible = this.subtitle.visible = false;
      // A single line: timers first, then debuffs, two entries at most.
      this.statusPill.text = [...timers, ...pills].slice(0, 2).join('  ·  ');
      this.statusPill.style.fill = pillColor;
      this.statusPill.position.set(L.cx, L.lineY - 46);
    }
    // One line of text above the wheel at a time: break window > status timers > passive banner > operating hint.
    // A seal owns its moment: the status line waits until the stamp has faded.
    if (this.seal) this.statusPill.visible = false;
    const line = beat?.breakWindow && this.help ? 3 : this.statusPill.visible ? 2 : this.passiveBanner.visible ? 1 : 0;
    const lineText = line === 2 ? '' : line === 1 ? this.passiveBanner.text : this.help;
    if (line !== this.lineKind || lineText !== this.lineText) {
      this.lineKind = line;
      this.lineText = lineText;
      this.lineAge = 0;
    }
    this.lineAge += raw;
    if (line !== 2) this.statusPill.visible = false;
    if (line !== 1) this.passiveBanner.visible = false;
    if (line === 1 || line === 2) this.hint.visible = false;
    // The incoming line eases in instead of popping over the one it replaces.
    this.hint.alpha = this.statusPill.alpha = Math.min(1, this.lineAge / .18);
    return geometry;
  }

  private drawSpirit(from: Point, to: Point, t: number, size: number, color: string, bend: number, lift: number, alpha = 1) {
    const g = this.beadLayer;
    const dx = to.x - from.x, dy = to.y - from.y;
    const arc = Math.sin(t * Math.PI);
    const x = from.x + dx * t ** 2.5 + bend * arc, y = from.y + dy * t ** 2.5 - lift * arc;
    const r = size * (.5 + .55 * Math.sin(.44 + t * Math.PI));
    if (!this.simple) {
      this.lights.add(x, y, r * 7.5, r * 7.5, color, alpha);
      // Sample the actual path in reverse so the tail stretches with velocity.
      let px = x, py = y;
      for (let j = 1; j <= 6; j++) {
        const u = Math.max(0, t - j * .038);
        const a = Math.sin(u * Math.PI);
        const tx = from.x + dx * u ** 2.5 + bend * a, ty = from.y + dy * u ** 2.5 - lift * a;
        g.moveTo(px, py).lineTo(tx, ty).stroke({ color, width: (7 - j) * 1.25, alpha: alpha * (7 - j) / 8, cap: 'round' });
        if (j % 2 === 0 && this.budget.take(1)) g.circle(tx + 7 * arc, ty - 4, 1.35).fill({ color: C.paperHi, alpha: alpha * .8 });
        px = tx; py = ty;
      }
    }
    g.circle(x, y, r).fill({ color, alpha }).circle(x, y, r * .62).fill({ color: C.paperHi, alpha });
    flashMark(g, x, y, r * 1.68, C.paperHi, alpha);
  }

  /** Recycle the translucent swords, placing their tips on the simulated projectile. */
  private sword(layer: Container, x: number, y: number, angle: number, length: number, tint = '#ffffff') {
    const slot = this.bladeCount++;
    let sprite = this.swords[slot];
    if (!sprite) {
      sprite = this.swords[slot] = image(layer, this.atlas, 'fx-sword', 0, 0, 1, 1);
      sprite.anchor.set(.97, .025);
    }
    if (sprite.parent !== layer) layer.addChild(sprite);
    sprite.visible = true;
    sprite.tint = tint;
    sprite.position.set(x, y);
    sprite.rotation = angle + .86;
    sprite.scale.set(length / Math.hypot(sprite.texture.width, sprite.texture.height));
  }

  private cinematic(stage: Stage) {
    this.rainLights.clear();
    const bars = this.bars.clear();
    const rain = this.rain.clear();
    const glow = this.rainGlow.clear();
    const L = stage.layout;
    this.cut.visible = this.cutAge >= .05 && this.cutAge < RAIN_LAND_US / 1e6;
    this.cinematicLayer.visible = this.cut.visible;
    if (!this.cut.visible && (!this.rainActive || this.cutAge > 1.09)) return;
    const life = this.cutAge - .05;
    if (life < 0) return;
    if (this.cut.visible) {
      const open = Math.min(1, life / .076, (RAIN_LAND_US / 1e6 - this.cutAge) / .074);
      const cy = (L.lineY + L.horizonY) / 2;
      const half = 62 * (1 - (1 - open) ** 2);
      const w = stage.width;
      const shape = [0, cy - half + 11, w, cy - half - 11, w, cy + half - 11, 0, cy + half + 11];
      bars.rect(0, 0, w, stage.height).fill({ color: '#073d55', alpha: .49 * open })
        .poly(shape, true).fill(C.night);
      this.cutMask.clear().poly(shape, true).fill(C.paper);
      this.cut.position.set(L.cx + 32 * (1 - open) - life * 43, cy);
      this.cut.rotation = -.056;
      const edge = this.border.clear().poly(shape, true).stroke({ color: '#9a5729', width: 4.5 })
        .poly(shape, true).stroke({ color: C.gold, width: 3 });
      if (!this.simple) for (let i = 0; i < 10; i++) {
        const x = (w + i * 57 - life * (380 + i * 17)) % w;
        const y = cy + (i % 2 ? -1 : 1) * (half + 6 + i * 2) - .056 * (x - L.cx);
        edge.poly([x - 65, y + 4, x + 72, y - 4, x + 12, y + 2], true).fill(C.gold);
      }
    }
    if (!this.rainActive) return;
    const count = this.simple ? 12 : 27;
    for (let i = 0; i < count; i++) {
      const offset = .16 + (i % 8) * .034 + Math.floor(i / 8) * .072;
      const t = (life - offset) / (.21 + (i % 3) * .035);
      if (t < 0 || t > 1.39) continue;
      const x = 10 + (i * 137.508) % (stage.width - 20);
      const y = L.horizonY + 25 + ((i * 79) % 97 / 100) * (L.lineY - L.horizonY - 30);
      if (t < 1) {
        const distance = (1 - t ** 1.56) * (y + 85);
        if (!this.simple) this.rainLights.add(x + distance * .32 + 9, y - distance - 27, 19, 123, JADE, .72, .31);
        this.sword(this.effectsLayer, x + distance * .32, y - distance, Math.PI * .6, 61 + i % 4 * 12);
        blade(rain, glow, x + distance * .32, y - distance, Math.PI * .60,
          55 + (i % 4) * 12, 4 + i % 3, i % 4 ? '#7af0bb' : '#ffcea0', .94, !this.simple);
      } else {
        const hit = (t - 1) / .39;
        if (!this.simple) this.rainLights.add(x, y, 58, 37, JADE, 1 - hit);
        flashMark(rain, x, y, 19 * (1 - hit) + 3, C.paperHi, 1 - hit);
        shockwave(rain, x, y, 7 + hit * 35, .29, JADE, 1 - hit);
        const shards = this.simple ? 0 : this.budget.take(8);
        for (let j = 0; j < shards; j++) {
          const dx = Math.cos(i + j * 2.4) * 39, dy = -12 - (i + 11 * j) % 29;
          rain.moveTo(x + dx * hit, y + dy * hit).lineTo(x + dx * hit * .63, y + dy * hit * .63)
            .stroke({ color: j % 2 ? C.gold : C.paperHi, width: 2, alpha: 1 - hit });
        }
      }
    }
  }

  private projectile(g: ReturnType<typeof batch>, glow: ReturnType<typeof batch>, stage: Stage, shot: Projectile, time: number, showTrail: boolean) {
    const p = project(stage.layout, shot.lane, shot.z);
    const t = Math.min(1, Math.max(0, (time - shot.bornMs) / Math.max(1, shot.arriveMs - shot.bornMs)));
    // End the trail at the rendered target, including separated packs and the cloud row.
    const aim = shot.cloudIndex !== null ? this.clouds[shot.cloudIndex] :
      shot.targetUid !== null ? this.foes.get(shot.targetUid)?.sprite : undefined;
    if (aim && aim.visible) {
      const end = project(stage.layout, shot.toLane, shot.cloudIndex !== null ? 0 : shot.z);
      p.x += (aim.x - end.x) * t;
      p.y += (aim.y - (shot.cloudIndex === null ? aim.height * .42 : 0) + 16 - end.y) * t;
    }
    if (shot.src === 'qinglian') {
      reflectedOrb(g, p, project(stage.layout, shot.fromLane, shot.fromZ), this.simple);
      return;
    }
    if (shot.thunder) {
      lightning(g, glow, p.x - 30, stage.layout.horizonY - 52, p.x, p.y, shot.uid, 2.8, .8, this.simple);
      return;
    }
    const from = project(stage.layout, shot.fromLane, shot.fromZ);
    const dx = p.x - from.x, dy = p.y - from.y;
    const color = SWORDLIKE.has(shot.src) ? JADE : C.gold;
    const fan = color === JADE ? (shot.uid % 3 - 1) * Math.sin(Math.PI * t) * 31 : 0;
    const direction = Math.hypot(dx, dy) > 2 ? Math.atan2(dy, dx + fan * .37) : -Math.PI / 2;
    const x = p.x + fan, y = p.y - 16;
    if (!this.simple) this.lights.add(x - 22 * Math.cos(direction), y - 22 * Math.sin(direction), 85, 24, color, .5, direction);
    this.sword(this.world, x, y, direction, 43 + (1 - t) * 28);
    blade(g, glow, x, y, direction, 32 + (1 - t) * 27, shot.pierce ? 7 : 5, color, .98, !this.simple);
    if (this.simple || !showTrail || color !== JADE) return;
    const length = Math.min(120, Math.hypot(dx, dy));
    const sparks = this.budget.take(2);
    for (let i = 0; i < sparks; i++) {
      const u = (t * 2 + i / sparks) % 1;
      const trailX = x - Math.cos(direction) * length * u + Math.sin(i * 7 + shot.uid) * 13;
      const trailY = y - Math.sin(direction) * length * u;
      flashMark(g, trailX, trailY, 3.8 * (1 - u), i % 2 ? color : C.paperHi, 1 - u);
    }
  }

  destroy() {
    this.root.destroy({ children: true });
    this.white.filter.destroy();
    this.ice.filter.destroy();
  }
}
