import { Container } from 'pixi.js';
import { ART, BODY, RELIC } from '../core/content.js';
import { RELIC_IDS, type UltId } from '../core/ids.js';
import { relicOffer } from '../core/offers.js';
import type { Run } from '../core/run.js';
import {
  createSlots, isPassiveSlot, passiveColorTier, passiveTierOf, PASSIVE_PHYSICS, tierOf, wrapSlot, type SlotIndex, type WheelSlot,
} from '../core/slots.js';
import { C, PASSIVE_TONE, TIER } from '../ui/theme.js';
import { ceramic, detailButton, image, ink, label, panel, PressFace, starShape, type Art, type Box } from './components/index.js';
import { COPY, currentTier, format, honeEffect, offerFace, passiveShare, passiveValue, resonance, slotEffect, type DisplayOffer } from './copy.js';
import type { Stage } from './layout.js';

type Section = { title: string; entries: Entry[] };
export type Entry = { name: string; subtitle?: string; flavor?: string; icon?: string; lines: { text: string; tier?: number; current?: boolean }[] };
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
  return { name: prefix + art.name, subtitle: `${art.role} · ${cap}`, flavor: art.detail, icon: `ic-${artId}`, lines };
}

export function ultEntry(ultId: UltId): Entry {
  const ult = COPY.ults[ultId];
  return { name: ult.name, subtitle: ult.role, icon: 'ic-dantian', flavor: ult.detail ?? ult.desc, lines: [] };
}

export function offerEntry(offer: DisplayOffer, run: Run): Entry {
  if (offer.kind === 'ult') return ultEntry(offer.id);
  if (offer.kind === 'art') {
    const equipped = run.state.slots.find(slot => slot.art === offer.id);
    return artEntry(equipped ?? createSlots([{ art: offer.id, maxTier: 1 }])[0], run);
  }
  const { copy, icon } = offerFace(offer);
  const item = offer.kind === 'relic' ? COPY.relics[offer.id] : COPY.mods[offer.id];
  const lines = offer.resonance.map(tag => ({ text: resonance(tag) }));
  if (offer.kind === 'relic') lines.unshift({ text: COPY.relics[offer.id].stack });
  return { name: copy.name, flavor: item.detail ?? item.desc, icon, lines };
}

/** Paper card whose height follows the complete, wrapped copy. */
function entryCard(layer: Container, art: Art, box: Omit<Box, 'h'>, entry: Entry, maxHeight = Infinity) {
  const { x, y, w } = box;
  const face = new Container();
  const left = x + 16;
  const titleX = entry.icon ? left + 52 : left;
  ceramic(face, { x: x + 2, y: y + 2, w: w - 4, h: 41 }, 'jade');
  if (entry.icon) image(face, art, entry.icon, left + 20, y + 31, 46, 46);
  label(face, entry.name, titleX, y + 8, { size: 20, kai: true, color: C.ink, align: 'left' });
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

export function tuneRows(layer: Container, art: Art, stage: Stage, slots: readonly WheelSlot[], top: SlotIndex, selected: SlotIndex | null,
  equipTarget?: string) {
  const { x, y, w } = stage.safe;
  const height = Math.min(62, Math.max(44, 44 + (stage.safe.h - 600) * .087));
  return slots.map((_, i) => {
    const index = wrapSlot(top + i);
    const slot = slots[index];
    const row = new Container();
    layer.addChild(row);
    const r = { x, y: y + 49 + i * (height + 5), w, h: height };
    row.y = r.y;
    const pad = (height - 44) / 2;
    const face = new PressFace(row, { ...r, y: 0 });
    panel(face, { ...r, y: 0 }, C.paper);
    if (index === selected) face.addChild(ink().roundRect(x + 1.5, 1.5, w - 3, r.h - 3, 10)
      .stroke({ color: C.goldBtn, width: 3 }));
    ceramic(face, { x: x + 6, y: 6 + pad, w: 65, h: 32 }, i === 0 ? 'red' : 'jade');
    label(face, format(words.slotNumber, { n: i + 1 }), x + 38, pad + (i === 0 ? 6 : 13),
      { kai: true, size: i === 0 ? 10 : 14, color: i === 0 ? C.paperHi : C.ink });
    if (i === 0) label(face, words.openingSlot, x + 38, 19 + pad, { size: 12, kai: true });
    if (slot.art) image(face, art, `ic-${slot.art}`, x + 94, 22 + pad, 41, 41);
    else label(face, '＋', x + 94, 13 + pad, { size: 14, kai: true, color: '#695b4e' });
    const name = slot.art ? COPY.arts[slot.art].name + (slot.honed ? '·锋' : '') : words.emptySlot;
    const nameLabel = label(face, name, x + 119, 4 + pad, { size: 15, kai: true, color: C.ink, align: 'left' });
    const passive = isPassiveSlot(slot);
    // 调阵页：被动那一行色点换成星形。
    if (slot.art && passive) face.addChild(starShape(ink(), x + 128 + nameLabel.width, 13 + pad, 5.5)
      .fill(PASSIVE_TONE.star).stroke({ color: '#8a5a1c', width: 1 }));
    else if (slot.art) face.addChild(ink().circle(x + 127 + nameLabel.width, 13 + pad, 3.5).fill(TIER[tierOf(slot)]));
    const modName = slot.mod ? COPY.mods[slot.mod].name : slot.art ? equipTarget ?? words.noMod : '';
    const mod = label(face, modName, 0, 6 + pad,
      { size: 12, color: C.night });
    mod.anchor.x = 1;
    const detailRect = { x: x + w - 39, y: r.y + height / 2 - 16, w: 32, h: 32 };
    detailButton(face, { ...detailRect, y: height / 2 - 16 });
    mod.x = detailRect.x - 4;
    const modRoom = Math.max(1, mod.x - nameLabel.x - nameLabel.width - 19);
    if (mod.width > modRoom) mod.scale.set(modRoom / mod.width);
    const copy = slot.art && COPY.arts[slot.art];
    const effect = !copy ? words.emptySlotDesc : passive ? copy.flavor : copy.tiers[currentTier(slot)] || copy.tiers[0];
    const text = label(face, effect, x + 119, 21 + pad, { size: 12, color: C.ink, align: 'left' });
    const room = detailRect.x - text.x - 4;
    if (text.width > room) text.scale.set(room / text.width);
    return { ...r, row, face, index, art: slot.art, detailRect };
  });
}
