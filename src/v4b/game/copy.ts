import { COPY } from '../content/copy.js';
import type { Run } from '../core/run.js';
import type { Diagnosis } from '../core/diagnostics.js';
import { ART, type RelicEngine } from '../core/content.js';
import type { Offer, Resonance } from '../core/offers.js';
import {
  isPassiveSlot, nextPassiveMilestone, passiveCum, passiveDecay, passiveGain, passiveIntakeCap, passiveMaxTier, passiveTierOf,
  tierOf, tierStep, WHEEL_PHYSICS, type MaxTier, type WheelSlot,
} from '../core/slots.js';
import type { ArtId, RealmId, StarterArtId, UltId } from '../core/ids.js';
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
  if (diagnosis.id === 'passiveLow') values.art = COPY.arts[diagnosis.params.art].short;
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

/** Current linear gain as shown on the tier plate: a percentage, or spirit points for 玉壶. */
export function passiveValue(slot: Pick<WheelSlot, 'art' | 'mod' | 'chargeMilli'>) {
  const gain = passiveGain(slot);
  return slot.art && ART[slot.art].passive?.target === 'topInflow' ? String(gain / 1000) : String(gain / 100);
}

/** Share of top-slot time needed to hold a passive at this tier: decay / (decay + intake). */
export function passiveShare(tier: number, mod: WheelSlot['mod'], realm: RealmId) {
  const decay = passiveDecay(tier, mod);
  const intake = Math.min(WHEEL_PHYSICS.BASE_INFLOW_PER_PULSE[realm], passiveIntakeCap(tier));
  return Math.round(decay * 100 / (decay + intake));
}

/** Top caption: 「玉壶 · 6 阶（距 8 阶还差 22 灵）」, or 「剑碑 5 阶 · 将跌落」 while the warning is up. */
export function passiveCaption(slot: WheelSlot, warning = false) {
  const art = slot.art ? COPY.arts[slot.art].short : '';
  const tier = passiveTierOf(slot);
  if (warning) return format(COPY.ui.passiveWarn, { art, tier });
  const next = nextPassiveMilestone(tier) ?? (tier < passiveMaxTier(slot.mod) ? tier + 1 : null);
  if (next === null) return format(COPY.ui.passiveTop, { art, tier });
  const points = Math.ceil((passiveCum(next, slot.mod) - slot.chargeMilli) / WHEEL_PHYSICS.MILLI_PER_POINT);
  return format(COPY.ui.passiveNext, { art, tier, next, points });
}

// The picker can also supply a dantian or mark a duplicate art with its target tier.
export type DisplayOffer = Offer | { kind: 'ult'; id: UltId; resonance?: Resonance[] }
  | { kind: 'art'; id: ArtId; upgrade?: boolean | MaxTier; nextTier?: 2 | 3; resonance?: Resonance[] };

export const runeBadge = { tag: COPY.ui.runeLabel, tagTone: 'buff' } as const;

function artFace(id: ArtId, tag?: string) {
  const { name, flavor: desc, role } = COPY.arts[id];
  return { copy: { name, desc, role, tag, badge: COPY.arts[id] }, form: 'plain' as const, icon: `ic-${id}` };
}

export function starterFace(id: StarterArtId) {
  return artFace(id, format(COPY.ui.maxTierLabel, { max: 1 }));
}

export function ultFace(id: UltId) {
  const { name, desc, role } = COPY.ults[id];
  return { copy: { name, desc, role, tag: COPY.ui.dantianTag }, form: 'plain' as const, icon: 'ic-dantian' };
}

export function offerFace(offer: DisplayOffer) {
  if (offer.kind === 'ult') return ultFace(offer.id);
  const match = offer.resonance?.[0];
  let tag = match && resonance(match);
  if (offer.kind === 'art') {
    if ('upgrade' in offer && offer.upgrade) {
      const next = ('nextTier' in offer && offer.nextTier) ? offer.nextTier : typeof offer.upgrade === 'number' ? offer.upgrade : undefined;
      tag = next ? format(COPY.ui.upgradeTag, { tier: next }) : '升阶';
    }
    return artFace(offer.id, tag);
  }
  const item = offer.kind === 'mod' ? COPY.mods[offer.id] : COPY.relics[offer.id];
  const form: Form = offer.kind === 'relic' ? 'octagon' : 'engraved';
  const icon = offer.kind === 'relic' ? `rl-${offer.id}` : undefined;
  return { copy: { name: item.name, desc: item.desc, role: undefined, tag, badge: offer.kind === 'mod' ? runeBadge : undefined }, form, icon };
}

export const manualArt = (art: keyof typeof ART | null) => art && ART[art].kind === 'manual';

export function honeEffect(art: WheelSlot['art'], maxTier?: MaxTier) {
  if (!art) return '先在下方选一件法宝';
  if (COPY.arts[art].passive) return COPY.arts[art].passive.honed;
  if (maxTier !== undefined && maxTier !== 3) {
    return `${format(COPY.ui.upgradeTag, { tier: maxTier + 1 })}：${COPY.arts[art].tiers[maxTier]}`;
  }
  if (art === 'censer') return '每升一阶积两缕青烟，上限三缕';
  if (art === 'ladle') return '泼满邻窍时追击该路敌人';
  if (art === 'pipe') return '威力提高25%，分流三成给两邻';
  return COPY.choices.hone.desc;
}

export function currentTier(slot: WheelSlot) {
  return Math.max(0, Math.min(tierOf(slot), slot.maxTier ?? 3) - 1);
}

export function slotEffect(slot: WheelSlot, warning = false) {
  if (!slot.art) return COPY.ui.emptySlotDesc;
  if (isPassiveSlot(slot)) return passiveCaption(slot, warning);
  const art = COPY.arts[slot.art];
  const tier = currentTier(slot);
  const reached = tierOf(slot);
  const name = reached ? COPY.ui.tiers[tier] : COPY.ui.charging;
  const step = tierStep(slot);
  const progress = format(COPY.ui.nextTier, { tier: name, percent: Math.floor(slot.chargeMilli % step * 100 / step) });
  return format(COPY.ui.topEffect, { art: art.name, tier: reached >= (slot.maxTier ?? 3) ? name : progress, effect: art.tiers[tier] || art.tiers[0] });
}
