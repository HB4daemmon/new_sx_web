import { ART_IDS, MOD_IDS, RELIC_IDS } from './ids.js';
import type { RelicStacks } from './bus.js';
import { ART, isPassiveArt, LOT_GROUP, PASSIVE_FORBIDDEN_MODS, PASSIVE_LAUNCH_OFFER_LIMIT, RELIC, type RelicEngine } from './content.js';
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
  // 被动「回流」「慢漏」也与回流底、倒扣葫口共鸣；锁灵封 / 破封口 / 悬封匣装不上被动。
  const fits = (art: ArtId, mod: ModId | null) => {
    const { kind } = ART[art];
    if (kind === 'passive') return !PASSIVE_FORBIDDEN_MODS.includes(id) && (id === 'backflow' || id === 'gourd' || (!manual && !auto));
    return manual ? kind === 'manual' || mod === 'lock' : !auto || kind === 'auto';
  };
  const art = context.slots.find(slot => slot.art && fits(slot.art, slot.mod))?.art;
  return { kind: 'mod', id, resonance: art ? [{ id: 'withArt', art }] : [] };
}

export function artOffer(id: ArtId, context: OfferContext): Offer {
  const { engine } = ART[id];
  const art = context.slots.find(slot => slot.art && ART[slot.art].engine === engine)?.art;
  return { kind: 'art', id, resonance: art ? [{ id: 'withArt', art }] : [] };
}

export const HIGH_RELICS = ['swordManual', 'prism', 'thunderCore', 'arcRing', 'bridge', 'triBell', 'volley', 'quakeDrum'] as const;
export const SCHOOLS = ['sword', 'thunder', 'overflow', 'seal'] as const;
export const PRICES = { relic: 165, art: 120, mod: 45, refresh: 15, dispel: 50, creditFee: 15 } as const;

interface Inventory extends OfferContext {
  bagArtifacts: readonly ArtId[];
  bagMods: readonly ModId[];
  unlockedArtifacts?: readonly ArtId[];
}

/** Shops and schools can teach an unfamiliar engine even on the first descent. */
export function marketShelf(ctx: Inventory, rng: RngStreams, previous: readonly Offer[] = []): Offer[] {
  const fresh = <T extends string>(pool: readonly T[]) => {
    const unseen = pool.filter(id => !previous.some(item => item.id === id));
    return unseen.length ? unseen : pool;
  };
  const passivesOwned = [...ctx.slots.map(s => s.art), ...ctx.bagArtifacts].filter(isPassiveArt).length;
  const allowArt = (id: ArtId) => !ctx.slots.some(s => s.art === id) && !ctx.bagArtifacts.includes(id) &&
    (!isPassiveArt(id) || (passivesOwned < PASSIVE_LAUNCH_OFFER_LIMIT && (!ctx.unlockedArtifacts || ctx.unlockedArtifacts.includes(id))));
  const art = pick(fresh(ART_IDS.filter(allowArt)), rng, 'lootStream');
  const mod = pick(fresh(MOD_IDS), rng, 'lootStream')!;
  const relic = relicOffers(fresh(HIGH_RELICS), ctx, rng, 1)[0];
  return [relic, art ? artOffer(art, ctx) : relicOffers(RELIC_IDS.filter(id => id !== relic.id), ctx, rng, 1)[0],
    modOffer(mod, ctx)];
}

export function schoolGifts(ctx: Inventory, rng: RngStreams): Offer[] {
  const passivesOwned = [...ctx.slots.map(s => s.art), ...ctx.bagArtifacts].filter(isPassiveArt).length;
  const allowArt = (id: ArtId) => !ctx.slots.some(s => s.art === id) && !ctx.bagArtifacts.includes(id) &&
    (!isPassiveArt(id) || (passivesOwned < PASSIVE_LAUNCH_OFFER_LIMIT && (!ctx.unlockedArtifacts || ctx.unlockedArtifacts.includes(id))));
  return SCHOOLS.map(engine => {
    const art = pick(ART_IDS.filter(id => ART[id].engine === engine && allowArt(id)), rng, 'lootStream');
    if (art && (!ctx.slots.some(s => s.art && ART[s.art].engine === engine) || random(rng, 'lootStream') < .5)) {
      return artOffer(art, ctx);
    }
    return relicOffers(RELIC_IDS.filter(id => RELIC[id].engine === engine), ctx, rng, 1)[0];
  });
}
