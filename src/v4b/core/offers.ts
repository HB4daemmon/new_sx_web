import { ART_IDS, MOD_IDS, RELIC_IDS } from './ids.js';
import type { RelicStacks } from './bus.js';
import { ART, isPassiveArt, LOT_GROUP, PASSIVE_FORBIDDEN_MODS, PASSIVE_LAUNCH_OFFER_LIMIT, RELIC, type RelicEngine } from './content.js';
import type { ArtId, BodyId, LotId, ModId, RelicId, ResonanceId, UltId } from './ids.js';
import { EXPEDITION_ULTS } from './profile.js';
import { pick, random, type RngStreams } from './rng.js';
import type { WheelSlot } from './slots.js';

export type Resonance =
  | { id: Extract<ResonanceId, 'withArt'>; art: ArtId }
  | { id: Extract<ResonanceId, 'withBody'>; body: BodyId }
  | { id: Extract<ResonanceId, 'bridge'>; from: RelicEngine; to: RelicEngine };

export type Offer = (
  | { kind: 'art'; id: ArtId; upgrade?: boolean; nextTier?: 2 | 3 }
  | { kind: 'ult'; id: UltId }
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

export function artOffer(id: ArtId, context: OfferContext): Extract<Offer, { kind: 'art' }> {
  const { engine } = ART[id];
  const art = context.slots.find(slot => slot.art && ART[slot.art].engine === engine)?.art;
  return { kind: 'art', id, resonance: art ? [{ id: 'withArt', art }] : [] };
}

export function upgradeableArts(ctx: OfferContext) {
  return ctx.slots.filter((slot): slot is WheelSlot & { art: ArtId; maxTier: 1 | 2 } =>
    !!slot.art && !isPassiveArt(slot.art) && slot.maxTier < 3);
}

export function upgradeOffer(id: ArtId, nextTier: 2 | 3, ctx: OfferContext): Offer {
  return { ...artOffer(id, ctx), upgrade: true, nextTier };
}

export function drawUlt(current: UltId, rng: RngStreams, previous: readonly Offer[] = []): UltId {
  const pool = EXPEDITION_ULTS.filter(id => id !== current);
  const fresh = pool.filter(id => !previous.some(o => o.id === id));
  return pick(fresh.length ? fresh : pool, rng, 'lootStream')!;
}

export const HIGH_RELICS = ['swordManual', 'prism', 'thunderCore', 'arcRing', 'bridge', 'triBell', 'volley', 'quakeDrum'] as const;
export const PRICES = { relic: 120, art: 90, ult: 100, mod: 45, refresh: 15 } as const;

interface Inventory extends OfferContext {
  ultId: UltId;
  bagArtifacts: readonly ArtId[];
  unlockedArtifacts: readonly ArtId[];
}

/** Both shelves and drafts count banked passives against the launch limit. */
export function availableArts(ctx: Inventory, pool: readonly ArtId[]) {
  const owned = [...ctx.slots.map(slot => slot.art), ...ctx.bagArtifacts];
  const room = owned.filter(isPassiveArt).length < PASSIVE_LAUNCH_OFFER_LIMIT;
  return pool.filter(id => !owned.includes(id) &&
    (!isPassiveArt(id) || (room && ctx.unlockedArtifacts.includes(id))));
}

export function marketShelf(ctx: Inventory, rng: RngStreams, previous: readonly Offer[] = []): Offer[] {
  const fresh = <T extends string>(pool: readonly T[]) => {
    const unseen = pool.filter(id => !previous.some(item => item.id === id));
    return unseen.length ? unseen : pool;
  };
  const relic = relicOffers(fresh(HIGH_RELICS), ctx, rng, 1)[0];
  const art = pick(fresh(availableArts(ctx, ART_IDS)), rng, 'lootStream');
  const upgrades = upgradeableArts(ctx);
  const unseen = upgrades.filter(slot => !previous.some(o => o.id === slot.art));
  const upgrade = pick(unseen.length ? unseen : upgrades, rng, 'lootStream');
  const mod = pick(fresh(MOD_IDS), rng, 'lootStream')!;
  const shelf: Offer[] = [relic, art ? artOffer(art, ctx) : relicOffers(RELIC_IDS.filter(id => id !== relic.id), ctx, rng, 1)[0]];
  if (upgrade && random(rng, 'lootStream') < .75) {
    shelf.push(upgradeOffer(upgrade.art, upgrade.maxTier === 1 ? 2 : 3, ctx));
  } else shelf.push(modOffer(mod, ctx));
  if (random(rng, 'lootStream') < .45) {
    const index = shelf[2].kind === 'art' ? 1 : 2;
    shelf[index] = { kind: 'ult', id: drawUlt(ctx.ultId, rng, previous), resonance: [] };
  }
  return shelf;
}
