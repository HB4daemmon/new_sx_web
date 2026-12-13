import { COPY } from '../content/copy.js';
import type { Run } from '../core/run.js';
import type { Diagnosis } from '../core/diagnostics.js';
import { ART, type RelicEngine } from '../core/content.js';
import type { Offer, Resonance } from '../core/offers.js';
import { tierOf, tierStep, type WheelSlot } from '../core/slots.js';
import type { Form } from '../ui/theme.js';

export { COPY };
export const format = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (token, name: string) => String(values[name] ?? token));

export function diagnosisLine(diagnosis: Diagnosis, run: Run) {
  const values: Record<string, string | number> = { ...diagnosis.params };
  if (diagnosis.id === 'gateLeak') {
    values.node = run.state.actGraph.find(node => node.id === diagnosis.params.node)?.step ?? '';
  }
  if (diagnosis.id === 'skippedLock') values.enemy = COPY.enemies[diagnosis.params.enemy].name;
  return format(COPY.diagnostics[diagnosis.id], values);
}

const engine: Record<RelicEngine, string> = {
  sword: COPY.arts.sword.verb, thunder: '雷', overflow: COPY.arts.ladle.verb,
  seal: COPY.stamps.breakThrough[0], market: COPY.ui.stones, blood: COPY.relics.abacus.name[0],
};
export function resonance(tag: Resonance) {
  const template = COPY.ui.resonance[tag.id];
  if (tag.id === 'withArt') return format(template, { art: COPY.arts[tag.art].name });
  if (tag.id === 'withBody') return format(template, { body: COPY.bodies[tag.body].name });
  return format(template, { a: engine[tag.from], b: engine[tag.to] });
}

export function offerFace(offer: Offer) {
  const item = offer.kind === 'art' ? { ...COPY.arts[offer.id], desc: COPY.arts[offer.id].flavor } :
    offer.kind === 'mod' ? COPY.mods[offer.id] : COPY.relics[offer.id];
  const form: Form = offer.kind === 'relic' ? 'octagon' : offer.kind === 'mod' ? 'engraved' : 'plain';
  const icon = offer.kind === 'relic' ? `rl-${offer.id}` : offer.kind === 'art' ? `ic-${offer.id}` : undefined;
  return { copy: { ...item, tag: offer.resonance[0] && resonance(offer.resonance[0]) }, form, icon };
}

export const manualArt = (art: keyof typeof ART | null) => art && ART[art].kind === 'manual';

export function honeEffect(art: WheelSlot['art']) {
  if (!art) return '先在下方选一件法宝';
  if (art === 'censer') return '每升一阶积两缕青烟，上限三缕';
  if (art === 'ladle') return '泼满邻窍时追击该路敌人';
  if (art === 'pipe') return '威力提高25%，分流三成给两邻';
  return COPY.choices.hone.desc;
}

export function currentTier(slot: WheelSlot) {
  return Math.max(0, tierOf(slot) - 1);
}

export function slotEffect(slot: WheelSlot) {
  if (!slot.art) return COPY.ui.emptySlotDesc;
  const art = COPY.arts[slot.art];
  const tier = currentTier(slot);
  const reached = tierOf(slot);
  const name = reached ? COPY.ui.tiers[tier] : COPY.ui.charging;
  const step = tierStep(slot);
  const progress = format(COPY.ui.nextTier, { tier: name, percent: Math.floor(slot.chargeMilli % step * 100 / step) });
  return format(COPY.ui.topEffect, { art: art.name, tier: reached === 3 ? name : progress, effect: art.tiers[tier] || art.tiers[0] });
}
