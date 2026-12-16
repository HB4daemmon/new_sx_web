import { Container, Sprite } from 'pixi.js';
import type { Art } from '../game/components/index.js';

/** A single falloff texture, tinted per contact. The pool never grows in a chain reaction.
 *  Additive light washes out the matte clay, so every light is drawn at half strength. */
const STRENGTH = .5;
export class Lights {
  readonly root = new Container();
  private readonly sprites: Sprite[];
  private count = 0;

  constructor(atlas: Art, capacity: number) {
    const texture = atlas.get('fx-light')!;
    this.sprites = Array.from({ length: capacity }, () => {
      const light = this.root.addChild(new Sprite(texture));
      light.anchor.set(.5);
      light.blendMode = 'add';
      light.visible = false;
      return light;
    });
  }

  clear() {
    while (this.count) this.sprites[--this.count].visible = false;
  }

  add(x: number, y: number, rx: number, ry: number, color: string, alpha: number, angle = 0) {
    if (this.count === this.sprites.length || alpha <= .01) return;
    const light = this.sprites[this.count++];
    light.visible = true;
    light.tint = color;
    light.alpha = Math.min(1, alpha) * STRENGTH;
    light.position.set(x, y);
    light.scale.set(2 * rx / light.texture.width, 2 * ry / light.texture.height);
    light.rotation = angle;
  }
}
