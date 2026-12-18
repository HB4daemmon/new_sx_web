import type { Graphics } from 'pixi.js';
import { C } from '../game/components/theme.js';
import type { Point } from '../game/components/index.js';
import type { Lights } from './lights.js';
import { thunderCloudLift } from './clay-impact.js';

export type ImpactKind = 'ring' | 'slash' | 'fire' | 'lightning' | 'bell';
type Impact = Point & { age: number; life: number; size: number; kind: ImpactKind; color: string; seed: number;
  /** Incidental contact: a small lacquer hoop only, never a sculpted clay piece. */
  minor: boolean };
type ImpactSprite = (impact: Readonly<Impact>, progress: number) => boolean | { y: number };
type Material = 'spark' | 'ink' | 'shard' | 'dust' | 'ember';
type Particle = Point & { age: number; life: number; vx: number; vy: number; size: number; color: string; kind: Material; spin: number };

/** Below this size a sword / thunder contact is incidental; at or above MAJOR_SIZE an impact is an ultimate centrepiece. */
const MINOR_SIZE = 40, MAJOR_SIZE = 100;
/** No hoop grows past this radius: even an ultimate stays within about 45% of the 393 px stage. */
const REACH = 88;

// Circular pools recycle the oldest particles in dense waves with no per-frame object churn.
export class ImpactField {
  private readonly impacts: Impact[] = Array.from({ length: 16 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, size: 0, kind: 'ring', color: C.paperHi, seed: 0, minor: false }));
  private readonly particles: Particle[] = Array.from({ length: 96 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, vx: 0, vy: 0, size: 0, color: C.ink, kind: 'spark', spin: 0 }));
  private nextImpact = 0;
  private nextParticle = 0;
  private sequence = 0;
  private seed = 0x1577ba5e;

  // A separate stream for presentation. Speed, angle and lifetime must not share a phase.
  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }

  get activeImpacts() { return this.impacts.filter(point => point.age < point.life).length; }
  get activeParticles() {
    let active = 0;
    for (const p of this.particles) if (p.age < p.life) active++;
    return active;
  }

  newestAge(kind: ImpactKind) {
    let age = Infinity;
    for (const point of this.impacts) {
      if (point.kind === kind && point.age < point.life) age = Math.min(age, point.age);
    }
    return Number.isFinite(age) ? age : null;
  }

  burst(p: Point, size: number, kind: ImpactKind, color: string, big: boolean, simple: boolean) {
    // Per-hit sword and thunder contacts stay a small hoop; the cast itself owns the sculpted piece.
    let minor = (kind === 'slash' || kind === 'lightning') && size < MINOR_SIZE;
    // One sculpted piece per spot: a repeat of the same kind within 40 px and 0.12 s only adds a hoop.
    if (!minor) for (const other of this.impacts) {
      if (other.kind === kind && !other.minor && other.age < Math.min(.12, other.life) &&
        Math.abs(other.x - p.x) < 40 && Math.abs(other.y - p.y) < 40) { minor = true; break; }
    }
    // A flurry on one target shows one hoop at a time, not a stack of them.
    if (minor) for (const other of this.impacts) {
      if (other.minor && other.age < Math.min(.1, other.life) && Math.abs(other.x - p.x) < 26 && Math.abs(other.y - p.y) < 26) return;
    }
    // Never recycle a landing blade or an ultimate centrepiece that is still playing.
    let impact = this.impacts[this.nextImpact];
    for (let i = 0; i < this.impacts.length; i++) {
      impact = this.impacts[this.nextImpact];
      this.nextImpact = (this.nextImpact + 1) % this.impacts.length;
      if (impact.age >= impact.life || impact.minor || impact.size < MAJOR_SIZE) break;
    }
    const seed = this.sequence++ * 1.618;
    Object.assign(impact, { x: p.x, y: p.y, size, kind, color, seed, age: 0, minor,
      life: minor ? .18 : kind === 'lightning' ? .38 : kind === 'bell' ? .45 :
        kind === 'fire' ? .32 : kind === 'slash' ? .2 : big ? .3 : .21 });
    if (simple || minor) return;
    if (kind === 'fire') this.scatter(p, 'ember', 7, '#e18e3e', 165, 4);
    else if (kind === 'lightning') this.scatter(p, 'spark', 5, C.gold, 250, 3);
    else if (kind === 'ring') this.scatter(p, 'shard', 4, '#69b69e', 160, 3);
  }

  scatter(p: Point, kind: Material, count: number, color: string, speed: number, size: number, direction?: number) {
    for (let i = 0; i < count; i++) {
      const part = this.particles[this.nextParticle];
      this.nextParticle = (this.nextParticle + 1) % this.particles.length;
      const a = direction === undefined ? this.random() * Math.PI * 2 : direction + (this.random() - .5) * 2.3;
      const v = speed * (.4 + this.random() * .7);
      const up = kind === 'ink' || kind === 'shard' || kind === 'dust';
      const u = this.random();
      part.x = p.x;
      part.y = p.y;
      part.age = 0;
      part.kind = kind;
      part.color = color;
      part.life = kind === 'spark' ? .12 + u * .16 : kind === 'ink' ? .35 + .35 * u : .4 + .5 * u;
      part.vx = Math.cos(a) * v;
      part.vy = kind === 'ember' ? -v : Math.sin(a) * v - (up ? speed * .5 : 0);
      part.size = size * (.6 + .8 * this.random());
      part.spin = this.random() * Math.PI * 2;
    }
  }

  draw(g: Graphics, glow: Graphics, dt: number, horizon: number, simple: boolean, lights?: Lights,
       clay?: ImpactSprite) {
    // Ultimate centrepieces claim their sculpted sprite first, so a busy frame never drops them.
    for (let pass = 0; pass < 2; pass++) for (const impact of this.impacts) {
      if (impact.age >= impact.life || (impact.size >= MAJOR_SIZE) !== (pass === 0)) continue;
      impact.age += dt;
      const t = Math.min(1, impact.age / impact.life);
      if (t === 1) continue;
      const { x, y, kind, size, seed, color } = impact;
      const alpha = 1 - t;
      const expand = 1 - alpha ** 2;
      const light = Math.min(1, t * 6) * alpha;
      if (impact.minor) {
        shockwave(g, x, y, 4 + size * .6 * expand, kind === 'slash' ? .35 : .42, color, alpha * .8, 2);
        continue;
      }
      if (kind !== 'ring' || size > 45) {
        lights?.add(x, y, size * 1.48, size * .9, color, light * .85);
        lights?.add(x, y, size * 1.36, 8 + size * .06, C.paperHi, light);
      }
      const claySprite = clay?.(impact, t) ?? false;
      const sculpted = !!claySprite;
      if (sculpted && (kind === 'slash' || kind === 'ring')) {
        shockwave(g, x, y, Math.min(REACH, 7 + size * expand), kind === 'slash' ? .35 : .58, color, alpha * .7);
      } else if (kind === 'slash') {
        const r = (29 + size * .24) * (.7 + .3 * expand);
        const side = Math.sin(seed) > 0 ? 1 : -1;
        const edge = side * r;
        const cy = y + (expand - .6) * r * .54;
        // The cutting edge sweeps across the contact, then the inside catches up.
        const arc = (target: Graphics, width: number, tint: string, opacity: number) =>
          target.moveTo(x - edge, cy + r * .55)
            .quadraticCurveTo(x - edge * .21, cy - r * .85, x + edge, cy - r * .42)
            .quadraticCurveTo(x - edge * .21, cy - r * .85 + width * r, x - edge, cy + r * .55)
            .fill({ color: tint, alpha: opacity });
        if (!simple) arc(glow, 1.1 * alpha, color, .35 * alpha);
        arc(g, .82 * alpha, '#177d6f', alpha);
        arc(g, .66 * alpha, '#3ad9b2', alpha);
        lights?.add(x, cy - r * .23, r * 1.42, 29, '#3ad9b2', light, -side * .52);
        arc(g, .32 * alpha, C.paperHi, alpha);
        flashMark(g, x + edge * (2 * expand - 1), cy - r * .41, 13 * alpha, C.paperHi);
      } else if (kind === 'lightning' && sculpted) {
        // The bolt drops straight out of the actual (possibly HUD-clamped) thunder cloud underside.
        const power = t > .35 && t < .5 ? .25 : 1 - .6 * t;
        const cloudY = typeof claySprite === 'object' ? claySprite.y : y - thunderCloudLift(size);
        const top = cloudY + 10;
        const origin = x + Math.sin(seed) * 6;
        if (top < y - 6) {
          lightning(g, glow, origin, top, x, y, seed, (1 + size * .032) * power, power, simple);
          lights?.add(x, (top + y) / 2, 46, (y - top) * .7, '#8a7aef', power * .8);
        }
        lights?.add(x, y, size * .9, size * .4, '#ffe59a', light);
        shockwave(g, x, y, 8 + size * .72 * expand, .3, '#b9b0f2', alpha, 7);
        if (!simple) shockwave(g, x, y, 5 + size * .46 * expand, .3, C.paperHi, alpha * .8, 4);
      } else if (kind === 'lightning') {
        const power = t > .35 && t < .5 ? .1 : 1 - .6 * t;
        const top = Math.max(78, Math.min(horizon - 62, y - 106));
        const origin = x + Math.sin(seed + 1) * 48;
        if (t < .2) shockwave(g, x, y, 34 * (1 - t * 4), .35, color, .95);
        lightning(g, glow, origin, top, x, y, seed + (t > .5 ? 12 : 0), (1 + size * .032) * power, power, simple);
        lights?.add((origin + x) / 2, (top + y) / 2, 52, y - top, '#8a7aef', power, Math.atan2(origin - x, y - top));
        if (!simple && size > 45 && t > .18 && t < .8) {
          for (const side of [-1, 1]) lightning(g, glow, (origin + x) / 2, (top + y) / 2,
            x + side * 58, y - 6, seed + side * 9, .6, power * .7, true);
          shockwave(g, x, y, 65 * expand, .27, color, alpha);
        }
      } else if (kind === 'fire' && sculpted) {
        // The sculpted puff carries the flame; underneath, a crimson-gold hoop and soft heat.
        lights?.add(x, y - size * .3, size * .9, size * .8, '#ff7a2a', light * 1.2);
        lights?.add(x, y - 6, size * .8, 30, '#ffcf50', light);
        shockwave(g, x, y, 6 + size * .7 * expand, .3, '#e84d2c', alpha, 7);
        if (!simple) shockwave(g, x, y, 4 + size * .45 * expand, .3, C.gold, alpha * .8, 4);
      } else if (kind === 'fire') {
        const rise = Math.min(1, .45 + t * 4);
        const h = size * (.11 + 1.58 * rise) * Math.min(1, alpha * 2);
        const r = size * (.26 + expand * .42);
        lights?.add(x, y - h * .42, 2 * r, h * 1.12, '#ff581d', light * 1.7);

        const strands = simple ? 3 : 5;
        for (let i = 0; i < strands; i++) {
          const u = i / (strands - 1) - .5;
          const height = h * (1 - Math.abs(u)) * (.82 + .23 * Math.cos(i * 5 + t * 16));
          const bend = r * (.47 * Math.sin(i * 8 + t * 9 + seed) + u * .77);
          flame(g, x + u * r * 1.45, y, height, r * (simple ? .38 : .22), bend, alpha);
        }
        lights?.add(x, y - 12, r * 1.4, 43, '#ffb638', light * 1.6);
        flashMark(g, x, y - 5, r * .49, C.paperHi, alpha);
      } else if (kind === 'bell') {
        const r = size * (.37 + .37 * Math.min(1, t * 5));
        const base = y - 18 * Math.max(0, 1 - t * 6);
        if (!sculpted) bell(g, x, base, r, color, alpha, simple);
        lights?.add(x, base - r * .24, r * 1.7, r * 1.35, '#3ad9b2', light);
        if (sculpted) {
          lights?.add(x, base - size * .4, size * 1.2, size * .9, '#ffe59a', light * .8);
          shockwave(g, x, y, 12 + size * .8 * expand, .3, '#3ad9b2', alpha, 7);
        } else {
          shockwave(g, x, y, 12 + size * .8 * expand, .32, color, alpha, 7);
        }
      } else {
        shockwave(g, x, y, Math.min(REACH, 5 + size * expand), .42, color, alpha);
        if (t < .34) flashMark(g, x, y - 4, Math.max(7, size * .27) * (1 - t), color, alpha);
      }
    }
    for (const p of this.particles) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (simple || p.age < 0 || p.age >= p.life) continue;
      // Evaluate drag and gravity from age so the path survives uneven render cadence.
      const spark = p.kind === 'spark', t = p.age, k = t / p.life;
      const drag = spark ? 5 : 1.5, dy = drag * .3;
      const gravity = spark ? 0 : p.kind === 'ember' ? -60 : 700;
      const travel = (1 - Math.exp(-dy * t)) / dy;
      const x = p.x + p.vx * (1 - Math.exp(-drag * t)) / drag;
      const y = p.y + p.vy * travel + (gravity / dy) * (t - travel);
      const alpha = Math.min(1, (1 - k) / .3);
      const size = p.size;
      if ((p.kind === 'shard' || p.kind === 'ink')) {
        const r = size * (1 - .5 * k);
        g.circle(x, y, r).fill({ color: p.kind === 'ink' ? '#835843' : '#997c68', alpha })
          .circle(x - r * .13, y - r * .21, .82 * r).fill({ color: p.color, alpha })
          .ellipse(x - .3 * r, y - .45 * r, r * .43, r * .26).fill({ color: '#fff4c9', alpha: .65 * alpha });
      } else if (spark) {
        // Warm rounded streak; every fifth spark flares into a four-point twinkle.
        const sx = x - p.vx * Math.exp(-drag * t) * .04;
        const sy = y - p.vy * Math.exp(-dy * t) * .04;
        g.moveTo(sx, sy).lineTo(x, y).stroke({ color: p.color, width: size + 1.4, alpha: .55 * alpha, cap: 'round' })
          .moveTo(sx, sy).lineTo(x, y).stroke({ color: '#fff5d6', width: size * .56, alpha, cap: 'round' });
        if (Math.floor(p.spin * 7) % 5 === 0) flashMark(g, x, y, size * 1.7 * (1 - k * .6), C.paperHi, alpha);
        continue;
      } else if (p.kind === 'ember') {
        // Glossy rising clay bead with a gentle sway.
        const r = Math.max(1, size * .72 * (1 - .4 * k));
        const ex = x + Math.sin(t * 9 + p.spin) * 4;
        g.circle(ex, y, r).fill({ color: '#9c4324', alpha })
          .circle(ex - r * .12, y - r * .16, r * .8).fill({ color: p.color, alpha })
          .circle(ex - r * .34, y - r * .4, r * .28).fill({ color: '#fff5cc', alpha: .9 * alpha });
      } else {
        // Soft layered clay puff: warm sand base, colour body, cream top highlight.
        const r = size * (1 - .5 * k);
        g.circle(x, y + r * .2, r).fill({ color: '#b9814f', alpha: alpha * .32 })
          .circle(x, y, r * .92).fill({ color: p.color, alpha: alpha * .62 })
          .circle(x - r * .18, y - r * .28, r * .55).fill({ color: '#fff2cc', alpha: alpha * .55 });
      }
    }
  }
}

const CREAM = '#fff1cd';
const WHITISH = new Set<string>([C.paperHi, C.paper, '#ffffff', '#ffffe2', '#fffdea', '#fff4d9', '#fff6b9', '#e8fbff']);

/** A small glazed clay bead where a glint is wanted: cream by default, tinted when the caller passes a real colour.
 *  `r` is the reach of the old four-point twinkle; the bead itself is under half of that. */
export function flashMark(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
  if (r <= .5 || alpha <= 0) return;
  const b = Math.max(1, r * .42);
  g.circle(x, y + b * .2, b).fill({ color: '#9c5b28', alpha: .5 * alpha })
    .circle(x, y, b * .92).fill({ color: WHITISH.has(color) ? CREAM : color, alpha })
    .circle(x - b * .27, y - b * .32, b * .33).fill({ color: C.paperHi, alpha: .9 * alpha });
}

/** A lacquer hoop: bronze underside, gold rim, coloured core and a cream specular line (vfx-clay PoC). */
export function shockwave(g: Graphics, x: number, y: number, r: number, flatten: number, color: string, alpha: number, weight = 4) {
  if (alpha <= 0 || r <= 0) return;
  const w = Math.max(.6, weight * alpha + .6), ry = r * flatten;
  g.ellipse(x, y + 2, r, ry).stroke({ color: '#9c5b28', width: w + 2, alpha: .55 * alpha })
    .ellipse(x, y, r, ry).stroke({ color: C.gold, width: w + 2, alpha })
    .ellipse(x, y, r, ry).stroke({ color, width: Math.max(.5, w - 1), alpha })
    .ellipse(x, y - w * .23, r, ry).stroke({ color: C.paperHi, width: Math.max(.6, w * .24), alpha: .85 * alpha });
}

function bell(g: Graphics, x: number, y: number, r: number, color: string, alpha: number, simple: boolean) {
  const line = { color, width: 1.8, alpha };
  for (const side of [-1, 1]) {
    const w = r * side;
    g.moveTo(x, y - 1.4 * r).quadraticCurveTo(x + w * .39, y - r * 1.34, x + w * .59, y - r)
      .quadraticCurveTo(x + w * .63, y - r * .27, x + w, y).lineTo(x, y)
      .fill({ color: '#0c4142', alpha: .44 * alpha });
    for (let j = 0; j < (simple ? 1 : 4); j++) {
      const k = 1 - j * j * .084;
      g.moveTo(x, y - 1.4 * r).quadraticCurveTo(x + w * k * .39, y - r * 1.34, x + w * k * .59, y - r)
        .quadraticCurveTo(x + w * k * .63, y - r * .27, x + w * k, y)
        .stroke({ color: j ? color : C.gold, width: j ? .84 : 2, alpha: alpha * (j ? .7 : 1) });
    }
  }
  g.ellipse(x, y, r, r * .16).stroke(line)
    .ellipse(x, y - r * .23, r * .81, r * .13).stroke(line)
    .ellipse(x, y - r, r * .59, r * .082).stroke(line)
    .ellipse(x, y - r * 1.46, r * .106, r * .14).stroke(line);
  if (simple) return;
  for (let i = -4; i <= 4; i++) {
    const cx = x + i * r * .15, cy = y - r * (.41 + i * i * .006);
    g.poly([cx, cy - 9, cx + 3, cy, cx, cy + 6, cx - 3, cy], true).fill({ color: C.gold, alpha });
  }
}

function flame(g: Graphics, x: number, y: number, h: number, w: number, bend: number, alpha: number) {
  const tip = x + bend;
  for (let i = 0; i < 3; i++) {
    const z = h * (1 - i * .24), r = w * (1 - i * .33);
    g.moveTo(x - r, y).bezierCurveTo(x - r * 1.6, y - z * .5, tip + w, y - z * .58, tip, y - z)
      .bezierCurveTo(tip + w + r, y - z * .65, x + r * .6, y - z * .54, x + r, y)
      .fill({ color: i === 0 ? '#ce3217' : i === 1 ? '#ff8925' : '#fff5bb', alpha: Math.min(1, alpha * 1.5) });
  }
}
/** A chunky three-bend porcelain bolt: bronze shadow, gold bevel, violet body and a milk-white core. */
export function lightning(g: Graphics, glow: Graphics, fromX: number, fromY: number, x: number, y: number,
  seed: number, width: number, alpha: number, simple: boolean) {
  const dx = x - fromX, length = y - fromY;
  const side = Math.sin(seed * 3.7) < 0 ? -1 : 1;
  const a = side * Math.max(8, Math.min(34, Math.abs(length) * .22));
  const p1x = fromX + dx * .5 - a, p1y = fromY + length * .49;
  const p2x = fromX + dx * .42 + a * .45, p2y = fromY + length * .41;
  const m = Math.max(.35, width * .5);
  const bolt = (target: Graphics, offset: number, stroke: number, color: string, opacity: number) =>
    target.moveTo(fromX + offset, fromY).lineTo(p1x + offset, p1y).lineTo(p2x + offset, p2y).lineTo(x + offset, y)
      .stroke({ color, width: stroke * m, alpha: opacity, join: 'round', cap: 'round' });
  if (!simple) bolt(glow, 0, 20, '#8a7aef', alpha * .22);
  bolt(g, 0, 12, '#9c5b28', alpha);
  bolt(g, 0, 11, C.gold, alpha);
  bolt(g, 0, 8.4, '#574ab5', alpha);
  bolt(g, -.4, 7, '#8a7aef', alpha);
  bolt(g, -.9, 2.6, '#e5deff', alpha);
  bolt(g, -1.2, 1.2, C.paperHi, alpha);
  flashMark(g, x, y, Math.max(6, width * 3.2), C.paperHi, alpha);
}
