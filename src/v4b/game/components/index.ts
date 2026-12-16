import 'pixi.js/sprite-nine-slice';
import { Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import { COPY } from '../../content/copy.js';
import type { ArtCopy, TagTone } from '../../content/copy-schema.js';
import { C, FONT_KAI, FONT_SANS, M, PASSIVE_TONE, TIER, TIER_APEX, type Form } from '../../ui/theme.js';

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

export type Keyword = Pick<ArtCopy, 'tag' | 'tagTone'>;
const tones: Record<TagTone, [string, string]> = {
  dmg: ['#b82d25', '#fff5d6'], ctrl: ['#1c6b8c', '#dffbff'],
  guard: ['#1c7a52', '#e3ffef'], buff: ['#69439e', '#f5e6ff'],
};

/** Fixed size so changing equipment never shifts the wheel or its touch targets. */
export function keyword(parent: Container, x: number, y: number, initial?: Keyword) {
  const root = parent.addChild(new Container());
  root.position.set(x, y);
  const plate = root.addChild(ink());
  const text = label(root, '', 0, 0, { size: 12 });
  text.style.lineHeight = 15;
  text.style.fontWeight = 'bold';
  text.anchor.y = .5;
  function set(value?: Keyword) {
    root.visible = !!value;
    if (!value) return;
    const [fill, color] = tones[value.tagTone];
    plate.clear().roundRect(-16.5, -7, 33, 14, 7).fill(fill).stroke({ color, width: 1, alpha: .88 });
    text.style.fill = color;
    text.text = value.tag;
  }
  set(initial);
  return { root, text, set };
}

export function runeIcon(parent: Container, x: number, y: number, size: number, name: string) {
  const crest = parent.addChild(new Container());
  crest.position.set(x, y);
  crest.scale.set(size / 40);
  crest.addChild(ink().regularPoly(0, 0, 19, 6).fill('#69439e').stroke({ color: C.goldBtn, width: 2 })
    .regularPoly(0, 0, 14, 6).stroke({ color: '#d4b6ff', width: 1 }));
  label(crest, name[0], 0, 0, { size: 17, kai: true, color: C.gold }).anchor.y = .5;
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

export function bubble(parent: Container, r: Box, value: string) {
  panel(parent, r, C.paper);
  label(parent, value, r.x + r.w / 2, r.y + 7, { size: 12, color: C.ink, wrap: r.w - 16 });
}

/** A tall bamboo divination slip with the lot name written vertically. */
export function bambooSlip(parent: Container, cx: number, top: number, w: number, h: number,
  name: string | null, double = false) {
  const g = ink();
  const slip = image(parent, materials!, 'ui-slip', cx, top + h / 2, w, h);
  slip.width = w;
  slip.height = h;
  if (double) g.circle(cx, top + h * .06, w * .14).stroke({ color: C.cinnabar, width: 2 });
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
  contact(g, 0, 97, 87, 12);
  parent.addChild(g);
  image(parent, materials!, 'ui-cup', 0, -29, 181, 261);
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

export function tierTrack(g: Graphics, r: number, maxTier: 1 | 2 | 3 = 3, locks = true) {
  g.circle(0, .6, r).stroke({ color: '#523f34', width: 11.5 })
    .circle(0, 0, r).stroke({ color: '#10212c', width: 10, alpha: .88 });
  for (let i = 0; i < 3; i++) {
    const a = i * SECTOR - Math.PI / 2;
    if (i < maxTier) {
      g.moveTo(r * Math.cos(a), r * Math.sin(a)).arc(0, 0, r, a, a + SECTOR)
        .stroke({ color: '#ffdf8c', width: 10.8 })
        .moveTo(r * Math.cos(a), r * Math.sin(a)).arc(0, 0, r, a, a + SECTOR)
        .stroke({ color: '#164b51', width: 8.5 })
        .moveTo(r * Math.cos(a), r * Math.sin(a)).arc(0, 0, r, a, a + SECTOR)
        .stroke({ color: TIER[i + 1], width: 5.5, alpha: .32 });
    } else {
      // Stone pins flank the brass lock in the middle of each closed sector.
      for (let j = 1; j < 8; j++) {
        const angle = a + j * SECTOR / 8;
        const x = r * Math.cos(angle), y = r * Math.sin(angle);
        if (j === 4) {
          // The brass lock is a loadout detail; in battle the closed sector shows its stone pins only.
          if (!locks) continue;
          g.moveTo(x - 2, y).lineTo(x - 2, y - 2).arc(x, y - 2, 2, Math.PI, 2 * Math.PI)
            .lineTo(x + 2, y).stroke({ color: '#c9ac77', width: 1.2 })
            .roundRect(x - 3.3, y - 1, 6.6, 5, 1.2).fill('#c9ac77').circle(x, y + 1, .9).fill(C.ink);
        } else g.circle(x, y, 1).fill({ color: '#a3b2ae', alpha: .54 });
      }
    }
  }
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
export function tierRing(g: Graphics, r: number, chargeTiers: number, maxTier: 1 | 2 | 3 = 3) {
  let tip: Point | undefined;
  for (let i = 0; i < maxTier && i < chargeTiers; i++) {
    const start = i * SECTOR - Math.PI / 2 + NOTCH;
    const end = start + (SECTOR - NOTCH * 2) * Math.min(1, chargeTiers - i);
    g.moveTo(r * Math.cos(start), r * Math.sin(start)).arc(0, 0, r, start, end)
      .stroke({ color: TIER[i + 1], width: 6 })
      .moveTo((r + 1.6) * Math.cos(start), (r + 1.6) * Math.sin(start)).arc(0, 0, r + 1.6, start, end)
      .stroke({ color: '#ffffe8', width: 1.6, alpha: .56 });
    tip = { x: r * Math.cos(end), y: r * Math.sin(end) };
  }
  if (tip && chargeTiers >= maxTier) {
    g.circle(tip.x, tip.y, 10).fill({ color: TIER[maxTier], alpha: .38 })
      .circle(tip.x, tip.y, 5.5).fill(C.gold).circle(tip.x, tip.y, 3.5).fill(C.paperHi);
  }
  return tip;
}

/** Passive (蓄势) channel: one continuous jade groove with a thin jade bevel, no tier dividers. */
export function passiveTrack(g: Graphics, r: number) {
  g.circle(0, .6, r).stroke({ color: '#aa652f', width: 11.5 })
    .circle(0, -.4, r).stroke({ color: '#ffdf8c', width: 10.8 })
    .circle(0, 0, r).stroke({ color: '#092333', width: 8.5 })
    .circle(0, .5, r).stroke({ color: '#20474c', width: 6.3 })
    .circle(0, 0, r + 5.2).stroke({ color: PASSIVE_TONE.bevel, width: 1.3, alpha: .8 });
}

/** Passive colour band: 1–2 青 / 3–4 金 / 5–7 朱 / 8+ 朱 with the gold apex edge. */
export const passiveBand = (tier: number) => TIER[tier >= 5 ? 3 : tier >= 3 ? 2 : tier >= 1 ? 1 : 0];

/** One loop per tier: progress ∈ [0, 1) of the current tier. Returns the luminous tip. */
export function passiveRing(g: Graphics, r: number, progress: number, tier: number, seconds: number,
  dash?: { from: number; to: number }) {
  const start = -Math.PI / 2;
  const color = passiveBand(Math.max(1, tier));
  const end = start + Math.PI * 2 * Math.max(0, Math.min(.999, progress));
  // A completed band stays faintly visible beneath the new loop so the colour stage reads at a glance.
  if (tier > 0) g.circle(0, 0, r).stroke({ color: passiveBand(tier), width: 6, alpha: .28 });
  if (progress > 0) {
    g.moveTo(r * Math.cos(start), r * Math.sin(start)).arc(0, 0, r, start, end).stroke({ color, width: 6 })
      .moveTo((r + 1.6) * Math.cos(start), (r + 1.6) * Math.sin(start)).arc(0, 0, r + 1.6, start, end)
      .stroke({ color: '#ffffe8', width: 1.6, alpha: .56 });
  }
  if (tier >= 8) {
    g.circle(0, 0, r + 4).stroke({ color: TIER_APEX.edge, width: 1.4 })
      .circle(0, 0, r - 4).stroke({ color: TIER_APEX.edge, width: 1.1, alpha: .8 });
    const glint = start + (seconds * 2.4 % 1) * Math.PI * 2;
    g.moveTo(r * Math.cos(glint), r * Math.sin(glint)).arc(0, 0, r, glint, glint + .55)
      .stroke({ color: TIER_APEX.glint, width: 3, alpha: .85 });
  }
  if (dash && dash.to > dash.from) {
    // 朱砂虚线：从门槛到端点，直接告诉玩家还剩多少缓冲。
    const a0 = start + Math.PI * 2 * dash.from, a1 = start + Math.PI * 2 * dash.to;
    for (let a = a0; a < a1; a += .32) {
      const b = Math.min(a1, a + .17);
      g.moveTo((r + 6.5) * Math.cos(a), (r + 6.5) * Math.sin(a)).arc(0, 0, r + 6.5, a, b)
        .stroke({ color: PASSIVE_TONE.warn, width: 2.4 });
    }
  }
  return progress > 0 ? { x: r * Math.cos(end), y: r * Math.sin(end) } : undefined;
}

/** Three gold clay stars at 7, 6 and 5 o'clock for the 3 / 5 / 8 milestones. */
export const STAR_ANGLES = [Math.PI * 2 / 3, Math.PI / 2, Math.PI / 3] as const;
export function starShape(g: Graphics, x: number, y: number, r: number) {
  const points: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .46 : r;
    points.push(x + d * Math.cos(a), y + d * Math.sin(a));
  }
  return g.poly(points, true);
}
export function milestoneStars(g: Graphics, r: number, lit: readonly boolean[], pops: readonly number[], blink = -1,
  seconds = 0, breaking: readonly number[] = [1, 1, 1]) {
  STAR_ANGLES.forEach((angle, i) => {
    const x = r * Math.cos(angle), y = r * Math.sin(angle);
    const bounce = pops[i] < .3 ? Math.sin(Math.PI * pops[i] / .3) * .45 : 0;
    const size = 5.2 * (1 + bounce);
    if (breaking[i] < .3) {
      // 跌破里程碑：黏土星碎成两半掉下（0.3 秒）。
      const t = breaking[i] / .3, fall = 14 * t * t, spread = 5 * t;
      g.poly([x - spread - 4, y + fall - 4, x - spread, y + fall + 4, x - spread - 1, y + fall - 5], true)
        .fill({ color: PASSIVE_TONE.star, alpha: 1 - t })
        .poly([x + spread + 4, y + fall - 4, x + spread, y + fall + 4, x + spread + 1, y + fall - 5], true)
        .fill({ color: PASSIVE_TONE.star, alpha: 1 - t });
    }
    const flashing = i === blink && Math.sin(seconds * Math.PI * 6) > 0;
    if (lit[i]) {
      starShape(g, x, y + .8, size + 1.2).fill({ color: '#7a4a17', alpha: .55 });
      starShape(g, x, y, size).fill(flashing ? PASSIVE_TONE.warn : PASSIVE_TONE.star).stroke({ color: '#fff7c8', width: 1, alpha: .9 });
      g.circle(x - 1.4, y - 1.6, 1.2).fill({ color: '#ffffff', alpha: .8 });
    } else {
      starShape(g, x, y, size).fill({ color: '#3b2c1e', alpha: .35 }).stroke({ color: PASSIVE_TONE.starOff, width: 1.2 });
    }
  });
}

export function sealStamp(value: string, size: number, tone: 'seal' | 'jade' = 'seal') {
  const seal = new Container();
  const w = size * (value.length > 1 ? 1.58 : 1);
  const jade = tone === 'jade';
  ceramic(seal, { x: -w / 2, y: -size / 2, w, h: size }, jade ? 'jade' : 'seal');
  if (jade) seal.addChild(ink().roundRect(-w / 2 + 2.5, -size / 2 + 2.5, w - 5, size - 5, 4)
    .stroke({ color: PASSIVE_TONE.sealEdge, width: 1.2, alpha: .7 }));
  const font = Math.min(size * (value.length > 1 ? .50 : .68), (w - 6) / value.length);
  const words = label(seal, value, 0, 0, { size: font, kai: true });
  words.anchor.y = .5;
  return seal;
}

export function cardDetailRect(r: Box): Box {
  return { x: r.x + r.w - 36, y: r.y + 4, w: 32, h: 32 };
}

/** The same inset clay button is used on a picker card and a loadout row. */
export function detailButton(parent: Container, hit: Box) {
  const x = hit.x + hit.w / 2, y = hit.y + hit.h / 2;
  parent.addChild(ink().circle(x, y + 1.5, 12).fill('#935925')
    .circle(x, y, 11.25).fill('#c6f4de').stroke({ color: C.goldBtn, width: 1.5 })
    .moveTo(x - 9, y).arc(x, y, 9, Math.PI, Math.PI * 1.87).stroke({ color: '#fffcec', width: 1.8 }));
  label(parent, COPY.ui.detailBtn, x, y - .5, { size: 14, kai: true, color: C.ink }).anchor.y = .5;
}

export function card(parent: Container, atlas: Art, r: Box,
  copy: { name: string; desc: string; tag?: string; role?: string; badge?: Keyword; showDetailBtn?: boolean },
  shape: Form, icon?: string, selected = false) {
  const face = new PressFace(parent, r);
  const { x, y, w, h } = r;
  const cx = x + w / 2;
  const accent = shape === 'octagon' ? '#ed7324' : shape === 'engraved' ? '#7862cf' : '#05a594';
  panel(face, r, C.paper);
  const header = 37;
  const g = ink();
  ceramic(face, { x: x + 2, y: y + 2, w: w - 4, h: header },
    shape === 'octagon' ? 'ochre' : shape === 'engraved' ? 'amethyst' : 'teal');
  if (selected) g.roundRect(x, y - 1, w, h + 1, M.panelRadius).stroke({ color: '#ffed4f', width: 5 });
  face.addChild(g);
  const hit = copy.showDetailBtn !== false ? cardDetailRect(r) : null;
  const titleWidth = (hit?.x ?? x + w - 7) - x - 7;
  const title = label(face, copy.name, x + 7 + titleWidth / 2, y + 20, { size: 18, kai: true });
  title.anchor.y = .5;
  if (title.width > titleWidth) title.scale.set(titleWidth / title.width);
  if (hit) detailButton(face, hit);
  const compact = h < 180;
  let top = y + header + (compact ? 4 : 7);
  if (copy.badge) keyword(face, copy.role ? x + 23 : cx, top + 10, copy.badge);
  if (copy.role) {
    const offset = copy.badge ? 19 : 0;
    const role = label(face, copy.role, cx + offset, top + 10, { size: 12, color: C.ink });
    role.anchor.y = .5;
    const room = w - (copy.badge ? 16 : 24) - 2 * offset;
    if (role.width > room) role.scale.set(room / role.width);
    const pad = copy.badge ? 3 : 6;
    g.roundRect(role.x - role.width / 2 - pad, top, role.width + 2 * pad, 20, 10)
      .fill('#d3efdf').stroke({ color: '#78b69c', width: 1 });
  }
  if (copy.role || copy.badge) top += compact ? 20 : 24;
  const tagHeight = compact ? 20 : 24;
  const tagY = y + h - tagHeight - (compact ? 6 : 10);
  const room = Math.max(1, (copy.tag ? tagY - (compact ? 2 : 5) : y + h - 11) - top);
  // Give the short sentence its measured height before sizing the illustration.
  const body = label(face, copy.desc, cx, top, { size: h > 260 ? 16 : 15, color: C.ink, wrap: w - 16 });
  while (body.height + (compact ? 0 : 36) > room && body.style.fontSize > (compact ? 12 : 13)) {
    body.style.fontSize -= 1;
    body.style.lineHeight = Math.ceil(body.style.fontSize * (compact ? 1.24 : 1.36));
  }
  if (body.height > room) body.scale.set(room / body.height);
  const diameter = Math.min(w - 20, h * .35, room - body.height - 6);
  if (diameter >= 20) {
    const gap = (room - body.height - diameter - 6) / 3;
    const cy = top + diameter / 2 + gap;
    contact(g, cx, cy + diameter * .41, diameter * .46, diameter * .106, .6);
    if (icon) image(face, atlas, icon, cx, cy, diameter, diameter);
    else if (shape === 'engraved') runeIcon(face, cx, cy, diameter, copy.name);
    else label(face, copy.name[0], cx, cy, { size: diameter * .49, kai: true, color: accent }).anchor.y = .5;
    body.y = cy + diameter / 2 + 6 + gap;
  } else body.y += (room - body.height) / 2;
  if (copy.tag) {
    ceramic(face, { x: x + 6, y: tagY, w: w - 12, h: tagHeight }, 'red');
    const tag = label(face, copy.tag, cx, tagY + tagHeight / 2, { size: 13, kai: true });
    tag.anchor.y = .5;
    if (tag.width > w - 17) tag.scale.set((w - 17) / tag.width);
  }
  return face;
}

/** x/y locate the top-left of the 12px trough. Flash from cast progress so pauses freeze the warning. */
export function bossCastBar(g: Graphics, x: number, y: number, w: number, progress: number, urgent: boolean) {
  const t = Math.max(0, Math.min(1, progress)), fill = Math.max(0, w - 6) * t;
  const pulse = .5 + .5 * Math.cos(t * Math.PI * 20);
  g.roundRect(x, y, w, 12, 6).fill('#441921').stroke({ color: C.goldBtn, width: 1.5 });
  if (fill > 0) {
    const end = x + 3 + fill;
    g.roundRect(x + 3, y + 2.5, fill, 7, Math.min(3.5, fill / 2)).fill(urgent ? '#ff4022' : C.cinnabar)
      .roundRect(x + 3, y + 3, fill, 2, Math.min(1, fill / 2)).fill({ color: C.gold, alpha: .7 })
      .circle(end, y + 6, 5).fill({ color: '#ffb12d', alpha: .45 })
      .regularPoly(end, y + 6, 3.7, 4).fill('#fff6c1');
  }
  if (urgent) g.roundRect(x - 1, y - 1, w + 2, 14, 7).stroke({ color: '#ff5725', width: 4, alpha: .3 + .4 * pulse })
    .roundRect(x, y, w, 12, 6).stroke({ color: '#fff3ae', width: 2, alpha: .5 + .5 * pulse });
}

export function corners(g: Graphics, x: number, y: number, w: number, h: number, color: string, length = 9) {
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    const a = x + dx * w / 2;
    const b = y + dy * h / 2;
    g.moveTo(a - dx * length, b).lineTo(a, b).lineTo(a, b - dy * length);
  }
  g.stroke({ color, width: 2 });
}
