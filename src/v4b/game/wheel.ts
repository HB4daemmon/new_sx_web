import { Container, Sprite, Texture } from 'pixi.js';
import type { Run } from '../core/run.js';
import { SLOT_INDICES, tierStep, WHEEL_PHYSICS, type SlotIndex, type WheelSlot } from '../core/slots.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C } from '../ui/theme.js';
import { COPY, manualArt, slotEffect } from './copy.js';
import { ink, image, label, sealStamp, tierRing, type Art, type Point } from './components/index.js';
import { pointOnWheel, type Stage } from './layout.js';

export const batch = ink;
const JADE = '#34765e';
const JADE_LIGHT = '#6ecbae';
const TAU = Math.PI * 2;
const TOP_SCALE = 1.12;

type WheelOptions = {
  order?: readonly SlotIndex[];
  preview?: readonly WheelSlot[];
  selected?: SlotIndex | null;
  moving?: ReadonlyMap<SlotIndex, Point>;
  flow?: boolean;
};

export class WheelView {
  readonly root = new Container();
  private readonly gear = ink();
  private readonly stream = ink();
  private readonly frame = ink();
  private readonly shine = ink();
  private readonly charge = ink();
  private readonly titlePlate = ink();
  private readonly title;
  private readonly items;
  private readonly dantian: Sprite;
  private angle = 0;
  private velocity = 0;
  private initialized = false;
  private wasDragging = false;
  private dragAnchor = 0;
  private frameFlash = 0;
  private titleWidth = 0;

  constructor(private readonly atlas: Art) {
    this.root.addChild(this.gear, this.stream, this.frame, this.shine);
    this.frame.regularPoly(0, 0, 47, 8, Math.PI / 8).fill(C.goldBtn).stroke({ color: C.ink, width: 3 })
      .regularPoly(0, 0, 43, 8, Math.PI / 8).stroke({ color: C.gold, width: 1.5 });
    this.shine.regularPoly(0, 0, 47, 8, Math.PI / 8).stroke({ color: C.paperHi, width: 3.5 });
    this.items = SLOT_INDICES.map(() => {
      const root = this.root.addChild(new Container());
      const plate = root.addChild(ink());
      const fire = root.addChild(ink().circle(0, 0, 39).stroke({ color: C.cinnabar, width: 3 }));
      const icon = root.addChild(new Sprite(Texture.EMPTY));
      icon.anchor.set(.5);
      icon.y = -11;
      const name = label(root, '', 0, 17, { size: 13, kai: true, outline: 2 });
      const seal = root.addChild(sealStamp(COPY.ui.seal, 22));
      seal.rotation = -.29;
      seal.position.set(-29, -25);
      return { root, plate, fire, icon, name, seal, plateKey: '', art: undefined as WheelSlot['art'] | undefined };
    });
    this.root.addChild(this.charge);
    this.dantian = image(this.root, atlas, 'ic-dantian', 0, 0, 44, 44);
    this.root.addChild(this.titlePlate);
    this.title = label(this.root, '', 0, 0, { size: 13, kai: true, color: C.paperHi });
  }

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
    this.frameFlash = Math.max(0, this.frameFlash - dt * 4);
    this.frame.position.set(frame.x, frame.y);
    this.shine.position.copyFrom(this.frame.position);
    this.shine.visible = this.frameFlash > 0;
    this.shine.alpha = this.frameFlash;
    this.shine.scale.set(1 + this.frameFlash * .064);
    this.stream.clear();
    if (wheel && options.flow !== false) this.drawFlow(stage, frame, seconds, run.state.realm === 'jindan');

    const geometry = slots.map(slot => {
      const item = this.items[slot.index];
      const p = options.moving?.get(slot.index) ?? pointOnWheel(stage, angle, slot.index, lift);
      const atTop = Math.max(0, 1 - Math.hypot(p.x - frame.x, p.y - frame.y) / 40);
      const magnify = 1 + (TOP_SCALE - 1) * atTop;
      const r = L.slotR;
      const ready = wheel?.canRelease(slot.index) ?? false;
      const sealed = wheel ? wheel.kindOf(slot.index) === 'manual' : manualArt(slot.art) || slot.mod === 'lock';
      item.root.position.set(p.x, p.y);
      item.root.scale.set(magnify);
      if (item.art !== slot.art) {
        item.art = slot.art;
        if (slot.art) {
          item.icon.texture = this.atlas.get(`ic-${slot.art}`)!;
          item.icon.scale.set(46 / Math.max(item.icon.texture.orig.width, item.icon.texture.orig.height));
        }
        item.name.text = slot.art ? COPY.arts[slot.art].short : COPY.ui.emptySlot;
        item.name.position.y = slot.art ? 17 : -8;
        item.name.style.fill = slot.art ? C.paperHi : C.mist;
        item.name.style.stroke = { color: C.ink, width: slot.art ? 2 : 0, join: 'round' };
      }
      const selected = options.selected === slot.index;
      const plateKey = `${slot.art}:${slot.mod}:${slot.chargeMilli}:${selected}`;
      if (item.plateKey !== plateKey) {
        item.plateKey = plateKey;
        this.drawPlate(item.plate.clear(), r, slot, selected);
      }
      item.fire.visible = ready;
      if (ready) {
        const pulse = Math.sin(seconds * 9);
        item.fire.scale.set(1 + pulse * .04);
        item.fire.alpha = .77 + pulse * .18;
      }
      item.icon.visible = !!slot.art;
      item.seal.visible = !!slot.art && !!sealed;
      item.seal.scale.set(ready ? 1.05 + Math.sin(seconds * 13) * .13 : 1);
      return { ...p, index: slot.index, radius: r * magnify, art: slot.art, charge: slot.chargeMilli, ready };
    });

    const total = wheel?.dantianTotalMilli ?? run.state.carryOver.dantianChargeMilli + run.state.carryOver.pipeMilli;
    const dan = this.charge.clear();
    dan.circle(L.cx, y + 3, L.danR + 2).fill(C.ink)
      .circle(L.cx, y, L.danR).fill(C.paper).stroke({ color: C.ink, width: 3 })
      .circle(L.cx, y, L.danR - 5).stroke({ color: JADE, width: 1 });
    if (wheel?.canUseUltimate) dan.circle(L.cx, y, L.danR + 3 + Math.sin(seconds * 8))
      .stroke({ color: C.gold, width: 2.5 });
    tierRing(dan, L.cx, y, L.danR - 3.5, total * 3 / WHEEL_PHYSICS.DANTIAN_CAP);
    this.dantian.position.set(L.cx, y);
    this.dantian.alpha = total ? 1 : .8;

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
        .circle(0, 0, r).fill(C.paper).stroke({ color: C.ink, width: 3 })
        .circle(0, 0, r - 7).stroke({ color: '#cabda3', width: 1 });
      if (slot.mod) g.regularPoly(0, 0, r - 6, 8, Math.PI / 8).stroke({ color: '#aaa084', width: 1 });
      tierRing(g, 0, 0, r - 3.5, slot.chargeMilli / tierStep(slot));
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

  private drawFlow(stage: Stage, frame: Point, seconds: number, double: boolean) {
    const g = this.stream;
    const end = { x: frame.x, y: frame.y - 43 };
    for (const side of [-1, 1]) for (let lane = 0; lane < (double ? 2 : 1); lane++) {
      const x = side < 0 ? -10 : stage.width + 10;
      const y = end.y - 105 + lane * 30;
      const finishX = end.x + side * (7 + lane * 9);
      const point = (t: number) => {
        const q = 1 - t;
        return { x: q ** 3 * x + 3 * q * q * t * (x - side * 80) + 3 * q * t * t * (finishX + side * 46) + t ** 3 * finishX,
          y: q ** 3 * y + 3 * q * q * t * (y - 16) + 3 * q * t * t * (end.y + 5) + t ** 3 * end.y };
      };
      g.moveTo(x, y).bezierCurveTo(x - side * 80, y - 16, finishX + side * 46, end.y + 5, finishX, end.y)
        .stroke({ color: C.ink, width: 13, alpha: .63 });
      g.moveTo(x, y).bezierCurveTo(x - side * 80, y - 16, finishX + side * 46, end.y + 5, finishX, end.y)
        .stroke({ color: '#40be92', width: lane ? 5 : 8, alpha: .84 });
      g.moveTo(x, y - 1).bezierCurveTo(x - side * 80, y - 17, finishX + side * 46, end.y + 4, finishX, end.y - 1)
        .stroke({ color: '#a9f3d7', width: 2, alpha: .7 });
      for (let i = 0; i < 6; i++) {
        const t = (seconds * .53 + (i + lane * .5) / 6) % 1;
        const p = point(t);
        g.circle(p.x, p.y, 1 + t * 1.8).fill({ color: '#fffdf2', alpha: .72 + .25 * t });
      }
    }
    g.ellipse(end.x, end.y, 16, 5).fill(C.ink)
      .ellipse(end.x, end.y, 13, 3.5).fill('#82e6b7');
  }
}
export type WheelGeometry = ReturnType<WheelView['draw']>;
