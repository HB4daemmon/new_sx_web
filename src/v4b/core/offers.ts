import { ART_IDS, MOD_IDS, RELIC_IDS } from './ids.js';
import type { RelicStacks } from './bus.js';
import { ART, isPassiveArt, LOT_GROUP, PASSIVE_LAUNCH_OFFER_LIMIT, RELIC, type RelicEngine } from './content.js';
import type { ArtId, BodyId, LotId, ModId, RelicId, ResonanceId, UltId } from './ids.js';
import { EXPEDITION_ULTS } from './profile.js';
import { pick, random, type RngStreams } from './rng.js';
import { loadoutOf, mainSet, pieceGain, SETS, type Loadout, type Piece, type SetId } from './sets.js';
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
  /** 池子见底时的兜底：一袋灵石。 */
  | { kind: 'stones'; id: 'stones'; amount: number }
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
  const art = (context.slots.find(slot => slot.art && !slot.mod) ?? context.slots.find(slot => slot.art))?.art;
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
export const PRICES = { relic: 120, art: 90, ult: 100, mod: 45, stones: 0, refresh: 15 } as const;
export const STONE_OFFER = 60;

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

// ---------- 成型保底与兜底 ----------

/** 这张奖励算哪一件（升阶、丹田、灵石不计件）。 */
export function offerPiece(offer: Offer): Piece | null {
  if (offer.kind === 'relic' || offer.kind === 'mod') return { kind: offer.kind, id: offer.id } as Piece;
  return offer.kind === 'art' && !offer.upgrade ? { kind: 'art', id: offer.id } : null;
}

/** 卡面标签用：拿下这张后凑成哪套、凑到几件。 */
export function offerSet(offer: Offer, loadout: Loadout, only?: SetId) {
  const piece = offerPiece(offer);
  return piece && pieceGain(piece, loadout, only);
}

/** 主套路已有 1 / 2 / 3 件及以上时，三选一里补进一件同套的概率。 */
export const STEER_CHANCE = [0, .65, .9, .5] as const;

/**
 * 成型保底：三张里没有主套路的件时，按概率把首位奇珍换成同套的一件；
 * 三张全是主套路时，把末位换成别套的奇珍，留一条岔路。
 */
export function steerOffers(
  offers: Offer[], ctx: OfferContext, reach: { relics: readonly RelicId[]; arts: readonly ArtId[] }, rng: RngStreams,
) {
  const loadout = loadoutOf(ctx.slots, ctx.relics);
  const main = mainSet(loadout);
  if (!main) return;
  const fresh = (id: string) => !offers.some(offer => offer.id === id);
  const inMain = (offer: Offer) => !!offerSet(offer, loadout, main.id);
  if (offers[0]?.kind === 'relic' && !offers.some(inMain) &&
      random(rng, 'lootStream') < STEER_CHANCE[Math.min(3, main.count)]) {
    const set = SETS[main.id];
    const relics = reach.relics.filter(id => set.relics.includes(id) && !ctx.relics[id] && fresh(id));
    const arts = reach.arts.filter(id => set.arts.includes(id) && fresh(id));
    const id = pick([...new Set<RelicId | ArtId>([...relics, ...arts])], rng, 'lootStream');
    if (id) offers[0] = (relics as readonly string[]).includes(id) ? relicOffer(id as RelicId, ctx) : artOffer(id as ArtId, ctx);
  }
  if (offers.length === 3 && offers.every(inMain)) {
    const others = reach.relics.filter(id => !SETS[main.id].relics.includes(id) && fresh(id) &&
      (ctx.relics[id] ?? 0) < (RELIC[id].max ?? Infinity));
    const id = pick([...new Set(others)], rng, 'lootStream');
    if (id) offers[2] = relicOffer(id, ctx);
  }
}

/** 奖励不留空位：池子见底时依次用升阶、灵纹、灵石补齐三张。 */
export function fillOffers(offers: readonly (Offer | undefined)[], ctx: OfferContext, mods: readonly ModId[], rng: RngStreams) {
  const out = offers.filter((offer): offer is Offer => !!offer).slice(0, 3);
  while (out.length < 3) {
    const upgrades = upgradeableArts(ctx).filter(slot => !out.some(o => o.kind === 'art' && o.id === slot.art));
    const runes = mods.filter(id => !out.some(o => o.kind === 'mod' && o.id === id));
    const upgrade = pick(upgrades, rng, 'lootStream');
    const rune = upgrade ? undefined : pick(runes, rng, 'lootStream');
    out.push(upgrade ? upgradeOffer(upgrade.art, upgrade.maxTier === 1 ? 2 : 3, ctx) : rune ? modOffer(rune, ctx) :
      { kind: 'stones', id: 'stones', amount: STONE_OFFER, resonance: [] });
  }
  return out;
}
