import { Filter, GlProgram, defaultFilterVert, type Graphics } from 'pixi.js';
import type { Point } from '../game/components/index.js';
import type { Lights } from './lights.js';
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


export type ImpactKind = 'ring' | 'slash' | 'fire' | 'lightning' | 'greatsword' | 'bell' | 'frost';
type Impact = Point & { age: number; life: number; size: number; kind: ImpactKind; color: string; seed: number };
type Particle = Point & { age: number; life: number; vx: number; vy: number; size: number; color: string; kind: ImpactKind; ray: boolean; spin: number };

// Circular pools recycle the oldest particles in dense waves with no per-frame object churn.
export class ImpactField {
  private readonly impacts: Impact[] = Array.from({ length: 32 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, size: 0, kind: 'ring', color: C.paperHi, seed: 0 }));
  private readonly particles: Particle[] = Array.from({ length: 156 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, vx: 0, vy: 0, size: 0, color: C.ink, kind: 'ring', ray: false, spin: 0 }));
  private nextImpact = 0;
  private nextParticle = 0;
  private sequence = 0;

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
      life: kind === 'greatsword' ? .59 : kind === 'lightning' ? .35 : kind === 'bell' ? .57 :
        kind === 'fire' ? .42 : kind === 'slash' ? .30 : big ? .48 : .21 });
    if (simple) return;
    const count = big ? 68 : kind === 'ring' ? 8 : size > 38 ? 48 : 17;
    const delay = kind === 'greatsword' ? .14 : kind === 'ring' || kind === 'slash' ? 0 : .065;
    for (let i = 0; i < count; i++) {
      const particle = this.particles[this.nextParticle];
      this.nextParticle = (this.nextParticle + 1) % this.particles.length;
      const a = seed + i * 2.399;
      const ray = i % 4 === 0;
      const speed = (big ? 590 : 455) * (.39 + (i % 7) * .13) * (ray ? 1.55 : 1);
      const rock = kind === 'greatsword' && i % 3 !== 0 && !ray;
      const fire = kind === 'fire' && !ray;
      const bell = kind === 'bell' && !ray;
      const tint = ray ? '#fff7d4' : rock ? (i % 2 ? C.ink : '#92715d') : i % 3 ? color : C.paperHi;
      const offset = bell ? size * .8 : fire ? size * .51 : 0;
      Object.assign(particle, { x: p.x + Math.cos(a) * offset, y: p.y + Math.sin(a) * offset * (bell ? .24 : .78), age: -delay - (i % 4) * .017,
        life: (rock ? .5 : fire ? .43 : bell ? .35 : .18) + i % 5 * .038,
        vx: Math.cos(a) * speed * (fire ? .65 : 1),
        vy: fire ? -speed * 1.12 : rock ? -speed * .88 : Math.sin(a) * speed * (bell ? .26 : 1),
        size: (rock ? 3.2 : big ? 1.25 : .9) + (i % 4) * .66, color: tint, ray, spin: a,
        kind: ray ? 'ring' : rock ? 'greatsword' : kind === 'greatsword' ? 'ring' : kind });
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
        lights?.add(x, y, size * 1.48, size * .9, color, light * .98);
        lights?.add(x, y, size * 1.36, 8 + size * .06, C.paperHi, light);
      }
      if (kind === 'slash') {
        const r = (51 + size * .49) * (.7 + .3 * expand);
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
        arc(g, .62 * alpha, '#36ae96', alpha);
        lights?.add(x, cy - r * .23, r * 1.42, 29, '#55f9e8', light, -side * .52);
        arc(g, .32 * alpha, '#fffff1', alpha);
        flashMark(g, x + edge * (2 * expand - 1), cy - r * .41, 13 * alpha, C.paperHi);
      } else if (kind === 'lightning') {
        const power = t < .18 ? t * 2 : t < .43 ? 1 : t < .55 ? .22 : alpha * 1.8;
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
        const fall = Math.min(1, impact.age / .14);
        const hitY = y - (1 - fall ** 3) * 197;
        const strength = Math.min(1, alpha * 2);
        if (fall < 1) shockwave(g, x, y, 18 + 39 * (1 - fall), .28, color, fall);
        const bx = x - (y - hitY) * .18;
        greatsword(g, bx, hitY, strength, simple);
        lights?.add(bx - 21, hitY - 130, 52, 225, '#f7a446', strength * .69, -.18);
        if (fall >= 1) lights?.add(x, y, 174, 55, '#ffba48', strength);
        if (fall >= 1) {
          const u = (impact.age - .14) / .45;
          shockwave(g, x, y, 12 + size * (1 - (1 - u) ** 3), .24, color, 1 - u);
          if (!simple) for (let i = 0; i < 7; i++) {
            const a = i * 2.399, dx = Math.cos(a) * size * Math.min(1, u * 7), dy = Math.sin(a) * 32;
            g.moveTo(x, y).lineTo(x + dx * .5, y + dy * .35).lineTo(x + dx * .57 - 8, y + dy * .62)
              .lineTo(x + dx, y + dy).stroke({ color, alpha: (1 - u) ** 2, width: 3 - u * 2 });
          }
          flashMark(g, x, y, 38 * (1 - u) ** 3, C.paperHi, 1 - u);
        }
      } else if (kind === 'fire') {
        const rise = Math.min(1, Math.max(0, (t - .12) * 4));
        const h = size * (.11 + 1.58 * rise) * Math.min(1, alpha * 2);
        const r = size * (.26 + expand * .42);
        lights?.add(x, y - h * .42, 2 * r, h * 1.12, '#ff581d', light * 1.7);
        shockwave(g, x, y, r * 1.22, .17, '#ee8539', alpha);
        const strands = simple ? 3 : 9;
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
        for (let i = 0; i < (simple ? 1 : 3); i++) {
          const wave = t - .14 - i * .14;
          if (wave >= 0) shockwave(g, x, y - wave * 84, size * (.8 + wave * 1.85), .21, i === 1 ? C.paperHi : color, alpha);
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
      // Evaluate the ballistic path from age, including staggered emission, even after a long render frame.
      const t = p.age, rock = p.kind === 'greatsword', flame = p.kind === 'fire';
      const drag = rock ? 1.3 : flame ? 2.1 : 3.6;
      const travel = (1 - Math.exp(-drag * t)) / drag;
      const x = p.x + p.vx * travel + (flame ? Math.sin(p.spin + 18 * t) * 6 : 0);
      const y = p.y + p.vy * travel + (rock ? 354 : flame ? -86 : 0) * t * t;
      const alpha = Math.min(1, (1 - t / p.life) * 2);
      const size = p.size * (.3 + .7 * alpha);
      if (rock) {
        const dx = size * Math.cos(p.spin + t * 11), dy = size * Math.sin(p.spin + t * 11);
        g.poly([x + dx, y + dy, x - dy, y + dx, x - 2 * dx, y - 2 * dy, x + dy, y - dx], true)
          .fill({ color: p.color, alpha }).stroke({ color: C.ink, width: 1, alpha });
        g.moveTo(x + dx, y + dy).lineTo(x - dy, y + dx).stroke({ color: C.gold, width: 1, alpha });
      } else if (flame || p.kind === 'bell') {
        const dx = p.vx * .025, dy = p.vy * .025;
        g.poly([x, y, x + size * .6, y + size, x - dx, y - dy, x - size * .63, y], true)
          .fill({ color: p.color, alpha });
        if (Math.sin(p.spin) > .62) flashMark(g, x, y, size * 1.6, C.paperHi, alpha);
      } else {
        const length = .059 * Math.exp(-drag * t);
        if (p.ray) {
          glow.moveTo(x, y).lineTo(x - p.vx * length * 1.5, y - p.vy * length * 1.5)
            .stroke({ color: '#ffb84e', alpha: .27 * alpha, width: size * 2 });
        }
        const sx = p.vy * .0037, sy = -p.vx * .0037;
        g.poly([x + sx, y + sy, x + p.vx * .008, y + p.vy * .008, x - sx, y - sy,
          x - p.vx * length, y - p.vy * length], true).fill({ color: p.color, alpha });
      }
    }
  }
}

export function flashMark(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
  g.poly([x - r, y, x - r * .2, y - r * .19, x, y - r, x + r * .15, y - r * .16,
    x + r, y, x + r * .19, y + r * .22, x, y + r * .65, x - r * .19, y + r * .18], true)
    .fill({ color, alpha });
}

export function shockwave(g: Graphics, x: number, y: number, r: number, flatten: number, color: string, alpha: number) {
  g.ellipse(x, y, r, r * flatten).stroke({ color: C.ink, width: 4 * alpha + .7, alpha: .44 * alpha })
    .ellipse(x, y, r, r * flatten).stroke({ color, width: 1.8 * alpha + .65, alpha });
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
  // A tapered dark fuller and twin bevels keep the flying blades readable against lit enemies.
  const sx = x - fx * length * .34, sy = y - fy * length * .34;
  g.poly([x, y, sx + dx, sy + dy, rx + dx * .6, ry + dy * .6, rx, ry, rx - dx * .6, ry - dy * .6,
    sx - dx, sy - dy], true)
    .fill({ color, alpha }).stroke({ color: C.ink, width: 1, alpha });
  g.moveTo(rx + dx * 1.65, ry + dy * 1.65).lineTo(rx - dx * 1.65, ry - dy * 1.65)
    .moveTo(rx, ry).lineTo(rx - fx * width * 2, ry - fy * width * 2)
    .stroke({ color: C.gold, width: 1.7, alpha });
  g.poly([x, y, rx + dx * .36, ry + dy * .36, rx - dx * .36, ry - dy * .36], true)
    .fill({ color: C.paperHi, alpha });
}

/** The weight is in the long, near-black spine. A thin hot bevel outlasts the flare. */
function greatsword(g: Graphics, x: number, y: number, alpha: number, simple: boolean) {
  const h = 196, bx = x - h * .18, by = y - h;
  g.poly([x, y, x - 18, y - 29, bx - 14, by, bx + 14, by, x + 7, y - 36], true)
    .fill({ color: '#281d26', alpha }).stroke({ color: '#ffe9ac', width: 1.7, alpha })
    .poly([x, y, x - 17, y - 30, bx - 14, by, bx - 8, by, x - 10, y - 32], true)
    .fill({ color: '#ffcb66', alpha })
    .poly([x, y, bx + 5, by, bx + 12, by, x + 6, y - 35], true).fill({ color: '#fff6d2', alpha });
  const gold = { color: '#ffd486', width: 1.6, alpha };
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
