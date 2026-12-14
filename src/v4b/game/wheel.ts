import { Container, Sprite, Texture } from 'pixi.js';
import { BODY } from '../core/content.js';
import type { UltId } from '../core/ids.js';
import type { Run } from '../core/run.js';
import {
  isPassiveSlot, passiveCum, passiveMaxTier, passiveTierOf, PASSIVE_PHYSICS, SLOT_INDICES, tierOf, tierStep, WHEEL_PHYSICS,
  type SlotIndex, type WheelSlot,
} from '../core/slots.js';
import { flashMark, ParticleBudget } from '../render/effects.js';
import { Lights } from '../render/lights.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C, PASSIVE_TONE, TIER, TIER_APEX } from '../ui/theme.js';
import { COPY, manualArt } from './copy.js';
import {
  ceramic, contact, ink, image, label, milestoneStars, passiveBand, passiveRing, passiveTrack, PressFace, sealStamp,
  tierRing, tierTrack, type Art, type Point,
} from './components/index.js';
import { pointOnWheel, type Stage } from './layout.js';

export const batch = ink;
const TAU = Math.PI * 2;
const TOP_SCALE = 1.12;
const DAN_COLOR: Record<UltId, string> = {
  guiyuan: '#63ffcd', qinglian: '#80ffef', wanfa: '#ffbb38', zixiao: '#c399ff', jiuzhuan: '#ff9c38',
};

type WheelOptions = {
  order?: readonly SlotIndex[];
  preview?: readonly WheelSlot[];
  selected?: SlotIndex | null;
  moving?: ReadonlyMap<SlotIndex, Point>;
  flow?: boolean;
  simple?: boolean;
};

const MILESTONES = PASSIVE_PHYSICS.MILESTONES;
/** Display data of one passive slot, computed from a charge (the interpolated one while it animates). */
export function passiveProgress(slot: Pick<WheelSlot, 'mod'>, chargeMilli: number) {
  const tier = passiveTierOf({ chargeMilli, mod: slot.mod });
  const low = passiveCum(tier, slot.mod);
  const high = passiveCum(Math.min(passiveMaxTier(slot.mod), tier + 1), slot.mod);
  return { tier, low, high, progress: high > low ? (chargeMilli - low) / (high - low) : 1 };
}

export class WheelView {
  readonly root = new Container();
  private readonly stream = ink();
  private readonly frame = ink();
  private readonly lights: Lights;
  private readonly shine = ink();
  private readonly charge = ink();
  private readonly items;
  private readonly base: Sprite;
  private readonly hub: Sprite;
  private readonly shadow = ink();
  private readonly dantian: Sprite;
  private readonly invoke;
  private danPulse = 1;
  private releaseAge = 1;
  private pulseAge = 1;
  private angle = 0;
  private velocity = 0;
  private initialized = false;
  private wasDragging = false;
  private dragAnchor = 0;
  private frameFlash = 0;
  private readonly sweepFx = ink();
  private sweepAge = 9;
  private sweepRings = 1;
  private sweepSlot: SlotIndex = 0;

  constructor(private readonly atlas: Art, private readonly budget = new ParticleBudget()) {
    this.lights = new Lights(atlas, 14);
    this.root.addChild(this.stream, this.lights.root, this.frame, this.shine);
    this.root.addChildAt(this.shadow, 0);
    this.base = image(this.root, atlas, 'ui-clay-wheel', 0, 0, 224, 224);
    this.root.setChildIndex(this.base, 1);
    this.frame.circle(0, 0, 43).stroke({ color: '#ffea85', width: 3, alpha: .72 });
    this.shine.circle(0, 0, 44).stroke({ color: C.paperHi, width: 3.5 });
    this.items = SLOT_INDICES.map(() => {
      const mount = this.root.addChild(new Container());
      const root = new PressFace(mount, { x: -33, y: -33, w: 66, h: 66 });
      const aura = root.addChild(ink());
      const socket = image(root, atlas, 'ui-socket', 0, 0, 77, 77);
      const plate = root.addChild(ink());
      const ring = root.addChild(ink());
      const fire = root.addChild(ink().circle(0, 0, 41).stroke({ color: C.cinnabar, width: 3 }));
      const icon = root.addChild(new Sprite(Texture.EMPTY));
      icon.anchor.set(.5);
      icon.y = -6;
      const badge = image(root, atlas, 'ui-tier', 30, -26, 26, 28);
      const enamel = root.addChild(ink());
      const caption = ceramic(root, { x: -20, y: 11, w: 40, h: 19 }, 'teal');
      const name = label(root, '', 0, 12, { size: 13, kai: true });
      const sparks = root.addChild(ink());
      const level = label(root, '', 30, -26, { size: 16, kai: true, outline: 2 });
      level.anchor.y = .5;
      const seal = root.addChild(sealStamp(COPY.ui.seal, 22));
      seal.rotation = -.29;
      seal.position.set(-31, -27);
      // 翡翠色黏土小方印「势」：同尺寸 22px，转正不斜放。
      const shi = root.addChild(sealStamp(COPY.ui.passiveTag, 22, 'jade'));
      shi.position.set(-31, -27);
      const stars = root.addChild(ink());
      const alert = root.addChild(new Container());
      alert.addChild(ink().circle(0, 0, 9).fill(PASSIVE_TONE.warn).stroke({ color: C.paperHi, width: 1.6 })
        .poly([-3, 6, 3, 6, 0, 11], true).fill(PASSIVE_TONE.warn));
      label(alert, '!', 0, 0, { size: 13, kai: true }).anchor.y = .5;
      root.addChild(level);
      return { mount, root, socket, caption, badge, enamel, aura, plate, ring, fire, icon, name, level, sparks, seal, shi, stars, alert,
        starPop: [1, 1, 1], starBreak: [1, 1, 1], rise: 1, absorb: 1, broken: 1, iconScale: 1, plateKey: '', shown: 0, from: 0, to: 0,
        elapsed: 0, art: undefined as WheelSlot['art'] | undefined };
    });
    this.root.addChild(this.sweepFx);
    this.hub = image(this.root, atlas, 'ui-center', 0, 0, 66, 66);
    this.root.addChild(this.charge);
    this.dantian = image(this.root, atlas, 'ic-dantian', 0, 0, 44, 44);
    this.invoke = label(this.root, '', 0, 0, { size: 17, kai: true, outline: 3 });
  }

  behindHero(world: Container) {
    world.addChildAt(this.stream, 1);
  }

  attachFlow(layer: ReturnType<typeof ink>) {
    this.root.addChild(layer);
  }

  slotFace(index: SlotIndex) { return this.items[index].root; }

  receive(index: SlotIndex, natural = false) {
    this.items[index].absorb = 0;
    if (natural) this.pulseAge = 0;
  }

  rise(index: SlotIndex) { this.items[index].rise = 0; }
  /** A passive reached milestone 3 / 5 / 8: the star squashes in; 5 and 8 sweep one or two rings around the wheel. */
  milestone(index: SlotIndex, milestone: number) {
    const which = MILESTONES.indexOf(milestone as typeof MILESTONES[number]);
    if (which < 0) return;
    this.items[index].starPop[which] = 0;
    if (milestone >= 5) {
      this.sweepAge = 0;
      this.sweepSlot = index;
      this.sweepRings = milestone >= 8 ? 2 : 1;
    }
  }
  /** Dropped below a milestone: that star cracks in two and falls, once. */
  loseMilestone(index: SlotIndex, milestone: number) {
    const which = MILESTONES.indexOf(milestone as typeof MILESTONES[number]);
    if (which >= 0) this.items[index].starBreak[which] = 0;
  }
  unseal(index: SlotIndex) { this.items[index].broken = 0; }
  gather() { this.danPulse = 0; }
  release() { this.releaseAge = 0; }
  pulseFrame() { this.frameFlash = 1; }

  draw(stage: Stage, run: Run, seconds: number, dt: number, lift: number, drag: number | null, options: WheelOptions = {}) {
    const wheel = run.battle?.wheel;
    const source = options.preview ?? wheel?.slots ?? run.state.slots;
    const slots = options.order ? options.order.map((index, display) => ({ ...source[index], index: SLOT_INDICES[display] })) : source;
    const top = wheel?.top ?? run.state.activeSlotIndex;
    const L = stage.layout;
    const base = -top * SLOT_STEP;
    const closest = base + Math.round((this.angle - base) / TAU) * TAU;
    if (drag !== null && !this.wasDragging) this.dragAnchor = closest;
    this.wasDragging = drag !== null;
    if (!this.initialized || drag !== null) {
      this.angle = drag === null ? closest : this.dragAnchor + drag;
      this.velocity = 0;
      this.initialized = true;
    } else {
      // Exact damped spring. First overshoot at 157 ms, stable even on a 30 Hz device.
      const gap = this.angle - closest, decay = Math.exp(-22 * dt);
      const sin = Math.sin(20 * dt), cos = Math.cos(20 * dt);
      this.angle = closest + decay * (gap * cos + (this.velocity + 22 * gap) * sin / 20);
      this.velocity = decay * (this.velocity * cos - (22 * this.velocity + 884 * gap) * sin / 20);
    }

    const angle = this.angle;
    const y = L.wheelY - lift;
    const frame = { x: L.cx, y: y - L.ringR };
    this.base.position.set(L.cx, y);
    this.hub.position.set(L.cx, y);
    this.base.rotation = angle;
    contact(this.shadow.clear(), L.cx, y + 12, 114, 105, 1.65);
    this.pulseAge += dt;
    this.frameFlash = Math.max(0, this.frameFlash - dt * 4);
    this.frame.position.set(frame.x, frame.y);
    this.shine.position.copyFrom(this.frame.position);
    this.shine.visible = this.frameFlash > 0;
    this.shine.alpha = this.frameFlash;
    this.shine.scale.set(1 + this.frameFlash * .064);
    this.stream.clear();
    this.lights.clear();
    // 玉壶 5 阶起：灵丝带的光点密度提高 30%。
    if (wheel && options.flow !== false) this.drawFlow(stage, frame, seconds, run.state.realm === 'jindan', !!options.simple,
      (wheel.passiveOf('riverVase')?.tier ?? 0) >= 5);

    const geometry = slots.map(slot => {
      const item = this.items[slot.index];
      const p = options.moving?.get(slot.index) ?? pointOnWheel(stage, angle, slot.index, lift);
      const atTop = Math.max(0, 1 - Math.hypot(p.x - frame.x, p.y - frame.y) / 40);
      const magnify = 1 + (TOP_SCALE - 1) * atTop;
      const r = L.slotR;
      const ready = wheel?.canRelease(slot.index) ?? false;
      const passive = isPassiveSlot(slot);
      const sealed = !passive && (wheel ? wheel.kindOf(slot.index) === 'manual' : manualArt(slot.art) || slot.mod === 'lock');
      item.mount.position.set(p.x, p.y);
      item.rise += dt;
      item.absorb += dt;
      item.broken += dt;
      const maxTier = slot.maxTier ?? 3;
      const tier = Math.min(tierOf(slot), passive ? 3 : maxTier);
      const ptier = passive ? passiveTierOf(slot) : 0;
      const full = !passive && tier === maxTier;
      for (let i = 0; i < 3; i++) {
        item.starPop[i] += dt;
        item.starBreak[i] += dt;
      }
      const hit = Math.sin(Math.min(1, item.absorb / .22) * Math.PI * 2) * Math.max(0, 1 - item.absorb / .22);
      const pop = Math.sin(Math.PI * Math.min(1, item.rise / .29)) * .074;
      item.mount.scale.set(magnify * (1 + pop + hit * .052), magnify * (1 + pop - hit * .068));
      if (item.art !== slot.art) {
        item.art = slot.art;
        item.shown = item.from = item.to = slot.chargeMilli;
        if (slot.art) {
          item.icon.texture = this.atlas.get(`ic-${slot.art}`)!;
          item.iconScale = 42 / Math.max(item.icon.texture.orig.width, item.icon.texture.orig.height);
        }
        item.name.text = slot.art ? COPY.arts[slot.art].short : COPY.ui.emptySlot;
        item.name.style.fill = slot.art ? C.paperHi : C.mistText;
        item.name.y = slot.art ? 11 : -9;
      }
      {
        item.socket.texture = this.atlas.get(!slot.art ? 'ui-center' : atTop > .45 ? 'ui-active' : 'ui-socket')!;
        item.caption.visible = item.badge.visible = !!slot.art;
        // The two inward-facing badges would otherwise run underneath
        // the larger top socket or the lotus. Slide them along the rim.
        const left = Math.max(0, (L.cx - p.x - 45) / 30);
        const right = Math.max(0, (p.x - L.cx - 45) / 30);
        const bottom = Math.max(0, Math.min(1, (p.y - y - 30) / 34));
        item.badge.position.set(30 - 18 * left + 5 * bottom, -26 - 10 * left + 11 * bottom);
        item.level.position.copyFrom(item.badge.position);
        item.seal.position.set(-30 + 18 * right - 5 * bottom, -26 - 10 * right + 11 * bottom);
        item.shi.position.copyFrom(item.seal.position);
        item.enamel.visible = !!slot.art && (full || slot.honed);
        item.enamel.position.copyFrom(item.badge.position);
      }
      const selected = options.selected === slot.index;
      const plateKey = `${slot.art}:${slot.mod}:${tier}:${ptier}:${maxTier}:${slot.honed}:${selected}`;
      if (item.plateKey !== plateKey) {
        item.plateKey = plateKey;
        this.drawPlate(item.plate.clear(), r, slot, selected);
        item.level.visible = !!slot.art;
        // Two-digit tier plates shrink with the digit count so they never reach the stars or the neighbour.
        const capped = !passive && maxTier < 3;
        item.level.text = passive ? String(ptier) : capped ? `${tier}/${maxTier}` : String(tier);
        item.level.style.fontSize = capped ? 11 : passive && ptier >= 10 ? 13 : passive ? 15 : 16;
        item.level.style.fill = full ? '#fff5b6' : C.paperHi;
        const enamel = item.enamel.clear();
        if (full) enamel.circle(0, 0, 11.6).fill(C.cinnabarDeep).stroke({ color: C.gold, width: 1.7 });
        if (slot.honed) enamel.regularPoly(0, -11, 4, 4).fill(C.gold).stroke({ color: '#a34d21', width: 1 });
      }
      const warning = passive && wheel && !options.preview ? wheel.passiveWarning(slot.index) : null;
      const grace = passive && slot.passiveGraceTicks > 0;
      // 守境息：阶牌做“憋气”挤压动画（纵向 0.92 / 横向 1.06，呼吸）。
      const hold = grace ? (1 + Math.sin(seconds * 9)) / 2 : 0;
      item.level.scale.set(1 + .06 * hold, 1 - .08 * hold);
      if (item.badge) {
        const base = Math.min(26 / item.badge.texture.orig.width, 28 / item.badge.texture.orig.height);
        item.badge.scale.set(base * (1 + .06 * hold), base * (1 - .08 * hold));
      }
      item.alert.visible = !!warning;
      if (warning) {
        item.alert.position.set(item.level.x + 12, item.level.y - 15 + Math.sin(seconds * 6) * 1.5);
        item.alert.scale.set(grace ? 1.1 : 1);
      }
      const aura = item.aura.clear(), sparks = item.sparks.clear();
      contact(aura, 0, 5, 40, 38, 1.8);
      const breathe = Math.sin(seconds * 5 + slot.index);
      const ring = item.ring.clear();
      if (slot.art) {
        // Interpolate only the painted arc between pulses. Releases and previews must
        // reflect the authoritative state immediately, including during a wheel swap.
        if (!wheel || options.preview || options.order || (sealed && slot.chargeMilli < item.to)) {
          item.shown = item.from = item.to = slot.chargeMilli;
        } else if (slot.chargeMilli !== item.to) {
          item.from = item.shown;
          item.to = slot.chargeMilli;
          item.elapsed = 0;
        }
        item.elapsed += dt;
        const t = Math.min(1, item.elapsed * 1000 / WHEEL_PHYSICS.PULSE_INTERVAL_MS);
        item.shown = item.from + (item.to - item.from) * t;
        let tip: Point | undefined;
        if (passive) {
          const view = passiveProgress(slot, item.shown);
          let dash: { from: number; to: number } | undefined;
          if (warning) {
            const threshold = passiveCum(warning.milestone, slot.mod);
            dash = { from: threshold > view.low ? (threshold - view.low) / (view.high - view.low) : 0, to: view.progress };
          }
          tip = passiveRing(ring, r - 1, view.progress, view.tier, seconds, dash);
          const blink = warning ? MILESTONES.indexOf(warning.milestone) : -1;
          milestoneStars(item.stars.clear(), r + 3, MILESTONES.map(m => ptier >= m), item.starPop, blink, seconds, item.starBreak);
        } else tip = tierRing(ring, r - 1, item.shown / tierStep(slot), maxTier);
        if (tip) {
          const { x, y } = tip;
          sparks.circle(x, y, 8 + breathe).fill({ color: '#ffd046', alpha: .27 })
            .circle(x, y, 5).fill({ color: '#ffcf48', alpha: .95 })
            .circle(x, y, 3.5).fill('#ffffff');
          flashMark(sparks, x, y, 9 + breathe, '#ffffff');
        }
        if (wheel && slot.index === top && atTop > 0 && !full) {
          const pulse = (.68 + .28 * Math.sin(6 * seconds)) * atTop;
          for (let i = 0; i < 3; i++) {
            const y = 13 - i * 5;
            ring.ellipse(0, y, 23 - i, 12 + i * 2).fill({ color: i ? '#3cffe6' : '#fff7a7', alpha: pulse * .37 });
          }
          for (let i = 0; i < 4; i++) {
            const u = (seconds * 1.25 + i * .31) % 1;
            const x = (i % 2 ? -1 : 1) * (18 + i * 1.5);
            sparks.moveTo(x, 14 - u * 26).lineTo(x, 7 - u * 26)
              .stroke({ color: '#fffedc', width: 2, cap: 'round', alpha: Math.sin(Math.PI * u) * pulse });
          }
        }
      }
      item.icon.scale.set(item.iconScale * (1 + pop + (full ? .025 * breathe : 0)));
      item.icon.y = -6 + (full ? breathe * 1.3 : 0);
      if (slot.art && !options.simple && (full || item.rise < .33 || ptier >= 5)) {
        this.lights.add(p.x, p.y, 82, 82, passive ? passiveBand(ptier) : TIER[tier],
          item.rise < .33 ? 1 : passive ? .35 + .12 * breathe + (ptier >= 8 ? .2 : 0) : .6 + .18 * breathe);
      }
      if (passive && ptier >= 8) aura.circle(0, 0, 40).stroke({ color: TIER_APEX.edge, width: 2.5, alpha: .55 + .2 * breathe });
      // 镇碑 5 阶起：红封槽下方淡淡的碑形底印。
      if (sealed && slot.art && wheel && (wheel.passiveOf('sealStele')?.tier ?? 0) >= 5) {
        aura.roundRect(-13, 14, 26, 24, 7).fill({ color: PASSIVE_TONE.sealEdge, alpha: .16 })
          .roundRect(-16, 12, 32, 5, 2.5).fill({ color: PASSIVE_TONE.seal, alpha: .22 });
      }
      if (slot.art && full) {
        aura.circle(0, 0, 40).stroke({ color: C.gold, width: 3.5, alpha: .78 });
        if (!options.simple) {
          const a = seconds * 2.5 + slot.index;
          flashMark(sparks, 36 * Math.cos(a), 36 * Math.sin(a), 5 + breathe * 2, C.paperHi);
        }
      }
      if (slot.art && item.rise < .36) {
        const t = item.rise / .36;
        const radius = r + 15 * (1 - (1 - t) ** 3);
        aura.circle(0, 0, radius).stroke({ color: t < .18 ? C.paperHi : TIER[tier], width: 5 - t * 4, alpha: 1 - t });
        const points = options.simple ? 0 : this.budget.take(17);
        for (let i = 0; i < points; i++) {
          const a = i * TAU / points + t * .45;
          const d = radius + t * (6 + i % 3 * 8);
          flashMark(sparks, d * Math.cos(a), d * Math.sin(a), (1 - t) * (3 + i % 5), i % 2 ? C.paperHi : C.gold);
        }
      }
      item.fire.visible = ready;
      if (ready) {
        const pulse = Math.sin(seconds * 9);
        item.fire.scale.set(1 + pulse * .04);
        item.fire.alpha = .77 + pulse * .18;
      }
      item.icon.visible = !!slot.art;
      item.seal.visible = !!slot.art && !!sealed;
      item.shi.visible = passive;
      item.stars.visible = passive;
      if (!passive) item.alert.visible = false;
      item.seal.scale.set(ready ? 1.24 + Math.sin(seconds * 13) * .13 : Math.min(1, item.broken * 3));
      return { ...p, index: slot.index, radius: r * magnify, art: slot.art, charge: slot.chargeMilli, ready };
    });

    this.drawSweep(L.cx, y, geometry, dt);
    const total = wheel?.dantianTotalMilli ?? run.state.carryOver.dantianChargeMilli + run.state.carryOver.pipeMilli;
    const ratio = wheel?.ultId === 'zixiao' ? wheel.leiguMomentum / WHEEL_PHYSICS.LEIGU_MOMENTUM_CAP : total / WHEEL_PHYSICS.DANTIAN_CAP;
    const ult = wheel?.ultId ?? (run.state as { ultId?: UltId }).ultId ?? BODY[run.state.bodyId];
    this.drawDantian(L.cx, y, L.danR, ratio, ult, wheel?.canUseUltimate ? COPY.ults[ult].verb : '',
      seconds, dt, !!options.simple, run.battle?.guardRemainingMs ?? null);

    return { angle, center: { x: L.cx, y }, frame, slots: geometry };
  }

  /** ★5 / ★8：一圈（两圈）色光沿齿轮外缘扫一周（0.5 秒），其余槽依次亮一下。 */
  private drawSweep(cx: number, cy: number, slots: readonly (Point & { index: SlotIndex })[], dt: number) {
    const g = this.sweepFx.clear();
    this.sweepAge += dt;
    const from = slots.find(item => item.index === this.sweepSlot);
    if (!from) return;
    const start = Math.atan2(from.y - cy, from.x - cx);
    const radius = Math.hypot(from.x - cx, from.y - cy) + 2;
    for (let ring = 0; ring < this.sweepRings; ring++) {
      const t = (this.sweepAge - ring * .18) / .5;
      if (t < 0 || t > 1.15) continue;
      const head = start + Math.PI * 2 * Math.min(1, t);
      const fade = t > 1 ? 1 - (t - 1) / .15 : 1;
      const color = ring ? TIER_APEX.edge : '#fff3b0';
      g.moveTo(cx + radius * Math.cos(head - .9), cy + radius * Math.sin(head - .9))
        .arc(cx, cy, radius, head - .9, head).stroke({ color, width: 9, alpha: .3 * fade })
        .moveTo(cx + radius * Math.cos(head - .5), cy + radius * Math.sin(head - .5))
        .arc(cx, cy, radius, head - .5, head).stroke({ color: C.paperHi, width: 3.5, alpha: .9 * fade });
      flashMark(g, cx + radius * Math.cos(head), cy + radius * Math.sin(head), 9 * fade, C.paperHi);
      for (const slot of slots) {
        if (slot.index === this.sweepSlot) continue;
        let gap = Math.atan2(slot.y - cy, slot.x - cx) - start;
        gap = ((gap % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const since = Math.min(1, t) * Math.PI * 2 - gap;
        if (since > 0 && since < 1.2) g.circle(slot.x, slot.y, 38).fill({ color, alpha: .3 * (1 - since / 1.2) * fade });
      }
    }
  }

  private drawPlate(g: ReturnType<typeof ink>, r: number, slot: WheelSlot, selected: boolean) {
    if (slot.art) {
      contact(g, 0, 7, 19, 10, .7);
      if (isPassiveSlot(slot)) passiveTrack(g, r - 1);
      else tierTrack(g, r - 1, slot.maxTier ?? 3);
      if (slot.mod) g.circle(-18, -17, 4).fill(C.goldBtn).stroke({ color: C.paperHi, width: 1 });
    }
    if (selected) g.circle(0, 0, r + 4).stroke({ color: C.gold, width: 3 });
  }

  private drawDantian(x: number, y: number, r: number, ratio: number, ult: UltId, verb: string,
    seconds: number, dt: number, simple: boolean, guardMs: number | null) {
    this.danPulse += dt;
    this.releaseAge += dt;
    const g = this.charge.clear();
    const ready = !!verb;
    const urgent = guardMs !== null && guardMs <= 1200;
    const beat = (1 + Math.cos(seconds * (urgent ? 18 : 7))) / 2;
    const squeeze = Math.sin(Math.PI * Math.min(1, this.releaseAge / .22));
    const absorb = Math.sin(Math.PI * Math.min(1, this.danPulse / .28));
    const pulse = ready ? .08 * beat : .06 * ratio * Math.sin(seconds * (3 + ratio * 4));
    const color = DAN_COLOR[ult];
    if (!simple) this.lights.add(x, y, 66, 66, color, ready ? .96 : ratio * .58);
    g.circle(x, y, r + 2).stroke({ color, width: 2, alpha: .6 + beat * .3 });
    if (!simple && ult !== 'jiuzhuan') {
      const count = ult === 'qinglian' ? 8 : ult === 'wanfa' ? 10 : 4;
      for (let i = 0; i < count; i++) {
        const a = TAU * i / count + seconds * .6;
        const dx = Math.cos(a), dy = Math.sin(a);
        const px = x + dx * (r + 1), py = y + dy * (r + 1);
        const length = 6 + beat * 3;
        if (ult === 'qinglian') {
          g.moveTo(px - dy * 5, py + dx * 5)
            .quadraticCurveTo(px + dx * 5 - dy * 5, py + dy * 5 + dx * 5, px + dx * length, py + dy * length)
            .quadraticCurveTo(px + dx * 5 + dy * 5, py + dy * 5 - dx * 5, px + dy * 5, py - dx * 5)
            .fill({ color, alpha: .7 }).stroke({ color: C.paperHi, width: .8, alpha: .85 });
        } else if (ult === 'zixiao') {
          g.moveTo(px, py).lineTo(px + dx * length - dy * 5, py + dy * length + dx * 5)
            .lineTo(px + 2 * dx - dy * 7, py + 2 * dy + dx * 7)
            .lineTo(px + dx * length - dy * 13, py + dy * length + dx * 13)
            .stroke({ color, width: 2.5, alpha: .68 + .3 * Math.sin(24 * seconds + i) });
        } else if (ult === 'wanfa') {
          g.moveTo(px - 3 * dy, py + 3 * dx)
            .quadraticCurveTo(px + 7 * dx, py + 7 * dy, px + length * dx - 6 * dy, py + length * dy + 6 * dx)
            .lineTo(px + 3 * dy, py - 3 * dx).fill({ color, alpha: .9 });
        } else {
          g.moveTo(px - dy * 2, py + dx * 2).lineTo(px + dx * length, py + dy * length)
            .lineTo(px + dy * 2, py - dx * 2).fill(C.gold);
        }
      }
    }
    if (ready) {
      const t = seconds * (urgent ? 2.8 : 1.1) % 1;
      if (urgent) g.circle(x, y, r + 4).stroke({ color: '#ffcd40', alpha: .6 + .4 * beat, width: 3 + 5 * beat });

      g.circle(x, y, r + 4 + 13 * t).stroke({ color: C.gold, alpha: 1 - t, width: 3 - t * 2 });
    }

    g.circle(x, y, r - 1).stroke({ color: '#102c36', width: 7 });
    for (let i = 0; i < 12; i++) {
      const a = TAU * (i / 12 - .25) + .042;
      const radius = r - 1;
      const draw = (f: number, color: string) => g.moveTo(x + radius * Math.cos(a), y + radius * Math.sin(a))
        .arc(x, y, radius, a, a + .44 * f).stroke({ color, width: 5 });
      draw(1, '#346064');
      if (ratio * 12 > i) draw(Math.min(1, ratio * 12 - i), ready ? C.paperHi : color);
    }
    const sparks = !simple && ratio > 0 ? this.budget.take(Math.ceil(4 + ratio * 14)) : 0;
    for (let i = 0; i < sparks; i++) {
      const u = (i * .381 + seconds * (.65 + ratio * .55)) % 1;
      const a = i * 2.4 + u * 1.8;
      const radius = 23 + (ready ? 45 : 25) * (1 - u);
      flashMark(g, x + Math.cos(a) * radius, y + Math.sin(a) * radius, 4 * Math.sin(u * Math.PI), color);
    }
    if (this.releaseAge > .11 && this.releaseAge < .5) {
      const t = (this.releaseAge - .11) / .39;
      g.circle(x, y, 23 + t * 118).stroke({ color, width: 6 * (1 - t), alpha: 1 - t });
    }
    this.dantian.position.set(x, y - (ready ? 5 : 0));
    this.dantian.scale.set(50 / this.dantian.texture.orig.width * (1 + pulse + .13 * absorb - .38 * squeeze));
    this.dantian.alpha = ratio || ready ? 1 : .91;
    this.invoke.visible = ready;
    if (ready) {
      this.invoke.text = urgent ? '护主' : verb;
      this.invoke.position.set(x, y + 5 - beat * 2);
    }
  }

  private drawFlow(stage: Stage, frame: Point, seconds: number, double: boolean, simple: boolean, boost = false) {
    const g = this.stream;
    const beat = Math.min(1, this.pulseAge * 1000 / WHEEL_PHYSICS.PULSE_INTERVAL_MS);
    for (const side of [-1, 1]) for (let lane = 0; lane < (double ? 2 : 1); lane++) {
      const x = side < 0 ? -10 : stage.width + 10;
      const y = frame.y - 122 + lane * 15;
      const endX = frame.x + side * (26 + lane * 6), endY = frame.y - 28 + lane * 7;
      const cx = x - side * 85, cy = y + Math.sin(seconds * 3 + lane) * 10;
      const dx = endX + side * 70, dy = endY - 8;
      const ribbon = (width: number, color: string, alpha: number) => g.moveTo(x, y)
        .bezierCurveTo(cx, cy, dx, dy, endX, endY).stroke({ color, width, alpha });
      ribbon(lane ? 10 : 17, '#81ffe1', .3);
      ribbon(lane ? 6 : 10, '#00b1ad', .7);
      ribbon(lane ? 4 : 7, '#0ff4dc', .84);
      ribbon(2.4, '#eefffb', .94);
      g.moveTo(x, y - 6).bezierCurveTo(cx, cy - 11, dx, dy + 11, endX, endY)
        .stroke({ color: '#ebffff', width: 1.6, alpha: .88 });
      if (!simple) {
        this.lights.add(endX, endY, 46, 38, '#58ebcf', .82 * (1 - beat));
        ribbon(1.5, '#afffe1', .78);
        g.moveTo(x, y - 21).bezierCurveTo(cx, cy - 18, dx, dy + 20, endX, endY)
          .stroke({ color: '#74ebc2', width: 1.4, alpha: .58 });
      }
      const count = this.budget.take(simple ? 2 : boost ? 7 : 5);
      for (let i = 0; i < count; i++) {
        const phase = ((i + beat + lane * .35) / count) % 1;
        const t = phase * (.36 + .64 * phase), q = 1 - t;
        const px = q ** 3 * x + 3 * q * q * t * cx + 3 * q * t * t * dx + t ** 3 * endX;
        const py = q ** 3 * y + 3 * q * q * t * cy + 3 * q * t * t * dy + t ** 3 * endY;
        const vx = (cx - x) * q * q + 2 * q * t * (dx - cx) + t * t * (endX - dx);
        const vy = (cy - y) * q * q + 2 * q * t * (dy - cy) + t * t * (endY - dy);
        const tail = .12 + t * .38;
        if (!simple) {
          const tx = px - vx * tail, ty = py - vy * tail;
          g.moveTo(px, py).quadraticCurveTo((tx + px) / 2, (ty + py) / 2 - 12, tx, ty)
            .quadraticCurveTo((tx + px) / 2, (ty + py) / 2 + 12, px, py)
            .fill({ color: '#91ffe0', alpha: .78 });
          flashMark(g, px, py, 5 + t * 3, C.paperHi);
          this.lights.add(px, py, 25, 19, '#6ff8cf', .5 + t * .45);
          const motes = this.budget.take(3);
          for (let j = 0; j < motes; j++) {
            const a = seconds * 6 + i * 4 + j * 2;
            const d = (1 - t) * 10 + 4;
            g.circle(tx + j * 4, ty + Math.sin(a) * d, 1 + j * .34).fill(j % 2 ? '#a8ffd6' : C.paperHi);
          }
        }
        g.circle(px, py, 1.7 + 2 * t).fill(C.paperHi);
      }
      if (beat < .7) flashMark(g, endX + side * 7, endY, 10 * (1 - beat / .7), C.paperHi);
    }
  }
}
export type WheelGeometry = ReturnType<WheelView['draw']>;
