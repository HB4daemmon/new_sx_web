import { Container } from 'pixi.js';
import { ART, BODY, RELIC } from '../core/content.js';
import { RELIC_IDS, type UltId } from '../core/ids.js';
import { relicOffer } from '../core/offers.js';
import type { Run } from '../core/run.js';
import {
  createSlots, isPassiveSlot, passiveColorTier, passiveTierOf, PASSIVE_PHYSICS, SLOT_INDICES, wrapSlot, type SlotIndex, type WheelSlot,
} from '../core/slots.js';
import { C, M, TIER, TIER_DARK } from '../ui/theme.js';
import { cardDetailRect, ceramic, detailButton, image, ink, keyword, label, panel, PressFace, runeIcon, type Art, type Box, type Keyword } from './components/index.js';
import { loadoutOf, SET_IDS, setCount } from '../core/sets.js';
import { COPY, currentTier, format, honeEffect, offerFace, setLines, setTag, passiveShare, passiveValue, resonance, runeBadge, slotEffect, type DisplayOffer } from './copy.js';
import type { BagItem } from './tune.js';
import type { Stage } from './layout.js';

type Section = { title: string; entries: Entry[] };
export type Entry = { name: string; badge?: Keyword; subtitle?: string; flavor?: string; icon?: string; lines: { text: string; tier?: number; current?: boolean }[] };
const words = COPY.ui;

export function artEntry(slot: WheelSlot, run: Run, position?: number): Entry {
  const prefix = position === undefined ? '' : `${format(words.slotNumber, { n: position + 1 })} · `;
  const mod = slot.mod && COPY.mods[slot.mod];
  const lines: Entry['lines'] = [];
  const mods = () => lines.push({ text: mod ? `${mod.name} · ${mod.detail ?? mod.desc}` : words.noMod });
  if (!slot.art) {
    mods();
    return { name: prefix + words.emptySlot, flavor: words.emptySlotDesc, lines };
  }
  const artId = slot.art;
  const art = COPY.arts[artId];
  const maxTier = slot.maxTier ?? 3;
  if (slot.honed) lines.push({ text: '已开锋 · ' + honeEffect(artId) });
  if (isPassiveSlot(slot) && art.passive) {
    // 被动卡：每阶增益（当前数值高亮）、三颗星对应的质变（已达成的高亮）、守 5 / 8 阶需要的顶窍占比。
    const tier = passiveTierOf(slot);
    lines.push({ text: format(art.passive.perTier, { value: passiveValue(slot) }), tier: passiveColorTier(Math.max(1, tier)),
      current: tier > 0 });
    PASSIVE_PHYSICS.MILESTONES.forEach((milestone, i) => lines.push({
      text: `★${milestone} ${art.passive!.names[i]} · ${art.passive!.milestones[i]}`,
      tier: passiveColorTier(milestone), current: tier >= milestone,
    }));
    if (!slot.honed) lines.push({ text: `${words.passiveHoned} · ${art.passive.honed}` });
    lines.push({ text: [5, 8].map(n => format(words.passiveShare,
      { tier: n, share: passiveShare(n, slot.mod, run.state.realm) })).join('；') });
  } else art.tiers.forEach((text, tier) => {
    const locked = tier + 1 > maxTier;
    lines.push({ text: `${tier + 1}阶 ${words.tiers[tier]} · ${text || words.singleTier}${locked ? '（未解锁）' : ''}`,
      tier: locked ? undefined : tier + 1, current: !locked && tier === currentTier(slot) });
  });
  mods();
  const matches = RELIC_IDS.filter(id => {
    const relic = RELIC[id];
    return run.state.relics[id] && (ART[artId].engine === relic.engine || ART[artId].engine === relic.bridge);
  });
  if (matches.length) {
    for (const id of matches) lines.push({ text: `${words.resonanceTitle} · ${COPY.relics[id].name} · ${COPY.relics[id].desc}` });
  } else lines.push({ text: `${words.resonanceTitle} · ${words.none}` });
  const cap = art.passive ? words.passiveRow : format(words.maxTierLabel, { max: maxTier });
  if (position === undefined) lines.unshift({ text: slotEffect(slot) });
  return { name: prefix + art.name, badge: art, subtitle: `${art.role} · ${cap}`, flavor: art.detail, icon: `ic-${artId}`, lines };
}

export function ultEntry(ultId: UltId): Entry {
  const ult = COPY.ults[ultId];
  return { name: ult.name, subtitle: ult.role, icon: 'ic-dantian', flavor: ult.detail ?? ult.desc, lines: [] };
}

export function offerEntry(offer: DisplayOffer, run: Run): Entry {
  if (offer.kind === 'ult') return ultEntry(offer.id);
  if (offer.kind === 'art') {
    const equipped = run.state.slots.find(slot => slot.art === offer.id);
    const entry = artEntry(equipped ?? createSlots([{ art: offer.id, maxTier: 1 }])[0], run);
    const gain = setTag(offer, loadoutOf(run.state.slots, run.state.relics));
    if (gain) entry.lines.push(...setLines(gain.id).map(text => ({ text })));
    return entry;
  }
  const { copy, icon } = offerFace(offer);
  if (offer.kind === 'stones') return { name: copy.name, flavor: copy.desc, lines: [] };
  const item = offer.kind === 'relic' ? COPY.relics[offer.id] : COPY.mods[offer.id];
  const lines = offer.resonance.map(tag => ({ text: resonance(tag) }));
  if (offer.kind === 'relic') lines.unshift({ text: COPY.relics[offer.id].stack });
  const gain = setTag(offer, loadoutOf(run.state.slots, run.state.relics));
  if (gain) lines.push(...setLines(gain.id).map(text => ({ text })));
  return { name: copy.name, badge: offer.kind === 'mod' ? runeBadge : undefined, flavor: item.detail ?? item.desc, icon, lines };
}

/** Paper card whose height follows the complete, wrapped copy. */
function entryCard(layer: Container, art: Art, box: Omit<Box, 'h'>, entry: Entry, maxHeight = Infinity) {
  const { x, y, w } = box;
  const face = new Container();
  const left = x + 16;
  const rune = entry.badge?.tag === words.runeLabel;
  const titleX = entry.icon || rune ? left + 52 : left;
  ceramic(face, { x: x + 2, y: y + 2, w: w - 4, h: 41 }, 'jade');
  if (entry.icon) image(face, art, entry.icon, left + 20, y + 31, 46, 46);
  if (rune) runeIcon(face, left + 20, y + 27, 40, entry.name);
  const title = label(face, entry.name, titleX, y + 23, { size: 20, kai: true, color: C.ink, align: 'left' });
  title.anchor.y = .5;
  const titleRoom = x + w - titleX - 13 - (entry.badge ? 41 : 0);
  if (title.width > titleRoom) title.scale.set(titleRoom / title.width);
  if (entry.badge) keyword(face, titleX + title.width + 23, y + 23, entry.badge);
  let cursor = y + 48;
  if (entry.subtitle) {
    const subtitle = label(face, entry.subtitle, titleX, cursor, { size: 14, kai: true, color: C.cinnabarDeep, align: 'left' });
    const room = x + w - titleX - 12;
    if (subtitle.width > room) subtitle.scale.set(room / subtitle.width);
    cursor += subtitle.height + 5;
  }
  if (entry.flavor) {
    const detail = label(face, entry.flavor, left, cursor + 5, { size: 14, color: C.night, align: 'left', wrap: w - 32 });
    cursor += detail.height + 12;
  }
  for (const line of entry.lines) {
    const text = label(face, line.text, left + 9, cursor + 4,
      { size: 14, color: C.ink, align: 'left', wrap: w - 51 });
    if (line.current || line.tier) {
      const tint = TIER[line.tier ?? 0];
      const mark = ink();
      if (line.current) mark.roundRect(left, cursor, w - 32, text.height + 8, 11)
        .fill({ color: tint, alpha: .24 }).stroke({ color: tint, width: 1.5 });
      else mark.roundRect(left, cursor + 4, 2.5, text.height, 1).fill(tint);
      face.addChildAt(mark, face.getChildIndex(text));
    }
    cursor += text.height + 10;
  }
  const contentHeight = Math.max(72, cursor - y + 10);
  const height = Math.min(contentHeight, maxHeight);
  panel(layer, { ...box, h: height }, C.paper);
  layer.addChild(face);
  if (height < contentHeight) {
    const clip = ink().roundRect(x + 2, y + 3, w - 4, height - 6, 8).fill(C.paper);
    layer.addChild(clip);
    face.mask = clip;
  }
  return { height, contentHeight, face };
}

export function showDetail(layer: Container, art: Art, stage: Stage, entry: Entry) {
  const { x, y, w, h } = stage.safe;
  layer.addChild(ink().rect(0, 0, stage.width, stage.height).fill({ color: C.ink, alpha: .76 }));
  const box = { x: x + 13, y: 0, w: w - 26 };
  const card = new Container();
  const detail = entryCard(card, art, box, entry, h - 26);
  card.y = y + (h - detail.height) / 2;
  layer.addChild(card);
  return (offset: number) => { detail.face.y = -Math.max(0, Math.min(offset, detail.contentHeight - detail.height)); };
}

export function artBook(layer: Container, art: Art, stage: Stage, run: Run) {
  const slots = run.battle?.wheel.slots ?? run.state.slots;
  const top = run.battle?.wheel.top ?? run.state.activeSlotIndex;
  const body = COPY.bodies[run.state.bodyId];
  const ult = ultEntry((run.state as { ultId?: UltId }).ultId ?? BODY[run.state.bodyId]);
  ult.lines.push({ text: `${words.bodySection} · ${body.name}` }, { text: body.tagline }, { text: body.desc });
  const manuals: Entry[] = [];
  const relics: Entry[] = [];
  for (const id of RELIC_IDS) {
    const count = run.state.relics[id];
    if (!count) continue;
    const entry = offerEntry(relicOffer(id, { slots, body: run.state.bodyId, relics: run.state.relics }), run);
    if (count > 1) entry.name += ` ×${count}`;
    (id === 'swordManual' ? manuals : relics).push(entry);
  }
  // 套路进度排在奇珍栏最前：已有件数与两档成套效果（已起效的高亮）。
  const loadout = loadoutOf(slots, run.state.relics);
  const sets: Entry[] = SET_IDS.map(id => ({ id, count: setCount(id, loadout) })).filter(set => set.count > 0)
    .sort((a, b) => b.count - a.count).map(({ id, count }) => ({
      name: `${COPY.sets[id].name} ${count > 3 ? count + '件' : count + '/3'}`,
      lines: setLines(id).map((text, i) => ({ text, tier: i + 2, current: count >= i + 2 })),
    }));
  relics.unshift(...sets);
  const sections: Section[] = [
    { title: words.wheelSection, entries: slots.map((_, i) => artEntry(slots[wrapSlot(top + i)], run, i)) },
    { title: words.dantianSection, entries: [ult] },
    { title: words.manualsSection, entries: manuals },
    { title: words.relicsSection, entries: relics },
  ];
  const safe = stage.safe;
  const area = { x: safe.x + 4, y: safe.y + 85, w: safe.w - 8, h: safe.h - 145 };
  const scroll = new Container();
  layer.addChild(scroll);
  const clip = ink().rect(area.x, area.y, area.w, area.h).fill(C.paper);
  layer.addChild(clip);
  scroll.mask = clip;
  let y = area.y;
  const offsets: number[] = [];
  for (const section of sections) {
    offsets.push(y - area.y);
    label(scroll, section.title, area.x + 6, y + 4, { size: 21, color: C.gold, kai: true, align: 'left' });
    y += 36;
    if (!section.entries.length) {
      label(scroll, words.none, area.x + 12, y, { size: 14, align: 'left' });
      y += 32;
    }
    for (const entry of section.entries) {
      y += entryCard(scroll, art, { ...area, y }, entry).height + 9;
    }
  }
  return { area, scroll, offsets, limit: Math.max(0, y - area.y - area.h) };
}

/** Reserve the tray and footer first. A second row of cards only appears when it fits in full. */
export function tuneLayout(stage: Stage) {
  const { x, y, w, h } = stage.safe;
  const header = { x, y, w, h: 60 };
  const footer = { x, y: stage.bottom - M.btnH, w, h: M.btnH };
  const gap = 6, barHeight = 40, trayMin = 150;
  const fixed = header.h + footer.h + barHeight + trayMin + 3 * 10 + 4 * gap;
  const rowH = Math.min(76, Math.max(40, Math.floor((h - fixed) / 5)));
  const rows = SLOT_INDICES.map(i => ({ x, y: y + header.h + (rowH + 6) * i, w, h: rowH }));
  const last = rows[rows.length - 1];
  const actions = { x, y: last.y + last.h + 10, w, h: barHeight };
  const trayY = actions.y + actions.h + 10;
  const tray = { x, y: trayY, w, h: footer.y - trayY - 10 };
  const lines = tray.h >= 240 ? 2 : 1;
  const buttons = (area: Box, count: number, spacing: number) => {
    const step = (area.w + spacing) / count;
    return Array.from({ length: count }, (_, i) => {
      const left = Math.round(i * step);
      const right = i === count - 1 ? area.w : Math.round((i + 1) * step) - spacing;
      return { ...area, x: area.x + left, w: right - left };
    });
  };
  const slotButtons = (slot: WheelSlot) => buttons(actions, 1 + Number(!!slot.art) + Number(!!slot.mod), 8);
  const bagButtons = [{ ...actions, x: x + w - 154, w: 88 }, { ...actions, x: x + w - 60, w: 60 }];
  return { header, rows, actions, tray, footer, pageSize: lines * 4,
    slotButtons, bagButtons, footerButtons: buttons(footer, 2, 12) };
}

function selection(face: Container, r: Box) {
  face.addChild(ink().roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 13)
    .fill({ color: '#ffd144', alpha: .17 }).stroke({ color: '#a76413', width: 4 })
    .roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 13).stroke({ color: '#ffed4f', width: 2.5 }));
}

export function tuneRows(layer: Container, art: Art, stage: Stage, slots: readonly WheelSlot[], top: SlotIndex,
  selected: SlotIndex | null) {
  const { rows } = tuneLayout(stage);
  return rows.map((r, i) => {
    const { x, y, w, h } = r;
    const index = wrapSlot(top + i), slot = slots[index];
    const row = layer.addChild(new Container());
    row.y = y;
    const local = { ...r, y: 0 };
    const face = new PressFace(row, local);
    panel(face, local, C.paper);
    if (index === selected) selection(face, local);
    const cy = h / 2;
    const detailRect = { x: x + w - 40, y: y + cy - 16, w: 32, h: 32 };
    detailButton(face, { ...detailRect, y: cy - 16 });
    ceramic(face, { x: x + 7, y: cy - 16, w: 49, h: 32 }, i === 0 ? 'red' : 'jade');
    label(face, format(words.slotNumber, { n: i + 1 }), x + 31, cy - (i ? 0 : 7),
      { kai: true, size: i ? 14 : 10, color: i ? C.ink : C.paperHi }).anchor.y = .5;
    if (!i) label(face, words.openingSlot, x + 31, cy + 6, { size: 11, kai: true }).anchor.y = .5;
    const size = Math.min(46, h - 6);
    if (slot.art) image(face, art, 'ic-' + slot.art, x + 83, cy, size, size);
    else label(face, '＋', x + 83, cy, { size: 20, kai: true, color: C.ink }).anchor.y = .5;
    const copy = slot.art && COPY.arts[slot.art];
    const name = label(face, copy ? copy.name : words.emptySlot, x + 111, cy,
      { size: 16, kai: true, color: C.ink, align: 'left' });
    name.anchor.y = .5;
    const right = detailRect.x - 10;
    const room = right - name.x - 105;
    if (name.width > room) name.scale.set(room / name.width);
    if (copy) {
      keyword(face, name.x + name.width + 22, cy, copy);
      const passive = isPassiveSlot(slot);
      const tier = (passive ? '蓄势' : slot.maxTier + '阶') + (slot.honed ? '·锋' : '');
      const rank = label(face, tier, right - 24, cy - 9,
        { size: 13, kai: true, color: passive ? C.night : TIER_DARK[slot.maxTier] });
      rank.anchor.y = .5;
    }
    const mod = label(face, slot.mod ? COPY.mods[slot.mod].name : words.noMod, right - 24, cy + (copy ? 9 : 0),
      { size: 13, color: slot.mod ? '#69439e' : '#695b4e' });
    mod.anchor.y = .5;
    if (mod.width > 56) mod.scale.set(56 / mod.width);
    return { ...r, row, face, index, art: slot.art, detailRect };
  });
}

export function bagEntry(item: BagItem, run: Run): Entry {
  if (item.kind === 'mod') return offerEntry({ ...item, resonance: [] }, run);
  const maxTier = run.state.artTiers[item.id] ?? 1;
  const honed = run.state.honedBag.includes(item.id) || run.state.slots.some(s => s.art === item.id && s.honed);
  return artEntry(createSlots([{ art: item.id, maxTier, honed }])[0], run);
}

export function bagTray(layer: Container, art: Art, stage: Stage, bag: BagItem[], selected: BagItem | null, requestedPage: number) {
  const { tray, pageSize } = tuneLayout(stage);
  const { x, y, w, h } = tray;
  const pages = Math.max(1, Math.ceil(bag.length / pageSize));
  const page = Math.max(0, Math.min(pages - 1, requestedPage));
  panel(layer, tray);
  label(layer, words.bag + ' · ' + bag.length, x + 15, y + 22,
    { size: 17, kai: true, color: C.gold, align: 'left' }).anchor.y = .5;
  if (pages > 1) label(layer, (page + 1) + ' / ' + pages, x + w - 87, y + 22, { size: 14 }).anchor.y = .5;
  const prev = { x: x + w - 155, y, w: 44, h: 44 };
  const next = { x: x + w - 63, y, w: 44, h: 44 };
  const width = (w - 16 - 3 * 6) / 4;
  const height = Math.min(128, (h - 46) / (pageSize / 4) - 6);
  if (!bag.length) label(layer, words.bagEmpty, x + w / 2, y + h / 2 + 9,
    { color: C.mistText, size: 15 }).anchor.y = .5;
  const cards = bag.slice(page * pageSize, (page + 1) * pageSize).map((item, i) => {
    const rect = { x: x + 8 + i % 4 * (width + 6), y: y + 46 + Math.floor(i / 4) * (height + 6), w: width, h: height };
    const face = new PressFace(layer, rect);
    panel(face, rect, C.paper);
    if (item.kind === selected?.kind && item.index === selected.index) selection(face, rect);
    const detailRect = cardDetailRect(rect);
    detailButton(face, detailRect);
    const cx = rect.x + width / 2, bottom = rect.y + height;
    const iconY = rect.y + (height - 39) / 2, size = Math.min(39, height - 46);
    const name = item.kind === 'art' ? COPY.arts[item.id].name : COPY.mods[item.id].name;
    if (item.kind === 'art') image(face, art, 'ic-' + item.id, rect.x + 24, iconY, size, size);
    else runeIcon(face, rect.x + 24, iconY, size, name);
    const title = label(face, name, cx, bottom - 31, { size: 14, kai: true, color: C.ink });
    title.anchor.y = .5;
    if (title.width > width - 10) title.scale.set((width - 10) / title.width);
    keyword(face, cx, bottom - 13, item.kind === 'art' ? COPY.arts[item.id] : runeBadge);
    return { item, rect, detailRect, face };
  });
  return { cards, page, pages, prev, next };
}
