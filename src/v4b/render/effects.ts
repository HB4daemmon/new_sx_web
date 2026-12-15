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
  static readonly limit = 300;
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
type Impact = Point & { age: number; life: number; size: number; kind: ImpactKind; color: string; seed: number };
type ImpactSprite = (impact: Readonly<Impact>, progress: number) => boolean | { y: number };
type Material = 'spark' | 'ink' | 'shard' | 'dust' | 'ember';
type Particle = Point & { age: number; life: number; vx: number; vy: number; size: number; color: string; kind: Material; spin: number };

// Circular pools recycle the oldest particles in dense waves with no per-frame object churn.
export class ImpactField {
  private readonly impacts: Impact[] = Array.from({ length: 32 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, size: 0, kind: 'ring', color: C.paperHi, seed: 0 }));
  private readonly particles: Particle[] = Array.from({ length: 156 }, () =>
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
    const impact = this.impacts[this.nextImpact];
    this.nextImpact = (this.nextImpact + 1) % this.impacts.length;
    const seed = this.sequence++ * 1.618;
    Object.assign(impact, { x: p.x, y: p.y, size, kind, color, seed, age: 0,
      life: kind === 'qinglian' || kind === 'wanfa' ? .58 : kind === 'stamp' || kind === 'venom' ? .4 :
        kind === 'greatsword' ? .36 : kind === 'lightning' ? .38 : kind === 'bell' ? .45 :
        kind === 'fire' ? .32 : kind === 'slash' ? .2 : big ? .3 : .21 });
    if (simple) return;
    if (kind === 'greatsword') {
      const k = Math.max(1, Math.min(3, Math.round((size - 70) / 40)));
      this.scatter(p, 'shard', 8 + 5 * k, '#d18b52', 300 + 60 * k, 5 + k);
      this.scatter(p, 'shard', 2 + k, '#3ad9b2', 260, 4 + k);
      this.scatter(p, 'dust', 10 + 4 * k, '#ffe59a', 160, 6);
      this.scatter(p, 'spark', 12, '#fffaf0', 420, 3.5);
    } else if (kind === 'fire') {
      this.scatter(p, 'ember', 14, '#ffab32', 200, 4.5);
    } else if (kind === 'lightning') {
      this.scatter(p, 'spark', 10, '#ffe59a', 300, 3);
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
    for (const impact of this.impacts) {
      if (impact.age >= impact.life) continue;
      impact.age += dt;
      const t = Math.min(1, impact.age / impact.life);
      if (t === 1) continue;
      const { x, y, kind, size, seed, color } = impact;
      const alpha = 1 - t;
      const expand = 1 - alpha ** 2;
      const light = Math.min(1, t * 6) * alpha;
      if (kind !== 'ring' || size > 45) {
        const spread = kind === 'greatsword' ? .68 : 1;
        lights?.add(x, y, size * 1.48 * spread, size * .9 * spread, color, light * .85);
        lights?.add(x, y, size * 1.36, 8 + size * .06, C.paperHi, light);
      }
      const claySprite = clay?.(impact, t) ?? false;
      const sculpted = !!claySprite;
      if (sculpted && (kind === 'slash' || kind === 'frost' || kind === 'venom' || kind === 'ring')) {
        shockwave(g, x, y, 7 + size * expand, kind === 'slash' ? .35 : .58, color, alpha * .7);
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
        if (t < .45) flashMark(g, x, y - 2, (12 + size * .14) * (1 - t * 2), C.paperHi, alpha);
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
        shockwave(g, x, y, 10 + size * .66 * expand, .3, '#efc056', alpha, 10);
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
        const r = size * (.2 + .8 * expand);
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
        const r = size * (.35 + .95 * expand);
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
            shockwave(g, x, y, size * (.15 + .85 * wave), .32, '#e84d2c', alpha, 10);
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
          shockwave(g, x, y, 20 + size * 1.5 * expand, .3, '#3ad9b2', alpha, 9);
          if (!simple) shockwave(g, x, y, 12 + size * 1.05 * Math.max(0, (t - .1) / .9), .3, C.gold, alpha, 5);
        } else {
          shockwave(g, x, y, 30 + (size >= 100 ? 390 : size * 2.5) * expand, .32, color, alpha, 12);
          if (!simple) shockwave(g, x, y, 10 + (size >= 100 ? 290 : 110) * expand, .32, C.paperHi, alpha, 6);
        }
      } else {
        shockwave(g, x, y, 5 + size * expand, kind === 'frost' ? .78 : .42, color, alpha);
        if (size > 52) shockwave(g, x, y, 8 + size * expand * .73, .4, C.paperHi, alpha * .65);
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

export function flashMark(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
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

const LOCK_TONES = {
  manual: { main: '#ff2e2e', ink: '#1e090a' },
  auto: { main: '#ff2e2e', ink: '#1e090a' },
  urgent: { main: '#ff2e2e', ink: '#1e090a' },
};

export interface LockClamp {
  minY: number;
  maxY: number;
  avoidRightX: number;
  avoidBottomY: number;
}

/** Bold 4-corner red bracket frame drawn below the health and cast bars. */
export function lockReticle(g: Graphics, x: number, foot: number, _centerY: number, w: number, h: number,
  mode: 'manual' | 'auto' | 'urgent', time: number, snapRaw: number, _simple: boolean, clamp?: LockClamp) {
  const snap = Math.max(0, Math.min(1, snapRaw));
  const urgent = mode === 'urgent';
  const tone = LOCK_TONES[mode];
  const { main, ink } = tone;
  const cornerScale = 1 + .26 * (1 - snap) ** 3;
  const pad = 4 + Math.sin(time * (urgent ? 8 : 4)) * 1;
  const halfW = (w / 2 + pad) * cornerScale, halfH = (h / 2 + pad) * cornerScale;
  // If the right brackets extend under the speed button column, keep the frame below that button.
  const rightOverlap = !!clamp && x + halfW + 4 > clamp.avoidRightX;
  const minY = clamp ? (rightOverlap ? Math.max(clamp.minY, clamp.avoidBottomY) : clamp.minY) : -Infinity;
  const maxY = clamp ? clamp.maxY : Infinity;
  const x0 = x - halfW, x1 = x + halfW;
  const rawY0 = clamp ? Math.max(minY + 4, foot - h / 2 - halfH) : foot - h / 2 - halfH;
  const rawY1 = clamp ? Math.min(maxY - 4, foot - h / 2 + halfH) : foot - h / 2 + halfH;
  const y0 = Math.min(rawY0, rawY1);
  const y1 = Math.max(rawY0, rawY1);
  const armX = Math.min(18, Math.max(12, w * .19)) + (urgent ? 2 : 0);
  const armY = Math.min(armX, Math.max(6, (y1 - y0) * .42));
  const inkW = urgent ? 7.2 : 6.4;
  const redW = urgent ? 4.4 : 3.8;
  for (const [color, width, alpha] of [[ink, inkW, .85], [main, redW, 1]] as const) {
    for (const [px, dx] of [[x0, -1], [x1, 1]] as const) for (const [py, dy] of [[y0, -1], [y1, 1]] as const) {
      g.moveTo(px - dx * armX, py).lineTo(px, py).lineTo(px, py - dy * armY);
    }
    g.stroke({ color, width, alpha, join: 'round', cap: 'round' });
  }
  return tone;
}

export function runeShield(g: Graphics, x: number, y: number, r: number, layers: number, time: number, alpha: number) {
  g.circle(x, y, r).stroke({ color: '#064e61', width: 5, alpha: alpha * .75 })
    .circle(x, y, r).stroke({ color: '#68ffdf', width: 2, alpha });
  for (let i = 0; i < 4; i++) {
    const a = time * 1.9 + i * Math.PI / 2;
    g.regularPoly(x + Math.cos(a) * r, y + Math.sin(a) * r, 4.4, 4, a)
      .fill({ color: C.gold, alpha }).stroke({ color: '#136865', width: 1, alpha });
  }
  // 盾层圆点固定在下缘，不随符文旋转。
  const count = Math.min(12, layers);
  for (let i = 0; i < count; i++) {
    const dx = (i - (count - 1) / 2) * Math.min(9, r * 1.6 / count);
    g.circle(x + dx, y + r, 3.6).fill({ color: '#ffdf72', alpha }).stroke({ color: '#064e61', width: 1.5, alpha });
  }
}

const ORB_COLORS = {
  normal: ['#8a2039', '#e84d5e', '#ffe3c4'],
  bossWave: ['#b62516', '#ff7f24', '#ffed87'],
  venom: ['#1b5239', '#5ab84a', '#d7f27a'],
  soulOrb: ['#260f2a', '#911130', '#ff4d56'],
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
      for (const [side, color] of [[1, '#ff4d56'], [-1, '#c25cff']] as const) {
        g.circle(x + side * Math.sin(a) * r * .75, y - r * (.7 + j * .55), r * .26 * k + .6).fill({ color, alpha: .75 * k });
      }
    }
  }
  g.circle(x, y, r * (1.48 + .1 * pulse)).fill({ color: core, alpha: .32 })
    .circle(x, y, r).fill(base).stroke({ color: rim, width: 1.6 })
    .circle(x, y, r * .65).fill(core);
  if (kind === 'bossWave') {
    g.ellipse(x, y, r * 1.55, r * .56).stroke({ color: rim, width: 2.3 })
      .regularPoly(x, y, r * .75, 4).fill('#fff3be');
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

/** Crisp cyan-white diagonal cut across a broken body (break showcase, first ~0.2 s). */
export function breakSlash(g: Graphics, x: number, y: number, length: number, alpha: number) {
  if (alpha <= 0) return;
  const c = Math.cos(-.53), s = Math.sin(-.53);
  for (const [b, color] of [[length * .074, '#66ebff'], [length * .028, '#ffffff']] as const) {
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
    flashMark(g, sx, sy, size, '#d8751f', alpha);
    flashMark(g, sx, sy - 1, size * .78, '#fff092', alpha);
  }
}

/**
 * Summon portal: a ground rune ring that opens, spins its glyph ticks and closes, with rising wisps.
 * `t` is 0 → 1 over the portal's life. `wisps` comes from the shared particle budget.
 */
export function summonPortal(g: Graphics, glow: Graphics, x: number, y: number, r: number, t: number, color: string,
  wisps: number, simple: boolean) {
  if (t <= 0 || t >= 1) return;
  const open = Math.min(1, t / .22), close = t > .7 ? 1 - (t - .7) / .3 : 1;
  const alpha = open * close, rr = r * (.55 + .45 * (1 - (1 - open) ** 3)), ry = rr * .3;
  if (!simple) glow.ellipse(x, y, rr * 1.25, ry * 1.4).fill({ color, alpha: .22 * alpha });
  g.ellipse(x, y + 1.5, rr, ry).stroke({ color: '#5a3418', width: 4, alpha: .45 * alpha })
    .ellipse(x, y, rr, ry).stroke({ color, width: 2.6, alpha })
    .ellipse(x, y, rr * .7, ry * .7).stroke({ color: C.paperHi, width: 1.2, alpha: .8 * alpha });
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + t * 3.2;
    const px = x + Math.cos(a) * rr * .86, py = y + Math.sin(a) * ry * .86;
    g.regularPoly(px, py, 2.6 + rr * .03, 4, a).fill({ color: i % 2 ? C.gold : color, alpha });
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
    g.moveTo(tail.x, tail.y).lineTo(x, y).stroke({ color: '#810f58', width: radius * 1.45, alpha: .7, cap: 'round' })
      .moveTo(tail.x, tail.y).lineTo(x, y).stroke({ color: '#ff6297', width: radius * .63, alpha: .95, cap: 'round' });
  }
  g.circle(x, y, radius * 1.55).fill({ color: '#ff3769', alpha: .3 })
    .circle(x, y, radius).fill('#a10c53').stroke({ color: '#ffbdd3', width: 1.7 })
    .circle(x, y, radius * .64).fill('#ff6f67');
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
    if (!simple) flashMark(g, px, py, 3 + pulse * 6, C.paperHi, .5 + pulse * .5);
  }
}

export function timeCompass(g: Graphics, L: Layout, time: number, simple: boolean) {
  const x = L.cx, y = (L.horizonY + L.lineY) / 2;
  g.rect(-15, -15, L.bg.w + 30, L.lineY + 15).fill({ color: '#1d234a', alpha: .34 });
  for (let i = 0; i < 12; i++) {
    g.rect(-15, L.lineY + 5 * i, L.bg.w + 30, 5).fill({ color: '#1d234a', alpha: .34 * (1 - i / 12) });
  }
  const radius = Math.min(136, (L.lineY - L.horizonY) * .46);
  for (let i = 0; i < (simple ? 1 : 3); i++) {
    const t = (time * .34 + i / 3) % 1;
    g.circle(x, y, radius * (.34 + t)).stroke({ color: C.gold, width: 2, alpha: .75 * (1 - t) });
  }
  g.circle(x, y, radius).stroke({ color: '#b9b0f2', width: 2.4, alpha: .75 });
  const count = simple ? 12 : 48;
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * 2 / count - time * .16;
    const dx = Math.cos(a), dy = Math.sin(a);
    const len = i % (count / 12) ? 4 : 12;
    g.moveTo(x + radius * dx, y + radius * dy).lineTo(x + (radius - len) * dx, y + (radius - len) * dy);
  }
  g.stroke({ color: C.gold, width: 1.6, alpha: .88 });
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
  const phase = (time * 2.3) % 1;
  const t = .27 + .25 * phase;
  const color = '#ffbd38';
  // Draw the rays over the hub only up to the socket edge. Flames stay beneath all five labels.
  const endX = x + dx * .54, endY = y + dy * .54;
  if (!simple) rays.moveTo(x, y).lineTo(endX, endY).stroke({ color, width: 13, alpha: .55 });
  rays.moveTo(x, y).lineTo(endX, endY).stroke({ color, width: 6 })
    .moveTo(x, y).lineTo(endX, endY).stroke({ color: '#fffac4', width: 2 });
  flashMark(rays, x + dx * t, y + dy * t, 6, '#fffdea');
  g.circle(p.x, p.y, radius).stroke({ color, width: 4, alpha: .88 });
  if (simple) return;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + time * 1.7;
    const u = Math.cos(a), v = Math.sin(a);
    const px = p.x + radius * u, py = p.y + radius * v;
    g.moveTo(px - v * 4, py + u * 4).quadraticCurveTo(px + 8 * u, py + 8 * v,
      px + 7 * u + 9 * v, py + 7 * v - 9 * u).lineTo(px + v * 4, py - u * 4).fill('#ffe785');
  }
}
