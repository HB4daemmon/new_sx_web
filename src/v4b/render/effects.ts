import { Filter, GlProgram, defaultFilterVert, type Graphics } from 'pixi.js';
import type { Point } from '../game/components/index.js';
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


export type ImpactKind = 'ring' | 'fire' | 'lightning' | 'greatsword' | 'bell' | 'frost';
type Impact = Point & { age: number; life: number; size: number; kind: ImpactKind; color: string; seed: number };
type Particle = Point & { age: number; life: number; vx: number; vy: number; size: number; color: string; ink: boolean };

// Circular pools recycle the oldest particles in dense waves with no per-frame object churn.
export class ImpactField {
  private readonly impacts: Impact[] = Array.from({ length: 32 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, size: 0, kind: 'ring', color: C.paperHi, seed: 0 }));
  private readonly particles: Particle[] = Array.from({ length: 112 }, () =>
    ({ x: 0, y: 0, age: 1, life: 0, vx: 0, vy: 0, size: 0, color: C.ink, ink: false }));
  private nextImpact = 0;
  private nextParticle = 0;
  private sequence = 0;

  get activeImpacts() { return this.impacts.filter(point => point.age < point.life).length; }
  get activeParticles() { return this.particles.filter(point => point.age < point.life).length; }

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
      life: kind === 'greatsword' ? .53 : kind === 'lightning' ? .24 : big ? .48 : .21 });
    if (simple) return;
    const count = big ? 16 : 3;
    for (let i = 0; i < count; i++) {
      const particle = this.particles[this.nextParticle];
      this.nextParticle = (this.nextParticle + 1) % this.particles.length;
      const angle = seed + i * 2.399;
      const velocity = (big ? 240 : 95) * (.45 + (i % 5) * .13);
      const ink = big && i % 3 !== 0 && kind !== 'fire';
      Object.assign(particle, { x: p.x, y: p.y, age: 0, life: (big ? .39 : .15) + (i % 4) * .055,
        vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity - (ink ? 78 : 8),
        size: (big ? 2.4 : 1.6) + i % 4, color: ink ? (i % 4 ? C.ink : '#af826d') : color, ink });
    }
  }

  draw(g: Graphics, glow: Graphics, dt: number, horizon: number, simple: boolean) {
    for (const impact of this.impacts) {
      if (impact.age >= impact.life) continue;
      impact.age += dt;
      const t = Math.min(1, impact.age / impact.life);
      if (t === 1) continue;
      const { x, y, kind, size, seed, color } = impact;
      const alpha = 1 - t;
      const expand = 1 - alpha ** 2;
      if (kind === 'lightning') {
        lightning(g, glow, x + Math.sin(seed) * 82, horizon - 73, x, y, seed, size * .11, alpha, simple);
      } else if (kind === 'greatsword') {
        const fall = Math.min(1, t * 3.7);
        const h = 145;
        const hitY = y - (1 - fall ** 2) * 215;
        blade(g, glow, x, hitY, Math.PI * .45, h * (1 + (1 - fall) * .2), 15, color, alpha, !simple);
        if (fall >= 1) shockwave(g, x, y, size * expand, .34, color, alpha);
      } else if (kind === 'fire') {
        for (let i = 0; i < 3; i++) {
          const x0 = x + (i - 1) * size * .29 * expand;
          const h = size * (.62 + .43 * Math.sin(i * 2.1 + seed) ** 2) * Math.sin(Math.PI * (.15 + t * .85));
          flame(g, x0, y, h, h * .46, alpha);
        }
        if (!simple) glow.ellipse(x, y - 6, 5 + size * expand * .58, 3 + size * .15 * expand)
          .fill({ color: '#f85324', alpha: alpha * .24 });
      } else if (kind === 'bell') {
        const r = 7 + size * expand;
        g.moveTo(x - r, y + r * .16).quadraticCurveTo(x - r * .62, y - r * .21, x - r * .49, y - r * .59)
          .quadraticCurveTo(x, y - r * 1.04, x + r * .49, y - r * .59)
          .quadraticCurveTo(x + r * .62, y - r * .21, x + r, y + r * .16)
          .stroke({ color, width: 5 * alpha + 1, alpha: alpha * .84 });
        shockwave(g, x, y + r * .15, r, .24, color, alpha);
      } else {
        shockwave(g, x, y, 5 + size * expand, kind === 'frost' ? .78 : .42, color, alpha);
        if (size > 52) shockwave(g, x, y, 8 + size * expand * .73, .4, C.paperHi, alpha * .65);
        if (t < .34) flashMark(g, x, y - 4, Math.max(7, size * .27) * (1 - t), color, alpha);
      }
    }
    for (const p of this.particles) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (simple || p.age >= p.life) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-2.3 * dt);
      p.vy += (p.ink ? 640 : 230) * dt;
      const alpha = 1 - p.age / p.life;
      const size = p.size * (.34 + .66 * alpha);
      if (p.ink) {
        const skew = Math.sin(p.age * 15 + p.size) * size;
        g.poly([p.x - size, p.y + skew, p.x + skew, p.y - size * 1.45, p.x + size, p.y - skew, p.x - skew, p.y + size], true)
          .fill({ color: p.color, alpha });
      } else g.ellipse(p.x, p.y, size, size * .55).fill({ color: p.color, alpha });
    }
  }
}

export function flashMark(g: Graphics, x: number, y: number, r: number, color: string, alpha = 1) {
  g.poly([x - r, y, x - r * .2, y - r * .19, x, y - r, x + r * .15, y - r * .16,
    x + r, y, x + r * .19, y + r * .22, x, y + r * .65, x - r * .19, y + r * .18], true)
    .fill({ color, alpha });
}

export function shockwave(g: Graphics, x: number, y: number, r: number, flatten: number, color: string, alpha: number) {
  g.ellipse(x, y, r, r * flatten).stroke({ color: C.ink, width: 7 * alpha + 1, alpha: .88 * alpha })
    .ellipse(x, y, r, r * flatten).stroke({ color, width: 4 * alpha + 1, alpha });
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
  g.poly([x, y, rx + dx, ry + dy, rx, ry, rx - dx, ry - dy], true)
    .fill({ color, alpha }).stroke({ color: C.ink, width: width > 6 ? 3 : 1, alpha });
  g.poly([x, y, rx + dx * .36, ry + dy * .36, rx - dx * .36, ry - dy * .36], true)
    .fill({ color: C.paperHi, alpha });
}

function flame(g: Graphics, x: number, y: number, h: number, w: number, alpha: number) {
  g.moveTo(x - w, y).quadraticCurveTo(x - w * 1.2, y - h * .45, x - w * .28, y - h * .7)
    .quadraticCurveTo(x - w * .4, y - h * .46, x, y - h * .49)
    .quadraticCurveTo(x + w * .5, y - h * .78, x + w * .12, y - h)
    .quadraticCurveTo(x + w * 1.51, y - h * .39, x + w, y).closePath()
    .fill({ color: '#e54825', alpha }).stroke({ color: C.ink, width: 3, alpha });
  g.moveTo(x - w * .48, y).quadraticCurveTo(x - w * .62, y - h * .25, x + w * .21, y - h * .52)
    .quadraticCurveTo(x + w * .09, y - h * .22, x + w * .49, y - h * .27).lineTo(x + w * .54, y).closePath()
    .fill({ color: '#ffcf6a', alpha });
}

export function lightning(g: Graphics, glow: Graphics, fromX: number, fromY: number, x: number, y: number,
  seed: number, width: number, alpha: number, simple: boolean) {
  const draw = (target: Graphics, color: string, stroke: number, opacity: number) => {
    target.moveTo(fromX, fromY);
    for (let j = 1; j < 9; j++) {
      const t = j / 9;
      target.lineTo(fromX + (x - fromX) * t + Math.sin(seed + j * 6.8) * (20 - 12 * t), fromY + (y - fromY) * t);
    }
    target.lineTo(x, y).stroke({ color, width: stroke, alpha: opacity, join: 'bevel' });
  };
  if (!simple) draw(glow, '#9a6cf2', width * 3.1, alpha * .32);
  draw(g, '#773abc', width + 3, alpha);
  draw(g, '#fff9ec', width, alpha);
  flashMark(g, x, y, width * 3, C.paperHi, alpha);
}
