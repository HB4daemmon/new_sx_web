import { Filter, GlProgram, defaultFilterVert, type Graphics } from 'pixi.js';
import { FIRE_MIN_Z } from '../core/content.js';
import type { Point } from '../game/components/index.js';
import type { Lights } from './lights.js';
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
    vec3 ice = mix(vec3(0.15, 0.31, 0.48) * color.a, vec3(0.55, 0.9, 1.0) * color.a, grey / max(color.a, 0.001));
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
        kind === 'greatsword' ? .36 : kind === 'lightning' ? .22 : kind === 'bell' ? .45 :
        kind === 'fire' ? .32 : kind === 'slash' ? .2 : big ? .3 : .21 });
    if (simple) return;
    if (kind === 'greatsword') {
      const k = Math.max(1, Math.min(3, Math.round((size - 70) / 40)));
      this.scatter(p, 'shard', 10 + 6 * k, '#fc9a24', 300 + 60 * k, 5 + k);
      this.scatter(p, 'dust', 10 + 4 * k, '#ffe171', 160, 6);
      this.scatter(p, 'spark', 12, '#fff', 420, 3.5);
    } else if (kind === 'fire') {
      this.scatter(p, 'ember', 16, '#ffab32', 220, 4);
    } else if (kind === 'lightning') {
      this.scatter(p, 'spark', 10, '#fff6b0', 300, 3);
    } else if (kind === 'qinglian') {
      this.scatter(p, 'spark', 12, '#75ffdb', 210, 3);
    } else if (kind === 'wanfa') {
      this.scatter(p, 'ember', 16, '#ffe378', 260, 4);
    } else if (kind === 'stamp') {
      this.scatter(p, 'spark', 8, '#ffbe39', 250, 4);
    } else if (kind === 'venom') {
      this.scatter(p, 'ink', 7, '#89e547', 140, 4);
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

  draw(g: Graphics, glow: Graphics, dt: number, horizon: number, simple: boolean, lights?: Lights) {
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
      if (kind === 'slash') {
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
        arc(g, .82 * alpha, '#62ffd1', alpha);
        arc(g, .62 * alpha, '#36ae96', alpha);
        lights?.add(x, cy - r * .23, r * 1.42, 29, '#55f9e8', light, -side * .52);
        arc(g, .32 * alpha, '#fffff1', alpha);
        flashMark(g, x + edge * (2 * expand - 1), cy - r * .41, 13 * alpha, C.paperHi);
      } else if (kind === 'lightning') {
        const power = t > .35 && t < .5 ? .1 : 1 - .6 * t;
        const top = Math.max(78, Math.min(horizon - 62, y - 106));
        const origin = x + Math.sin(seed + 1) * 68;
        if (t < .2) shockwave(g, x, y, 34 * (1 - t * 4), .35, color, .95);
        lightning(g, glow, origin, top, x, y, seed + (t > .5 ? 12 : 0), (1 + size * .032) * power, power, simple);
        lights?.add((origin + x) / 2, (top + y) / 2, 52, y - top, '#9671ff', power, Math.atan2(origin - x, y - top));
        if (!simple && size > 45 && t > .18 && t < .8) {
          for (const side of [-1, 1]) lightning(g, glow, (origin + x) / 2, (top + y) / 2,
            x + side * 58, y - 6, seed + side * 9, .96, power * .83, true);
          shockwave(g, x, y, 65 * expand, .27, color, alpha);
        }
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
        const petals = simple ? 5 : 9;
        for (let i = 0; i < petals; i++) {
          const a = Math.PI * 2 * i / petals + t * .42;
          const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
          g.moveTo(x, y)
            .quadraticCurveTo(x + dx * .65 - dy * .36, y + dy * .65 + dx * .36, x + dx, y + dy)
            .quadraticCurveTo(x + dx * .65 + dy * .36, y + dy * .65 - dx * .36, x, y)
            .fill({ color: '#46fbc2', alpha: .44 * alpha }).stroke({ color: '#c4ffef', width: 1.8, alpha });
        }
        shockwave(g, x, y, r, 1, C.gold, alpha, 7);
        if (!simple) shockwave(g, x, y, r * 1.42, .52, '#72ffda', alpha);
      } else if (kind === 'wanfa') {
        const r = size * (.35 + .95 * expand);
        const height = Math.max(size * 1.6, y - horizon) * Math.min(1, t * 6);
        const columns = simple ? 1 : 5;
        for (let i = 0; i < columns; i++) {
          const u = i - (columns - 1) / 2;
          const cx = x + u * r * .42, h = height * (1 - Math.abs(u) * .21);
          const w = size * (.05 + .1 * alpha);
          g.poly([cx - w, y, cx - w * .5, y - h, cx + w * .5, y - h, cx + w, y], true)
            .fill({ color: '#ffb226', alpha: .45 * alpha })
            .moveTo(cx, y).lineTo(cx, y - h).stroke({ color: '#fff7b9', width: w * .55, alpha });
        }
        shockwave(g, x, y, r, .4, C.goldBtn, alpha, 9);
        if (!simple) shockwave(g, x, y - height * .25, r * .74, .35, C.gold, alpha, 6);
      } else if (kind === 'stamp') {
        const r = size * (.22 + .38 * expand);
        g.moveTo(x, y - r).lineTo(x + r * .8, y - r * .65)
          .quadraticCurveTo(x + r * .86, y + r * .44, x, y + r)
          .quadraticCurveTo(x - r * .86, y + r * .44, x - r * .8, y - r * .65).closePath()
          .fill({ color: '#ff9e23', alpha: .42 * alpha }).stroke({ color: C.gold, width: 4, alpha });
        if (!simple) flashMark(g, x, y, r * .67, '#fff6b9', alpha);
        shockwave(g, x, y + r * .6, size * (expand + .1), .35, C.goldBtn, alpha, 8);
      } else if (kind === 'venom') {
        const r = size * (.25 + .68 * expand);
        const clouds = simple ? 3 : 6;
        for (let i = 0; i < clouds; i++) {
          const a = i * Math.PI * 2 / clouds + seed;
          g.circle(x + Math.cos(a) * r * .57, y + Math.sin(a) * r * .33 - r * t * .62, r * .48)
            .fill({ color: i % 2 ? '#67d742' : '#135c44', alpha: .5 * alpha });
        }
        g.ellipse(x, y, r, r * .4).stroke({ color: '#b9ff42', alpha, width: 2 });
      } else if (kind === 'bell') {
        const r = size * (.37 + .37 * Math.min(1, t * 5));
        const base = y - 18 * Math.max(0, 1 - t * 6);
        bell(g, x, base, r, color, alpha, simple);
        lights?.add(x, base - r * .24, r * 1.7, r * 1.35, '#53d7c6', light);
        shockwave(g, x, y, 30 + (size >= 100 ? 390 : size * 2.5) * expand, .32, color, alpha, 12);
        if (!simple) shockwave(g, x, y, 10 + (size >= 100 ? 290 : 110) * expand, .32, C.paperHi, alpha, 6);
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
        const sx = x - p.vx * Math.exp(-drag * t) * .045;
        const sy = y - p.vy * Math.exp(-dy * t) * .045;
        g.moveTo(sx, sy).lineTo(x, y).stroke({ color: p.color, width: size + 1, alpha: .5 * alpha, cap: 'round' })
          .moveTo(sx, sy).lineTo(x, y).stroke({ color: '#fffae4', width: size * .56, alpha, cap: 'round' });
        continue;
      } else if (p.kind === 'ember') {
        g.rect(x, y, size, size).fill({ color: p.color, alpha });
      } else {
        const r = size * (1 - .5 * k);
        g.circle(x, y, r).fill({ color: p.color, alpha: alpha * .72 });
      }
    }
  }
}

export function flashMark(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
  g.poly([x - r, y, x - r * .2, y - r * .19, x, y - r, x + r * .15, y - r * .16,
    x + r, y, x + r * .19, y + r * .22, x, y + r * .65, x - r * .19, y + r * .18], true)
    .fill({ color, alpha });
}

export function shockwave(g: Graphics, x: number, y: number, r: number, flatten: number, color: string, alpha: number, weight = 4) {
  g.ellipse(x, y, r, r * flatten).stroke({ color: '#ffebb2', width: weight * alpha + 1, alpha: (.36) * alpha })
    .ellipse(x, y, r, r * flatten).stroke({ color, width: Math.max(.5, weight * alpha - 2), alpha });
}

export function blade(g: Graphics, glow: Graphics, x: number, y: number, theta: number, length: number, width: number,
  color: string, alpha: number, trail: boolean) {
  const fx = Math.cos(theta), fy = Math.sin(theta);
  const dx = -fy * width, dy = fx * width;
  const rx = x - length * fx, ry = y - length * fy;
  if (trail) for (const factor of [.88, .58, .29]) {
    const w = factor * 2.5;
    const a = x - fx * length * (1 + factor * 1.9), b = y - fy * length * (1 + factor * 1.9);
    glow.poly([x, y, rx + dx * w, ry + dy * w, a, b, rx - dx * w, ry - dy * w], true)
      .fill({ color, alpha: alpha * (.27 - factor * .2) });
  }
  if (trail) {
    const tail = length * 2.15;
    g.moveTo(rx, ry).quadraticCurveTo(rx - fx * length + dx, ry - fy * length + dy,
      x - tail * fx, y - tail * fy).stroke({ color: '#dffff1', width: 2, alpha: .84, cap: 'round' });
  }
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
  g.poly([far.x - f, far.y, far.x + f, far.y, near.x + w, near.y, near.x - w, near.y], true)
    .fill({ color: '#f8470c', alpha: alpha * .33 }).stroke({ color: '#ffad46', width: 2, alpha: alpha * .72 });
  g.moveTo(far.x - f, far.y).lineTo(far.x + f, far.y).stroke({ color: '#ffeb88', width: 3, alpha });
  const rows = simple ? 3 : 5;
  for (let i = 0; i < rows; i++) {
    const t = (i + .5) / rows;
    const y = far.y + (near.y - far.y) * t;
    const x = far.x + (near.x - far.x) * t;
    const r = f + (w - f) * t;
    const phase = age * 18 + lane * 7 + i * 3;
    flame(g, x + r * Math.cos(phase * .18) * .56, y, r * (.52 + .24 * Math.sin(phase)), r * .21,
      Math.sin(phase) * 9, alpha * .82);
  }
}

const LOCK_TONES = {
  manual: { main: '#ff2e2e', accent: '#ff6248', core: '#ffeaa8', ink: '#1e090a' },
  auto: { main: '#ffaa22', accent: '#ff6e26', core: '#fff5cc', ink: '#261306' },
  urgent: { main: '#ff2e2e', accent: '#ffd54a', core: '#fff5cc', ink: '#1e090a' },
  flare: { main: '#ffd54a', accent: '#ff2e2e', core: '#fff5cc', ink: '#1e090a' },
};

export interface LockClamp {
  minY: number;
  maxY: number;
  avoidRightX: number;
  avoidBottomY: number;
}

/** Draw below the health and cast bars. The returned colors also drive the floating pointer. */
export function lockReticle(g: Graphics, x: number, foot: number, centerY: number, w: number, h: number,
  mode: 'manual' | 'auto' | 'urgent', time: number, snapRaw: number, simple: boolean, clamp?: LockClamp) {
  const snap = Math.max(0, Math.min(1, snapRaw));
  const urgent = mode === 'urgent';
  const pulse = Math.sin(time * (urgent ? 18 : 5));
  const tone = LOCK_TONES[urgent && pulse > 0 ? 'flare' : mode];
  const { main, accent, core, ink } = tone;
  const radius = Math.max(22, Math.min(w, h) * .52);
  const rx = Math.max(24, w * .56);
  const maxY = clamp ? clamp.maxY : Infinity;
  const ry = Math.min(rx * .3, clamp ? Math.max(6, maxY - foot - 10) : Infinity);
  const cornerScale = 1 + .52 * (1 - snap) ** 3;
  const pad = 5 + pulse * 1.8;
  const halfW = (w / 2 + pad) * cornerScale, halfH = (h / 2 + pad) * cornerScale;
  // If any part of the reticle extends under the right-hand speed button column, keep the whole reticle below that button.
  const rightOverlap = !!clamp && x + Math.max(halfW + 4, rx + 12, radius * 1.5) > clamp.avoidRightX;
  const minY = clamp ? (rightOverlap ? Math.max(clamp.minY, clamp.avoidBottomY) : clamp.minY) : -Infinity;

  const ringMargin = simple ? 8 : 11;
  const maxSpanR = clamp ? Math.max(12, (maxY - minY) / 2 - ringMargin) : Infinity;
  const r = Math.min(radius * (1 + .52 * (1 - snap) ** 3), maxSpanR);
  const ringY = clamp ? Math.max(minY + r + ringMargin, Math.min(maxY - r - ringMargin, centerY)) : centerY;
  const sealFoot = clamp ? Math.min(foot, maxY - ry - 10) : foot;

  if (!simple) {
    for (const width of [16, 10]) {
      g.circle(x, ringY, r).ellipse(x, sealFoot, rx, ry)
        .stroke({ color: accent, width, alpha: .15 + .05 * pulse });
    }
  }
  if (snap < 1) {
    let wave = radius * (1 + snap * .85);
    if (clamp) {
      wave = Math.min(wave, Math.max(12, ringY - minY - 8), Math.max(12, maxY - ringY - 8));
    }
    shockwave(g, x, ringY, wave, 1, main, 1 - snap, 6);
  }

  // Perspective seal and four outward wedges, counter-rotating against the sight.
  g.ellipse(x, sealFoot, rx, ry).stroke({ color: ink, width: 6 })
    .ellipse(x, sealFoot, rx, ry).stroke({ color: main, width: 3 })
    .ellipse(x, sealFoot, rx - 5, Math.max(3, ry - 3)).stroke({ color: core, width: 1.5 });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 - time * 1.6, dx = Math.cos(a), dy = Math.sin(a);
    const px = x + rx * dx, py = sealFoot + ry * dy;
    g.poly([px - dy * 5, py + dx * 3, px + dx * 10, py + dy * 7, px + dy * 5, py - dx * 3], true)
      .fill(accent).stroke({ color: ink, width: 1.5 });
  }

  g.circle(x, ringY, r).stroke({ color: ink, width: 6.5 })
    .circle(x, ringY, r).stroke({ color: main, width: 3 });
  const depth = Math.min(13, radius * .4);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + time * 1.25, dx = Math.cos(a), dy = Math.sin(a);
    const px = x + (r + 4) * dx, py = ringY + (r + 4) * dy;
    g.poly([px - dy * 6, py + dx * 6, px - dx * depth, py - dy * depth, px + dy * 6, py - dx * 6], true)
      .fill(main).stroke({ color: ink, width: 2 })
      .poly([px - dy * 3, py + dx * 3, px - dx * (depth - 3), py - dy * (depth - 3),
        px + dy * 3, py - dx * 3], true).fill(core);
  }

  const arm = Math.min(16, Math.max(12, w * .18));
  const x0 = x - halfW, x1 = x + halfW;
  const y0 = clamp ? Math.max(minY + 4, foot - h / 2 - halfH) : foot - h / 2 - halfH;
  const y1 = clamp ? Math.min(maxY - 4, foot - h / 2 + halfH) : foot - h / 2 + halfH;
  for (const [color, width] of [[ink, 7], [main, 3.2], [core, 1]] as const) {
    for (const [px, dx] of [[x0, -1], [x1, 1]] as const) for (const [py, dy] of [[y0, -1], [y1, 1]] as const) {
      g.moveTo(px - dx * arm, py).lineTo(px, py).lineTo(px, py - dy * arm);
    }
    g.stroke({ color, width, join: 'round', cap: 'round' });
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
  normal: ['#801653', '#fc549c', '#ffcef2'],
  bossWave: ['#b62516', '#ff7f24', '#ffed87'],
  venom: ['#104733', '#54bd42', '#cbff64'],
  soulOrb: ['#260f2a', '#911130', '#ff4d56'],
} as const;

/** Compact, fixed-cost telegraphs. Shape also identifies the hazard when colours overlap. */
export function enemyOrb(g: Graphics, x: number, y: number, radius: number, kind: keyof typeof ORB_COLORS, phase: number) {
  const [base, core, rim] = ORB_COLORS[kind];
  const r = radius, pulse = Math.sin(phase * 6);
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
    g.moveTo(x, y - r).lineTo(x - r * .34, y + r * .1).lineTo(x + r * .24, y - r * .14)
      .lineTo(x, y + r).stroke({ color: rim, width: 2.2 });
  } else flashMark(g, x, y, r * .84, rim);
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

export function lightning(g: Graphics, glow: Graphics, fromX: number, fromY: number, x: number, y: number,
  seed: number, width: number, alpha: number, simple: boolean) {
  const draw = (target: Graphics, color: string, stroke: number, opacity: number) => {
    target.moveTo(fromX, fromY);
    for (let j = 1; j < 21; j++) {
      const t = j / 21;
      target.lineTo(fromX + (x - fromX) * t + (Math.sin(seed + j * .81) * 16 + Math.sin(seed * 7.23 + j * 4.14) * 11) * (1 - t * .69), fromY + (y - fromY) * t);
    }
    target.lineTo(x, y).stroke({ color, width: stroke, alpha: opacity, join: 'bevel' });
  };
  if (!simple) {
    draw(glow, '#926bf7', width * 5, alpha * .33);
    draw(glow, '#906dff', width * 2.6, alpha * .49);
  }
  draw(g, '#ad8cff', width + 1.7, alpha);
  draw(g, '#fff9ec', width, alpha);
  flashMark(g, x, y, width * 3, C.paperHi, alpha);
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
  const jade = '#74ffdb';
  g.moveTo(x - r, y).quadraticCurveTo(x, y - 2 * crest, x + r, y)
    .fill({ color: '#13ddbc', alpha: .17 }).stroke({ color: jade, width: simple ? 3 : 6, alpha: .55 })
    .moveTo(x - r, y).quadraticCurveTo(x, y - 2 * crest, x + r, y)
    .stroke({ color: C.gold, width: 2 });
  for (let i = -4; i <= 4; i++) {
    const u = i / 4.6, px = x + r * u;
    const py = y - crest * (1 - u * u);
    const pulse = .5 + .5 * Math.cos(time * 4 - i * .93);
    const base = x + r * .78 * u;
    g.moveTo(base, y).quadraticCurveTo(px - 28, py + 13, px, py)
      .quadraticCurveTo(px + 28, py + 13, base, y)
      .fill({ color: jade, alpha: .11 + pulse * .22 }).stroke({ color: C.gold, width: 1.4, alpha: .5 + pulse * .5 });
    if (!simple) flashMark(g, px, py, 3 + pulse * 6, '#fffad8', .5 + pulse * .5);
  }
}

export function timeCompass(g: Graphics, L: Layout, time: number, simple: boolean) {
  const x = L.cx, y = (L.horizonY + L.lineY) / 2;
  g.rect(-15, -15, L.bg.w + 30, L.lineY + 15).fill({ color: '#191448', alpha: .43 });
  for (let i = 0; i < 12; i++) {
    g.rect(-15, L.lineY + 5 * i, L.bg.w + 30, 5).fill({ color: '#191448', alpha: .43 * (1 - i / 12) });
  }
  const radius = Math.min(136, (L.lineY - L.horizonY) * .46);
  for (let i = 0; i < (simple ? 1 : 3); i++) {
    const t = (time * .34 + i / 3) % 1;
    g.circle(x, y, radius * (.34 + t)).stroke({ color: C.gold, width: 2, alpha: .75 * (1 - t) });
  }
  g.circle(x, y, radius).stroke({ color: '#aeabff', width: 2, alpha: .7 });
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
  if (!simple) g.circle(x, y, 17).fill({ color: '#49ffba', alpha: .3 });
  g.moveTo(tx, ty).lineTo(x, y).stroke({ color: '#58ffc9', width: 8, alpha: .66 })
    .moveTo(tx, ty).lineTo(x, y).stroke({ color: C.gold, width: 2 })
    .circle(x, y, 8).fill('#20d39a').stroke({ color: C.gold, width: 2 })
    .circle(x, y, 5).fill('#fffad8');
  flashMark(g, x, y, 12, '#fffadd');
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
