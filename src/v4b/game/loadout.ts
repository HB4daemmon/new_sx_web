import { Container } from 'pixi.js';
import { ART, BODY, RELIC } from '../core/content.js';
import { RELIC_IDS } from '../core/ids.js';
import { relicOffer, type Offer } from '../core/offers.js';
import type { Run } from '../core/run.js';
import { createSlots, tierOf, wrapSlot, type SlotIndex, type WheelSlot } from '../core/slots.js';
import { C, clay, TIER } from '../ui/theme.js';
import { ceramic, image, ink, label, panel, PressFace, type Art, type Box } from './components/index.js';
import { COPY, currentTier, format, offerFace, resonance, slotEffect } from './copy.js';
import type { Stage } from './layout.js';

type Section = { title: string; entries: Entry[] };
type Entry = { name: string; flavor?: string; icon?: string; lines: { text: string; tier?: number; current?: boolean }[] };
const words = COPY.ui;

export function artEntry(slot: WheelSlot, run: Run, position?: number): Entry {
  const prefix = position === undefined ? '' : `${format(words.slotNumber, { n: position + 1 })} · `;
  const mod = slot.mod && COPY.mods[slot.mod];
  const lines: Entry['lines'] = [];
  const mods = () => lines.push({ text: mod ? `${mod.name} · ${mod.desc}` : words.noMod });
  if (!slot.art) {
    mods();
    return { name: prefix + words.emptySlot, flavor: words.emptySlotDesc, lines };
  }
  const artId = slot.art;
  const art = COPY.arts[artId];
  art.tiers.forEach((text, tier) => lines.push({ text: `${words.tiers[tier]} · ${text || words.singleTier}`,
    tier: tier + 1, current: tier === currentTier(slot) }));
  mods();
  const matches = RELIC_IDS.filter(id => {
    const relic = RELIC[id];
    return run.state.relics[id] && (ART[artId].engine === relic.engine || ART[artId].engine === relic.bridge);
  });
  if (matches.length) {
    for (const id of matches) lines.push({ text: `${words.resonanceTitle} · ${COPY.relics[id].name} · ${COPY.relics[id].desc}` });
  } else lines.push({ text: `${words.resonanceTitle} · ${words.none}` });
  return { name: prefix + art.name, flavor: position === undefined ? art.flavor + '\n' + slotEffect(slot) : art.flavor, icon: `ic-${artId}`, lines };
}

export function offerEntry(offer: Offer, run: Run): Entry {
  if (offer.kind === 'art') return artEntry(createSlots([{ art: offer.id }])[0], run);
  const { copy, icon } = offerFace(offer);
  return { name: copy.name, flavor: copy.desc, icon, lines: offer.resonance.map(tag => ({ text: resonance(tag) })) };
}

/** Paper card whose height follows the complete, wrapped copy. */
function entryCard(layer: Container, art: Art, box: Omit<Box, 'h'>, entry: Entry, maxHeight = Infinity) {
  const { x, y, w } = box;
  const face = new Container();
  const left = x + 16;
  const titleX = entry.icon ? left + 52 : left;
  if (clay) ceramic(face, { x: x + 2, y: y + 2, w: w - 4, h: 41 }, 'jade');
  else face.addChild(ink().roundRect(x + 2, y + 2, w - 4, 41, 15).fill('#b3efda')
    .rect(x + 2, y + 25, w - 4, 18).fill('#b3efda'));
  if (entry.icon) image(face, art, entry.icon, left + 20, y + 31, 46, 46);
  label(face, entry.name, titleX, y + 8, { size: 20, kai: true, color: C.ink, align: 'left' });
  const detail = entry.flavor && label(face, entry.flavor, titleX, y + 47,
    { size: 14, color: C.night, align: 'left', wrap: x + w - titleX - 14 });
  let cursor = Math.max(y + 63, y + 52 + (detail ? detail.height : 0));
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
  const ult = COPY.ults[BODY[run.state.bodyId]];
  const manuals: Entry[] = [];
  const relics: Entry[] = [];
  for (const id of RELIC_IDS) {
    const count = run.state.relics[id];
    if (!count) continue;
    const copy = COPY.relics[id];
    const tags = relicOffer(id, { slots, body: run.state.bodyId, relics: run.state.relics }).resonance;
    const entry = { name: copy.name + (count > 1 ? ` ×${count}` : ''), flavor: copy.desc, icon: `rl-${id}`,
      lines: [{ text: copy.stack }, ...tags.map(tag => ({ text: resonance(tag) }))] };
    (id === 'swordManual' ? manuals : relics).push(entry);
  }
  const sections: Section[] = [
    { title: words.wheelSection, entries: slots.map((_, i) => artEntry(slots[wrapSlot(top + i)], run, i)) },
    { title: words.dantianSection, entries: [{ name: ult.name, icon: 'ic-dantian', flavor: ult.desc,
      lines: [{ text: `${words.bodySection} · ${body.name}` }, { text: body.tagline }, { text: body.desc }] }] },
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
    if (clay) ceramic(face, { x: x + 6, y: 6 + pad, w: 65, h: 32 }, i === 0 ? 'red' : 'jade');
    else face.addChild(ink().roundRect(x + 6, 6 + pad, 65, 32, 12).fill(i === 0 ? C.cinnabar : '#9ce6cc'));
    label(face, format(words.slotNumber, { n: i + 1 }), x + 38, pad + (i === 0 ? 6 : 13),
      { kai: true, size: i === 0 ? 10 : 14, color: i === 0 ? C.paperHi : C.ink });
    if (i === 0) label(face, words.openingSlot, x + 38, 19 + pad, { size: 12, kai: true });
    if (slot.art) image(face, art, `ic-${slot.art}`, x + 94, 22 + pad, 41, 41);
    else label(face, '＋', x + 94, 13 + pad, { size: 14, kai: true, color: '#695b4e' });
    const name = slot.art ? COPY.arts[slot.art].name : words.emptySlot;
    const nameLabel = label(face, name, x + 119, 4 + pad, { size: 15, kai: true, color: C.ink, align: 'left' });
    if (slot.art) face.addChild(ink().circle(x + 127 + nameLabel.width, 13 + pad, 3.5).fill(TIER[tierOf(slot)]));
    const modName = slot.mod ? COPY.mods[slot.mod].name : slot.art ? equipTarget ?? words.noMod : '';
    const mod = label(face, modName, 0, 6 + pad,
      { size: 12, color: C.night });
    mod.anchor.x = 1;
    mod.x = x + w - 12;
    const effects = slot.art ? COPY.arts[slot.art].tiers : undefined;
    const effect = effects ? effects[currentTier(slot)] || effects[0] : words.emptySlotDesc;
    const text = label(face, effect, x + 119, (clay ? 21 : 24) + pad, { size: 12, color: C.ink, align: 'left' });
    if (text.width > w - 130) text.scale.set((w - 130) / text.width);
    return { ...r, row, face, index, art: slot.art };
  });
}
