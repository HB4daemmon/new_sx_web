import { Container, Sprite, Text } from 'pixi.js';
import type { Battle, Enemy, Projectile } from '../core/battle.js';
import type { SlotIndex } from '../core/slots.js';
import type { Run, RunEvent } from '../core/run.js';
import { spriteEffect } from '../render/effects.js';
import { project } from '../ui/layout.js';
import { C, M, TIER } from '../ui/theme.js';
import { cloudRow, corners, image, label, sealStamp, type Art, type Box, type Point } from './components/index.js';
import { COPY } from './copy.js';
import type { Stage } from './layout.js';
import { batch, WheelView } from './wheel.js';

const ENEMY_ART = { caveKing: 'caveking', heartDemon: 'heartdemon' };
const SIZE: Record<Enemy['kind'], number> = {
  crow: 61, bat: 66, fox: 102, golem: 115, banner: 110, boss: 155, caveKing: 166, heartDemon: 159,
};

type EnemySprite = { sprite: Sprite; flash: number; tumble: number };
type Burst = Point & { age: number; color: string; large: boolean; seed: number };
type Leg = SlotIndex | 'dantian' | 'pipe' | 'abacus';
type Bead = { from: Leg; to: Leg; age: number; received: number; voided: number; fast: boolean };
type CloudTarget = Box & { index: number };
type Target = Box & { uid: number };
export type Sound = 'tap' | 'tooth' | 'hit' | 'seal' | 'ultimate' | 'clear';

export class BattleView {
  readonly root = new Container();
  private readonly world = new Container();
  private readonly mobs = new Container();
  private readonly ink = batch();
  private readonly effectsLayer = new Container();
  private readonly magic = batch();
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
  private readonly bursts: Burst[] = [];
  private readonly beads: Bead[] = [];
  private seal?: { node: Container; age: number };
  private help = '';
  private cutAge = 2;
  private stampCooldown = 0;
  private flash = 0;
  private recoil = 0;
  private trauma = 0;
  private clock = 0;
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
    this.hero = image(this.world, atlas, 'hero', 0, 0, 104, 145);
    this.world.addChild(this.cloudLayer, this.mobs, this.ink, this.shades, this.magic);
    this.wheel = new WheelView(atlas);
    this.root.addChild(this.world, this.wheel.root, this.beadLayer, this.effectsLayer);
    this.cut = image(this.effectsLayer, atlas, 'hero-cut', 0, 0, 280, 250);
    this.hint = label(this.root, '', 0, 0, { size: 13, color: C.paperHi, outline: true, wrap: 284 });
    this.intro = label(this.root, '', 0, 0, { size: 29, kai: true, color: C.gold, outline: true });
    this.subtitle = label(this.root, '', 0, 0, { size: 13, outline: true, wrap: 284 });
    const node = run.currentNode && COPY.nodes[run.currentNode.id];
    this.intro.text = node?.banner ?? node?.title ?? '';
    this.subtitle.text = node?.bannerSub ?? '';
    this.original = run.battle ?? undefined;
    if (run.currentNode?.id === 'n10_heartDemon') {
      for (const art of run.heartDemonSilhouettes) {
        const icon = image(this.shades, atlas, `ic-${art}`, 0, 0, 54, 54);
        icon.tint = C.nightLine;
      }
    }
  }

  private stamp(value: string, size: number) {
    this.seal?.node.destroy({ children: true });
    const node = sealStamp(value, size);
    this.effectsLayer.addChild(node);
    this.seal = { node, age: 0 };
  }

  private impact(p: Point, large = false, color: string = C.paperHi) {
    if (this.bursts.length >= 32) this.bursts.shift();
    this.bursts.push({ ...p, age: 0, color, large, seed: this.clock * 67 + this.bursts.length });
    if (large) {
      this.trauma = Math.min(1, this.trauma + .52);
      this.freeze = Math.max(this.freeze, .064);
    }
  }

  events(events: readonly RunEvent[]) {
    if (!this.stage) return;
    const L = this.stage.layout;
    const beat = this.run.battle ?? this.original;
    for (const event of events) {
      switch (event.type) {
        case 'hit': {
          const vis = this.foes.get(event.uid);
          const loud = event.armorBroken || event.damage >= 150;
          if (vis) {
            vis.flash = .14;
            if (loud) vis.tumble = .34;
          }
          this.impact(project(L, event.lane, event.z), loud, event.armorBroken ? C.gold : C.paperHi);
          if (loud) this.play('hit', true);
          break;
        }
        case 'kill': {
          const vis = this.foes.get(event.uid);
          if (vis) vis.tumble = .37;
          // Hit-stop must follow the simulation, not render time: "first kill of a streak" is judged in sim frames
          // (0.9 s = 90 frames, the same window as the combo stat). this.combo below is display only.
          const frame = this.run.state.frame;
          const fresh = frame - this.lastKillFrame > 90;
          this.lastKillFrame = frame;
          this.impact(project(L, event.lane, event.z), fresh, C.ink);
          if (this.combo === 0 || this.combo % 5 === 0) this.play('hit');
          this.combo++;
          this.comboClock = .9;
          if (this.combo === 10 || this.combo === 50) this.stamp(this.combo === 10 ? COPY.stamps.combo10 : COPY.stamps.combo50, 75);
          break;
        }
        case 'onOverflowHop':
          this.bead(event.from, event.to, event.hop, event.receivedMilli, event.voidedMilli,
            beat?.wheel.slots[event.from].mod === 'twin' && !event.relay);
          break;
        case 'onCast': {
          this.recoil = .13;
          const loud = event.castKind === 'player_manual' || event.castKind === 'free_cast';
          if (loud || (this.clock < 5 && !this.stampCooldown)) {
            this.stamp(event.art === 'thunder' ? '雷' : COPY.arts[event.art].verb, loud ? 110 : 43);
            this.stampCooldown = 1.4;
          }
          if (loud) {
            this.freeze = Math.max(this.freeze, .08);
            this.flash = .22;
            this.trauma = Math.min(1, this.trauma + .8);
            this.play('seal', true);
            const target = beat?.enemies.find(e => e.uid === beat.lockId) ?? beat?.enemies[(beat?.enemies.length ?? 0) - 1];
            const p = target ? project(L, target.lane, target.z) : { x: L.cx, y: L.lineY - 60 };
            this.impact(p, true, TIER[event.tier]);
          }
          break;
        }
        case 'onProjectileFire':
          if ('effect' in event && event.effect in COPY.ults) {
            this.cutAge = 0;
            this.flash = .28;
            const key = event.effect as keyof typeof COPY.ults;
            this.stamp(COPY.ults[key].name, 92);
            this.impact({ x: L.cx, y: L.lineY - 36 }, true, C.gold);
            this.play('ultimate', true);
          }
          break;
        case 'break':
          this.stamp(COPY.stamps.breakThrough, 100);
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
    if (this.beads.length >= 96) this.beads.shift();
    this.beads.push({ from, to, age: -hop * (fast ? .075 : .13), received, voided, fast });
  }

  draw(stage: Stage, dt: number, lift: number, drag: number | null, active: boolean, order?: readonly SlotIndex[]) {
    this.stage = stage;
    this.clock += dt;
    this.cutAge += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.7);
    this.stampCooldown = Math.max(0, this.stampCooldown - dt);
    this.flash = Math.max(0, this.flash - dt * 2.9);
    this.recoil = Math.max(0, this.recoil - dt);
    if (dt) this.comboClock = Math.max(0, this.comboClock - dt);
    if (!this.comboClock) this.combo = 0;
    const L = stage.layout;
    const beat = this.run.battle;
    this.background.position.set(L.cx, stage.height / 2);
    this.background.scale.set(Math.max((stage.width + 24) / this.background.texture.width,
      (stage.height + 24) / this.background.texture.height));
    const shake = this.trauma ** 2 * 8;
    this.world.position.set(Math.sin(this.clock * 211) * shake, Math.cos(this.clock * 173) * shake);
    this.hero.position.set(L.heroX + Math.sin(this.clock * 2) * 1.8, L.heroY - lift + Math.sin(this.clock * 3) * 3 + this.recoil * 37);
    this.hero.alpha = 1;
    const geometry = this.wheel.draw(stage, this.run, this.clock, dt, lift, drag, order);
    const g = this.ink.clear();
    const fx = this.magic.clear();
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
      this.cloudTargets.push({ x: x - Math.min(width, 64) / 2, y: y - 23, w: Math.min(width, 64), h: 46, index: cloud.index });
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
        vis = { sprite, flash: 0, tumble: 0 };
        this.foes.set(enemy.uid, vis);
      }
      const { sprite } = vis;
      if (this.mobs.getChildIndex(sprite) !== index) this.mobs.setChildIndex(sprite, index);
      const p = project(L, enemy.lane, enemy.z);
      const flying = enemy.kind === 'bat' || enemy.kind === 'crow';
      const animate = Math.sin(this.clock * (flying ? 8 : 5) + enemy.uid * 1.3);
      sprite.position.set(p.x + animate * (flying ? 7 : 2) + vis.flash * animate * 33, p.y + animate * (flying ? 5 : 2));
      const scale = SIZE[enemy.kind] * p.s / sprite.texture.orig.width;
      sprite.scale.set(scale * (1 + vis.flash * .8), scale * (1 - vis.flash));
      sprite.rotation = animate * (flying ? .13 : .04) + vis.tumble * .7;
      const frozen = enemy.controlledUntil > (beat?.elapsedMs ?? 0);
      if (vis.flash > 0 && flashing < 1) {
        this.white.flash(Math.min(1, vis.flash * 10));
        sprite.filters = [this.white.filter];
        flashing++;
      } else {
        sprite.filters = frozen && !flashing ? [this.ice.filter] : null;
        if (frozen && !flashing) flashing++;
      }
      vis.flash = Math.max(0, vis.flash - dt);
      vis.tumble = Math.max(0, vis.tumble - dt);
      const width = sprite.texture.orig.width * scale;
      const height = sprite.texture.orig.height * scale;
      const bar = Math.max(17, Math.min(width * .69, 88));
      g.roundRect(p.x - bar / 2, p.y - height - 8, bar, 4, 2).fill(C.ink)
        .roundRect(p.x - bar / 2, p.y - height - 8, Math.max(0, bar * enemy.hp / enemy.maxHp), 4, 2)
        .fill(enemy.armor ? C.goldBtn : C.cinnabarDeep);
      const open = enemy.breakUntil > (beat?.elapsedMs ?? 0);
      if (beat?.lockId === enemy.uid || open) corners(g, p.x, p.y - height / 2, width + 5, height + 5, C.cinnabar, open ? 13 : 8);
      const w = Math.max(44, width);
      const h = Math.max(44, height);
      this.enemies.push({ uid: enemy.uid, x: sprite.x - w / 2 + this.world.x, y: sprite.y - h + this.world.y, w, h });
    }

    for (const [uid, vis] of this.foes) {
      if (live.has(uid)) continue;
      vis.sprite.filters = null;
      if (vis.tumble > 0 && active) {
        vis.tumble -= dt;
        vis.sprite.x += 40 * dt;
        vis.sprite.y -= 85 * dt;
        vis.sprite.rotation += dt * 13;
        vis.sprite.alpha = Math.max(0, vis.tumble / .37);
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
    for (const shot of beat?.projectiles ?? []) this.projectile(fx, stage, shot, beat!.elapsedMs);
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += dt;
      const t = burst.age / (burst.large ? .47 : .25);
      if (t >= 1) { this.bursts.splice(i, 1); continue; }
      const r = burst.large ? 71 : 27;
      for (let dot = 0; dot < (burst.large ? 9 : 4); dot++) {
        const a = burst.seed + dot * 2.39;
        const d = r * (dot % 3 + 1) / 3 * Math.sqrt(t);
        const x = burst.x + Math.cos(a) * d;
        const y = burst.y + Math.sin(a) * d * .73 - 10 + t * t * 20;
        fx.ellipse(x, y, (burst.large ? 6 : 3) * (1 - t), 2 + 3 * (1 - t))
          .fill({ color: dot % 3 ? burst.color : C.ink, alpha: 1 - t });
      }
      if (burst.large) fx.ellipse(burst.x, burst.y, 13 + r * t, 8 + 31 * t)
        .stroke({ color: burst.color, width: 3 * (1 - t), alpha: 1 - t });
    }
    if (this.flash) fx.rect(0, 0, stage.width, stage.height).fill({ color: C.paperHi, alpha: this.flash * .65 });
    const beadLayer = this.beadLayer.clear();
    const endpoints = (leg: Leg) => typeof leg === 'number' ? geometry.slots[leg] : geometry.center;
    for (let i = this.beads.length - 1; i >= 0; i--) {
      const bead = this.beads[i];
      bead.age += dt;
      if (bead.age < 0) continue;
      const t = bead.age / (bead.fast ? .13 : .22);
      if (t >= 1) { this.beads.splice(i, 1); continue; }
      const from = endpoints(bead.from), to = endpoints(bead.to);
      const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * 12;
      beadLayer.circle(x, y, Math.min(6, 2 + Math.sqrt((bead.received + bead.voided) / 500)))
        .fill({ color: bead.received ? C.gold : C.mist, alpha: bead.received ? 1 : 1 - t });
    }
    this.cut.visible = this.cutAge < .67;
    this.cut.position.set(L.cx + Math.max(0, .15 - this.cutAge) * 670, L.horizonY + 143);
    this.cut.alpha = Math.min(1, Math.max(0, (.67 - this.cutAge) * 6));
    if (this.seal) {
      this.seal.age += dt;
      const t = Math.min(1, this.seal.age / M.stampIn);
      this.seal.node.position.set(L.cx + this.world.x, stage.safe.y + stage.safe.h * .36 + this.world.y);
      this.seal.node.scale.set(1 + (M.stampScale - 1) * (1 - t) ** 2);
      this.seal.node.alpha = Math.max(0, Math.min(1, (1.03 - this.seal.age) * 4));
      if (!this.seal.node.alpha) {
        this.seal.node.destroy({ children: true });
        this.seal = undefined;
      }
    }
    this.intro.position.set(L.cx, stage.safe.y + 80);
    this.subtitle.position.set(L.cx, stage.safe.y + 123);
    this.intro.alpha = this.subtitle.alpha = active ? Math.min(1, Math.max(0, (2.3 - this.clock) * 2.5)) : 0;
    const hints = COPY.hints;
    const wheel = beat?.wheel;
    this.help = !active || !wheel || this.clock < 2.3 ? '' : beat?.breakWindow ? (wheel.puzzleLockActive ? hints.breakTap : hints.breakWindow) :
      wheel.canUseUltimate ? hints.dantian : wheel.pipePending && !wheel.puzzleLockActive ? hints.sanxiuPour :
      wheel.slots.some(slot => wheel.canRelease(slot.index)) ? hints.manual :
      this.run.currentNode?.step === 1 ? (this.clock < 10 ? hints.rotate : this.clock < 17 ? hints.sanxiuDraw : '') :
      this.run.currentNode?.id === 'n2b_bannerHunt' && this.clock < 11 ? hints.lock : '';
    this.hint.text = this.help;
    this.hint.position.set(L.cx, L.wheelY - L.toothR - 48);
    return geometry;
  }

  private projectile(g: ReturnType<typeof batch>, stage: Stage, shot: Projectile, time: number) {
    const p = project(stage.layout, shot.lane, shot.z);
    const t = Math.min(1, Math.max(0, (time - shot.bornMs) / (shot.arriveMs - shot.bornMs)));
    const color = shot.castKind === 'player_manual' ? C.cinnabar : shot.thunder ? C.paperHi :
      shot.src === 'guiyuan' ? C.gold : shot.src === 'fire' ? C.warn : C.paperHi;
    if (shot.thunder) {
      g.moveTo(p.x - 10, stage.layout.horizonY - 9).lineTo(p.x + 8, p.y - 39).lineTo(p.x - 3, p.y - 14)
        .lineTo(p.x, p.y).stroke({ color, width: 2.6, alpha: .7 });
      return;
    }
    const w = shot.castKind === 'player_manual' ? 12 : 4 + t * 2;
    g.poly([p.x, p.y - 21 - w, p.x + w, p.y - 4, p.x + 2, p.y + w, p.x - w, p.y - 2], true)
      .fill({ color, alpha: .92 });
    g.moveTo(p.x, p.y - 17 - w).lineTo(p.x + 1, p.y - 3).stroke({ color: C.paperHi, width: 1.3 });
  }

  destroy() {
    this.root.destroy({ children: true });
    this.white.filter.destroy();
    this.ice.filter.destroy();
  }
}
