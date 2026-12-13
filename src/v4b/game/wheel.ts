import { Container, Sprite, Texture } from 'pixi.js';
import type { Run } from '../core/run.js';
import { SLOT_INDICES, tierOf, tierStep, WHEEL_PHYSICS, type SlotIndex, type WheelSlot } from '../core/slots.js';
import { flashMark, ParticleBudget } from '../render/effects.js';
import { Lights } from '../render/lights.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C, clay, TIER } from '../ui/theme.js';
import { COPY, manualArt } from './copy.js';
import { ceramic, contact, ink, image, label, PressFace, sealStamp, tierRing, tierTrack, type Art, type Point } from './components/index.js';
import { pointOnWheel, type Stage } from './layout.js';

export const batch = ink;
const JADE = '#099b91';
const JADE_LIGHT = '#ffdd62';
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
  private readonly shine = ink();
  private readonly charge = ink();
  private readonly items;
  private readonly base?: Sprite;
  private readonly hub?: Sprite;
  private readonly shadow = clay ? ink() : undefined;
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

  constructor(private readonly atlas: Art, private readonly budget = new ParticleBudget()) {
    this.lights = new Lights(atlas, 14);
    this.root.addChild(this.gear, this.stream, this.lights.root, this.frame, this.shine);
    if (this.shadow) {
      this.root.addChildAt(this.shadow, 0);
      this.base = image(this.root, atlas, 'ui-clay-wheel', 0, 0, 224, 224);
      this.root.setChildIndex(this.base, 1);
      this.frame.circle(0, 0, 43).stroke({ color: '#ffea85', width: 3, alpha: .72 });
      this.shine.circle(0, 0, 44).stroke({ color: C.paperHi, width: 3.5 });
    } else {
      this.frame.regularPoly(0, 0, 47, 8, Math.PI / 8).fill(C.goldBtn).stroke({ color: C.ink, width: 3 })
        .regularPoly(0, 0, 43, 8, Math.PI / 8).stroke({ color: C.gold, width: 1.5 });
      this.shine.regularPoly(0, 0, 47, 8, Math.PI / 8).stroke({ color: C.paperHi, width: 3.5 });
    }
    this.items = SLOT_INDICES.map(() => {
      const mount = this.root.addChild(new Container());
      const root = new PressFace(mount, { x: -33, y: -33, w: 66, h: 66 });
      const aura = root.addChild(ink());
      const socket = clay ? image(root, atlas, 'ui-socket', 0, 0, 77, 77) : undefined;
      const plate = root.addChild(ink());
      const ring = root.addChild(ink());
      const fire = root.addChild(ink().circle(0, 0, 41).stroke({ color: C.cinnabar, width: 3 }));
      const icon = root.addChild(new Sprite(Texture.EMPTY));
      icon.anchor.set(.5);
      icon.y = -6;
      const badge = clay ? image(root, atlas, 'ui-tier', 30, -26, 26, 28) : undefined;
      const enamel = clay ? root.addChild(ink().regularPoly(0, 0, 10.6, 6, Math.PI / 6).fill(C.cinnabarDeep)) : undefined;
      const caption = clay ? ceramic(root, { x: -20, y: 11, w: 40, h: 19 }, 'teal') : undefined;
      const name = label(root, '', 0, 12, { size: 13, kai: true, outline: !clay && 2 });
      const sparks = root.addChild(ink());
      const level = label(root, '', 30, -26, { size: 16, kai: true, outline: 2 });
      level.anchor.y = .5;
      const seal = root.addChild(sealStamp(COPY.ui.seal, 22));
      seal.rotation = -.29;
      seal.position.set(-31, -27);
      return { mount, root, socket, caption, badge, enamel, aura, plate, ring, fire, icon, name, level, sparks, seal, rise: 1, absorb: 1, broken: 1, iconScale: 1, plateKey: '', shown: 0, from: 0, to: 0, elapsed: 0, art: undefined as WheelSlot['art'] | undefined };
    });
    if (clay) this.hub = image(this.root, atlas, 'ui-center', 0, 0, 66, 66);
    this.root.addChild(this.charge);
    this.dantian = image(this.root, atlas, 'ic-dantian', 0, 0, 44, 44);
    this.invoke = label(this.root, '', 0, 0, { size: 17, kai: true, outline: 3 });
  }

  behindHero(world: Container) {
    if (clay) world.addChildAt(this.stream, 1);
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
      if (!clay && !this.initialized) this.drawGear(L);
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
    this.gear.position.set(L.cx, y);
    this.gear.rotation = angle;
    if (this.base && this.hub && this.shadow) {
      this.base.position.set(L.cx, y);
      this.hub.position.set(L.cx, y);
      this.base.rotation = angle;
      contact(this.shadow.clear(), L.cx, y + 12, 114, 105, 1.65);
    }
    this.pulseAge += dt;
    this.frameFlash = Math.max(0, this.frameFlash - dt * 4);
    this.frame.position.set(frame.x, frame.y);
    this.shine.position.copyFrom(this.frame.position);
    this.shine.visible = this.frameFlash > 0;
    this.shine.alpha = this.frameFlash;
    this.shine.scale.set(1 + this.frameFlash * .064);
    this.stream.clear();
    this.lights.clear();
    if (wheel && options.flow !== false) this.drawFlow(stage, frame, seconds, run.state.realm === 'jindan', !!options.simple);

    const geometry = slots.map(slot => {
      const item = this.items[slot.index];
      const p = options.moving?.get(slot.index) ?? pointOnWheel(stage, angle, slot.index, lift);
      const atTop = Math.max(0, 1 - Math.hypot(p.x - frame.x, p.y - frame.y) / 40);
      const magnify = 1 + (TOP_SCALE - 1) * atTop;
      const r = L.slotR;
      const ready = wheel?.canRelease(slot.index) ?? false;
      const sealed = wheel ? wheel.kindOf(slot.index) === 'manual' : manualArt(slot.art) || slot.mod === 'lock';
      item.mount.position.set(p.x, p.y);
      item.rise += dt;
      item.absorb += dt;
      item.broken += dt;
      const tier = tierOf(slot);
      const full = tier === 3;
      const hit = Math.sin(Math.min(1, item.absorb / .22) * Math.PI * 2) * Math.max(0, 1 - item.absorb / .22);
      const pop = Math.sin(Math.PI * Math.min(1, item.rise / .29)) * .074;
      item.mount.scale.set(magnify * (1 + pop + hit * .052), magnify * (1 + pop - hit * .068));
      if (item.art !== slot.art) {
        item.art = slot.art;
        item.shown = item.from = item.to = slot.chargeMilli;
        if (slot.art) {
          item.icon.texture = this.atlas.get(`ic-${slot.art}`)!;
          item.iconScale = (clay ? 42 : 46) / Math.max(item.icon.texture.orig.width, item.icon.texture.orig.height);
        }
        item.name.text = slot.art ? COPY.arts[slot.art].short : COPY.ui.emptySlot;
        item.name.position.y = slot.art ? 12 : -10;
        item.name.style.fill = slot.art ? C.paperHi : C.mistText;
        if (clay) item.name.y = slot.art ? 11 : -9;
        else item.name.style.stroke = { color: C.ink, width: slot.art ? 3 : 2, join: 'round' };
      }
      if (item.socket && item.badge && item.caption && item.enamel) {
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
        item.enamel.visible = full && !!slot.art;
        item.enamel.position.copyFrom(item.badge.position);
      }
      const selected = options.selected === slot.index;
      const plateKey = `${slot.art}:${slot.mod}:${tier}:${selected}`;
      if (item.plateKey !== plateKey) {
        item.plateKey = plateKey;
        this.drawPlate(item.plate.clear(), r, slot, selected);
        item.level.visible = !!slot.art;
        item.level.text = String(tier);
      }
      const aura = item.aura.clear(), sparks = item.sparks.clear();
      if (clay) contact(aura, 0, 5, 40, 38, 1.8);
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
        const tip = tierRing(ring, clay ? r - 1 : r - 2.5, item.shown / tierStep(slot));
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
      if (slot.art && !options.simple && (full || item.rise < .33)) {
        this.lights.add(p.x, p.y, 82, 82, TIER[tier], item.rise < .33 ? 1 : .6 + .18 * breathe);
      }
      if (slot.art && full) {
        if (clay) aura.circle(0, 0, 40).stroke({ color: C.gold, width: 3.5, alpha: .78 });
        else aura.regularPoly(0, 0, 43, 8, .38).fill('#ff7823').stroke({ color: '#ffee71', width: 2.5 });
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
      item.seal.scale.set(ready ? 1.24 + Math.sin(seconds * 13) * .13 : Math.min(1, item.broken * 3));
      return { ...p, index: slot.index, radius: r * magnify, art: slot.art, charge: slot.chargeMilli, ready };
    });

    const total = wheel?.dantianTotalMilli ?? run.state.carryOver.dantianChargeMilli + run.state.carryOver.pipeMilli;
    const ratio = wheel?.ultId === 'zixiao' ? wheel.leiguMomentum / 15 : total / WHEEL_PHYSICS.DANTIAN_CAP;
    this.drawDantian(L.cx, y, L.danR, ratio, wheel?.canUseUltimate ? COPY.ults[wheel.ultId].verb : '',
      seconds, dt, !!options.simple);

    return { angle, center: { x: L.cx, y }, frame, slots: geometry };
  }

  private drawPlate(g: ReturnType<typeof ink>, r: number, slot: WheelSlot, selected: boolean) {
    if (clay) {
      if (slot.art) {
        contact(g, 0, 7, 19, 10, .7);
        tierTrack(g, r - 1);
        if (slot.mod) g.circle(-18, -17, 4).fill(C.goldBtn).stroke({ color: C.paperHi, width: 1 });
      }
      if (selected) g.circle(0, 0, r + 4).stroke({ color: C.gold, width: 3 });
      return;
    }
    if (slot.art) {
      g.circle(0, 3, r + 1).fill(C.ink)
        .circle(0, 0, r).fill('#126a71').stroke({ color: C.ink, width: 3 })
        .circle(0, 0, r - 7).stroke({ color: '#7fffeb', width: 1 })
        .circle(0, 0, r - 9).fill('#e39a34')
        .circle(0, -1, r - 10).fill('#ffe39b')
        .ellipse(0, -9, r - 13, 15).fill('#fffce2');
      if (slot.mod) g.regularPoly(0, 0, r - 6, 8, Math.PI / 8).stroke({ color: '#35ae98', width: 1 });
      const tier = tierOf(slot);
      tierTrack(g, r - 2.5);
      g.roundRect(-19, 13, 38, 17, 8).fill(C.night).stroke({ color: C.ink, width: 1.5 })
        .regularPoly(30, -26, 13, 6).fill(C.ink).stroke({ color: C.ink, width: 3 })
        .regularPoly(30, -26, 11, 6).fill(tier === 3 ? C.cinnabarDeep : '#125467').stroke({ color: tier ? TIER[tier] : '#69d5ca', width: 1.8 });
    } else {
      g.circle(0, 2, r + 1).fill(C.ink)
        .circle(0, 0, r).fill('#63d5b4').stroke({ color: C.ink, width: 2.5 })
        .circle(0, 0, r - 4).fill('#155966')
        .circle(0, 3, r - 7).fill('#278484')
        .circle(0, 1, r - 9).stroke({ color: '#7effe2', width: 1.6, alpha: .56 });
      for (let i = 0; i < 14; i++) {
        const start = TAU * i / 14;
        g.moveTo(Math.cos(start) * r, Math.sin(start) * r).arc(0, 0, r, start, start + .25)
          .stroke({ color: C.paper, width: 2.3, alpha: .92 });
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
    this.gear.circle(0, 4, 110).fill(C.ink)
      .circle(0, 0, 109).fill('#127578').stroke({ color: C.ink, width: 3 })
      .circle(0, 0, 105).stroke({ color: JADE_LIGHT, width: 4 })
      .circle(0, 0, 100).stroke({ color: '#50e3be', width: 5 })
      .circle(0, 0, 97).stroke({ color: JADE_LIGHT, width: 1, alpha: .7 })
      .circle(0, 0, L.ringR).stroke({ color: JADE_LIGHT, width: 1.5, alpha: .57 })
      .poly(points, true).fill(JADE).stroke({ color: C.ink, width: 4, join: 'miter' })
      .circle(0, 0, L.gearR - 7).stroke({ color: JADE_LIGHT, width: 1.5 });
    for (let i = 0; i < 5; i++) {
      const a = i * SLOT_STEP - Math.PI / 2;
      const x = Math.cos(a), y = Math.sin(a);
      this.gear.moveTo(x * 34, y * 34).lineTo(x * L.ringR, y * L.ringR).stroke({ color: JADE, width: 8 });
      const b = a + SLOT_STEP / 2;
      this.gear.regularPoly(90 * Math.cos(b), 90 * Math.sin(b), 6, 4, b).fill(JADE_LIGHT)
        .regularPoly(90 * Math.cos(b), 90 * Math.sin(b), 3, 4, b).fill('#5ac6a8');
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
    if (ready) {
      const t = seconds * 1.1 % 1;
      if (!clay) g.regularPoly(x, y, r + 8, 6, seconds * .65).fill('#cb5c19').stroke({ color: C.gold, width: 1.5 })
        .regularPoly(x, y, r + 8, 6, -seconds * .65).stroke({ color: C.goldBtn, width: 1.5 });
      g.circle(x, y, r + 4 + 13 * t).stroke({ color: C.gold, alpha: 1 - t, width: 3 - t * 2 });
    }
    if (!clay) g.circle(x, y + 2, r + 2).fill(C.ink)
      .circle(x, y, r).fill(ready ? '#ffcb58' : C.ink).stroke({ color: C.ink, width: 2 })
      .circle(x, y, r - 6).fill(ready ? '#ab3422' : '#166175');
    if (clay) g.circle(x, y, r - 1).stroke({ color: '#102c36', width: 7 });
    for (let i = 0; i < 12; i++) {
      const a = TAU * (i / 12 - .25) + .042;
      const radius = clay ? r - 1 : r - 3;
      const draw = (f: number, color: string) => g.moveTo(x + radius * Math.cos(a), y + radius * Math.sin(a))
        .arc(x, y, radius, a, a + .44 * f).stroke({ color, width: clay ? 5 : 4 });
      draw(1, clay ? '#346064' : '#459299');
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
    this.dantian.scale.set((clay ? 50 : 44) / this.dantian.texture.orig.width * (1 + pulse + .13 * absorb - .38 * squeeze));
    this.dantian.alpha = ratio || ready ? 1 : .91;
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
      const y = frame.y - (clay ? 122 : 145) + lane * (clay ? 15 : 28);
      const endX = frame.x + side * (26 + lane * 6), endY = frame.y - 28 + lane * 7;
      const cx = x - side * 85, cy = y + Math.sin(seconds * 3 + lane) * 10;
      const dx = endX + side * 70, dy = endY - 8;
      const ribbon = (width: number, color: string, alpha: number) => g.moveTo(x, y)
        .bezierCurveTo(cx, cy, dx, dy, endX, endY).stroke({ color, width, alpha });
      if (clay) {
        ribbon(lane ? 10 : 17, '#81ffe1', .3);
        ribbon(lane ? 6 : 10, '#00b1ad', .7);
        ribbon(lane ? 4 : 7, '#0ff4dc', .84);
        ribbon(2.4, '#eefffb', .94);
        g.moveTo(x, y - 6).bezierCurveTo(cx, cy - 11, dx, dy + 11, endX, endY)
          .stroke({ color: '#ebffff', width: 1.6, alpha: .88 });
      } else {
        ribbon(lane ? 7 : 11, C.ink, .86);
        ribbon(lane ? 4 : 7, '#05c8ac', .84);
      }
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
