import type { RelicStacks } from './bus.js';
import { ART, LOT_GROUP, RELIC, type RelicEngine } from './content.js';
import type { ArtId, BodyId, LotId, ModId, RelicId, ResonanceId } from './ids.js';
import { pick, random, type RngStreams } from './rng.js';
import type { WheelSlot } from './slots.js';

export type Resonance =
  | { id: Extract<ResonanceId, 'withArt'>; art: ArtId }
  | { id: Extract<ResonanceId, 'withBody'>; body: BodyId }
  | { id: Extract<ResonanceId, 'bridge'>; from: RelicEngine; to: RelicEngine };

export type Offer = (
  | { kind: 'art'; id: ArtId }
  | { kind: 'mod'; id: ModId }
  | { kind: 'relic'; id: RelicId }
) & { resonance: Resonance[] };

interface OfferContext {
  slots: readonly WheelSlot[];
  body: BodyId;
  relics: RelicStacks;
}

type RelicOffer = Extract<Offer, { kind: 'relic' }>;

export function relicOffer(id: RelicId, context: OfferContext): RelicOffer {
  const { engine, bridge } = RELIC[id];
  const resonance: Resonance[] = [];
  const art = context.slots.find(slot => slot.art && (ART[slot.art].engine === engine || ART[slot.art].engine === bridge))?.art;
  if (art) resonance.push({ id: 'withArt', art });
  if ((engine === 'overflow' && context.body !== 'leigu') || (engine === 'thunder' && context.body === 'leigu')) {
    resonance.push({ id: 'withBody', body: context.body });
  }
  if (bridge) resonance.push({ id: 'bridge', from: engine, to: bridge });
  return { kind: 'relic', id, resonance };
}

export function relicOffers(pool: readonly RelicId[], context: OfferContext, streams: RngStreams, count = 3) {
  let available = [...new Set(pool)].filter(id => (context.relics[id] ?? 0) < (RELIC[id].max ?? Infinity))
    .map(id => relicOffer(id, context));
  const offers: RelicOffer[] = [];
  if (count <= 0) return offers;
  const take = (eligible: typeof available) => {
    const chosen = pick(eligible, streams, 'lootStream');
    if (!chosen) return;
    offers.push(chosen);
    available = available.filter(offer => offer.id !== chosen.id);
  };
  const resonant = available.filter(offer => offer.resonance.some(tag => tag.id !== 'bridge'));
  take(resonant.length ? resonant : available);
  if (count <= 1) return offers;
  take(available);
  if (count <= 2) return offers;
  const separate = available.filter(offer => !offers.some(picked =>
    RELIC[picked.id].engine === RELIC[offer.id].engine));
  const bridges = separate.filter(offer => offer.resonance.some(tag => tag.id === 'bridge'));
  take(bridges.length ? bridges : separate.length ? separate : available);
  return offers;
}

export function drawLot(unlocked: readonly LotId[], streams: RngStreams): LotId | null {
  const plain = unlocked.filter(id => LOT_GROUP[id] === 'plain');
  const double = unlocked.filter(id => LOT_GROUP[id] === 'double');
  const totalWeight = (plain.length ? 45 : 0) + (double.length ? 30 : 0);
  if (!totalWeight) return null;
  const group = random(streams, 'lootStream') * totalWeight < (plain.length ? 45 : 0) ? plain : double;
  return pick(group, streams, 'lootStream') ?? null;
}

export function modOffer(id: ModId, context: OfferContext): Offer {
  const manual = id === 'backflow' || id === 'hover' || id === 'burst';
  const auto = id === 'gourd' || id === 'lock';
  const art = context.slots.find(slot => slot.art && (manual ?
    ART[slot.art].kind === 'manual' || slot.mod === 'lock' : !auto || ART[slot.art].kind === 'auto'))?.art;
  return { kind: 'mod', id, resonance: art ? [{ id: 'withArt', art }] : [] };
}

export function artOffer(id: ArtId, context: OfferContext): Offer {
  const { engine } = ART[id];
  const art = context.slots.find(slot => slot.art && ART[slot.art].engine === engine)?.art;
  return { kind: 'art', id, resonance: art ? [{ id: 'withArt', art }] : [] };
}
