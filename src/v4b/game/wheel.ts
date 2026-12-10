import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Run } from '../core/run.js';
import { SLOT_INDICES, tierOf, tierStep, WHEEL_PHYSICS, type SlotIndex } from '../core/slots.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C, TIER } from '../ui/theme.js';
import { COPY, manualArt } from './copy.js';
import { corners, form, image, label, tierRing, type Art } from './components/index.js';
import { pointOnWheel, type Stage } from './layout.js';

export function batch() {
  const g = new Graphics();
  g.context.batchMode = 'batch';
  return g;
}

export class WheelView {
  readonly root = new Container();
  readonly gear = batch();
  readonly charge = batch();
  readonly icons: Sprite[];
  readonly dantian: Sprite;
  readonly title;
  private radius = 0;
  private angle = 0;
  private velocity = 0;
  private initialized = false;
  private wasDragging = false;
  private dragAnchor = 0;

  constructor(private readonly atlas: Art) {
    this.root.addChild(this.gear, this.charge);
    this.icons = SLOT_INDICES.map(() => {
      const sprite = new Sprite(Texture.EMPTY);
      sprite.anchor.set(.5);
      this.root.addChild(sprite);
      return sprite;
    });
    this.dantian = image(this.root, atlas, 'ic-dantian', 0, 0, 32, 32);
    this.title = label(this.root, '', 0, 0, { size: 12, kai: true, color: C.gold, outline: true });
  }

  draw(stage: Stage, run: Run, seconds: number, dt: number, lift: number, drag: number | null, order?: readonly SlotIndex[]) {
    const wheel = run.battle?.wheel;
    const source = wheel?.slots ?? run.state.slots;
    const slots = order ? order.map((index, display) => ({ ...source[index], index: SLOT_INDICES[display] })) : source;
    const top = wheel?.top ?? run.state.activeSlotIndex;
    const L = stage.layout;
    const base = -top * SLOT_STEP;
    const closest = base + Math.round((this.angle - base) / (Math.PI * 2)) * Math.PI * 2;
    if (drag !== null && !this.wasDragging) this.dragAnchor = closest;
    this.wasDragging = drag !== null;
    if (!this.initialized || drag !== null) {
      this.angle = drag === null ? closest : this.dragAnchor + drag;
      this.velocity = 0;
      this.initialized = true;
    } else {
      this.velocity = (this.velocity + (closest - this.angle) * 220 * dt) * Math.exp(-dt * 18);
      this.angle += this.velocity * dt;
    }
    const angle = this.angle;
    const y = L.wheelY - lift;
    this.gear.position.set(L.cx, y);
    this.gear.rotation = angle;
    if (this.radius !== L.gearR) {
      this.radius = L.gearR;
      const points: number[] = [];
      for (let i = 0; i < 15; i++) for (const [offset, r] of [[-.5, L.gearR], [-.32, L.toothR], [.32, L.toothR], [.5, L.gearR]]) {
        const a = (i + offset) * Math.PI * 2 / 15;
        points.push(r * Math.cos(a), r * Math.sin(a));
      }
      this.gear.clear().poly(points, true).fill(C.nightIn).stroke({ color: C.ink, width: 5, join: 'miter' })
        .circle(0, 0, L.gearR - 3).stroke({ color: C.nightLine, width: 2 })
        .circle(0, 0, L.ringR).stroke({ color: C.nightLine, width: 1 });
      for (let i = 0; i < 15; i++) {
        const a = i * Math.PI * 2 / 15;
        this.gear.circle((L.gearR - 8) * Math.cos(a), (L.gearR - 8) * Math.sin(a), 2).fill(C.mist);
      }
    }

    const g = this.charge.clear();
    const scale = L.slotR / 25;
    const topY = y - L.ringR;
    corners(g, L.cx, topY, 57 * scale, 57 * scale, C.goldBtn, 11 * scale);
    if (run.battle) {
      const double = run.state.realm === 'jindan';
      for (const dir of [-1, 1]) {
        const offset = double ? dir * 6 : 0;
        g.moveTo(L.cx + dir * 76, topY - 52).quadraticCurveTo(L.cx + dir * 48, topY - 22, L.cx + offset, topY - 18)
          .stroke({ color: C.gold, width: double ? 4 : 1.5, alpha: .45 });
        const t = (seconds * 3 + (dir === 1 ? .5 : 0)) % 1;
        g.circle(L.cx + offset + dir * 71 * (1 - t), topY - 18 - 34 * (1 - t) ** 1.5, double ? 3 : 2).fill(C.gold);
      }
    }
    for (const slot of slots) {
      const p = pointOnWheel(stage, angle, slot.index, lift);
      const ready = wheel?.canRelease(slot.index) ?? false;
      const sealed = wheel ? wheel.kindOf(slot.index) === 'manual' : manualArt(slot.art) || slot.mod === 'lock';
      g.circle(p.x, p.y, L.slotR).fill(C.ink).stroke({ color: ready ? C.cinnabar : C.nightLine, width: 2 });
      if (slot.mod) form(g, p.x, p.y, L.slotR - 4, 'engraved', C.night, C.mist);
      if (sealed) {
        const stampY = p.y - L.slotR + 8 + (ready ? Math.sin(seconds * 20) * 2 : 0);
        g.roundRect(p.x - 9, stampY, 18, 9, 2).fill(ready ? C.cinnabar : C.cinnabarDeep);
        if (ready) g.circle(p.x, p.y, L.slotR + 3 + Math.sin(seconds * 9) * 2)
          .stroke({ color: TIER[tierOf(slot)], width: 2, alpha: .65 });
      }
      tierRing(g, p.x, p.y, L.slotR - 1, slot.chargeMilli / tierStep(slot));
      const sprite = this.icons[slot.index];
      sprite.visible = !!slot.art;
      if (slot.art) {
        sprite.texture = this.atlas.get(`ic-${slot.art}`)!;
        sprite.position.set(p.x, p.y + (sealed ? 3 : 0));
        sprite.scale.set(34 * scale / Math.max(sprite.texture.orig.width, sprite.texture.orig.height));
      }
    }
    const total = wheel?.dantianTotalMilli ?? run.state.carryOver.dantianChargeMilli + run.state.carryOver.pipeMilli;
    g.circle(L.cx, y, L.danR).fill(C.night).stroke({ color: wheel?.canUseUltimate ? C.gold : C.nightLine, width: 2 });
    tierRing(g, L.cx, y, L.danR - 1, total * 3 / WHEEL_PHYSICS.DANTIAN_CAP);
    this.dantian.position.set(L.cx, y);
    this.dantian.alpha = total ? 1 : .72;
    this.dantian.scale.set(31 * scale / Math.max(this.dantian.texture.orig.width, this.dantian.texture.orig.height));
    const active = slots[top].art;
    this.title.text = active ? COPY.arts[active].name : '';
    this.title.position.set(L.cx, lift > 0 ? y - L.toothR - 20 : y + L.toothR - 21);
    return { angle, center: { x: L.cx, y }, slots: SLOT_INDICES.map(index => ({
      ...pointOnWheel(stage, angle, index, lift), index, radius: L.slotR,
      art: slots[index].art, charge: slots[index].chargeMilli, ready: wheel?.canRelease(index) ?? false,
    })) };
  }
}

export type WheelGeometry = ReturnType<WheelView['draw']>;
