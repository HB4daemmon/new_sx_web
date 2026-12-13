import { Filter, GlProgram, defaultFilterVert, type Graphics } from 'pixi.js';
import type { Point } from '../game/components/index.js';
import type { Lights } from './lights.js';
import { C, clay } from '../ui/theme.js';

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

export type ImpactKind = 'ring' | 'slash' | 'fire' | 'lightning' | 'greatsword' | 'bell' | 'frost';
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
      life: kind === 'greatsword' ? .36 : kind === 'lightning' ? .22 : kind === 'bell' ? .45 :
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
        arc(g, .82 * alpha, clay ? '#62ffd1' : C.ink, alpha);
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
      if (clay && (p.kind === 'shard' || p.kind === 'ink')) {
        const r = size * (1 - .5 * k);
        g.circle(x, y, r).fill({ color: p.kind === 'ink' ? '#835843' : '#997c68', alpha })
          .circle(x - r * .13, y - r * .21, .82 * r).fill({ color: p.color, alpha })
          .ellipse(x - .3 * r, y - .45 * r, r * .43, r * .26).fill({ color: '#fff4c9', alpha: .65 * alpha });
      } else if (spark) {
        const sx = x - p.vx * Math.exp(-drag * t) * .045;
        const sy = y - p.vy * Math.exp(-dy * t) * .045;
        if (clay) {
          g.moveTo(sx, sy).lineTo(x, y).stroke({ color: p.color, width: size + 1, alpha: .5 * alpha, cap: 'round' })
            .moveTo(sx, sy).lineTo(x, y).stroke({ color: '#fffae4', width: size * .56, alpha, cap: 'round' });
          continue;
        }
        g.moveTo(sx, sy).lineTo(x, y).stroke({ color: C.ink, width: size + 2, alpha, cap: 'square' })
          .moveTo(sx, sy).lineTo(x, y).stroke({ color: p.color, width: size, alpha });
      } else if (p.kind === 'shard') {
        const angle = p.spin + 12 * Math.sin(p.spin) * t;
        const dx = size * Math.cos(angle), sy = size * Math.sin(angle);
        g.poly([x - dx + sy * .6, y - sy - dx * .6, x + dx, y + sy, x - sy, y + dx], true)
          .fill({ color: p.color, alpha }).stroke({ color: C.ink, width: 1.5, alpha });
      } else if (p.kind === 'ember') {
        g.rect(x, y, size, size).fill({ color: p.color, alpha });
      } else {
        const r = size * (1 - .5 * k);
        if (p.kind === 'ink') {
          g.circle(x, y, r + 1.5).fill({ color: C.ink, alpha })
            .circle(x - .2 * r, y - .2 * r, r * .55).fill({ color: p.color, alpha });
        } else g.circle(x, y, r).fill({ color: p.color, alpha: alpha * .72 });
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
  g.ellipse(x, y, r, r * flatten).stroke({ color: clay ? '#ffebb2' : C.ink, width: weight * alpha + 1, alpha: (clay ? .36 : .8) * alpha })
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
  if (clay) {
    if (trail) {
      const tail = length * 2.15;
      g.moveTo(rx, ry).quadraticCurveTo(rx - fx * length + dx, ry - fy * length + dy,
        x - tail * fx, y - tail * fy).stroke({ color: '#dffff1', width: 2, alpha: .84, cap: 'round' });
    }
    return; // The visible blade is a pooled jade sprite.
  }
  // A tapered dark fuller and twin bevels keep the flying blades readable against lit enemies.
  const sx = x - fx * length * .34, sy = y - fy * length * .34;
  g.poly([x, y, sx + dx, sy + dy, rx + dx * .6, ry + dy * .6, rx, ry, rx - dx * .6, ry - dy * .6,
    sx - dx, sy - dy], true)
    .fill({ color, alpha }).stroke({ color: C.ink, width: 1.8, alpha });
  g.moveTo(rx + dx * 1.65, ry + dy * 1.65).lineTo(rx - dx * 1.65, ry - dy * 1.65)
    .moveTo(rx, ry).lineTo(rx - fx * width * 2, ry - fy * width * 2)
    .stroke({ color: C.gold, width: 1.7, alpha });
  g.poly([x, y, rx + dx * .36, ry + dy * .36, rx - dx * .36, ry - dy * .36], true)
    .fill({ color: C.paperHi, alpha });
}

/** The weight is in the long, near-black spine. A thin hot bevel outlasts the flare. */
export function greatsword(g: Graphics, x: number, y: number, alpha: number, simple: boolean) {
  if (clay) {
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
    return;
  }
  const h = 196, bx = x - h * .18, by = y - h;
  g.poly([x, y, x - 18, y - 29, bx - 14, by, bx + 14, by, x + 7, y - 36], true)
    .fill({ color: '#177788', alpha }).stroke({ color: C.ink, width: 3.4, alpha })
    .poly([x, y, x - 17, y - 30, bx - 14, by, bx - 8, by, x - 10, y - 32], true)
    .fill({ color: '#ffcb66', alpha })
    .poly([x, y, bx + 5, by, bx + 12, by, x + 6, y - 35], true).fill({ color: '#fff6d2', alpha });
  const gold = { color: '#ffcd37', width: 2.3, alpha };
  g.moveTo(bx, by - 51).lineTo(bx + 4, by).lineTo(x - 9, y - 50).stroke(gold)
    .poly([bx - 47, by - 8, bx - 20, by - 6, bx - 11, by - 14, bx, by - 6, bx + 10, by - 19,
      bx + 22, by - 14, bx + 42, by - 26, bx + 22, by - 3, bx + 10, by, bx + 4, by + 24,
      bx - 10, by + 6, bx - 30, by + 5], true).fill({ color: C.ink, alpha }).stroke(gold);
  if (simple) return;
  for (let i = 0; i < 5; i++) {
    const cy = by + 32 + i * 17, cx = bx + (cy - by) * .18;
    g.moveTo(cx - 6, cy - 2).lineTo(cx + 1, cy + 8).lineTo(cx + 5, cy - 4).stroke(gold);
  }
  for (let i = 0; i < 12; i++) {
    const dx = Math.sin(i * 7.8) * 54;
    const yy = by + i * 14, xx = x + dx + (yy - y) * .18;
    g.moveTo(xx, yy).lineTo(xx - 31, yy - 176).stroke({ color: '#ffd688', width: i % 3 ? .7 : 1.8, alpha: alpha * .38 });
  }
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
