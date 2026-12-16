import { Filter, GlProgram, defaultFilterVert, type Graphics } from 'pixi.js';
import { FIRE_MIN_Z } from '../core/content.js';
import type { Point } from '../game/components/index.js';
import type { Lights } from './lights.js';
import { thunderCloudLift } from './clay-impact.js';
import { project, type Layout } from '../ui/layout.js';
import { C } from '../ui/theme.js';

const fragment = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uFlash;
uniform float uIce;
uniform float uGrey;

void main() {
    vec4 color = texture(uTexture, vTextureCoord);
    float grey = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 rgb = mix(color.rgb, vec3(grey), uGrey);
    vec3 ice = mix(vec3(0.38, 0.6, 0.78) * color.a, vec3(0.86, 0.98, 1.0) * color.a, grey / max(color.a, 0.001));
    rgb = mix(rgb, ice, uIce);
    rgb = mix(rgb, vec3(1.0, 0.99, 0.96) * color.a, uFlash);
    finalColor = vec4(rgb, color.a);
}`;

export function spriteEffect({ ice = 0, grey = 0 } = {}) {
  const filter = new Filter({
    glProgram: GlProgram.from({ name: 'sprite-effect', vertex: defaultFilterVert, fragment }),
    resources: {
      effect: {
        uFlash: { value: 0, type: 'f32' },
        uIce: { value: ice, type: 'f32' },
        uGrey: { value: grey, type: 'f32' },
      },
    },
  });
  return {
    filter,
    flash(amount: number) { filter.resources.effect.uniforms.uFlash = amount; },
  };
}

/** Persistent pools are counted first. All procedural motes share the remaining frame budget. */
export class ParticleBudget {
  static readonly limit = 160;
  private left = 0;

  reset(reserved: number) { this.left = Math.max(0, ParticleBudget.limit - reserved); }
  take(count: number) {
    const granted = Math.min(this.left, count);
    this.left -= granted;
    return granted;
  }
}

export type ImpactKind = 'ring' | 'slash' | 'fire' | 'lightning' | 'greatsword' | 'bell' | 'frost'
  | 'qinglian' | 'wanfa' | 'stamp' | 'venom';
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
    if (!minor && kind !== 'greatsword') for (const other of this.impacts) {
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
      if (impact.age >= impact.life || impact.minor || (impact.kind !== 'greatsword' && impact.size < MAJOR_SIZE)) break;
    }
    const seed = this.sequence++ * 1.618;
    Object.assign(impact, { x: p.x, y: p.y, size, kind, color, seed, age: 0, minor,
      life: minor ? .18 : kind === 'qinglian' || kind === 'wanfa' ? .58 : kind === 'stamp' || kind === 'venom' ? .4 :
        kind === 'greatsword' ? .36 : kind === 'lightning' ? .38 : kind === 'bell' ? .45 :
        kind === 'fire' ? .32 : kind === 'slash' ? .2 : big ? .3 : .21 });
    if (simple || minor) return;
    if (kind === 'greatsword') {
      const k = Math.max(1, Math.min(3, Math.round((size - 70) / 40)));
      this.scatter(p, 'shard', 3 + 2 * k, '#d18b52', 200 + 40 * k, 3 + k);
      this.scatter(p, 'shard', k, '#69b69e', 190, 3 + k);
      this.scatter(p, 'dust', 4 + 2 * k, '#eac58c', 125, 5);
      this.scatter(p, 'spark', 6, '#fff1ce', 320, 3);
    } else if (kind === 'fire') {
      this.scatter(p, 'ember', 7, '#e18e3e', 165, 4);
    } else if (kind === 'lightning') {
      this.scatter(p, 'spark', 5, '#ffe59a', 250, 3);
    } else if (kind === 'qinglian') {
      this.scatter(p, 'spark', 12, '#3ad9b2', 210, 3);
    } else if (kind === 'wanfa') {
      this.scatter(p, 'ember', 14, '#ffe59a', 240, 4);
    } else if (kind === 'stamp') {
      this.scatter(p, 'spark', 8, '#ffe59a', 250, 4);
    } else if (kind === 'venom') {
      this.scatter(p, 'ink', 7, '#67c954', 140, 4);
    }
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
        const spread = kind === 'greatsword' ? .68 : 1;
        lights?.add(x, y, size * 1.48 * spread, size * .9 * spread, color, light * .85);
        lights?.add(x, y, size * 1.36, 8 + size * .06, C.paperHi, light);
      }
      const claySprite = clay?.(impact, t) ?? false;
      const sculpted = !!claySprite;
      if (sculpted && (kind === 'slash' || kind === 'frost' || kind === 'venom' || kind === 'ring')) {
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
      } else if (kind === 'greatsword' && sculpted) {
        // Sculpted landing: lacquer hoops, warm light and a single cream twinkle. No jagged shards.
        lights?.add(x, y, 105, 42, '#ffcf50', alpha);
        lights?.add(x, y - 6, size * .7, size * .36, '#ffe59a', light * .9);
        shockwave(g, x, y, Math.min(REACH, 10 + size * .66 * expand), .3, '#efc056', alpha, 10);
        if (!simple) shockwave(g, x, y, 8 + size * .5 * Math.max(0, (t - .12) / .88), .32, '#3ad9b2', alpha, 5);
        flashMark(g, x, y - 4, 34 * alpha ** 2, C.paperHi, alpha);
      } else if (kind === 'greatsword') {
        greatsword(g, x, y, Math.max(0, 1 - impact.age / .25), simple);
        lights?.add(x, y, 105, 42, '#ffba48', alpha);
        shockwave(g, x, y, 10 + size * .64 * expand, .39, C.goldBtn, alpha, 10);
        for (let i = 0; i < 9; i++) {
          const a = Math.PI * (.07 + i * .108);
          const dx = Math.cos(a), dy = -Math.sin(a);
          const r = (i % 2 ? .41 : .62) * size * (.5 + expand * .5);
          g.poly([x, y, x + dx * r * .6 - dy * 7, y + dy * r * .6,
            x + dx * r, y + dy * r, x + dx * r * .5 + dy * 8, y + dy * r * .5], true)
            .fill({ color: i % 2 ? C.gold : '#ff9324', alpha: alpha ** 2 });
        }
        if (!simple) shockwave(g, x, y, 6 + size * .43 * expand, .45, C.gold, alpha, 6);
        flashMark(g, x, y, 39 * alpha ** 3, C.paperHi, alpha);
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
      } else if (kind === 'qinglian') {
        const r = Math.min(REACH / 1.32, size * (.2 + .8 * expand));
        const petals = sculpted ? 0 : simple ? 5 : 9;
        for (let i = 0; i < petals; i++) {
          const a = Math.PI * 2 * i / petals + t * .42;
          const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
          g.moveTo(x, y)
            .quadraticCurveTo(x + dx * .65 - dy * .36, y + dy * .65 + dx * .36, x + dx, y + dy)
            .quadraticCurveTo(x + dx * .65 + dy * .36, y + dy * .65 - dx * .36, x, y)
            .fill({ color: '#3ad9b2', alpha: .44 * alpha }).stroke({ color: C.paperHi, width: 1.8, alpha });
        }
        shockwave(g, x, y, r, .42, '#3ad9b2', alpha, 7);
        if (!simple) shockwave(g, x, y, r * 1.32, .38, C.gold, alpha, 4);
      } else if (kind === 'wanfa') {
        const r = Math.min(REACH, size * (.35 + .95 * expand));
        const height = Math.max(size * 1.6, y - horizon) * Math.min(1, t * 6);
        const columns = simple ? 1 : 5;
        for (let i = 0; i < columns; i++) {
          const u = i - (columns - 1) / 2;
          const cx = x + u * r * .42, h = height * (1 - Math.abs(u) * .21);
          const w = size * (.05 + .1 * alpha);
          g.moveTo(cx, y).lineTo(cx, y - h).stroke({ color: '#ffcf6a', width: w * 2, alpha: .22 * alpha, cap: 'round' })
            .moveTo(cx, y).lineTo(cx, y - h).stroke({ color: '#fff5d6', width: w * .5, alpha: .55 * alpha, cap: 'round' });
        }
        shockwave(g, x, y, r, .36, '#efc056', alpha, 9);
        if (!simple) shockwave(g, x, y, r * .7, .34, C.paperHi, alpha * .7, 4);
      } else if (kind === 'stamp') {
        const r = size * (.22 + .38 * expand);
        if (!sculpted) g.moveTo(x, y - r).lineTo(x + r * .8, y - r * .65)
          .quadraticCurveTo(x + r * .86, y + r * .44, x, y + r)
          .quadraticCurveTo(x - r * .86, y + r * .44, x - r * .8, y - r * .65).closePath()
          .fill({ color: '#ff9e23', alpha: .42 * alpha }).stroke({ color: C.gold, width: 4, alpha });
        if (sculpted) {
          // Rings start when the falling seal touches down (see clayImpactPose).
          const u = Math.max(0, (t - .2) / .8), wave = 1 - (1 - u) ** 2;
          if (t >= .2) {
            shockwave(g, x, y, Math.min(REACH, size * (.15 + .85 * wave)), .32, '#e84d2c', alpha, 10);
            if (!simple) shockwave(g, x, y + 3, size * (.1 + .62 * wave), .3, C.gold, alpha, 5);
            flashMark(g, x, y - 2, size * .32 * (1 - u), C.paperHi, alpha);
          }
        } else {
          if (!simple) flashMark(g, x, y, r * .67, '#fff6b9', alpha);
          shockwave(g, x, y + r * .6, size * (expand + .1), .35, C.goldBtn, alpha, 8);
        }
      } else if (kind === 'venom') {
        const r = size * (.25 + .68 * expand);
        const clouds = simple ? 3 : 6;
        for (let i = 0; i < clouds; i++) {
          const a = i * Math.PI * 2 / clouds + seed;
          const cx = x + Math.cos(a) * r * .57, cy = y + Math.sin(a) * r * .33 - r * t * .62;
          g.circle(cx, cy, r * .48).fill({ color: i % 2 ? '#67c954' : '#2f6b3a', alpha: .45 * alpha })
            .circle(cx - r * .14, cy - r * .18, r * .14).fill({ color: '#fff5d6', alpha: .5 * alpha });
        }
        shockwave(g, x, y, r, .4, '#67c954', alpha, 4);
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
        shockwave(g, x, y, Math.min(REACH, 5 + size * expand), kind === 'frost' ? .78 : .42, color, alpha);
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

/** The only spinning ornament left on the field: the four-point star of a broken, dizzy enemy. */
function star(g: Graphics, x: number, y: number, r: number, color: string, alpha: number) {
  g.poly([x - r, y, x - r * .2, y - r * .19, x, y - r, x + r * .15, y - r * .16,
    x + r, y, x + r * .19, y + r * .22, x, y + r * .65, x - r * .19, y + r * .18], true)
    .fill({ color, alpha });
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

const WARM_BLADE = new Set(['#ffe59a', '#ffcea0', '#efb556', '#ffcf6a']);

/** Celadon ribbon trail: dark jade rim, jade body, cream core, tapered by layering shorter, wider strokes. */
export function blade(g: Graphics, glow: Graphics, x: number, y: number, theta: number, length: number, width: number,
  color: string, alpha: number, trail: boolean) {
  if (!trail) return;
  const fx = Math.cos(theta), fy = Math.sin(theta);
  const warm = WARM_BLADE.has(color);
  const rim = warm ? '#9c5b28' : '#177d6f', body = warm ? color : '#3ad9b2';
  const tail = length * 2.15, bend = width * .9;
  const nx = -fy * bend, ny = fx * bend;
  const ribbon = (target: Graphics, reach: number, stroke: number, tint: string, opacity: number) =>
    target.moveTo(x, y).quadraticCurveTo(x - fx * reach * .5 + nx, y - fy * reach * .5 + ny, x - fx * reach, y - fy * reach)
      .stroke({ color: tint, width: stroke, alpha: opacity, cap: 'round', join: 'round' });
  ribbon(glow, tail * .8, width * 2.4, body, alpha * .16);
  ribbon(g, tail, width * .7, rim, alpha * .35);
  ribbon(g, tail * .62, width * 1.25, rim, alpha * .6);
  ribbon(g, tail * .62, width * .82, body, alpha * .72);
  ribbon(g, tail * .3, width * 1.5, body, alpha * .85);
  ribbon(g, tail * .5, width * .38, C.paperHi, alpha * .9);
}

/** The weight is in the long, near-black spine. A thin hot bevel outlasts the flare. */
export function greatsword(g: Graphics, x: number, y: number, alpha: number, simple: boolean) {
  const bx = x - 34, by = y - 188;
  g.moveTo(bx, by).lineTo(x, y - 24).stroke({ color: '#ffba47', width: 42, cap: 'round', alpha: .25 * alpha })
    .poly([x, y, x - 21, y - 28, bx - 16, by, bx + 16, by, x + 10, y - 33], true)
    .fill({ color: '#8592af', alpha }).stroke({ color: '#ffcd68', width: 2.3, alpha })
    .poly([x, y, bx, by, bx + 15, by, x + 9, y - 34], true).fill({ color: '#fff6de', alpha })
    .moveTo(bx - 8, by - 43).lineTo(bx, by).stroke({ color: '#854022', width: 16, cap: 'round', alpha })
    .moveTo(bx - 37, by + 6).lineTo(bx + 37, by - 6).stroke({ color: '#df8b36', width: 18, cap: 'round', alpha })
    .moveTo(bx - 37, by + 2).lineTo(bx + 37, by - 10).stroke({ color: C.gold, width: 6, cap: 'round', alpha })
    .circle(bx, by, 12).fill({ color: C.cinnabar, alpha }).stroke({ color: C.gold, width: 3, alpha })
    .circle(bx - 4, by - 5, 3).fill({ color: C.paperHi, alpha });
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

/** Draw on the ground, behind the mobs. The bright far edge is the actual damage boundary. */
export function fireLane(g: Graphics, layout: Layout, lane: number, age: number, simple: boolean) {
  const far = project(layout, lane, FIRE_MIN_Z), near = project(layout, lane, 1);
  const w = layout.laneGap * .47, f = far.x - project(layout, lane - .47, FIRE_MIN_Z).x;
  const alpha = Math.min(1, (.5 - age) * 5);
  // Soft warm carpet; the sculpted fire puffs (battle-view) carry the flames themselves.
  g.poly([far.x - f, far.y, far.x + f, far.y, near.x + w, near.y, near.x - w, near.y], true)
    .fill({ color: '#c62d19', alpha: alpha * .24 });
  const rows = simple ? 3 : 5;
  for (let i = 0; i < rows; i++) {
    const t = (i + .5) / rows;
    const cx = far.x + (near.x - far.x) * t, cy = far.y + (near.y - far.y) * t, r = f + (w - f) * t;
    g.ellipse(cx, cy, r * .62, r * .16).fill({ color: '#ff8a3a', alpha: alpha * .12 });
  }
  // Warm golden far edge: the actual damage boundary.
  g.moveTo(far.x - f, far.y + 2).lineTo(far.x + f, far.y + 2).stroke({ color: '#9c5b28', width: 5, alpha: alpha * .5, cap: 'round' })
    .moveTo(far.x - f, far.y).lineTo(far.x + f, far.y).stroke({ color: C.gold, width: 3.2, alpha, cap: 'round' })
    .moveTo(far.x - f * .7, far.y - .8).lineTo(far.x + f * .7, far.y - .8).stroke({ color: C.paperHi, width: 1, alpha: alpha * .8, cap: 'round' });
  const bead = (x: number, y: number, r: number) => g.circle(x, y + r * .2, r).fill({ color: '#9c4324', alpha })
    .circle(x, y, r * .82).fill({ color: '#ffb44a', alpha }).circle(x - r * .3, y - r * .32, r * .3).fill({ color: '#fff5cc', alpha });
  for (const u of [-.55, 0, .55]) bead(far.x + f * u, far.y, 2.4);
  // Rune beads drift towards the hero along both side edges.
  const ticks = simple ? 3 : 5;
  for (let i = 0; i < ticks; i++) {
    const t = ((i + .5) / ticks + age * .9) % 1;
    const cy = far.y + (near.y - far.y) * t, cx = far.x + (near.x - far.x) * t, r = f + (w - f) * t;
    for (const side of [-1, 1]) bead(cx + side * r * .92, cy, 1.8 + 2.2 * t);
  }
}

/** Small fired-clay accents share a warm shadow and an upper-left glaze highlight. */
export function clayBead(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
  g.circle(x, y + r * .21, r).fill({ color: '#693a27', alpha: .78 * alpha })
    .circle(x, y, r * .93).fill({ color, alpha })
    .circle(x - r * .26, y - r * .33, r * .34).fill({ color: '#fff1cd', alpha: .85 * alpha });
}

/** Shield charges only. No orbiting frame around the enemy silhouette. */
export function runeShield(g: Graphics, x: number, y: number, r: number, layers: number, alpha: number) {
  const count = Math.min(12, layers);
  for (let i = 0; i < count; i++) {
    const dx = (i - (count - 1) / 2) * Math.min(9, r * 1.6 / count);
    clayBead(g, x + dx, y, 3.3, '#eab44b', alpha);
  }
}

const ORB_COLORS = {
  normal: ['#7a2430', '#d9553f', '#ffe3c4'],
  bossWave: ['#b62516', '#ff7f24', '#ffed87'],
  venom: ['#1b5239', '#5ab84a', '#d7f27a'],
  soulOrb: ['#2b1626', '#8a2233', '#f0a27c'],
} as const;

/** Compact, fixed-cost telegraphs. Shape also identifies the hazard when colours overlap. Shots fly down the lane, so wakes trail above. */
export function enemyOrb(g: Graphics, x: number, y: number, radius: number, kind: keyof typeof ORB_COLORS, phase: number,
  progress = .5) {
  const [base, core, rim] = ORB_COLORS[kind];
  const r = radius, pulse = Math.sin(phase * 6);
  if (kind === 'bossWave') {
    // Wide glowing gold-orange crescent wake, kicking up dust behind it.
    const w = r * (2.3 + .4 * Math.sin(phase * 9)), lag = r * (1.2 + .5 * progress);
    g.moveTo(x - w, y - r * .35).quadraticCurveTo(x, y - lag * 2.4, x + w, y - r * .35)
      .quadraticCurveTo(x, y - lag * 1.05, x - w, y - r * .35).fill({ color: '#ff9a2a', alpha: .5 })
      .moveTo(x - w * .72, y - r * .3).quadraticCurveTo(x, y - lag * 1.75, x + w * .72, y - r * .3)
      .quadraticCurveTo(x, y - lag * 1.08, x - w * .72, y - r * .3).fill({ color: '#ffe08a', alpha: .62 });
    for (let i = 0; i < 3; i++) {
      const u = (progress * 3 + i / 3) % 1;
      g.circle(x + (i - 1) * r * 1.2, y - r * (1.6 + u * 1.4), r * (.32 + .3 * u)).fill({ color: '#c7864a', alpha: .42 * (1 - u) });
    }
  } else if (kind === 'venom') {
    // A stretching teardrop with two trailing droplets.
    const tail = r * (2.1 + .5 * Math.sin(phase * 7));
    g.poly([x - r * .82, y - r * .25, x, y - tail, x + r * .82, y - r * .25], true).fill({ color: base, alpha: .9 })
      .poly([x - r * .4, y - r * .4, x, y - tail * .82, x + r * .4, y - r * .4], true).fill({ color: core, alpha: .8 });
    for (let i = 0; i < 2; i++) {
      const wobble = Math.sin(phase * 5 + i * 2) * r * .25;
      g.circle(x + wobble, y - tail - r * (.7 + i * 1.05), r * (.34 - i * .1)).fill(core)
        .circle(x + wobble - r * .08, y - tail - r * (.78 + i * 1.05), r * (.13 - i * .03)).fill(rim);
    }
  } else if (kind === 'soulOrb') {
    // Double helix wisps unwinding behind a dark core.
    for (let j = 1; j <= 6; j++) {
      const a = phase * 8 + j * .9, k = 1 - j / 7;
      for (const [side, color] of [[1, '#d9553f'], [-1, '#8a63b8']] as const) {
        g.circle(x + side * Math.sin(a) * r * .75, y - r * (.7 + j * .55), r * .26 * k + .6).fill({ color, alpha: .75 * k });
      }
    }
  }
  g.circle(x, y, r * (1.48 + .1 * pulse)).fill({ color: core, alpha: .32 })
    .circle(x, y, r).fill(base).stroke({ color: rim, width: 1.6 })
    .circle(x, y, r * .65).fill(core);
  if (kind === 'bossWave') {
    clayBead(g, x, y, r * .8, '#f4bd5f');
  } else if (kind === 'venom') {
    for (let i = 0; i < 3; i++) {
      const a = phase * 2 + i * Math.PI * 2 / 3;
      g.circle(x + Math.cos(a) * r * .83, y + Math.sin(a) * r * .83, r * .28).fill(rim);
    }
  } else if (kind === 'soulOrb') {
    g.circle(x, y, r * .4).fill('#120610');
    g.moveTo(x, y - r).lineTo(x - r * .34, y + r * .1).lineTo(x + r * .24, y - r * .14)
      .lineTo(x, y + r).stroke({ color: rim, width: 2.2 })
      .moveTo(x - r * .34, y + r * .1).lineTo(x - r * .8, y + r * .3).stroke({ color: rim, width: 1.4 });
  } else flashMark(g, x, y, r * .84, rim);
}

/**
 * Scheme 1 smash arc: four warm layers (cinnabar rim → orange → gold → cream core) sweeping down into the contact.
 * `t` runs 0 → 1 over the swing and fade; `side` mirrors the arc. Fixed cost, no particles.
 */
export function smashArc(g: Graphics, x: number, foot: number, height: number, t: number, side = 1) {
  if (t <= 0 || t >= 1) return;
  // Geometry of p1-keypose-juice at a 202 px body: pivot 106 px above the foot, contact ~18 px below it.
  const swing = Math.min(1, t / .3), alpha = t < .3 ? 1 : 1 - (t - .3) / .7;
  const turn = (1 - swing) * 1.95, k = height / 202, c = Math.cos(turn), s = Math.sin(turn);
  const ox = x - 9 * k * side, oy = foot - 106 * k;
  const p = (px: number, py: number) => [ox + side * (px * c - py * s) * k, oy + (px * s + py * c) * k] as const;
  const arc = (d: number, color: string, a: number) => {
    const [ax, ay] = p(75, -112), [b1x, b1y] = p(-40, -165), [b2x, b2y] = p(-172, -65), [b3x, b3y] = p(-82 - d, 78);
    const [qx, qy] = p(-70 - d, 105), [q2x, q2y] = p(-36, 124), [c1x, c1y] = p(-121 + d, 1), [c2x, c2y] = p(-68 + d, -133);
    g.moveTo(ax, ay).bezierCurveTo(b1x, b1y, b2x, b2y, b3x, b3y).quadraticCurveTo(qx, qy, q2x, q2y)
      .bezierCurveTo(c1x, c1y, c2x, c2y, ax, ay).fill({ color, alpha: a * alpha });
  };
  arc(18, '#ec3918', .66);
  arc(11, '#ff9214', 1);
  arc(4, '#ffe349', 1);
  arc(-1, '#fffce0', 1);
}

/** Radiating impact streaks (thin wedges) for contact flashes and break slashes. */
export function impactStreaks(g: Graphics, x: number, y: number, inner: number, outer: number, count: number,
  color: string, alpha: number, seed = 0, flatten = .72) {
  if (alpha <= 0) return;
  for (let i = 0; i < count; i++) {
    const a = seed + i * 2.4, len = outer * (.62 + .38 * Math.abs(Math.sin(i * 54 + seed)));
    const ca = Math.cos(a), sa = Math.sin(a) * flatten;
    g.poly([x + ca * inner, y + sa * inner, x + ca * len, y + sa * len,
      x + Math.cos(a + .1) * inner * 1.1, y + Math.sin(a + .1) * flatten * inner * 1.1], true).fill({ color, alpha });
  }
}

/** Crisp jade-and-cream diagonal cut across a broken body (break showcase, first ~0.2 s). */
export function breakSlash(g: Graphics, x: number, y: number, length: number, alpha: number) {
  if (alpha <= 0) return;
  const c = Math.cos(-.53), s = Math.sin(-.53);
  for (const [b, color] of [[length * .074, '#8fd9c4'], [length * .028, C.paperHi]] as const) {
    const pts = [[-length, 0], [0, -b], [length * .97, 0], [0, b]]
      .flatMap(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
    g.poly(pts, true).fill({ color, alpha });
  }
}

/** Three gold 4-point dizzy stars circling above a staggered head. */
export function dizzyStars(g: Graphics, x: number, y: number, rx: number, ry: number, size: number, spin: number, alpha: number) {
  if (alpha <= 0) return;
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3 + spin;
    const sx = x + Math.cos(a) * rx, sy = y + Math.sin(a) * ry;
    star(g, sx, sy, size, '#d8751f', alpha);
    star(g, sx, sy - 1, size * .78, '#fff092', alpha);
  }
}

/**
 * Summons rise from a soft bed of earth with a few flecks of glazed clay.
 * `t` is 0 → 1 over the portal's life. `wisps` comes from the shared particle budget.
 */
export function summonPortal(g: Graphics, glow: Graphics, x: number, y: number, r: number, t: number, color: string,
  wisps: number, simple: boolean) {
  if (t <= 0 || t >= 1) return;
  const open = Math.min(1, t / .22), close = t > .7 ? 1 - (t - .7) / .3 : 1;
  const alpha = open * close, rr = r * (.55 + .45 * (1 - (1 - open) ** 3)), ry = rr * .3;
  if (!simple) glow.ellipse(x, y, rr * 1.25, ry * 1.4).fill({ color, alpha: .22 * alpha });
  g.ellipse(x, y + 2, rr, ry).fill({ color: '#75422d', alpha: .36 * alpha })
    .ellipse(x, y, rr * .88, ry * .84).fill({ color, alpha: .42 * alpha });
  for (let i = 0; i < (simple ? 3 : 5); i++) {
    const a = i * 2.4;
    clayBead(g, x + Math.cos(a) * rr, y + Math.sin(a) * ry, 2.2 + rr * .04, i % 2 ? '#dfad69' : color, alpha);
  }
  for (let i = 0; i < wisps; i++) {
    const u = (t * 1.6 + i / Math.max(1, wisps)) % 1;
    const a = i * 2.4;
    g.circle(x + Math.cos(a) * rr * .6 * (1 - u * .4), y - u * r * .9 + Math.sin(a) * ry * .5, 2.2 * (1 - u) + .6)
      .fill({ color: i % 2 ? C.paperHi : color, alpha: alpha * (1 - u) });
  }
}

export function spiritOrb(g: Graphics, x: number, y: number, radius: number, tail?: Point) {
  if (tail) {
    g.moveTo(tail.x, tail.y).lineTo(x, y).stroke({ color: '#5e1d2b', width: radius * 1.45, alpha: .7, cap: 'round' })
      .moveTo(tail.x, tail.y).lineTo(x, y).stroke({ color: '#d9604a', width: radius * .63, alpha: .95, cap: 'round' });
  }
  // Terracotta danger orb: dark wine body, cinnabar core, sand rim. Still the only red ball on the field.
  g.circle(x, y, radius * 1.55).fill({ color: '#c9432f', alpha: .3 })
    .circle(x, y, radius).fill('#7a2430').stroke({ color: '#f3cd86', width: 1.7 })
    .circle(x, y, radius * .64).fill('#e0694a');
  flashMark(g, x, y, radius * .97, '#fff4d9');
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

type DomainTimer = 'invincibleUntil' | 'timeStopUntil' | 'omniChargeUntil' | 'swordDomainUntil';

/** The simulation owns expiration. Only the ornament motion uses the presentation clock. */
export function remainingMs(beat: { elapsedMs: number } | null | undefined, key: DomainTimer) {
  if (!beat) return 0;
  const until = (beat as Partial<Record<DomainTimer, number>>)[key] ?? 0;
  return Math.max(0, until - beat.elapsedMs);
}

export function lotusGuard(g: Graphics, L: Layout, time: number, simple: boolean) {
  const x = L.cx, y = L.lineY, r = L.laneGap + 57;
  const crest = 58 + 3 * Math.sin(time * 3);
  const jade = '#3ad9b2';
  g.moveTo(x - r, y).quadraticCurveTo(x, y - 2 * crest, x + r, y)
    .fill({ color: jade, alpha: .15 }).stroke({ color: '#177d6f', width: simple ? 4 : 7, alpha: .45 })
    .moveTo(x - r, y).quadraticCurveTo(x, y - 2 * crest, x + r, y)
    .stroke({ color: C.gold, width: 2.4 });
  for (let i = -4; i <= 4; i++) {
    const u = i / 4.6, px = x + r * u;
    const py = y - crest * (1 - u * u);
    const pulse = .5 + .5 * Math.cos(time * 4 - i * .93);
    const base = x + r * .78 * u;
    g.moveTo(base, y).quadraticCurveTo(px - 28, py + 13, px, py)
      .quadraticCurveTo(px + 28, py + 13, base, y)
      .fill({ color: jade, alpha: .12 + pulse * .2 }).stroke({ color: C.gold, width: 1.5, alpha: .55 + pulse * .45 });
    if (!simple && i === 0) flashMark(g, px, py, 3 + pulse * 6, C.paperHi, .5 + pulse * .5);
  }
}

export function timeCompass(g: Graphics, L: Layout, time: number, simple: boolean) {
  const x = L.cx, y = (L.horizonY + L.lineY) / 2;
  g.rect(-15, -15, L.bg.w + 30, L.lineY + 15).fill({ color: '#1d234a', alpha: .34 });
  for (let i = 0; i < 12; i++) {
    g.rect(-15, L.lineY + 5 * i, L.bg.w + 30, 5).fill({ color: '#1d234a', alpha: .34 * (1 - i / 12) });
  }
  const radius = Math.min(136, (L.lineY - L.horizonY) * .46);
  // Twelve porcelain studs suggest a clock without drawing a dial over the enemies.
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const pulse = Math.max(0, Math.cos(a - time * 3)) ** 6;
    if (simple && i % 3) continue;
    clayBead(g, x + radius * Math.sin(a), y - radius * Math.cos(a), i % 3 ? 2.6 : 4,
      i % 3 ? '#baaada' : '#e9b962', .4 + .5 * pulse);
  }
}

export function reflectedOrb(g: Graphics, head: Point, from: Point, simple: boolean) {
  const x = head.x, y = head.y - 16;
  const dx = from.x - x, dy = from.y - head.y;
  const k = Math.min(1, 52 / Math.max(1, Math.hypot(dx, dy)));
  const tx = x + dx * k, ty = y + dy * k;
  if (!simple) g.circle(x, y, 17).fill({ color: '#3ad9b2', alpha: .26 });
  g.moveTo(tx, ty).lineTo(x, y).stroke({ color: '#3ad9b2', width: 8, alpha: .6, cap: 'round' })
    .moveTo(tx, ty).lineTo(x, y).stroke({ color: C.gold, width: 2, cap: 'round' })
    .circle(x, y + 1, 8.5).fill('#177d6f')
    .circle(x, y, 8).fill('#3ad9b2').stroke({ color: C.gold, width: 2 })
    .circle(x - 2.4, y - 2.6, 3).fill(C.paperHi);
  flashMark(g, x, y, 12, C.paperHi);
}

export function chargeRay(g: Graphics, rays: Graphics, x: number, y: number, p: Point, radius: number,
  time: number, simple: boolean) {
  const dx = p.x - x, dy = p.y - y;
  const phase = (time * 1.5) % 1;
  const t = .27 + .25 * phase;
  const color = '#ffbd38';
  // Draw the rays over the hub only up to the socket edge. Flames stay beneath all five labels.
  const endX = x + dx * .54, endY = y + dy * .54;
  if (!simple) rays.moveTo(x, y).lineTo(endX, endY).stroke({ color, width: 9, alpha: .25 });
  rays.moveTo(x, y).lineTo(endX, endY).stroke({ color, width: 4, alpha: .72, cap: 'round' })
    .moveTo(x, y).lineTo(endX, endY).stroke({ color: '#fffac4', width: 2 });
  flashMark(rays, x + dx * t, y + dy * t, 6, '#fffdea');
  const inset = radius / Math.max(1, Math.hypot(dx, dy));
  if (!simple) clayBead(g, p.x - dx * inset, p.y - dy * inset, 3.5, '#f2bb51', .85);
}
