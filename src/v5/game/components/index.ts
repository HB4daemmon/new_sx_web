import 'pixi.js/sprite-nine-slice';
import { Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import { C, FONT_KAI, FONT_SANS } from './theme.js';
/**
 * Every UI Graphics is forced into the batcher. Pixi 8.12 (and 8.23) gives "auto" graphics with ≥400 vertices
 * their own GPU geometry and does not free those GL buffers on destroy, which leaked ~18 buffers per route-map build.
 */
export function ink() {
  const g = new Graphics();
  g.context.batchMode = 'batch';
  return g;
}

export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
export type Art = { get(id: string): Texture | undefined };
export const MATERIALS = ['jade', 'honey', 'teal', 'ivory', 'red', 'gilt'] as const;
type Material = typeof MATERIALS[number];
let materials: Art | undefined;
export function useMaterials(art: Art | undefined) { materials = art; }

/** Insets match the 3x moulds in export_clay.py. Only the flat centre stretches. */
export function ceramic(parent: Container, box: Box, material: Material) {
  const texture = materials?.get('mat-' + material);
  if (!texture) {
    // During first decode and network retry, no atlas exists yet.
    const { x, y, w, h } = box;
    return parent.addChild(ink().roundRect(x, y, w, h, 17).fill(material === 'honey' ? C.goldBtn : C.nightIn)
      .stroke({ color: C.gold, width: 1.25 }));
  }
  const unit = Math.min(1, box.h / 48, box.w / 48);
  // Web 原模具为 168 px，微信缩图维持相同的 56 逻辑像素和边距。
  const scale = unit * 56 / texture.width;
  const edge = texture.width * 76 / 168;
  const tile = new NineSliceSprite({ texture, leftWidth: edge, rightWidth: edge, topHeight: edge, bottomHeight: edge,
    width: (box.w + 8 * unit) / scale, height: (box.h + 8 * unit) / scale });
  tile.anchor.set(0, 0); // 图集默认中心锚点，九宫格坐标从左上角起算。
  tile.scale.set(scale);
  tile.position.set(box.x - 4 * unit, box.y - 4 * unit);
  return parent.addChild(tile);
}

export const contains = (r: Box, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export function label(parent: Container, value: string, x: number, y: number, {
  size = 16, color = C.paperHi as string, kai = false, align = 'center' as 'left' | 'center',
  wrap = 0, outline = false as boolean | number,
} = {}) {
  const width = typeof outline === 'number' ? outline : 4;
  const gold = color === C.gold;
  const text = new Text({ text: value, style: {
    fontFamily: kai ? FONT_KAI : FONT_SANS, fontSize: size, fill: color, align,
    fontWeight: kai ? 'bold' : 'normal', breakWords: true, wordWrap: wrap > 0,
    wordWrapWidth: wrap || 100, lineHeight: Math.ceil(size * 1.36),
    stroke: outline ? { color: gold && size >= 20 ? '#854623' : C.ink,
      width: Math.min(width * .64, size * .16), join: 'round' } : undefined,
    dropShadow: kai ? { color: color === C.ink ? '#ffffff' : '#512f1a', alpha: outline ? .68 : .45,
      blur: outline ? 2 : 1, angle: Math.PI / 2, distance: Math.max(1, size * .066) } : undefined,
  } });
  text.anchor.set(align === 'left' ? 0 : 0.5, 0);
  text.position.set(x, y);
  parent.addChild(text);
  return text;
}

export function image(parent: Container, atlas: Art, id: string, x: number, y: number, w: number, h: number, cover = false) {
  const texture = atlas.get(id);
  if (!texture) throw new Error(`Missing game art: ${id}`);
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5);
  sprite.position.set(x, y);
  sprite.scale.set((cover ? Math.max : Math.min)(w / texture.orig.width, h / texture.orig.height));
  parent.addChild(sprite);
  return sprite;
}

export function panel(parent: Container, r: Box, inside: string = C.nightIn) {
  return ceramic(parent, r, inside === C.paper ? 'ivory' : 'teal');
}

/** A dedicated inner transform keeps press feedback independent of animation and logical hit boxes. */
export class PressFace extends Container {
  private sheen?: Graphics;
  constructor(parent: Container, private box: Box) {
    super();
    parent.addChild(this);
    this.pivot.set(box.x + box.w / 2, box.y + box.h / 2);
    this.position.copyFrom(this.pivot);
  }

  press(amount: number, sweep: number) {
    this.scale.set(1 - .052 * amount);
    this.y = this.pivot.y + 3.3 * amount;
    if (!this.sheen) this.sheen = this.addChild(ink());
    sweepLight(this.sheen, this.box, sweep);
  }
}

/** A white glint travelling within the inset rectangle. */
export function sweepLight(g: Graphics, box: Box, t: number) {
  g.clear();
  if (t <= 0 || t >= 1) return;
  const { x, y, w, h } = box;
  const a = Math.min(w * .15, 16), b = Math.min(h * .16, 14);
  const px = x + a + (w - a * 2) * t;
  const d = Math.min(a, w * .11);
  g.poly([px, y + b, px + d, y + b, px, y + h - b, px - d, y + h - b], true)
    .fill({ color: '#ffffff', alpha: .38 * Math.sin(t * Math.PI) });
}

export function pop(t: number) {
  const left = 1 - Math.max(0, Math.min(1, t));
  return 1 + left * left * (1.75 - 2.75 * left);
}

export function button(parent: Container, r: Box, value: string, primary: boolean) {
  const { x, y, w, h } = r;
  const face = new PressFace(parent, r);
  ceramic(face, r, primary ? 'honey' : 'jade');
  const twoLines = value.includes('\n');
  const size = twoLines ? 13 : w >= 150 ? (h >= 50 ? 22 : 18) : Math.min(17, Math.floor((w - 12) / value.length));
  const title = label(face, value, x + w / 2, y + h / 2 - 2, {
    size, color: primary ? '#763315' : C.ink, kai: true,
  });
  title.anchor.y = .5;
  if (title.width > w - 14) title.scale.set((w - 14) / title.width);
  return face;
}

/** A small rule flanking a heading, with clear space reserved for the type. */
export function rule(parent: Container, cx: number, y: number, gap: number, span: number) {
  const g = ink();
  for (const side of [-1, 1]) {
    g.moveTo(cx + side * gap, y).lineTo(cx + side * span, y).stroke({ color: C.gold, width: 1, alpha: .68 });
    g.regularPoly(cx + side * gap, y, 3, 4).fill(C.gold);
  }
  parent.addChild(g);
}

export function starShape(g: Graphics, x: number, y: number, r: number) {
  const points: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .46 : r;
    points.push(x + d * Math.cos(a), y + d * Math.sin(a));
  }
  return g.poly(points, true);
}

export function text(parent: Container, value: string, x: number, y: number, size: number, color = C.paperHi,
  maxWidth = 355, bold = true, outline = false, wrap = 0) {
  const t = label(parent, value, x, y, { size, color, kai: bold, outline, wrap });
  t.anchor.y = .5;
  if (t.width > maxWidth) t.scale.set(maxWidth / t.width);
  return t;
}

export interface Control extends Box {
  id: string; face: PressFace; action: () => void; disabled: boolean; pressed?: boolean;
}

// 一套命中矩形同时给平台触控、按压反馈和可达性测试使用。
export class Screen {
  readonly root = new Container();
  controls: Control[] = [];
  animate?: (clock: number, dt: number) => void;
  private held?: Control;

  clear() {
    this.held = this.animate = undefined;
    this.controls = [];
    for (const child of this.root.removeChildren()) child.destroy({ children: true });
  }
  add(id: string, rect: Box, face: PressFace, action: () => void, disabled = false, pressed?: boolean) {
    const control = { id, ...rect, face, action, disabled, pressed };
    this.controls.push(control);
    return control;
  }
  button(id: string, caption: string, rect: Box, action: () => void, primary = false, disabled = false, pressed?: boolean) {
    const face = button(this.root, rect, caption, primary);
    if (disabled) face.alpha = .63;
    return this.add(id, rect, face, action, disabled, pressed);
  }
  pressing(face: PressFace) { return this.held?.face === face; }
  press(p: Point) {
    const target = this.controls.find(c => contains(c, p));
    if (target && !target.disabled) {
      this.held = target;
      target.face.press(1, .52);
    }
    return !!target;
  }
  release(p?: Point) {
    const c = this.held;
    this.held = undefined;
    if (!c) return;
    c.face.press(0, 0);
    if (p && !c.disabled && contains(c, p)) return c.action;
  }
}
