import { Container, Sprite, Text } from 'pixi.js';
import type { Battle, Enemy, Projectile } from '../core/battle.js';
import { ENEMIES as BASE_ENEMIES } from '../core/data.js';
import type { SlotIndex } from '../core/slots.js';
import type { Run, RunEvent } from '../core/run.js';
import type { Sound } from '../platform/types.js';
import { blade, flashMark, ImpactField, lightning, shockwave, spriteEffect, type ImpactKind } from '../render/effects.js';
import { ParticleBudget, Sigils, SpellCircles } from '../render/sigils.js';
import { Lights } from '../render/lights.js';
import { project } from '../ui/layout.js';
import { C, M } from '../ui/theme.js';
import { cloudRow, corners, image, label, sealStamp, type Art, type Box, type Point } from './components/index.js';
import { COPY, format } from './copy.js';
import type { Stage } from './layout.js';
import { batch, WheelView } from './wheel.js';

const ENEMY_ART = { caveKing: 'caveking', heartDemon: 'heartdemon' };
const SIZE: Record<Enemy['kind'], number> = {
  crow: BASE_ENEMIES.crow.size, bat: BASE_ENEMIES.bat.size, fox: BASE_ENEMIES.fox.size,
  golem: BASE_ENEMIES.golem.size, banner: BASE_ENEMIES.banner.size, boss: BASE_ENEMIES.boss.size,
  caveKing: 190, heartDemon: 170,
};
const JADE = '#70edbc';
const IMPACT: Partial<Record<Projectile['src'], [kind: ImpactKind, color: string]>> = {
  sword: ['slash', JADE], splitSword: ['slash', JADE],
  thunder: ['lightning', '#d2a5ff'], lightning: ['lightning', '#d2a5ff'], zixiao: ['lightning', '#d2a5ff'],
  arcRing: ['lightning', '#d2a5ff'], thunderArc: ['lightning', '#d2a5ff'], greatsword: ['greatsword', '#ffcf6a'], fire: ['fire', '#ff9c58'],
  bell: ['bell', '#89eed7'], pearl: ['frost', '#a6e9f3'], guiyuan: ['ring', '#9affd6'],
};
type EnemySprite = { sprite: Sprite; flash: number; tumble: number; kick: number };
type Orb = Point & { age: number; wave: number; color: string };
type NumberFx = Point & { age: number; text: Text };
type Leg = SlotIndex | 'dantian' | 'pipe' | 'abacus';
type Bead = { from: Leg; to: Leg; age: number; received: number; voided: number; fast: boolean };
type CloudTarget = Box & { index: number };
type Target = Box & { uid: number };


export class BattleView {
  readonly root = new Container();
  private readonly world = new Container();
  private readonly shadows = batch();
  private readonly mobs = new Container();
  private readonly ink = batch();
  private readonly effectsLayer = new Container();
  private readonly magic = batch();
  private readonly glow = batch();
  private readonly lights: Lights;
  private readonly rainLights: Lights;
  private readonly shade = batch();
  private readonly budget = new ParticleBudget();
  private readonly circles: SpellCircles;
  private readonly rainSigils: Sigils;
  private readonly bars = batch();
  private readonly rain = batch();
  private readonly rainGlow = batch();
  private readonly lastSpawn: number;
  private readonly beadLayer = batch();
  private readonly shades = new Container();
  private readonly cloudLayer = new Container();
  private readonly clouds: Sprite[];
  private readonly background: Sprite;
  private readonly hero: Sprite;
  private readonly cut: Sprite;
  private readonly wheel: WheelView;
  private readonly hint: Text;
  private readonly intro: Text;
  private readonly subtitle: Text;
  private readonly ice = spriteEffect({ ice: .9 });
  private readonly white = spriteEffect();
  private readonly foes = new Map<number, EnemySprite>();
  private readonly effects = new ImpactField();
  private readonly orbs: Orb[] = Array.from({ length: 18 }, () => ({ x: 0, y: 0, age: 1, wave: 1, color: JADE }));
  private readonly numbers: NumberFx[];
  private readonly comboText: Text;
  private nextOrb = 0;
  private nextNumber = 0;
  private lightningFlash = false;
  private sealAge = 1;
  private sealIndex: SlotIndex = 0;
  private rainActive = false;
  private simple = false;
  private readonly beads: Bead[] = Array.from({ length: 24 }, () =>
    ({ from: 0, to: 0, age: 1, received: 0, voided: 0, fast: false }));
  private nextBead = 0;
  private danTotal = 0;
  private danReady = false;
  private seal?: { node: Container; age: number; value: string; ultimate: boolean };
  private help = '';
  private comboPulse = 0;
  private cutAge = 2;
  private stampCooldown = 0;
  private flash = 0;
  private recoil = 0;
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
  enemies: Target[] = [];
  cloudTargets: CloudTarget[] = [];

  constructor(private atlas: Art, private run: Run, private play: (sound: Sound, heavy?: boolean) => void) {
    const act = run.state.actIndex;
    this.background = image(this.world, atlas, ['bg-dusk', 'bg-cave', 'bg-peak'][act - 1], 0, 0, 1, 1, true);
    this.clouds = cloudRow(this.cloudLayer, atlas, run.battle?.clouds.length ?? 0, { x: 0, y: 0, w: 360, h: 48 });
    this.hero = image(this.world, atlas, 'hero', 0, 0, 69, 112);
    this.circles = new SpellCircles(atlas);
    this.rainSigils = new Sigils(atlas, 3);
    this.lights = new Lights(atlas, 24);
    this.rainLights = new Lights(atlas, 13);
    this.glow.blendMode = 'add';
    this.world.addChild(this.cloudLayer, this.shadows, this.mobs, this.ink, this.shades, this.shade, this.circles.sigils.root, this.lights.root, this.glow, this.magic);
    this.numbers = Array.from({ length: 12 }, () => {
      const text = label(this.world, '', 0, 0, { size: 23, kai: true, color: C.gold, outline: 3 });
      text.visible = false;
      return { text, age: 1, x: 0, y: 0 };
    });
    this.wheel = new WheelView(atlas, this.budget);
    this.root.addChild(this.world, this.wheel.root, this.effectsLayer);
    this.wheel.attachFlow(this.beadLayer);
    this.rainGlow.blendMode = 'add';
    this.effectsLayer.addChild(this.bars, this.rainSigils.root, this.rainLights.root, this.rainGlow, this.rain);
    this.cut = image(this.effectsLayer, atlas, 'hero-cut', 0, 0, 355, 245);
    this.comboText = label(this.root, '', 0, 0, { size: 33, kai: true, color: C.gold, outline: 5 });
    this.comboText.anchor.set(1, .5);
    this.hint = label(this.root, '', 0, 0, { size: 13, color: C.paperHi, outline: true, wrap: 284 });
    this.intro = label(this.root, '', 0, 0, { size: 29, kai: true, color: C.gold, outline: true });
    this.subtitle = label(this.root, '', 0, 0, { size: 13, outline: true, wrap: 284 });
    const node = run.currentNode && COPY.nodes[run.currentNode.id];
    this.intro.text = node?.banner ?? node?.title ?? '';
    this.subtitle.text = node?.bannerSub ?? '';
    this.original = run.battle ?? undefined;
    this.danTotal = run.battle?.wheel.dantianTotalMilli ?? 0;
    this.danReady = !!run.battle?.wheel.canUseUltimate;
    this.lastSpawn = Math.max(0, ...(this.original?.spec.groups.map(group => group.atMs + (group.count - 1) * group.gapMs) ?? []));
    if (run.currentNode?.id === 'n10_heartDemon') {
      for (const art of run.heartDemonSilhouettes) {
        const icon = image(this.shades, atlas, `ic-${art}`, 0, 0, 54, 54);
        icon.tint = C.nightLine;
      }
    }
  }

  get diagnostics() {
    return { impactCount: this.effects.activeImpacts, particleCount: this.effects.activeParticles, swordRain: this.rainActive && this.cutAge < 1.09,
      cutIn: this.cut.visible, rainAge: this.cutAge, greatswordAge: this.effects.newestAge('greatsword'), stamp: this.seal?.value ?? null, stampAge: this.seal?.age, killOrbs: this.orbs.filter(orb => orb.age < .57).length };
  }

  setEffects(simple: boolean) { this.simple = simple; }

  private stamp(value: string, size: number, ultimate = false) {
    if (!ultimate && this.seal?.ultimate && this.cutAge < .7) return;
    this.seal?.node.destroy({ children: true });
    const node = sealStamp(value, size);
    node.tint = '#e9ce9d';
    this.effectsLayer.addChild(node);
    node.rotation = -.11;
    this.seal = { node, age: 0, value, ultimate };
  }

  private impact(p: Point, large = false, color: string = C.paperHi, kind: ImpactKind = 'ring') {
    this.effects.burst(p, large ? 89 : 26, kind, color, large, this.simple);
    if (large) this.heavyHit();
  }

  private heavyHit() {
    this.trauma = Math.min(1, this.trauma + .52);
    this.freeze = Math.max(this.freeze, .064);
  }

  private castArt(art: keyof typeof COPY.arts, p: Point, heavy: boolean, tier: number, sealed: boolean) {
    const [kind, color] = IMPACT[art] ?? ['ring', C.gold];
    if (art === 'thunder') this.lightningFlash = true;
    const size = heavy ? 108 : (art === 'bell' ? 73 : 48) + tier * 9;
    if (art === 'sword' || art === 'bell' || art === 'fire' || art === 'greatsword' || art === 'thunder' || heavy) {
      const radius = art === 'sword' ? 78 : 1.21 * size;
      this.circles.open(p.x, p.y, radius, color, art === 'greatsword' ? .14 : .065, sealed);
    }
    if (art === 'sword') {
      this.effects.burst(p, 40, 'ring', JADE, false, this.simple);
    } else if (art === 'fire' || art === 'bell' || art === 'thunder' || art === 'greatsword' || art === 'pearl' || heavy) {
      this.effects.burst(p, size, kind, color, heavy, this.simple);
    }
    switch (art) {
      case 'fire': case 'bell': case 'thunder': case 'greatsword': case 'sword':
        this.play(art, heavy);
        break;
      default:
        if (heavy) this.play('seal', true);
    }
  }

  events(events: readonly RunEvent[]) {
    if (!this.stage) return;
    const L = this.stage.layout;
    const beat = this.run.battle ?? this.original;
    let mainContact: RunEvent | undefined;
    for (const event of events) {
      switch (event.type) {
        case 'hit': {
          const vis = this.foes.get(event.uid);
          const loud = event.armorBroken || event.damage >= 150;
          if (vis) {
            vis.flash = loud ? .18 : .105;
            if (loud) {
              vis.tumble = .49;
              vis.kick = event.lane === 0 ? -1 : event.lane === 2 ? 1 : event.uid % 2 ? -1 : 1;
            }
          }
          const p = project(L, event.lane, event.z);
          const at = { x: p.x, y: p.y - Math.max(13, (vis?.sprite.height ?? 30) * .46) };
          const [kind, color] = IMPACT[event.src] ?? ['ring', event.armorBroken ? C.gold : C.paperHi];
          // The main cast already has its own silhouette. Keep splash hits small, even on a critical.
          if (event !== mainContact) {
            const shape = kind === 'slash' || kind === 'lightning' || kind === 'fire' ? kind : 'ring';
            const size = loud && shape === 'ring' ? 47 : loud ? 58 : 26;
            this.effects.burst(at, size, shape, color, loud, this.simple);
          }
          if (loud) this.heavyHit();
          if (kind === 'lightning') this.lightningFlash = true;
          if (loud) {
            this.play('hit', true);
            const nearby = this.numbers.some(number => number.age < .31 &&
              Math.abs(number.x - at.x) < 38 && Math.abs(number.y - at.y) < 29);
            if (!nearby) {
              const number = this.numbers[this.nextNumber];
              this.nextNumber = (this.nextNumber + 1) % this.numbers.length;
              number.x = at.x;
              number.y = at.y;
              number.age = 0;
              number.text.text = event.damage ? String(Math.round(event.damage)) : COPY.stamps.broken;
            }
          }
          break;
        }
        case 'kill': {
          const vis = this.foes.get(event.uid);
          if (beat && !beat.enemies.length && beat.elapsedMs >= this.lastSpawn) this.clearSlow = .48;
          if (vis) {
            vis.tumble = .52;
            vis.kick = event.lane === 0 ? -1 : event.lane === 2 ? 1 : event.uid % 2 ? -1 : 1;
          }
          // Hit-stop must follow the simulation, not render time: "first kill of a streak" is judged in sim frames
          // (0.9 s = 90 frames, the same window as the combo stat). this.combo below is display only.
          const frame = this.run.state.frame;
          const fresh = frame - this.lastKillFrame > 90;
          this.lastKillFrame = frame;
          const projected = project(L, event.lane, event.z);
          const p = { x: projected.x, y: projected.y - 20 };
          this.impact(p, fresh, JADE);
          const orb = this.orbs[this.nextOrb];
          this.nextOrb = (this.nextOrb + 1) % this.orbs.length;
          Object.assign(orb, { x: p.x, y: p.y, age: 0, wave: event.uid % 2 ? 1 : -1, color: JADE });
          if (fresh || this.combo % 5 === 0) this.play('kill');
          this.combo = fresh ? 1 : this.combo + 1;
          this.comboClock = .9;
          this.comboPulse = 1;
          if (this.combo === 10 || this.combo === 50) this.stamp(this.combo === 10 ? COPY.stamps.combo10 : COPY.stamps.combo50, 75);
          break;
        }
        case 'onNaturalPulse':
          if (event.amountMilli) this.wheel.receive(event.slotIdx, true);
          break;
        case 'onTierUp':
          if (beat?.wheel.slots[event.slotIdx].art) {
            this.wheel.rise(event.slotIdx);
            this.play(event.tier === 3 ? 'tier3' : event.tier === 2 ? 'tier2' : 'tier1', event.tier === 3);
          }
          break;
        case 'onOverflowHop':
          this.bead(event.from, event.to, event.hop, event.receivedMilli, event.voidedMilli,
            beat?.wheel.slots[event.from].mod === 'twin' && !event.relay);
          break;
        case 'onCast': {
          this.recoil = .13;
          const loud = event.castKind === 'player_manual' || event.castKind === 'free_cast';
          if (event.castKind === 'player_manual') {
            this.wheel.unseal(event.slotIdx);
            this.sealAge = 0;
            this.sealIndex = event.slotIdx;
            this.play('seal');
          }
          if (loud || (event.tier === 3 && !this.stampCooldown)) {
            this.stamp(COPY.arts[event.art].verb, loud ? 73 : 48);
            this.stampCooldown = 1.4;
          }
          // Instant attacks may already have removed their victim from the live list.
          const contact = events.find(e => e.type === 'hit' && e.src === event.art);
          mainContact = event.art === 'thunder' || event.art === 'fire' || event.art === 'greatsword' ? contact : undefined;
          const target = contact?.type === 'hit' ? contact : beat?.primary();
          const p = target ? project(L, target.lane, target.z) : { x: L.cx, y: L.lineY - 35 };
          const point = event.art === 'bell' || event.art === 'sword' ? { x: L.cx, y: L.lineY - 43 } : p;
          this.castArt(event.art, point, loud, event.tier, event.castKind === 'player_manual');
          if (loud) {
            this.freeze = Math.max(this.freeze, .08);
            this.flash = .20;
            this.trauma = Math.min(1, this.trauma + .8);
          }
          break;
        }
        case 'onProjectileFire':
          if ('effect' in event && event.effect in COPY.ults) {
            const key = event.effect as keyof typeof COPY.ults;
            this.wheel.release();
            this.cutAge = 0;
            this.rainActive = key === 'guiyuan';
            this.flash = .28;
            this.stamp(COPY.ults[key].verb, 85, true);
            this.impact({ x: L.cx, y: L.lineY - 36 }, true, C.gold);
            this.play('seal');
          }
          break;
        case 'break':
          this.stamp(COPY.stamps.breakThrough, 66);
          this.trauma = .9;
          break;
        case 'wall':
          this.impact(project(L, event.lane, 1), true, C.cinnabar);
          this.play('hit', true);
          break;
        case 'cloud':
          this.impact({ x: L.cx, y: L.horizonY }, true);
          break;
        case 'finished':
          if (event.outcome === 'won') this.play('clear');
          break;
      }
    }
  }

  bead(from: Leg, to: Leg, hop: number, received: number, voided: number, fast: boolean) {
    const bead = this.beads[this.nextBead];
    this.nextBead = (this.nextBead + 1) % this.beads.length;
    Object.assign(bead, { from, to, age: -hop * (fast ? .075 : .13), received, voided, fast });
  }

  draw(stage: Stage, dt: number, lift: number, drag: number | null, active: boolean, order?: readonly SlotIndex[]) {
    this.stage = stage;
    if (this.clearSlow > 0 && active) {
      this.clearSlow = Math.max(0, this.clearSlow - dt);
      dt *= .5;
    }
    this.clock += dt;
    if (this.cutAge < .11 && this.cutAge + dt >= .11) {
      this.play('ultimate', true);
      this.trauma = Math.min(1, this.trauma + .55);
    }
    this.cutAge += dt;
    if (this.sealAge < .14 && this.sealAge + dt >= .14) {
      this.trauma = Math.min(1, this.trauma + .48);
    }
    this.sealAge += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.7);
    this.stampCooldown = Math.max(0, this.stampCooldown - dt);
    this.flash = Math.max(0, this.flash - dt * 2.9);
    this.comboPulse = Math.max(0, this.comboPulse - dt * 4.8);
    this.recoil = Math.max(0, this.recoil - dt);
    if (dt) this.comboClock = Math.max(0, this.comboClock - dt);
    if (!this.comboClock) this.combo = 0;
    const L = stage.layout;
    const beat = this.run.battle;
    this.background.tint = active ? '#a6acbd' : '#ffffff';
    this.background.position.set(stage.width / 2, stage.height / 2);
    this.background.scale.set(Math.max((stage.width + 30) / this.background.texture.width,
      (stage.height + 30) / this.background.texture.height));
    const shake = this.trauma ** 2 * 13;
    this.world.position.set(Math.sin(this.clock * 211) * shake, Math.cos(this.clock * 173) * shake);
    this.hero.position.set(L.heroX + Math.sin(this.clock * 2) * 1.8, L.heroY - lift + Math.sin(this.clock * 3) * 3 + this.recoil * 37);
    this.hero.alpha = 1;
    const kick = Math.sin(this.recoil / .13 * Math.PI);
    this.hero.rotation = -.11 * kick;
    this.hero.x -= 4 * kick;
    this.lights.clear();
    this.shade.clear();
    const shadow = Math.max(0, 1 - this.sealAge / .46, 1 - this.cutAge / .2, (1 - this.cutAge) * .44);
    if (shadow > 0) this.shade.rect(-18, -18, stage.width + 36, L.lineY + 46).fill({ color: '#060510', alpha: .74 * shadow });
    if (beat && active) {
      const wheel = beat.wheel;
      if (wheel.dantianTotalMilli > this.danTotal) {
        this.wheel.gather();
        // Direct taps fill the pipe without emitting an overflow hop.
        if (wheel.pipePending && !this.beads.some(b => b.to === 'pipe' && b.age <= 0)) {
          this.bead(wheel.top, 'pipe', 0, wheel.dantianTotalMilli - this.danTotal, 0, false);
        }
      }
      if (wheel.canUseUltimate && !this.danReady) this.play('ready', true);
      this.danTotal = wheel.dantianTotalMilli;
      this.danReady = wheel.canUseUltimate;
    }
    // Reserve moving beads/orbs even if their first draw is delayed. Burst events precede draw().
    const blades = this.rainActive && this.cutAge <= 1.09 ? (this.simple ? 12 : 27) : 0;
    this.budget.reset(this.effects.activeParticles + this.orbs.length + this.beads.length + blades);
    const glow = this.glow.clear();
    const fx = this.magic.clear();
    this.circles.draw(dt, this.simple, fx, glow, this.lights, this.budget);
    this.cinematic(stage);
    const geometry = this.wheel.draw(stage, this.run, this.clock, dt, lift, drag, { order, simple: this.simple });
    const g = this.ink.clear();
    const shadows = this.shadows.clear();
    const color = this.simple ? C.ink : '#1e1330';
    if (active && !this.simple) {
      const motes = this.budget.take(8);
      for (let i = 0; i < motes; i++) {
        const x = (i * 97 + this.clock * (14 + i * 3)) % (stage.width + 30) - 15;
        const y = stage.safe.y + (i * 151 + this.clock * 22) % (L.lineY - stage.safe.y + 25);
        fx.ellipse(x, y, 3.1, 1.5).fill({ color: '#f9866b', alpha: .44 });
      }
    }
    if (active) {
      for (let lane = 0; lane < 3; lane++) {
        const p = project(L, lane, 1);
        g.moveTo(p.x - 36, p.y + 1).lineTo(p.x + 36, p.y + 1);
      }
      g.stroke({ color: C.gold, width: 1.5, alpha: .52 });
    }
    this.cloudTargets = [];
    this.enemies = [];
    const clouds = beat?.clouds ?? [];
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
      if (beat?.cloudLock === cloud.index) corners(g, x, y, Math.min(width, 58), 42, C.cinnabar);
      this.cloudTargets.push({ x: x - Math.min(width, 64) / 2 + this.world.x, y: y - 23 + this.world.y, w: Math.min(width, 64), h: 46, index: cloud.index });
    });
    const live = new Set<number>();
    const foes = [...(beat?.enemies ?? [])].sort((a, b) => a.z - b.z);
    let flashing = 0;
    for (const [index, enemy] of foes.entries()) {
      live.add(enemy.uid);
      let vis = this.foes.get(enemy.uid);
      if (!vis) {
        const id = ENEMY_ART[enemy.kind as keyof typeof ENEMY_ART] ?? enemy.kind;
        const sprite = image(this.mobs, this.atlas, `en-${id}`, 0, 0, 1, 1);
        sprite.anchor.set(.5, 1);
        vis = { sprite, flash: 0, tumble: 0, kick: 1 };
        this.foes.set(enemy.uid, vis);
      }
      const { sprite } = vis;
      if (this.mobs.getChildIndex(sprite) !== index) this.mobs.setChildIndex(sprite, index);
      const p = project(L, enemy.lane, enemy.z);
      const flying = enemy.kind === 'bat' || enemy.kind === 'crow';
      const animate = Math.sin(this.clock * (flying ? 8 : 5) + enemy.uid * 1.3);
      const scale = SIZE[enemy.kind] * p.s / sprite.texture.orig.width;
      const width = sprite.texture.orig.width * scale;
      const height = sprite.texture.orig.height * scale;
      const rise = flying ? (30 + animate * 5) * p.s : animate * 2;
      const flight = vis.tumble > 0 ? Math.sin(Math.PI * (1 - vis.tumble / .52)) : 0;
      shadows.ellipse(p.x, p.y + 1, width * (flying ? .39 : .44), 2 + width * .082).fill({ color, alpha: .45 })
        .ellipse(p.x, p.y + 1, width * .26, 1 + width * .055).fill({ color: C.ink, alpha: .34 });
      sprite.position.set(p.x + animate * (flying ? 7 : 2) + flight * vis.kick * 31, p.y - rise - flight * 44);
      const squash = Math.sin(Math.PI * Math.min(1, vis.flash / .125)) * .27;
      sprite.scale.set(scale * (1 + squash), scale * (1 - squash));
      sprite.rotation = animate * (flying ? .13 : .04) + flight * vis.kick * .64;
      const frozen = enemy.controlledUntil > (beat?.elapsedMs ?? 0);
      if (vis.flash > .05 && flashing < 2) {
        this.white.flash(Math.min(1, vis.flash * 10));
        sprite.filters = [this.white.filter];
        flashing++;
      } else {
        sprite.filters = frozen && !flashing ? [this.ice.filter] : null;
        if (frozen && !flashing) flashing++;
      }
      vis.flash = Math.max(0, vis.flash - dt);
      vis.tumble = Math.max(0, vis.tumble - dt);
      const sx = sprite.x, sy = sprite.y;
      const bar = Math.max(17, Math.min(width * .69, 88));
      g.roundRect(sx - bar / 2, sy - height - 8, bar, 4, 2).fill(C.ink)
        .roundRect(sx - bar / 2, sy - height - 8, Math.max(0, bar * enemy.hp / enemy.maxHp), 4, 2)
        .fill(enemy.armor ? C.goldBtn : C.cinnabarDeep);
      const open = enemy.breakUntil > (beat?.elapsedMs ?? 0);
      if (beat?.lockId === enemy.uid || open) corners(g, sx, sy - height / 2, width + 5, height + 5, C.cinnabar, open ? 13 : 8);
      const w = Math.max(44, width);
      const h = Math.max(44, height);
      this.enemies.push({ uid: enemy.uid, x: sprite.x - w / 2 + this.world.x, y: sprite.y - h + this.world.y, w, h });
    }

    for (const [uid, vis] of this.foes) {
      if (live.has(uid)) continue;
      if (vis.tumble > 0 && active) {
        vis.tumble -= dt;
        vis.sprite.filters = vis.tumble > .44 && flashing < 2 ? [this.white.filter] : null;
        if (vis.sprite.filters) { this.white.flash(1); flashing++; }
        vis.sprite.x += vis.kick * 136 * dt;
        vis.sprite.y += (-295 + (.52 - vis.tumble) * 820) * dt;
        vis.sprite.rotation += vis.kick * dt * 11;
        vis.sprite.alpha = Math.max(0, Math.min(1, vis.tumble / .3));
      } else {
        vis.sprite.destroy();
        this.foes.delete(uid);
      }
    }
    const telegraph = foes.find(enemy => enemy.telegraphedArt)?.telegraphedArt;
    this.shades.children.forEach((child, i) => {
      const sprite = child as Sprite;
      sprite.position.set(L.cx + (i - (this.shades.children.length - 1) / 2) * 54, stage.safe.y + 125);
      const isActive = !!telegraph && sprite.texture === this.atlas.get(`ic-${telegraph}`);
      sprite.tint = isActive ? C.paperHi : C.nightLine;
      sprite.alpha = isActive ? 1 : .78;
      sprite.visible = !!beat && (!!telegraph || beat.wheel.puzzleLockActive || this.clock < 4);
    });
    let trails = 0;
    for (const shot of beat?.projectiles ?? []) this.projectile(fx, glow, stage, shot, beat!.elapsedMs, trails++ < 5);
    this.effects.draw(fx, glow, dt, L.horizonY, this.simple, this.simple ? undefined : this.lights);
    if (this.flash || this.lightningFlash) {
      fx.rect(-18, -18, stage.width + 36, stage.height + 36)
        .fill({ color: C.paperHi, alpha: this.lightningFlash ? .28 : this.flash * .75 });
      if (dt) this.lightningFlash = false;
    }
    for (const number of this.numbers) {
      number.age += dt;
      const t = number.age / .59;
      number.text.visible = t < 1;
      if (!number.text.visible) continue;
      number.text.position.set(number.x, number.y - 15 - Math.sqrt(t) * 44);
      number.text.scale.set(1 + .3 * (1 - Math.min(1, t * 5)));
      number.text.alpha = Math.min(1, (1 - t) * 3);
    }
    this.beadLayer.clear();
    for (const orb of this.orbs) {
      if (orb.age >= .57) continue;
      orb.age += dt;
      const t = orb.age / .57;
      if (t >= 1) {
        this.wheel.pulseFrame();
        if (beat) this.wheel.receive(beat.wheel.top);
        this.play('orb');
        continue;
      }
      const target = geometry.frame;
      this.drawSpirit(orb, { x: target.x, y: target.y - 34 }, t, 7, orb.color, orb.wave * 56, 55);
    }
    const endpoints = (leg: Leg) => typeof leg === 'number' ? geometry.slots[leg] : geometry.center;
    for (const bead of this.beads) {
      const life = bead.fast ? .13 : .22;
      if (bead.age >= life) continue;
      bead.age += dt;
      if (bead.age < 0) continue;
      const t = bead.age / life;
      if (t >= 1) {
        if (bead.received) {
          if (typeof bead.to === 'number') this.wheel.receive(bead.to);
          else if (bead.to !== 'abacus') this.wheel.gather();
          this.play('bead');
        }
        continue;
      }
      const from = endpoints(bead.from), to = endpoints(bead.to);
      const r = Math.min(6, 2 + Math.sqrt((bead.received + bead.voided) / 500));
      this.drawSpirit(from, to, t, r, bead.received ? C.goldBtn : C.mist, Math.sign(to.x - from.x) * 12,
        18, bead.received ? 1 : 1 - t);
    }
    if (this.sealAge < .38) {
      const from = geometry.slots[this.sealIndex];
      const t = this.sealAge / .38;
      const length = 54 + 68 * (1 - (1 - t) ** 3);
      if (!this.simple) this.lights.add(from.x, from.y - 47, 87, 93, '#f02b18', .88 * (1 - t));
      for (const side of [-1, 1]) {
        const x = from.x + side * (24 + t * 22);
        const y = from.y - 14;
        this.beadLayer.moveTo(x, y).quadraticCurveTo(x + side * 33, y - 33, x + side * 8, y - length)
          .quadraticCurveTo(x + side * 16, y - 37, x, y).fill({ color: C.cinnabar, alpha: 1 - t });
      }
    }
    this.comboText.visible = this.combo > 1 && this.cutAge >= .84;
    if (this.comboText.visible) {
      this.comboText.text = format(COPY.ui.combo, { n: this.combo });
      this.comboText.position.set(stage.safe.x + stage.safe.w - 5, L.horizonY + 20 - this.comboPulse * 9);
      this.comboText.scale.set(1 + this.comboPulse * .29);
      this.comboText.alpha = Math.min(1, this.comboClock * 5);
    }
    if (this.seal) {
      this.seal.age += dt;
      const { node, age, ultimate } = this.seal;
      const time = age - (ultimate ? .11 : 0);
      const t = Math.min(1, Math.max(0, time / M.stampIn));
      node.visible = time >= 0;
      const origin = ultimate ? L.cx + 85 : stage.safe.x + 75;
      node.position.set(origin + this.world.x, stage.safe.y + stage.safe.h * (ultimate ? .45 : .32) + this.world.y);
      node.scale.set(1 + (M.stampScale - 1) * (1 - t) ** 2);
      node.alpha = Math.max(0, Math.min(1, ((ultimate ? .62 : .54) - time) * 5));
      if (!node.alpha) {
        this.seal.node.destroy({ children: true });
        this.seal = undefined;
      }
    }
    this.intro.position.set(L.cx, stage.safe.y + 94);
    this.subtitle.position.set(L.cx, stage.safe.y + 132);
    this.intro.alpha = this.subtitle.alpha = active ? Math.min(1, Math.max(0, (2.3 - this.clock) * 2.5)) : 0;
    const hints = COPY.hints;
    const wheel = beat?.wheel;
    this.help = !active || !wheel || this.clock < 2.3 ? '' : beat?.breakWindow ? (wheel.puzzleLockActive ? hints.breakTap : hints.breakWindow) :
      wheel.canUseUltimate ? hints.dantian : wheel.pipePending && !wheel.puzzleLockActive ? hints.sanxiuPour :
      wheel.slots.some(slot => wheel.canRelease(slot.index)) ? hints.manual :
      this.run.currentNode?.step === 1 ? (this.clock < 10 ? hints.rotate : this.clock < 17 ? hints.sanxiuDraw : '') :
      this.run.currentNode?.id === 'n2b_bannerHunt' && this.clock < 11 ? hints.lock : '';
    this.hint.visible = this.cutAge >= .84;
    this.hint.text = this.help;
    this.hint.position.set(L.cx, L.wheelY - 181);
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

  private cinematic(stage: Stage) {
    this.rainLights.clear();
    this.rainSigils.clear();
    const bars = this.bars.clear();
    const rain = this.rain.clear();
    const glow = this.rainGlow.clear();
    this.cut.visible = this.cutAge >= .11 && this.cutAge < .77;
    if (!this.cut.visible && (!this.rainActive || this.cutAge > 1.09)) return;
    const L = stage.layout;
    const life = this.cutAge - .11;
    if (life < 0) return;
    const enter = Math.min(1, life / .13);
    const leave = Math.max(0, (life - .42) / .24);
    const alpha = Math.min(1, enter * 3) * (1 - Math.min(1, leave));
    const cy = stage.safe.y + stage.safe.h * .34;
    const band = 102 + 8 * enter;
    if (alpha > 0) {
      bars.rect(0, 0, stage.width, stage.height).fill({ color: '#100c18', alpha: alpha * .34 })
        .rect(0, 0, stage.width, cy - band).fill({ color: '#07060a', alpha: alpha * .92 })
        .rect(0, cy + band, stage.width, stage.height - cy - band).fill({ color: '#07060a', alpha: alpha * .92 })
        .moveTo(0, cy - band).lineTo(stage.width, cy - band)
        .moveTo(0, cy + band).lineTo(stage.width, cy + band).stroke({ color: '#c19158', alpha: alpha * .78, width: 2 });
      if (!this.simple) for (let i = 0; i < 10; i++) {
        const x = (stage.width + i * 57 - life * (380 + i * 17)) % stage.width;
        const y = cy - 87 + i * 18;
        bars.poly([x - 65, y + 2, x + 37, y, x + 90, y - 3, x + 23, y - 2], true)
          .fill({ color: '#dbaa68', alpha: alpha * .52 });
      }
    }
    this.cut.position.set(L.cx + (1 - enter) ** 2 * (stage.width + 60) - leave ** 2 * 210, cy);
    this.cut.rotation = -.04;
    this.cut.alpha = alpha;
    if (!this.rainActive) return;
    if (!this.simple) {
      const fade = Math.min(1, life * 4, (1 - life) * 3.5);
      const base = L.lineY - (L.lineY - L.horizonY) * .28;
      const r = 172 * (1 - (1 - Math.min(1, life * 3)) ** 3);
      this.rainSigils.show(L.cx, base, r, .46, life, JADE, fade);
      this.rainSigils.show(L.cx, base, r * .63, .46, -life * 2, C.gold, fade * .92);
      this.rainSigils.show(L.cx, cy, 146, 1, -life, C.gold, .48 * alpha);
      this.rainLights.add(L.cx, base, r * 1.22, 63, '#3dceab', fade * .59);
      const dust = this.budget.take(50);
      for (let j = 0; j < dust; j++) {
        const a = j * 2.4 + life, u = (life * 1.9 + j * .381) % 1;
        const x = L.cx + Math.cos(a) * r * .91;
        const y = base + Math.sin(a) * r * .43 - u * u * (62 + j % 9 * 12);
        glow.moveTo(x, y).lineTo(x + 3 * u, y - 2 - u * 13)
          .stroke({ color: j % 2 ? C.gold : JADE, width: 1.55, alpha: fade * Math.sin(u * Math.PI) });
      }
    }
    const count = this.simple ? 12 : 27;
    for (let i = 0; i < count; i++) {
      const offset = .045 + (i % 8) * .042 + Math.floor(i / 8) * .112;
      const t = (life - offset) / (.21 + (i % 3) * .035);
      if (t < 0 || t > 1.39) continue;
      const x = 10 + (i * 137.508) % (stage.width - 20);
      const y = L.horizonY + 25 + ((i * 79) % 97 / 100) * (L.lineY - L.horizonY - 30);
      if (t < 1) {
        const distance = (1 - t ** 1.56) * (y + 85);
        if (!this.simple) this.rainLights.add(x + distance * .32 + 9, y - distance - 27, 19, 123, JADE, .72, .31);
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
    if (shot.thunder) {
      lightning(g, glow, p.x - 30, stage.layout.horizonY - 52, p.x, p.y, shot.uid, 2.8, .8, this.simple);
      return;
    }
    const from = project(stage.layout, shot.fromLane, shot.fromZ);
    const dx = p.x - from.x, dy = p.y - from.y;
    const color = shot.src === 'sword' || shot.src === 'splitSword' ? JADE : C.gold;
    const fan = color === JADE ? (shot.uid % 3 - 1) * Math.sin(Math.PI * t) * 31 : 0;
    const direction = Math.hypot(dx, dy) > 2 ? Math.atan2(dy, dx + fan * .37) : -Math.PI / 2;
    const x = p.x + fan, y = p.y - 16;
    if (!this.simple) this.lights.add(x - 22 * Math.cos(direction), y - 22 * Math.sin(direction), 85, 24, color, .86, direction);
    blade(g, glow, x, y, direction, 32 + (1 - t) * 27, shot.pierce ? 7 : 5, color, .98, !this.simple);
    if (this.simple || !showTrail || color !== JADE) return;
    const length = Math.min(120, Math.hypot(dx, dy));
    const sparks = this.budget.take(11);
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
