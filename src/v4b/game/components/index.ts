import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { C, FONT_KAI, FONT_SANS, M, TIER, type Form } from '../../ui/theme.js';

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
export const contains = (r: Box, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export function label(parent: Container, value: string, x: number, y: number, {
  size = 16, color = C.paperHi as string, kai = false, align = 'center' as 'left' | 'center',
  wrap = 0, outline = false as boolean | number,
} = {}) {
  const text = new Text({ text: value, style: {
    fontFamily: kai ? FONT_KAI : FONT_SANS, fontSize: size, fill: color, align,
    fontWeight: kai ? 'bold' : 'normal', breakWords: true, wordWrap: wrap > 0,
    wordWrapWidth: wrap || 100, lineHeight: Math.ceil(size * 1.36),
    stroke: outline ? { color: C.ink, width: typeof outline === 'number' ? outline : 4, join: 'round' } : undefined,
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
  const art = ink()
    .roundRect(x, y + 3, w, h, 9).fill({ color: C.ink, alpha: .65 })
    .roundRect(x, y, w, h, 9).fill(paper ? '#f7edd6' : inside === C.nightIn ? '#211e2c' : inside)
    .stroke({ color: paper ? '#a37a46' : '#947553', width: 1.2 })
    .roundRect(x + 3, y + 3, w - 6, h - 6, 6).stroke({ color: paper ? '#b9915d' : C.gold, alpha: .24, width: 1 });
  parent.addChild(art);
  return art;
}

export function button(parent: Container, r: Box, value: string, primary: boolean) {
  const { x, y, w, h } = r;
  const wide = w >= 150;
  const g = ink().roundRect(x, y + 3, w, h, 7).fill(primary ? '#621d21' : C.ink)
    .roundRect(x, y, w, h, 7).fill(primary ? '#ad3026' : '#302939')
    .stroke({ color: primary ? '#ffc37e' : '#ad9068', width: 1.3 });
  if (wide) {
    g.roundRect(x + 4, y + 4, w - 8, h - 8, 4).stroke({ color: C.gold, width: 1, alpha: primary ? .45 : .18 });
    for (const side of [-1, 1]) g.regularPoly(x + w / 2 + side * (w / 2 - 17), y + h / 2, 3.5, 4).fill(C.gold);
  }
  parent.addChild(g);
  const twoLines = value.includes('\n');
  const size = twoLines ? 13 : wide ? (h >= 50 ? 21 : 18) : Math.min(16, Math.floor((w - 8) / value.length));
  const title = label(parent, value, x + w / 2, y + h / 2, { size, color: primary ? C.paperHi : C.gold, kai: true });
  title.anchor.y = .5;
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
  // soft ink halo so markers read on the busy scroll painting
  g.circle(p.x, p.y + 2, r + 7).fill({ color: C.ink, alpha: status === 'future' ? .35 : .55 });
  const fill = status === 'open' ? C.cinnabarDeep : status === 'walked' ? C.ink : C.paper;
  const line = status === 'future' ? C.nightLine : C.ink;
  form(g, p.x, p.y, r, formName, fill, line);
  if (status === 'open') {
    g.circle(p.x, p.y, r + 5).stroke({ color: C.gold, width: 2 });
    g.circle(p.x, p.y, r + 9).stroke({ color: C.cinnabar, width: 1.5, alpha: .7 });
  }
  if (status === 'walked') g.circle(p.x, p.y, r - 3).stroke({ color: C.goldBtn, width: 1.5, alpha: .8 });
  parent.addChild(g);
  if (glyph) {
    const color = status === 'open' ? C.paperHi : status === 'walked' ? C.goldBtn : C.ink;
    const t = label(parent, glyph, p.x, p.y, { size: formName === 'bamboo' ? 15 : 17, kai: true, color });
    t.anchor.y = .5;
  }
  label(parent, caption, p.x, p.y + r + 5, { size: 14, kai: true, color: status === 'future' ? C.mist : C.paperHi, outline: true });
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
  const g = ink();
  g.roundRect(cx - w / 2 + 3, top + 4, w, h, 6).fill(C.ink);
  g.roundRect(cx - w / 2, top, w, h, 6).fill(C.paper).stroke({ color: C.ink, width: 2.5 });
  for (const k of [.06, .94]) g.rect(cx - w / 2 + 3, top + h * k - 2, w - 6, 4).fill({ color: C.nightLine, alpha: .55 });
  for (const k of [.3, .62]) g.moveTo(cx - w / 2 + 2, top + h * k).lineTo(cx + w / 2 - 2, top + h * k)
    .stroke({ color: C.nightLine, width: 1, alpha: .6 });
  g.moveTo(cx - w * .22, top + h * .1).lineTo(cx - w * .22, top + h * .9).stroke({ color: C.nightLine, width: 1, alpha: .25 });
  if (double) for (const rr of [w * .34, w * .27]) g.circle(cx, top + h * .17, rr).stroke({ color: C.ink, width: 1.5 });
  parent.addChild(g);
  if (name) {
    const size = Math.floor(Math.min(w * .5, (h * .68) / (name.length * 1.08)));
    const t = label(parent, name.split('').join('\n'), cx, top + h * .5, { size, kai: true, color: C.ink });
    t.style.lineHeight = Math.ceil(size * 1.08);
    t.anchor.y = .5;
  } else {
    const t = label(parent, '?', cx, top + h * .5, { size: w * .5, kai: true, color: C.nightLine });
    t.anchor.y = .5;
  }
  return g;
}

export function cloudRow(parent: Container, atlas: Art, count: number, area: Box) {
  return Array.from({ length: count }, (_, i) => {
    const spacing = area.w / Math.max(count, 1);
    return image(parent, atlas, 'fx-cloud', area.x + spacing * (i + .5),
      area.y + area.h * .5 + (i % 2 ? 5 : -5), Math.min(80, spacing + 6), area.h);
  });
}

export function tierRing(g: Graphics, x: number, y: number, r: number, chargeTiers: number) {
  const sector = Math.PI * 2 / 3;
  const full = chargeTiers >= 3;
  g.circle(x, y, r).stroke({ color: C.ink, width: 9 });
  for (let i = 0; i < 3; i++) {
    const start = i * sector - Math.PI / 2 + .06;
    const progress = Math.min(1, chargeTiers - i);
    const arc = (fraction: number, color: string) => {
      const end = start + (sector - .12) * fraction;
      g.moveTo(x + r * Math.cos(start), y + r * Math.sin(start)).arc(x, y, r, start, end)
        .stroke({ color, width: 5.5 });
      return end;
    };
    if (!full) arc(1, '#484054');
    if (progress <= 0) continue;
    const end = arc(progress, full ? TIER[3] : TIER[i + 1]);
    if (progress < 1) g.circle(x + r * Math.cos(end), y + r * Math.sin(end), 3).fill(C.paperHi);
  }
  if (full) g.circle(x, y, r + 4).stroke({ color: C.gold, width: 2 });
}

export function sealStamp(value: string, size: number) {
  const seal = new Container();
  const w = size * (value.length > 1 ? 1.58 : 1);
  seal.addChild(ink().roundRect(-w / 2, -size / 2, w, size, 5).fill(C.cinnabarDeep)
    .roundRect(-w / 2 + 4, -size / 2 + 4, w - 8, size - 8, 3).stroke({ color: C.paper, width: 2 }));
  const font = Math.min(size * (value.length > 1 ? .50 : .68), (w - 14) / value.length);
  const words = label(seal, value, 0, 0, { size: font, kai: true });
  words.anchor.y = .5;
  return seal;
}

export function card(parent: Container, atlas: Art, r: Box, copy: { name: string; desc: string; tag?: string },
  shape: Form, icon?: string, selected = false) {
  panel(parent, r, C.paper);
  const cx = r.x + r.w / 2;
  const g = form(ink(), cx, r.y + 25, 18, shape, C.paperHi, C.nightLine);
  if (selected) g.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, M.panelRadius).stroke({ color: C.cinnabarDeep, width: 3 });
  parent.addChild(g);
  if (icon) image(parent, atlas, icon, cx, r.y + 25, 39, 39);
  else label(parent, copy.name[0], cx, r.y + 11, { size: 20, kai: true, color: C.cinnabarDeep });
  label(parent, copy.name, cx, r.y + 47, { size: 14, kai: true, color: C.ink });
  const tagY = r.y + r.h - 17;
  const available = Math.min(46, (copy.tag ? tagY - 3 : r.y + r.h - 5) - (r.y + 66));
  const body = label(parent, copy.desc, cx, r.y + 66, { size: 13, color: C.ink, wrap: r.w - 12 });
  while (body.height > Math.min(available, 3 * body.style.lineHeight) && body.style.fontSize > 11) {
    body.style.fontSize -= 1;
    body.style.lineHeight = Math.ceil(body.style.fontSize * 1.28);
  }
  if (copy.tag) {
    parent.addChild(ink().roundRect(r.x + 6, tagY - 2, r.w - 12, 16, 4).fill(C.cinnabarDeep));
    label(parent, copy.tag, cx, tagY - 1, { size: 11, color: C.paperHi, kai: true });
  }

}

export function corners(g: Graphics, x: number, y: number, w: number, h: number, color: string, length = 9) {
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    const a = x + dx * w / 2;
    const b = y + dy * h / 2;
    g.moveTo(a - dx * length, b).lineTo(a, b).lineTo(a, b - dy * length);
  }
  g.stroke({ color, width: 2 });
}
