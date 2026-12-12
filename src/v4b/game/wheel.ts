import { Container, Sprite, Texture } from 'pixi.js';
import type { Run } from '../core/run.js';
import { SLOT_INDICES, tierOf, tierStep, WHEEL_PHYSICS, type SlotIndex, type WheelSlot } from '../core/slots.js';
import { ParticleBudget, Sigils } from '../render/sigils.js';
import { Lights } from '../render/lights.js';
import { flashMark } from '../render/effects.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C, TIER } from '../ui/theme.js';
import { COPY, manualArt, slotEffect } from './copy.js';
import { ink, image, label, sealStamp, tierRing, type Art, type Point } from './components/index.js';
import { pointOnWheel, type Stage } from './layout.js';

export const batch = ink;
const JADE = '#213537';
const JADE_LIGHT = '#988367';
const TAU = Math.PI * 2;
const TOP_SCALE = 1.12;

type WheelOptions = {
  order?: readonly SlotIndex[];
  preview?: readonly WheelSlot[];
  selected?: SlotIndex | null;
  moving?: ReadonlyMap<SlotIndex, Point>;
  flow?: boolean;
  simple?: boolean;
};

export class WheelView {
  readonly root = new Container();
  private readonly gear = ink();
  private readonly stream = ink();
  private readonly frame = ink();
  private readonly lights: Lights;
  private readonly sigils: Sigils;
  private readonly shine = ink();
  private readonly charge = ink();
  private readonly titlePlate = ink();
  private readonly title;
  private readonly items;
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
  private titleWidth = 0;

  constructor(private readonly atlas: Art, private readonly budget = new ParticleBudget()) {
    this.lights = new Lights(atlas, 14);
    this.sigils = new Sigils(atlas, 9);
    this.root.addChild(this.gear, this.stream, this.lights.root, this.sigils.root, this.frame, this.shine);
    this.frame.regularPoly(0, 0, 47, 8, Math.PI / 8).fill(C.goldBtn).stroke({ color: C.ink, width: 3 })
      .regularPoly(0, 0, 43, 8, Math.PI / 8).stroke({ color: C.gold, width: 1.5 });
    this.shine.regularPoly(0, 0, 47, 8, Math.PI / 8).stroke({ color: C.paperHi, width: 3.5 });
    this.items = SLOT_INDICES.map(() => {
      const root = this.root.addChild(new Container());
      const aura = root.addChild(ink());
      const plate = root.addChild(ink());
      const fire = root.addChild(ink().circle(0, 0, 39).stroke({ color: C.cinnabar, width: 3 }));
      const icon = root.addChild(new Sprite(Texture.EMPTY));
      icon.anchor.set(.5);
      icon.y = -6;
      const name = label(root, '', 0, 12, { size: 13, kai: true, outline: 2 });
      const sparks = root.addChild(ink());
      const level = label(root, '', 30, -26, { size: 16, kai: true, outline: 2 });
      level.anchor.y = .5;
      const seal = root.addChild(sealStamp(COPY.ui.seal, 22));
      seal.rotation = -.29;
      seal.position.set(-31, -27);
      return { root, aura, plate, fire, icon, name, level, sparks, seal, rise: 1, absorb: 1, broken: 1, iconScale: 1, plateKey: '', art: undefined as WheelSlot['art'] | undefined };
    });
    this.root.addChild(this.charge);
    this.dantian = image(this.root, atlas, 'ic-dantian', 0, 0, 44, 44);
    this.invoke = label(this.root, '', 0, 0, { size: 17, kai: true, outline: 3 });
    this.root.addChild(this.titlePlate);
    this.title = label(this.root, '', 0, 0, { size: 13, kai: true, color: C.paperHi });
  }

  attachFlow(layer: ReturnType<typeof ink>) {
    this.root.addChildAt(layer, this.root.getChildIndex(this.titlePlate));
  }

  receive(index: SlotIndex, natural = false) {
    this.items[index].absorb = 0;
    if (natural) this.pulseAge = 0;
  }

  rise(index: SlotIndex) { this.items[index].rise = 0; }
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
      if (!this.initialized) this.drawGear(L);
      this.initialized = true;
    } else {
      this.velocity = (this.velocity + (closest - this.angle) * 220 * dt) * Math.exp(-dt * 18);
      this.angle += this.velocity * dt;
    }

    const angle = this.angle;
    const y = L.wheelY - lift;
    const frame = { x: L.cx, y: y - L.ringR };
    this.gear.position.set(L.cx, y);
    this.gear.rotation = angle;
    this.pulseAge += dt;
    this.frameFlash = Math.max(0, this.frameFlash - dt * 4);
    this.frame.position.set(frame.x, frame.y);
    this.shine.position.copyFrom(this.frame.position);
    this.shine.visible = this.frameFlash > 0;
    this.shine.alpha = this.frameFlash;
    this.shine.scale.set(1 + this.frameFlash * .064);
    this.stream.clear();
    this.lights.clear();
    this.sigils.clear();
    if (wheel && options.flow !== false) this.drawFlow(stage, frame, seconds, run.state.realm === 'jindan', !!options.simple);

    const geometry = slots.map(slot => {
      const item = this.items[slot.index];
      const p = options.moving?.get(slot.index) ?? pointOnWheel(stage, angle, slot.index, lift);
      const atTop = Math.max(0, 1 - Math.hypot(p.x - frame.x, p.y - frame.y) / 40);
      const magnify = 1 + (TOP_SCALE - 1) * atTop;
      const r = L.slotR;
      const ready = wheel?.canRelease(slot.index) ?? false;
      const sealed = wheel ? wheel.kindOf(slot.index) === 'manual' : manualArt(slot.art) || slot.mod === 'lock';
      item.root.position.set(p.x, p.y);
      item.rise += dt;
      item.absorb += dt;
      item.broken += dt;
      const tier = tierOf(slot);
      const full = tier === 3;
      const hit = Math.sin(Math.min(1, item.absorb / .22) * Math.PI * 2) * Math.max(0, 1 - item.absorb / .22);
      const pop = Math.sin(Math.PI * Math.min(1, item.rise / .29)) * .074;
      item.root.scale.set(magnify * (1 + pop + hit * .052), magnify * (1 + pop - hit * .068));
      if (item.art !== slot.art) {
        item.art = slot.art;
        if (slot.art) {
          item.icon.texture = this.atlas.get(`ic-${slot.art}`)!;
          item.iconScale = 44 / Math.max(item.icon.texture.orig.width, item.icon.texture.orig.height);
        }
        item.name.text = slot.art ? COPY.arts[slot.art].short : COPY.ui.emptySlot;
        item.name.position.y = slot.art ? 12 : -8;
        item.name.style.fill = slot.art ? C.paperHi : C.mist;
        item.name.style.stroke = { color: C.ink, width: slot.art ? 2 : 0, join: 'round' };
      }
      const selected = options.selected === slot.index;
      const plateKey = `${slot.art}:${slot.mod}:${slot.chargeMilli}:${selected}`;
      if (item.plateKey !== plateKey) {
        item.plateKey = plateKey;
        this.drawPlate(item.plate.clear(), r, slot, selected);
        item.level.visible = !!slot.art;
        item.level.text = String(tier);
      }
      const aura = item.aura.clear(), sparks = item.sparks.clear();
      const breathe = Math.sin(seconds * 5 + slot.index);
      item.icon.scale.set(item.iconScale * (1 + pop + (full ? .025 * breathe : 0)));
      item.icon.y = -6 + (full ? breathe * 1.3 : 0);
      if (slot.art && !options.simple && (full || item.rise < .33)) {
        this.lights.add(p.x, p.y, 82, 82, TIER[tier], item.rise < .33 ? 1 : .6 + .18 * breathe);
      }
      if (!options.simple && slot.art && item.rise < .47) {
        const t = item.rise / .47;
        this.sigils.show(p.x, p.y, 46 + 23 * t, 1, t * .9, TIER[tier], 1 - t * t);
      }
      if (!options.simple && item.broken < .42) {
        const t = item.broken / .42;
        this.sigils.show(p.x, p.y, 49 + 46 * t, 1, -t * .95, '#ff573d', 1 - t * t);
      }
      if (slot.art && full) {
        aura.regularPoly(0, 0, 43, 8, .38).fill('#501723').stroke({ color: '#d8ac67', width: 1.5 });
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
      if (item.broken < .38 && !options.simple) {
        const t = item.broken / .38;
        const scraps = this.budget.take(13);
        for (let i = 0; i < scraps; i++) {
          const a = i * 2.4, d = 9 + (1 - (1 - t) ** 3) * (25 + i * 3);
          sparks.regularPoly(-29 + Math.cos(a) * d, -25 + Math.sin(a) * d + t * t * 26, 6 - t * 4, 4, a + t * 8)
            .fill({ color: C.cinnabar, alpha: 1 - t }).stroke({ color: C.gold, width: 1, alpha: 1 - t });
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
      item.seal.scale.set(ready ? 1.05 + Math.sin(seconds * 13) * .13 : Math.min(1, item.broken * 3));
      return { ...p, index: slot.index, radius: r * magnify, art: slot.art, charge: slot.chargeMilli, ready };
    });

    const total = wheel?.dantianTotalMilli ?? run.state.carryOver.dantianChargeMilli + run.state.carryOver.pipeMilli;
    const ratio = wheel?.ultId === 'zixiao' ? wheel.leiguMomentum / 15 : total / WHEEL_PHYSICS.DANTIAN_CAP;
    this.drawDantian(L.cx, y, L.danR, ratio, wheel?.canUseUltimate ? COPY.ults[wheel.ultId].verb : '',
      seconds, dt, !!options.simple);

    this.titlePlate.clear();
    this.title.visible = !options.preview;
    if (this.title.visible) {
      const width = stage.safe.w - 16;
      const effect = slotEffect(slots[top]);
      if (effect !== this.title.text || width !== this.titleWidth) {
        this.title.text = effect;
        this.titleWidth = width;
        this.title.scale.x = 1;
        this.title.style.fontSize = 13;
        if (this.title.width > width - 16) this.title.style.fontSize = Math.max(11, 13 * (width - 16) / this.title.width);
        if (this.title.width > width - 16) this.title.scale.x = (width - 16) / this.title.width;
      }
      this.title.position.set(L.cx, frame.y - 75);
      this.titlePlate.roundRect(L.cx - width / 2, frame.y - 79, width, 24, 8)
        .fill({ color: C.ink, alpha: .89 }).stroke({ color: JADE, width: 1 });
    }
    return { angle, center: { x: L.cx, y }, frame, slots: geometry };
  }

  private drawPlate(g: ReturnType<typeof ink>, r: number, slot: WheelSlot, selected: boolean) {
    if (slot.art) {
      g.circle(0, 3, r + 1).fill(C.ink)
        .circle(0, 0, r).fill('#282733').stroke({ color: C.ink, width: 3 })
        .circle(0, 0, r - 7).stroke({ color: '#a38c6a', width: 1 })
        .circle(0, 0, r - 9).fill('#47414a');
      if (slot.mod) g.regularPoly(0, 0, r - 6, 8, Math.PI / 8).stroke({ color: '#aaa084', width: 1 });
      const tier = tierOf(slot);
      tierRing(g, 0, 0, r - 3.5, slot.chargeMilli / tierStep(slot));
      g.poly([-21, 14, 21, 14, 16, 29, -16, 29], true).fill(C.ink)
        .regularPoly(30, -26, 13, 6).fill(C.ink).stroke({ color: C.ink, width: 3 })
        .regularPoly(30, -26, 11, 6).fill(tier === 3 ? C.cinnabarDeep : '#211c28').stroke({ color: tier ? TIER[tier] : '#968877', width: 1.8 });
    } else {
      g.circle(0, 0, r - 1).fill({ color: C.paper, alpha: .17 });
      for (let i = 0; i < 14; i++) {
        const start = TAU * i / 14;
        g.moveTo(Math.cos(start) * r, Math.sin(start) * r).arc(0, 0, r, start, start + .25)
          .stroke({ color: C.paper, width: 1.5, alpha: .72 });
      }
    }
    if (selected) g.circle(0, 0, r + 2).stroke({ color: C.gold, width: 3 });
  }

  private drawGear(L: Stage['layout']) {
    const points: number[] = [];
    for (let i = 0; i < 15; i++) for (const [offset, r] of [[-.5, L.gearR], [-.32, L.toothR], [.32, L.toothR], [.5, L.gearR]]) {
      const a = (i + offset) * TAU / 15;
      points.push(r * Math.cos(a), r * Math.sin(a));
    }
    this.gear.circle(0, 0, 109).fill({ color: C.ink, alpha: .81 })
      .circle(0, 0, 105).stroke({ color: JADE, width: 2.5 })
      .circle(0, 0, L.ringR).stroke({ color: JADE_LIGHT, width: 1.5, alpha: .57 })
      .poly(points, true).fill(JADE).stroke({ color: C.ink, width: 4, join: 'miter' })
      .circle(0, 0, L.gearR - 7).stroke({ color: JADE_LIGHT, width: 1.5 });
    for (let i = 0; i < 5; i++) {
      const a = i * SLOT_STEP - Math.PI / 2;
      const x = Math.cos(a), y = Math.sin(a);
      this.gear.moveTo(x * 34, y * 34).lineTo(x * L.ringR, y * L.ringR).stroke({ color: JADE, width: 8 });
      const b = a + SLOT_STEP / 2;
      this.gear.circle(92 * Math.cos(b), 92 * Math.sin(b), 4).fill(JADE_LIGHT);
    }
  }

  private drawDantian(x: number, y: number, r: number, ratio: number, verb: string, seconds: number, dt: number, simple: boolean) {
    this.danPulse += dt;
    this.releaseAge += dt;
    const g = this.charge.clear();
    const ready = !!verb;
    const beat = (1 + Math.cos(seconds * 7)) / 2;
    const squeeze = Math.sin(Math.PI * Math.min(1, this.releaseAge / .22));
    const absorb = Math.sin(Math.PI * Math.min(1, this.danPulse / .28));
    const pulse = ready ? .08 * beat : .06 * ratio * Math.sin(seconds * (3 + ratio * 4));
    if (!simple) this.lights.add(x, y, 66, 66, '#ff9c38', ready ? .96 : ratio * .58);
    if (!simple && ratio > 0) {
      this.sigils.show(x, y, 41 + ratio * 8, 1, seconds * .75, C.gold, ready ? .98 : ratio * .54);
      if (ready) this.sigils.show(x, y, 68 + beat * 5, 1, -seconds * .56, '#ffb53b', .68 + beat * .25);
    }
    if (!simple && this.releaseAge < .56) {
      const u = this.releaseAge / .56;
      this.sigils.show(x, y, 43 + u * 129, 1, u * 1.5, C.gold, 1 - u);
    }
    if (ready) {
      const t = seconds * 1.1 % 1;
      g.regularPoly(x, y, r + 8, 6, seconds * .65).fill('#4b2520').stroke({ color: C.gold, width: 1.5 })
        .regularPoly(x, y, r + 8, 6, -seconds * .65).stroke({ color: C.goldBtn, width: 1.5 });
      g.circle(x, y, r + 4 + 13 * t).stroke({ color: C.gold, alpha: 1 - t, width: 3 - t * 2 });
    }
    g.circle(x, y + 2, r + 2).fill(C.ink)
      .circle(x, y, r).fill(ready ? '#ffcb58' : C.ink).stroke({ color: C.ink, width: 2 })
      .circle(x, y, r - 6).fill(ready ? '#753423' : '#2a2334');
    for (let i = 0; i < 12; i++) {
      const a = TAU * (i / 12 - .25) + .042;
      const radius = r - 3;
      const draw = (f: number, color: string) => g.moveTo(x + radius * Math.cos(a), y + radius * Math.sin(a))
        .arc(x, y, radius, a, a + .44 * f).stroke({ color, width: 4 });
      draw(1, '#645273');
      if (ratio * 12 > i) draw(Math.min(1, ratio * 12 - i), ready ? C.paperHi : '#ffc746');
    }
    const sparks = !simple && ratio > 0 ? this.budget.take(Math.ceil(4 + ratio * 14)) : 0;
    for (let i = 0; i < sparks; i++) {
      const u = (i * .381 + seconds * (.65 + ratio * .55)) % 1;
      const a = i * 2.4 + u * 1.8;
      const radius = 23 + (ready ? 45 : 25) * (1 - u);
      flashMark(g, x + Math.cos(a) * radius, y + Math.sin(a) * radius, 4 * Math.sin(u * Math.PI), C.gold);
    }
    if (this.releaseAge > .11 && this.releaseAge < .5) {
      const t = (this.releaseAge - .11) / .39;
      g.circle(x, y, 23 + t * 118).stroke({ color: C.gold, width: 6 * (1 - t), alpha: 1 - t });
    }
    this.dantian.position.set(x, y - (ready ? 5 : 0));
    this.dantian.scale.set(44 / this.dantian.texture.orig.width * (1 + pulse + .13 * absorb - .38 * squeeze));
    this.dantian.alpha = ratio || ready ? 1 : .72;
    this.invoke.visible = ready;
    if (ready) {
      this.invoke.text = verb;
      this.invoke.position.set(x, y + 5 - beat * 2);
    }
  }

  private drawFlow(stage: Stage, frame: Point, seconds: number, double: boolean, simple: boolean) {
    const g = this.stream;
    const beat = Math.min(1, this.pulseAge * 1000 / WHEEL_PHYSICS.PULSE_INTERVAL_MS);
    for (const side of [-1, 1]) for (let lane = 0; lane < (double ? 2 : 1); lane++) {
      const x = side < 0 ? -10 : stage.width + 10;
      const y = frame.y - 145 + lane * 28;
      const endX = frame.x + side * (26 + lane * 6), endY = frame.y - 28 + lane * 7;
      const cx = x - side * 85, cy = y + Math.sin(seconds * 3 + lane) * 10;
      const dx = endX + side * 70, dy = endY - 8;
      const ribbon = (width: number, color: string, alpha: number) => g.moveTo(x, y)
        .bezierCurveTo(cx, cy, dx, dy, endX, endY).stroke({ color, width, alpha });
      ribbon(lane ? 6 : 10, C.ink, .68);
      ribbon(lane ? 2 : 4, '#36978b', .84);
      if (!simple) {
        this.lights.add(endX, endY, 46, 38, '#58ebcf', .82 * (1 - beat));
        ribbon(1.5, '#afffe1', .78);
        g.moveTo(x, y - 21).bezierCurveTo(cx, cy - 18, dx, dy + 20, endX, endY)
          .stroke({ color: '#74ebc2', width: 1.4, alpha: .58 });
      }
      const count = this.budget.take(simple ? 2 : 5);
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
