import 'pixi.js/sprite-nine-slice';
import { Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import { C, clay, FONT_KAI, FONT_SANS, M, TIER, type Form } from '../../ui/theme.js';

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
export type Art = ReadonlyMap<string, Texture>;
export const MATERIALS = ['jade', 'honey', 'teal', 'ivory', 'red', 'seal', 'gilt', 'amethyst', 'ochre'] as const;
type Material = typeof MATERIALS[number];
let materials: Art | undefined;
export function useMaterials(art: Art | undefined) { materials = clay ? art : undefined; }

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
  const scale = unit / 3;
  const tile = new NineSliceSprite({ texture, leftWidth: 76, rightWidth: 76, topHeight: 76, bottomHeight: 76,
    width: box.w / scale + 24, height: box.h / scale + 24 });
  tile.scale.set(scale);
  tile.position.set(box.x - 4 * unit, box.y - 4 * unit);
  return parent.addChild(tile);
}

/** Soft contact shadow with a dense core, batched in the same mesh as the other shadows. */
export function contact(g: Graphics, x: number, y: number, rx: number, ry: number, strength = 1) {
  for (let i = 6; i > 0; i--) {
    const f = .42 + .11 * i;
    g.ellipse(x, y, rx * f, ry * f).fill({ color: '#513429', alpha: strength * (.15 - .018 * i) });
  }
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
    stroke: outline ? { color: clay && gold && size >= 20 ? '#854623' : C.ink,
      width: clay ? Math.min(width * .64, size * .16) : width, join: 'round' } : undefined,
    dropShadow: clay && kai ? { color: color === C.ink ? '#ffffff' : '#512f1a', alpha: outline ? .68 : .45,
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
  const { x, y, w, h } = r;
  const paper = inside === C.paper;
  if (clay) return ceramic(parent, r, paper ? 'ivory' : 'teal');
  const radius = Math.min(M.panelRadius, h * .34);
  const art = ink()
    .roundRect(x, y + 3, w, h, radius).fill(C.ink)
    .roundRect(x, y, w, h, radius).fill(paper ? '#e6b96b' : '#0e485c').stroke({ color: C.ink, width: 2.8 })
    .roundRect(x + 1, y + 1, w - 2, h - 6, radius - 1).fill(inside)
    .roundRect(x + 3, y + 3, w - 6, h - 10, radius - 3)
    .stroke({ color: paper ? C.paperHi : '#92ffea', alpha: paper ? .87 : .36, width: 2 });
  parent.addChild(art);
  return art;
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
    this.scale.set(1 - (clay ? .052 : .067) * amount);
    this.y = this.pivot.y + (clay ? 3.3 : 2.6) * amount;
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
  if (clay) ceramic(face, r, primary ? 'honey' : 'jade');
  else {
    const radius = Math.min(M.btnRadius + (h - 44) * .4, w * .37);
    const g = ink().roundRect(x, y + 2, w, h, radius).fill(primary ? '#cb5713' : '#086580')
      .stroke({ color: C.ink, width: 3 })
      .roundRect(x + 1, y, w - 2, h - 5, radius - 1).fill(primary ? '#ff9e18' : '#12aeae')
      .stroke({ color: C.ink, width: 2.7 })
      .roundRect(x + 3, y + 2, w - 6, h - 13, radius - 3).fill(primary ? '#ffd442' : '#36d6c0')
      .roundRect(x + 7, y + 4, w - 14, Math.max(7, h * .25), 9).fill({ color: '#fffdeb', alpha: .34 })
      .roundRect(x + 12, y + 5, Math.min(29, w * .19), 3.5, 2).fill('#fffde4')
      .circle(x + w - 14, y + h - 15, 2).fill({ color: '#fffde4', alpha: .62 });
    face.addChild(g);
  }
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

export function bubble(parent: Container, r: Box, value: string) {
  panel(parent, r, C.paper);
  label(parent, value, r.x + r.w / 2, r.y + 7, { size: 12, color: C.ink, wrap: r.w - 16 });
}

export function form(g: Graphics, x: number, y: number, r: number, style: Form, fill: string, line: string) {
  if (style === 'bamboo') {
    g.roundRect(x - r * .62, y - r, r * 1.24, r * 2, 4).fill(fill).stroke({ color: line, width: 2 });
    for (const offset of [-.72, .72]) g.moveTo(x - r * .61, y + r * offset).lineTo(x + r * .61, y + r * offset);
    g.stroke({ color: line, width: 1.5 });
  } else if (style === 'octagon') {
    g.regularPoly(x, y, r, 8, Math.PI / 8).fill(fill).stroke({ color: line, width: 2 });
    g.regularPoly(x, y, r * .8, 8, Math.PI / 8).stroke({ color: line, width: 1 });
  } else {
    g.circle(x, y, r).fill(fill).stroke({ color: line, width: 2 });
    if (style === 'engraved') {
      g.circle(x, y, r * .77).stroke({ color: line, width: 1 });
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        g.circle(x + Math.cos(a) * r * .88, y + Math.sin(a) * r * .88, 1).fill(line);
      }
    }
  }
  return g;
}

export function nodeMarker(parent: Container, p: Point, caption: string, status: 'walked' | 'open' | 'future',
  formName: Form, glyph = '') {
  const g = ink();
  const r = M.nodeR;
  const open = status === 'open', done = status === 'walked';
  const face = new PressFace(parent, { x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r });
  const fill = open ? C.cinnabar : done ? '#00a596' : C.paper;
  if (open) g.circle(p.x, p.y, r + 11).fill({ color: C.goldBtn, alpha: .38 })
    .circle(p.x, p.y, r + 8).stroke({ color: C.paperHi, width: 2 });
  if (clay && materials) {
    contact(g, p.x, p.y + 8, r + 5, r + 1);
    face.addChild(g);
    image(face, materials, open ? 'ui-active' : done ? 'ui-center' : 'ui-socket', p.x, p.y, 54, 54);
  } else {
    g.circle(p.x, p.y + 3, r + 3).fill(C.ink)
      .circle(p.x, p.y, r + 3).fill(open ? C.goldBtn : done ? '#68ffe0' : '#91cdc0')
      .stroke({ color: C.ink, width: 2.5 });
    form(g, p.x, p.y, r, formName, fill, C.ink);
    g.ellipse(p.x - 5, p.y - 14, 7, 2).fill({ color: C.paperHi, alpha: .7 });
    face.addChild(g);
  }
  if (glyph) {
    const color = clay && open ? C.cinnabarDeep : open || done ? C.paperHi : C.ink;
    const t = label(face, glyph, p.x, p.y, { size: formName === 'bamboo' ? 17 : 21, kai: true, color });
    t.anchor.y = .5;
  }
  label(face, caption, p.x, p.y + r + 6, { size: 15, kai: true, color: open ? C.gold : C.paperHi, outline: 5 });
  return face;
}

/** Map glyph per node, stamped inside its marker (UI-only single characters). */
export const NODE_GLYPH: Record<string, string> = {
  n1_firstFight: '斩', n2a_crowTide: '鸦', n2b_bannerHunt: '幡', n3_teahouse: '茶', n4_mountainLord: '君',
  n5_omen: '兆', n6a_fawn: '鹿', n6b_escort: '护', n7_eliteBreak: '破', n8_caveKing: '王',
  n9_harvest: '潮', n10_heartDemon: '心', n11_rest: '憩', n12_tribulation: '劫',
};

/** A tall bamboo divination slip with the lot name written vertically. */
export function bambooSlip(parent: Container, cx: number, top: number, w: number, h: number,
  name: string | null, double = false) {
  const left = cx - w / 2, radius = w * .31;
  const g = ink();
  if (clay && materials) {
    const slip = image(parent, materials, 'ui-slip', cx, top + h / 2, w, h);
    slip.width = w;
    slip.height = h;
  } else {
    g.roundRect(left, top, w, h, radius).fill('#cf6e1c').stroke({ color: C.ink, width: 3.5 })
      .roundRect(left + 2, top + 1, w - 5, h - 6, radius).fill('#ffcb51')
      .roundRect(left + w * .13, top + 4, w * .62, h - 12, radius * .8).fill('#ffe796')
      .roundRect(left + w * .13, top + 9, w * .08, h * .64, 3).fill(C.paperHi);
    for (const k of [.115, .86]) {
      g.roundRect(left, top + h * k, w, h * .045, 3).fill(C.cinnabar)
        .stroke({ color: '#a6431b', width: 1.5 });
    }
    g.circle(cx, top + h * .06, w * .085).fill('#974825');
    if (double) g.circle(cx, top + h * .06, w * .14).stroke({ color: C.cinnabar, width: 2 });
  }
  parent.addChild(g);
  if (name) {
    const size = Math.floor(Math.min(w * .5, (h * .64) / (name.length * 1.08)));
    const t = label(parent, name.split('').join('\n'), cx, top + h * .5, { size, kai: true, color: '#782f1e' });
    t.style.lineHeight = Math.ceil(size * 1.08);
    t.anchor.y = .5;
  } else g.regularPoly(cx, top + h * .27, w * .25, 4).fill(C.cinnabar);
  return g;
}

export function bambooCup(parent: Container) {
  const g = ink();
  if (clay && materials) {
    contact(g, 0, 97, 87, 12);
    parent.addChild(g);
    image(parent, materials, 'ui-cup', 0, -29, 181, 261);
    return;
  }
  g.ellipse(0, 86, 94, 16).fill({ color: C.ink, alpha: .28 })
    .roundRect(-67, -20, 134, 110, 25).fill('#aa2822').stroke({ color: C.ink, width: 5 })
    .roundRect(-61, -19, 112, 100, 22).fill('#fa4526')
    .roundRect(-51, 2, 21, 59, 9).fill('#ff8040')
    .roundRect(-46, 5, 6, 42, 3).fill('#ffbd7a');
  for (const by of [-28, 64]) {
    g.roundRect(-73, by, 146, 23, 10).fill('#e78a1e').stroke({ color: C.ink, width: 4 })
      .roundRect(-70, by + 2, 137, 13, 7).fill('#ffdb48')
      .roundRect(-58, by + 3, 48, 5, 3).fill('#fff8b7');
  }
  g.circle(0, 28, 33).fill(C.goldBtn).stroke({ color: C.ink, width: 4 })
    .circle(0, 28, 27).fill(C.cinnabarDeep).stroke({ color: C.gold, width: 3 });
  parent.addChild(g);
  label(parent, '福', 0, 28, { size: 37, kai: true, color: C.gold }).anchor.y = .5;
}

export function cloudRow(parent: Container, atlas: Art, count: number, area: Box) {
  return Array.from({ length: count }, (_, i) => {
    const spacing = area.w / Math.max(count, 1);
    return image(parent, atlas, 'fx-cloud', area.x + spacing * (i + .5),
      area.y + area.h * .5 + (i % 2 ? 5 : -5), Math.min(80, spacing + 6), area.h);
  });
}

const SECTOR = Math.PI * 2 / 3;
const NOTCH = .075;

/** Inset jade channel. The three gold dividers stay visible even when the seal is full. */
export function tierTrack(g: Graphics, r: number) {
  if (clay) g.circle(0, .6, r).stroke({ color: '#aa652f', width: 11.5 })
    .circle(0, -.4, r).stroke({ color: '#ffdf8c', width: 10.8 });
  g.circle(0, 0, r).stroke({ color: '#092333', width: clay ? 8.5 : 9.5 })
    .circle(0, .5, r).stroke({ color: clay ? '#20474c' : '#164157', width: 6.3 });
  if (clay) g.circle(0, 0, r - 2.8).stroke({ color: '#76c9b5', width: 1, alpha: .55 });
  for (let i = 0; i < 3; i++) {
    const a = i * SECTOR - Math.PI / 2;
    const x = Math.cos(a), y = Math.sin(a);
    g.moveTo(x * (r - 4), y * (r - 4)).lineTo(x * (r + 4), y * (r + 4))
      .stroke({ color: '#081e26', width: 5 })
      .moveTo(x * (r - 3.8), y * (r - 3.8)).lineTo(x * (r + 3.8), y * (r + 3.8))
      .stroke({ color: '#ffe5a2', width: 2.2 });
  }
}

/** Return the luminous end of the current segment for the foreground glint. */
export function tierRing(g: Graphics, r: number, chargeTiers: number) {
  let tip: Point | undefined;
  for (let i = 0; i < 3 && i < chargeTiers; i++) {
    const start = i * SECTOR - Math.PI / 2 + NOTCH;
    const end = start + (SECTOR - NOTCH * 2) * Math.min(1, chargeTiers - i);
    g.moveTo(r * Math.cos(start), r * Math.sin(start)).arc(0, 0, r, start, end)
      .stroke({ color: TIER[i + 1], width: 6 })
      .moveTo((r + 1.6) * Math.cos(start), (r + 1.6) * Math.sin(start)).arc(0, 0, r + 1.6, start, end)
      .stroke({ color: '#ffffe8', width: clay ? 1.6 : 1.1, alpha: .56 });
    tip = { x: r * Math.cos(end), y: r * Math.sin(end) };
  }
  return tip;
}

export function sealStamp(value: string, size: number) {
  const seal = new Container();
  const w = size * (value.length > 1 ? 1.58 : 1);
  if (clay) ceramic(seal, { x: -w / 2, y: -size / 2, w, h: size }, 'seal');
  else seal.addChild(ink().roundRect(-w / 2, -size / 2, w, size, 5).fill(C.cinnabar).stroke({ color: C.ink, width: 2 })
    .roundRect(-w / 2 + 2, -size / 2 + 2, w - 4, size - 4, 3).stroke({ color: C.gold, width: 1.4 }));
  const font = Math.min(size * (value.length > 1 ? .50 : .68), (w - 6) / value.length);
  const words = label(seal, value, 0, 0, { size: font, kai: true });
  words.anchor.y = .5;
  return seal;
}

export function card(parent: Container, atlas: Art, r: Box, copy: { name: string; desc: string; tag?: string },
  shape: Form, icon?: string, selected = false) {
  const face = new PressFace(parent, r);
  const { x, y, w, h } = r;
  const cx = x + w / 2;
  const accent = shape === 'octagon' ? '#ed7324' : shape === 'engraved' ? '#7862cf' : '#05a594';
  panel(face, r, C.paper);
  const header = Math.min(50, h * .18);
  const g = ink();
  if (clay) {
    ceramic(face, { x: x + 2, y: y + 2, w: w - 4, h: header },
      shape === 'octagon' ? 'ochre' : shape === 'engraved' ? 'amethyst' : 'teal');
  } else g.roundRect(x + 1.5, y + 1.5, w - 3, header, 15).fill(accent)
    .rect(x + 1.5, y + header - 14, w - 3, 16).fill(accent)
    .roundRect(x + 10, y + 4, w - 20, 4, 2).fill({ color: C.paperHi, alpha: .34 });
  if (selected) g.roundRect(x, y - 1, w, h + 1, M.panelRadius).stroke({ color: '#ffed4f', width: 5 });
  const diameter = Math.min(w - 17, h * .35);
  const cy = y + header + diameter * .58;
  if (clay) {
    contact(g, cx, cy + diameter * .41, diameter * .46, diameter * .106, .6);
  } else {
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, dx = Math.cos(a), dy = Math.sin(a);
      g.poly([cx, cy, cx + diameter * (.56 * dx - .08 * dy), cy + diameter * (.56 * dy + .08 * dx),
        cx + diameter * (.56 * dx + .08 * dy), cy + diameter * (.56 * dy - .08 * dx)], true).fill({ color: accent, alpha: .19 });
    }
    form(g, cx, cy, diameter * .46, shape, C.paperHi, accent);
  }
  face.addChild(g);
  const title = label(face, copy.name, cx, y + header / 2 + 2, { size: 18, kai: true, outline: !clay && 3 });
  title.anchor.y = .5;
  if (title.width > w - 9) title.scale.set((w - 9) / title.width);
  if (icon) image(face, atlas, icon, cx, cy, diameter, diameter);
  else label(face, copy.name[0], cx, cy, { size: diameter * .49, kai: true, color: accent }).anchor.y = .5;
  const tagY = y + h - 37;
  const bodyTop = cy + diameter * .59 + 3;
  const available = (copy.tag ? tagY - 3 : y + h - 13) - bodyTop;
  const body = label(face, copy.desc, cx, bodyTop, { size: h > 260 ? 16 : 14, color: C.ink, wrap: w - 15 });
  while (body.height > available && body.style.fontSize > 11) {
    body.style.fontSize -= 1;
    body.style.lineHeight = Math.ceil(body.style.fontSize * 1.28);
  }
  if (body.height > available) body.scale.set(available / body.height);
  body.y += Math.max(0, (available - body.height) / 2);
  if (copy.tag) {
    if (clay) ceramic(face, { x: x + 6, y: tagY, w: w - 12, h: 24 }, 'red');
    else face.addChild(ink().roundRect(x + 6, tagY, w - 12, 24, 11).fill('#ba3925'));
    const tag = label(face, copy.tag, cx, tagY + 12, { size: 13, kai: true });
    tag.anchor.y = .5;
    if (tag.width > w - 17) tag.scale.set((w - 17) / tag.width);
  }
  return face;
}

export function corners(g: Graphics, x: number, y: number, w: number, h: number, color: string, length = 9) {
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    const a = x + dx * w / 2;
    const b = y + dy * h / 2;
    g.moveTo(a - dx * length, b).lineTo(a, b).lineTo(a, b - dy * length);
  }
  g.stroke({ color, width: 2 });
}
