import { Container, Sprite, type Graphics } from 'pixi.js';
import type { Art } from '../game/components/index.js';
import { C } from '../ui/theme.js';
import type { Lights } from './lights.js';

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

/** Project a spinning pattern onto the road by flattening its parent, not the rotating sprite. */
export class Sigils {
  readonly root = new Container();
  private readonly pool: { plane: Container; ring: Sprite }[];
  private used = 0;

  constructor(atlas: Art, capacity: number) {
    this.pool = Array.from({ length: capacity }, () => {
      const plane = this.root.addChild(new Container());
      const ring = plane.addChild(new Sprite(atlas.get('fx-sigil')!));
      ring.anchor.set(.5);
      ring.blendMode = 'add';
      plane.visible = false;
      return { plane, ring };
    });
  }

  clear() {
    while (this.used) this.pool[--this.used].plane.visible = false;
  }

  show(x: number, y: number, radius: number, aspect: number, angle: number, color: string, alpha: number) {
    if (alpha < .025 || this.used === this.pool.length) return;
    const { plane, ring } = this.pool[this.used++];
    plane.visible = true;
    plane.position.set(x, y);
    plane.scale.set(1, aspect);
    ring.scale.set(radius * 2 / ring.texture.width);
    ring.rotation = angle;
    ring.tint = color;
    ring.alpha = Math.min(1, alpha);
  }
}

type Cast = { x: number; y: number; radius: number; age: number; delay: number; color: string; sealed: boolean };

/** Keep only two recent origins, even for a volley with many victims. */
export class SpellCircles {
  readonly sigils: Sigils;
  private readonly casts: Cast[] = Array.from({ length: 2 }, () =>
    ({ x: 0, y: 0, radius: 0, age: 1, delay: 0, color: '', sealed: false }));
  private next = 0;
  constructor(atlas: Art) { this.sigils = new Sigils(atlas, 4); }

  open(x: number, y: number, radius: number, color: string, delay: number, sealed: boolean) {
    const cast = this.casts[this.next];
    this.next = (this.next + 1) % this.casts.length;
    Object.assign(cast, { x, y, radius, color, delay, sealed, age: 0 });
  }

  draw(dt: number, simple: boolean, ink: Graphics, glow: Graphics, lights: Lights, budget: ParticleBudget) {
    this.sigils.clear();
    for (const cast of this.casts) {
      if (cast.age >= .7) continue;
      cast.age += dt;
      if (simple || cast.age >= .7) continue;
      const { x, y, color, age, delay, sealed } = cast;
      const t = age / .7, hit = Math.max(0, age - delay);
      const open = 1 - (1 - Math.min(1, age / .115)) ** 3;
      const r = cast.radius * (.35 + open * .65 + .12 * t);
      const fade = Math.min(1, (1 - t) * 1.65);
      const flash = Math.max(0, 1 - hit / .19) * Math.min(1, hit / .035);
      this.sigils.show(x, y, r, .39, t * .93, color, fade * .96);
      this.sigils.show(x, y, r * .62, .39, -t * 1.55, sealed ? '#ff6941' : C.gold, fade * .76);
      lights.add(x, y, r * 1.48, r * .54, color, .37 * fade);
      lights.add(x, y, r * 1.27, 11, '#ffffed', flash);
      if (flash > 0) {
        glow.poly([x - r * 1.38, y, x, y - 3, x + r * 1.38, y, x, y + 2], true)
          .fill({ color: C.gold, alpha: flash });
      }
      if (sealed) {
        const u = Math.min(1, hit / .49);
        const edge = r * (.95 + .48 * (1 - (1 - u) ** 3));
        const strength = (1 - u) * open;
        // A cinnabar rim and tumbling talisman fragments mark a deliberate seal break.
        ink.ellipse(x, y, edge, edge * .39).stroke({ color: '#e83722', width: 4 * strength + .3, alpha: strength });
        glow.ellipse(x, y, edge, edge * .39).stroke({ color: '#ff4221', width: 14, alpha: .36 * strength });
        const scraps = budget.take(16);
        for (let j = 0; j < scraps; j++) {
          const a = j * 2.4 + u * .39;
          const px = x + Math.cos(a) * edge * (.7 + j % 3 * .13);
          const py = y + Math.sin(a) * edge * .38 - (u - u * u) * (120 + j % 6 * 70);
          const angle = a + u * 9, dx = Math.cos(angle) * 7, dy = Math.sin(angle) * 7;
          const tilt = .4 * Math.sin(j + u * 12);
          ink.poly([px - dx, py - dy, px - dy * tilt, py + dx * tilt, px + dx, py + dy,
            px + dy * tilt, py - dx * tilt], true).fill({ color: '#f53b21', alpha: strength })
            .moveTo(px - dx, py - dy).lineTo(px - dy * tilt, py + dx * tilt)
            .stroke({ color: C.gold, width: 1, alpha: strength });
        }
      }
      // Luminous dust rises off the outer glyphs in staggered waves.
      const count = budget.take(sealed ? 34 : 22);
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + t * .93;
        const u = (t * 1.7 + i * .38) % 1;
        const px = x + Math.cos(a) * r * (.8 + u * .19);
        const py = y + Math.sin(a) * r * .36 - u * u * (28 + i % 7 * 8);
        const length = 2 + (i % 5) * (1 + flash);
        glow.moveTo(px, py).lineTo(px + 1 - u, py + length)
          .stroke({ color: i % 3 ? color : C.gold, width: i % 3 ? 1.4 : 2.1, alpha: Math.sin(u * Math.PI) * fade });
      }
    }
  }
}
