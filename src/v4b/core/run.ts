import { Battle, FIRST_FIGHT_GATE_FLOOR, type BattleCommand, type BattleEvent, type BattleSetup, type BattleSpec } from './battle.js';
import type { RelicStacks, TickLedger } from './bus.js';
import { FrameClock } from './clock.js';
import { ART, BODY, isPassiveArt, PASSIVE_MAX_EQUIPPED, RELIC } from './content.js';
import { diagnose, settlementHint, type BattleReport, type Diagnosis } from './diagnostics.js';
import {
  ART_IDS, BODY_IDS, CHOICE_IDS, DIAG_IDS, LOT_IDS, MOD_IDS, NODE_IDS, REALM_IDS, RELIC_IDS, STARTER_ARTS, ULT_IDS,
  type ArtId, type BodyId, type ChoiceId, type LotId, type ModId, type NodeId, type RealmId, type RelicId, type StarterArtId, type UltId,
} from './ids.js';
import { battleSpec, createMap, decisions, isFight, type ActMapGraph, type RunNode } from './map.js';
import {
  artOffer, availableArts, drawLot, drawUlt, HIGH_RELICS, marketShelf, modOffer, PRICES, relicOffers,
  fillOffers, steerOffers, upgradeableArts, upgradeOffer, type Offer,
} from './offers.js';
import {
  createProfile, EXPEDITION_ULTS, isFutureProfile, migrate, recordDao, settleProfile, type ProfileState, type Storage, type UnlockBatch,
} from './profile.js';
import type { DaoEntry } from './dao.js';
import { createStreams, pick, random, stateHash, type RngStreams } from './rng.js';
import {
  chargeCap, createSlots, isFar, isSlot, passiveMaxTier, PASSIVE_SLOT_DEFAULTS, passiveCum, passiveGracePulses,
  SLOT_INDICES, tierStep, WHEEL_PHYSICS, wrapSlot, type MaxTier, type SlotIndex, type Slots, type WheelSlot,
} from './slots.js';

const P = WHEEL_PHYSICS;
// 8：一局从 12 步扩到 21 步、波次与曲线重排后，旧规则下存的半途远征不再续玩（档案不受影响）。
const CONTENT_VERSION = 'v4b-expedition-8';
/** 行囊 holds at most this many spare artifacts. */
export const BAG_ART_MAX = 6;
export const RUN_SAVE_KEY = 'v4b.expedition';
// Earlier expeditions lack a starter command and use a different loot stream.
const RUN_SCHEMA_VERSION = 3;
const SKIP_STONES = 15;
const ABACUS_MILLI = 12_000;
const FIRST_RUN_RELICS = ['splitSword', 'thunderBell', 'pierceFeather', 'stoneLion', 'twinChannel', 'quakeDrum'] as const;
const roundedDamage = (damage: Record<string, number>) =>
  Object.fromEntries(Object.entries(damage).map(([src, n]) => [src, Math.round(n)]));
/** 战后白送的回血：普通 / 精英战与首领战。 */
export const BATTLE_HEAL = { fight: 16, boss: 36 } as const;
/** 精英战额外灵石。 */
export const ELITE_STONES = 30;
/** 战间保留底势：本战最高被动阶 ≥ 8 / 5 / 3 时，下一战分别从 5 / 3 / 1 阶起势。 */
export const PASSIVE_CARRY: readonly (readonly [number, number])[] = [[8, 5], [5, 3], [3, 1]];
export function passiveCarryTier(peak: number) {
  return PASSIVE_CARRY.find(([reached]) => peak >= reached)?.[1] ?? 0;
}
const SPRING_CHOICES = ['heal', 'restFill', 'swapUlt', 'restTune'] as const;
export const runChargeCap = (slot: Pick<WheelSlot, 'art' | 'mod' | 'maxTier'>) =>
  isPassiveArt(slot.art) ? chargeCap(slot) : Math.min(chargeCap(slot), slot.maxTier * tierStep(slot));

type Equipment = Pick<RunState, 'bagArtifacts' | 'honedBag' | 'bagMods' | 'artTiers'> & { slots: WheelSlot[] };

function canRemoveArt(slots: WheelSlot[], index: SlotIndex) {
  return !!slots[index]?.art && slots.some(s => s.index !== index && s.art && ART[s.art].power);
}

export function canUnequipSlot(state: Equipment, kind: 'art' | 'mod', index: SlotIndex) {
  return kind === 'art' ? state.bagArtifacts.length < BAG_ART_MAX && canRemoveArt(state.slots, index) :
    kind === 'mod' && !!state.slots[index]?.mod;
}

/** Draft and command replay must return exactly the same items, in the same order. */
export function unequipSlot(state: Equipment, kind: 'art' | 'mod', index: SlotIndex) {
  if (!canUnequipSlot(state, kind, index)) return false;
  const slot = state.slots[index];
  if (kind === 'art' && slot.art) {
    state.bagArtifacts.push(slot.art);
    state.artTiers[slot.art] = slot.maxTier;
    if (slot.honed) state.honedBag.push(slot.art);
    slot.art = null;
    slot.maxTier = 3;
    slot.honed = false;
    slot.chargeMilli = 0;
  } else if (slot.mod) {
    state.bagMods.push(slot.mod);
    slot.mod = null;
    slot.chargeMilli = Math.min(slot.chargeMilli, chargeCap(slot));
  }
  return true;
}

export function equipSlot(state: Equipment, kind: 'art' | 'mod', bagIndex: number, slotIdx: SlotIndex) {
  const slot = state.slots[slotIdx];
  if (kind === 'art') {
    const art = state.bagArtifacts[bagIndex];
    if (!art) return false;
    state.bagArtifacts.splice(bagIndex, 1);
    if (slot.art) {
      state.artTiers[slot.art] = slot.maxTier;
      state.bagArtifacts.push(slot.art); // the splice above always frees room for it
    }
    const honed = state.honedBag;
    if (slot.honed && slot.art) honed.push(slot.art);
    slot.honed = honed.includes(art);
    if (slot.honed) honed.splice(honed.indexOf(art), 1);
    slot.art = art;
    slot.maxTier = state.artTiers[art] ?? (isPassiveArt(art) ? 3 : 1);
    state.artTiers[art] = slot.maxTier;
    slot.chargeMilli = 0;
  } else {
    const mod = state.bagMods[bagIndex];
    if (kind !== 'mod' || !mod || !oneOf(mod, MOD_IDS)) return false;
    state.bagMods.splice(bagIndex, 1);
    if (slot.mod) state.bagMods.push(slot.mod);
    slot.mod = mod;
    slot.chargeMilli = Math.min(slot.chargeMilli, runChargeCap(slot));
  }
  return true;
}

type Phase = 'starter' | 'lot' | 'map' | 'battle' | 'event' | 'offer' | 'settlement';

const RISKS = ['safe', 'wound'] as const;
type Risk = typeof RISKS[number];
export const SALVAGE_STONES = 75;
export const RUINS_STONES = 35;

export interface Settlement {
  won: boolean;
  outcome: NonNullable<Battle['outcome']>;
  unlocks: UnlockBatch;
  diagnoses: Diagnosis[];
  hint?: ReturnType<typeof settlementHint>;
}

export interface RunState {
  schemaVersion: number;
  runId: string;
  contentVersion: string;
  seed: number;
  mode: 'expedition';
  seasonId: 's1';
  phase: Phase;
  isFirstRunCurated: boolean;
  bodyId: BodyId;
  ultId: UltId;
  springUlt: UltId | null;
  artTiers: Partial<Record<ArtId, MaxTier>>;
  realm: RealmId;
  actIndex: 1 | 2 | 3;
  actGraph: ActMapGraph;
  currentNodeId: NodeId | null;
  visibleNodeIds: NodeId[];
  visitedNodeIds: NodeId[];
  rngStreams: RngStreams;
  slots: Slots;
  activeSlotIndex: SlotIndex;
  bridgeTarget?: SlotIndex;
  lastPlayerDir: 0 | 1 | -1;
  gateHp: number;
  gateMaxHp: number;
  spiritStones: number;
  emberPoolMilli: number;
  omenId: LotId | null;
  relics: RelicStacks;
  bagArtifacts: ArtId[];
  bagMods: ModId[];
  honedBag: ArtId[];
  ruins: { depth: number; mod: ModId; risk: Risk; relic?: RelicId; honed?: ArtId; bonus?: RelicId } | null;
  carryOver: {
    dantianChargeMilli: number;
    pipeMilli: number;
    manualSealedChargeMilli: [number, number, number, number, number];
    preStakedSlotIdx: SlotIndex | null;
    preStakedStones: 0 | 25;
    puzzleLockActive: boolean;
    lastBattleUsedArtifacts: ArtId[];
  };
  worldState: {
    tribulationClouds: number;
    /** The battle banner reads this list. There are no pending events in this ruleset. */
    readonly unfinishedAffairs: readonly { kind: never }[];
  };
  offers: Offer[];
  battleReports: BattleReport[];
  frame: number;
  commandLog: LoggedCommand[];
  settlement: Settlement | null;
}

export type RunCommand = BattleCommand
  | { op: 'draw_lot' }
  | { op: 'choose_starter'; art: StarterArtId; body?: BodyId }
  | { op: 'choose_node'; targetNodeId: NodeId }
  | { op: 'choose_event'; optionId: ChoiceId; slotIdx?: SlotIndex }
  | { op: 'buy'; index: number; slotIdx?: SlotIndex }
  | { op: 'choose_offer'; index: number; slotIdx?: SlotIndex }
  | { op: 'skip' }
  | { op: 'swap_slots'; left: SlotIndex; right: SlotIndex }
  | { op: 'unequip'; kind: 'art' | 'mod'; slotIdx: SlotIndex }
  | { op: 'equip'; kind: 'art' | 'mod'; index: number; slotIdx: SlotIndex }
  | { op: 'bind'; slotIdx: SlotIndex; targetSlotIdx: SlotIndex; bridge?: boolean };

export interface LoggedCommand {
  frame: number;
  simTick: number;
  seq: number;
  nodeId: NodeId | null;
  command: RunCommand;
}

export interface ReplayRecord {
  seed: number;
  bodyId: BodyId;
  profile: ProfileState;
  finalFrame: number;
  commands: LoggedCommand[];
}

export type RunEvent = BattleEvent
  | { type: 'node'; id: NodeId }
  | { type: 'realm'; id: RealmId }
  | { type: 'lot'; id: LotId }
  | { type: 'starter'; art: StarterArtId }
  | { type: 'relic'; id: RelicId; stacks: number }
  | { type: 'offers'; offers: readonly Offer[] }
  | { type: 'settlement'; result: Settlement };

interface SaveEnvelope {
  profile: ProfileState;
  initialProfile?: ProfileState;
  run?: RunState;
  /** Opaque UI data (presentation stats) frozen together with the boundary it belongs to. */
  presentation?: unknown;
  /** Write revision: lets a session tell whether the disk changed since it last read or wrote it. */
  rev?: string;
}

export interface RunOptions {
  profile?: ProfileState; storage?: Storage; bodyId?: BodyId;
  /** UI data for the opening snapshot (e.g. zeroed stats), so it never inherits a previous run's. */
  presentation?: unknown;
}

let revCounter = 0;
/** Storage bookkeeping only (never simulation state), so wall time is fine here. */
const nextRev = () => `${Date.now().toString(36)}.${(++revCounter).toString(36)}`;
/** knownRev for a disk that held no save: any save appearing there later counts as a change. */
const EMPTY_DISK = '\u0000empty';
const revOf = (data: Record<string, unknown>) => typeof data.rev === 'string' ? data.rev : null;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const integer = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const within = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
const oneOf = <T>(value: unknown, valid: readonly T[]): value is T => valid.some(option => option === value);
const arrayOf = <T>(value: unknown, test: (entry: unknown) => entry is T): value is T[] =>
  Array.isArray(value) && value.every(test);
const ids = <T>(value: unknown, valid: readonly T[]): value is T[] =>
  arrayOf(value, (entry): entry is T => oneOf(entry, valid));

const openingHand = (graph: ActMapGraph) => graph.filter(node => node.step === 1).map(node => node.id);

function validGraph(value: unknown, expected: ActMapGraph): value is ActMapGraph {
  return Array.isArray(value) && value.length === expected.length && expected.every((node, index) => {
    const saved: unknown = value[index];
    return isRecord(saved) && saved.id === node.id && saved.act === node.act && saved.step === node.step &&
      saved.kind === node.kind && saved.trait === node.trait && saved.variation === node.variation && saved.wave === node.wave &&
      ids(saved.next, NODE_IDS) && saved.next.length === node.next.length &&
      saved.next.every((id, i) => id === node.next[i]);
  });
}

function validSlot(value: unknown, index: number): value is WheelSlot {
  if (!isRecord(value) || value.index !== index ||
      !(value.art === null || oneOf(value.art, ART_IDS)) || !(value.mod === null || oneOf(value.mod, MOD_IDS))) return false;
  const passive = value.art !== null && ART[value.art].kind === 'passive';
  if (!oneOf(value.maxTier, [1, 2, 3] as const) || (passive && value.maxTier !== 3)) return false;
  return integer(value.chargeMilli, 0, runChargeCap({ art: value.art, mod: value.mod, maxTier: value.maxTier })) &&
    integer(value.passiveGraceTicks, 0, passiveGracePulses(value.mod)) && integer(value.passiveGraceArmed, 0, 7) &&
    integer(value.passiveMilestonesHit, 0, 7) && integer(value.passiveProcWindow, 0, 4) &&
    integer(value.passiveTimer) && integer(value.passiveProcCount) &&
    integer(value.passiveLastProcTick, PASSIVE_SLOT_DEFAULTS.passiveLastProcTick) &&
    integer(value.boundTargetSlotIdx, 0, 4) &&
    (value.inflowSplitSlotIdx === undefined || integer(value.inflowSplitSlotIdx, 0, 4)) &&
    typeof value.honed === 'boolean' && integer(value.wenPills, 0, 3) && integer(value.wuPills, 0, 3 - value.wenPills) &&
    integer(value.pillProgressMilli, 0, P.PILL_MILLI - 1) && integer(value.siphonPulseCount) &&
    integer(value.incense, 0, 3) && integer(value.autoPulses) &&
    ids(value.bonusEchoQueue, ['incense', 'sword_echo']) && value.bonusEchoQueue.length <= 3;
}

const ENGINES: readonly unknown[] = [...new Set<unknown>([
  ...Object.values(ART).map(art => art.engine),
  ...Object.values(RELIC).flatMap(relic => relic.bridge ? [relic.engine, relic.bridge] : [relic.engine]),
])];

function validResonance(tag: unknown): tag is Record<string, unknown> {
  if (!isRecord(tag)) return false;
  if (tag.id === 'withArt') return oneOf(tag.art, ART_IDS);
  if (tag.id === 'withBody') return oneOf(tag.body, BODY_IDS);
  return tag.id === 'bridge' && ENGINES.includes(tag.from) && ENGINES.includes(tag.to);
}

function validOffer(value: unknown, slots: WheelSlot[], bag: ArtId[], ultId: UltId) {
  if (!isRecord(value) || !arrayOf(value.resonance, validResonance)) return false;
  if (value.kind === 'art' && value.upgrade === true) {
    const slot = slots.find(s => s.art === value.id);
    return !!slot?.art && !isPassiveArt(slot.art) && slot.maxTier < 3 && value.nextTier === slot.maxTier + 1;
  }
  if (value.nextTier !== undefined || (value.upgrade !== undefined && (value.kind !== 'art' || value.upgrade !== false))) return false;
  if (value.kind === 'ult') return oneOf(value.id, EXPEDITION_ULTS) && value.id !== ultId;
  if (value.kind === 'art') return oneOf(value.id, ART_IDS) && !bag.includes(value.id) && !slots.some(s => s.art === value.id);
  if (value.kind === 'mod') return oneOf(value.id, MOD_IDS);
  if (value.kind === 'stones') return value.id === 'stones' && integer(value.amount, 1, 999);
  return value.kind === 'relic' && oneOf(value.id, RELIC_IDS);
}

function validSettlement(value: unknown) {
  return isRecord(value) && typeof value.won === 'boolean' &&
    oneOf(value.outcome, ['won', 'lost', 'timeout', 'retreat', 'stop']) &&
    value.won === oneOf(value.outcome, ['won', 'stop']) &&
    isRecord(value.unlocks) && ids(value.unlocks.lots, LOT_IDS) && ids(value.unlocks.mods, MOD_IDS) &&
    ids(value.unlocks.relics, RELIC_IDS) && typeof value.unlocks.shortShare === 'boolean' &&
    (value.unlocks.arts === undefined || ids(value.unlocks.arts, ART_IDS)) &&
    (value.unlocks.bodies === undefined || ids(value.unlocks.bodies, BODY_IDS)) &&
    Array.isArray(value.diagnoses) && value.diagnoses.every(item =>
      isRecord(item) && oneOf(item.id, DIAG_IDS) && isRecord(item.params)) &&
    (value.hint === undefined || (isRecord(value.hint) && integer(value.hint.battleCount) &&
      within(value.hint.hpLost, Number.MAX_SAFE_INTEGER)));
}

function validCommand(command: unknown): command is RunCommand {
  if (!isRecord(command)) return false;
  switch (command.op) {
    case 'draw_lot': case 'tap_dantian': case 'skip': case 'retreat': case 'puzzle_stop':
      return true;
    case 'choose_starter': return oneOf(command.art, STARTER_ARTS) && (command.body === undefined || oneOf(command.body, BODY_IDS));
    case 'choose_node': return oneOf(command.targetNodeId, NODE_IDS);
    case 'choose_event': return oneOf(command.optionId, CHOICE_IDS) &&
      (command.slotIdx === undefined || integer(command.slotIdx, 0, 4));
    case 'buy': case 'choose_offer': return !('credit' in command) && integer(command.index, 0, 2) &&
      (command.slotIdx === undefined || integer(command.slotIdx, 0, 4));
    case 'swap_slots': return integer(command.left, 0, 4) && integer(command.right, 0, 4) && command.left !== command.right;
    case 'unequip': return oneOf(command.kind, ['art', 'mod']) && integer(command.slotIdx, 0, 4);
    case 'equip': return oneOf(command.kind, ['art', 'mod']) && integer(command.index) && integer(command.slotIdx, 0, 4);
    case 'bind': return integer(command.slotIdx, 0, 4) && integer(command.targetSlotIdx, 0, 4) &&
      (command.bridge === undefined || typeof command.bridge === 'boolean');
    case 'drag': return oneOf(command.dir, [-1, 1]) && integer(command.teethPassed, 1) && integer(command.targetSlotIdx, 0, 4) &&
      (command.reversed === undefined || typeof command.reversed === 'boolean') &&
      (command.settled === undefined || typeof command.settled === 'boolean');
    case 'tap_slot': return integer(command.slotIdx, 0, 4);
    case 'tap_enemy': return command.enemyUid === null || integer(command.enemyUid, 1);
    case 'tap_cloud': return command.cloud === null || integer(command.cloud, 0, P.CLOUDS_MAX - 1);
    default: return false;
  }
}

function migrateRun(value: unknown): RunState | undefined {
  if (!isRecord(value) || value.schemaVersion !== RUN_SCHEMA_VERSION || value.contentVersion !== CONTENT_VERSION ||
      !integer(value.seed, 0, 0xffff_ffff) || typeof value.isFirstRunCurated !== 'boolean' ||
      typeof value.runId !== 'string' || value.mode !== 'expedition' || value.seasonId !== 's1' ||
      !oneOf(value.ultId, ULT_IDS) ||
      !oneOf(value.phase, ['starter', 'lot', 'map', 'battle', 'event', 'offer', 'settlement'] as const) ||
      !oneOf(value.bodyId, BODY_IDS) || !oneOf(value.realm, REALM_IDS) || !integer(value.actIndex, 1, 3)) return;
  const expected = createMap(value.isFirstRunCurated, createStreams(value.seed));
  if (!validGraph(value.actGraph, expected) ||
      !ids(value.visibleNodeIds, NODE_IDS) || !ids(value.visitedNodeIds, NODE_IDS)) return;
  const root = openingHand(expected);
  const visited = value.visitedNodeIds;
  let successors = root;
  let entryNodes = root;
  let current: RunNode | undefined;
  for (const id of visited) {
    if (!successors.includes(id)) return;
    entryNodes = successors;
    current = expected.find(node => node.id === id)!;
    successors = current.next;
  }
  if (value.currentNodeId !== (current?.id ?? null) || value.actIndex !== (current?.act ?? 1)) return;
  const opening = value.phase === 'lot' || value.phase === 'starter';
  if ((opening && current) || (!opening && !current && value.phase !== 'map')) return;
  const needsLot = !value.isFirstRunCurated && value.phase !== 'lot';
  if ((value.phase === 'lot' && value.isFirstRunCurated) || needsLot !== (value.omenId !== null)) return;
  if (value.phase === 'map' && !successors.length) return;
  // The incoming frontier is retained while a node is active, then openMap publishes its successors.
  const visible = value.phase === 'map' ? successors : value.phase === 'settlement' ? [] : entryNodes;
  if (value.visibleNodeIds.length !== visible.length || value.visibleNodeIds.some((id, i) => id !== visible[i])) return;
  if (!isRecord(value.worldState) || !integer(value.worldState.tribulationClouds, 0, P.CLOUDS_MAX)) return;
  if (!Array.isArray(value.worldState.unfinishedAffairs) || value.worldState.unfinishedAffairs.length) return;
  if (value.phase === 'battle' && (!current || !isFight(current))) return;
  if (value.phase === 'event' && (!current || isFight(current))) return;
  if (value.phase === 'offer' && (!current || !isFight(current) || current.id === 'n12_tribulation')) return;
  const ruins = value.ruins;
  if (value.phase === 'event' && current?.kind === 'ruins') {
    if (!isRecord(ruins) || !integer(ruins.depth, 1, 3) || !oneOf(ruins.mod, MOD_IDS) || !oneOf(ruins.risk, RISKS) ||
      (ruins.depth === 1 ? ruins.relic !== undefined : !oneOf(ruins.relic, HIGH_RELICS)) ||
      (ruins.depth === 3 ? !oneOf(ruins.bonus, HIGH_RELICS) : ruins.bonus !== undefined) ||
      (ruins.honed !== undefined && !oneOf(ruins.honed, ART_IDS))) return;
  } else if (ruins !== null) return;
  const emberPoolMilli = value.emberPoolMilli === undefined ? 0 : value.emberPoolMilli;
  if (!integer(emberPoolMilli, 0, P.EMBER_CAP) || !integer(value.activeSlotIndex, 0, 4) ||
      (value.bridgeTarget !== undefined && !integer(value.bridgeTarget, 0, 4)) ||
      !oneOf(value.lastPlayerDir, [-1, 0, 1]) || !integer(value.gateMaxHp, 1) ||
      !within(value.gateHp, value.gateMaxHp) || (value.phase !== 'settlement' && value.gateHp === 0) ||
      !integer(value.spiritStones) || !integer(value.frame) ||
      !(value.omenId === null || oneOf(value.omenId, LOT_IDS))) return;
  const streams = value.rngStreams;
  if (!isRecord(streams) || !integer(streams.mapStream, 0, 0xffff_ffff) ||
      !integer(streams.lootStream, 0, 0xffff_ffff) || !integer(streams.combatStream, 0, 0xffff_ffff)) return;
  const slots = value.slots;
  const bag = value.bagArtifacts;
  if (!Array.isArray(slots) || slots.length !== SLOT_INDICES.length || !slots.every(validSlot) ||
      slots.every(slot => !slot.art) !== opening || !ids(bag, ART_IDS) || bag.length > BAG_ART_MAX || !ids(value.bagMods, MOD_IDS) ||
      !ids(value.honedBag, bag) || new Set(value.honedBag).size !== value.honedBag.length ||
      !isRecord(value.relics) || !Object.entries(value.relics).every(([id, stacks]) =>
        oneOf(id, RELIC_IDS) && integer(stacks, 1, RELIC[id].max))) return;
  const tiers = value.artTiers;
  const owned = [...slots.flatMap(slot => slot.art ? [slot.art] : []), ...bag];
  if (!isRecord(tiers) || new Set(owned).size !== owned.length || (opening && bag.length) ||
      Object.keys(tiers).length !== owned.length ||
      !owned.every(id => integer(tiers[id], 1, 3) && (!isPassiveArt(id) || tiers[id] === 3)) ||
      slots.some(slot => slot.art && tiers[slot.art] !== slot.maxTier)) return;
  const carry = value.carryOver;
  if (!isRecord(carry) || !integer(carry.dantianChargeMilli, 0, P.DANTIAN_CAP) ||
      !integer(carry.pipeMilli, 0, P.DANTIAN_CAP - carry.dantianChargeMilli) ||
      !Array.isArray(carry.manualSealedChargeMilli) || carry.manualSealedChargeMilli.length !== SLOT_INDICES.length ||
      !carry.manualSealedChargeMilli.every((charge, index) => integer(charge, 0, runChargeCap(slots[index]))) ||
      !(carry.preStakedSlotIdx === null || integer(carry.preStakedSlotIdx, 0, 4)) ||
      !oneOf(carry.preStakedStones, [0, 25]) || typeof carry.puzzleLockActive !== 'boolean' ||
      !ids(carry.lastBattleUsedArtifacts, ART_IDS) || carry.lastBattleUsedArtifacts.length > 3) return;
  const ultId = value.ultId;
  if (!Array.isArray(value.offers) || value.offers.length > 3 ||
      !value.offers.every(o => validOffer(o, slots, bag, ultId))) return;
  const event = value.phase === 'event' ? current?.kind : null;
  if (event === 'spring' ? !oneOf(value.springUlt, EXPEDITION_ULTS) || value.springUlt === ultId : value.springUlt !== null) return;
  if (event !== 'market' && value.offers.length !== (value.phase === 'offer' ? 3 : event === 'forge' ? 1 : 0)) return;
  if (event === 'forge' && value.offers[0].kind !== 'mod') return;
  if (value.phase === 'settlement' ? !validSettlement(value.settlement) ||
      (isRecord(value.settlement) && value.settlement.won && current?.id !== 'n12_tribulation') : value.settlement !== null) return;
  if (!Array.isArray(value.battleReports) || !value.battleReports.every(report =>
    isRecord(report) && oneOf(report.node, NODE_IDS) && within(report.wallLost, Number.MAX_SAFE_INTEGER) &&
    [report.elapsedMs, report.voidedMilli, report.timeFullDantianMs, report.redCount,
      report.redTotalMs, report.missedLockMs].every(n => integer(n)) && integer(report.clouds, 0, P.CLOUDS_MAX) &&
    [report.passiveTierTotal, report.passivePulses].every(n => n === undefined || integer(n)) &&
    (report.redSealSlots === undefined || integer(report.redSealSlots, 0, SLOT_INDICES.length)) &&
    (report.gateFloorHit === undefined || report.gateFloorHit === true) &&
    (report.damage === undefined || (isRecord(report.damage) &&
      Object.values(report.damage).every(n => within(n, Number.MAX_SAFE_INTEGER)))))) return;
  const frame = value.frame;
  let entered = 0;
  let lastFrame = 0;
  let depth = 1;
  let clouds: number = P.CLOUDS_BASE;
  const resolvedEvents = new Set<NodeId>();
  const startOps = [...(needsLot ? ['draw_lot'] : []), ...(opening ? [] : ['choose_starter'])];
  if (!Array.isArray(value.commandLog) || value.commandLog.length < startOps.length ||
      (opening && value.commandLog.length !== startOps.length)) return;
  if (!value.commandLog.every((entry, seq) => {
    const active = visited[entered - 1] ?? null;
    if (!isRecord(entry) || entry.seq !== seq || !integer(entry.frame, lastFrame, frame) ||
        !integer(entry.simTick) || entry.nodeId !== active || !validCommand(entry.command)) return false;
    const op = entry.command.op;
    if (seq < startOps.length) return op === startOps[seq] && entry.frame === 0 && entry.simTick === 0;
    if (op === 'draw_lot' || op === 'choose_starter') return false;
    lastFrame = entry.frame;
    if (entry.command.op === 'choose_event' || entry.command.op === 'buy') {
      const node = expected.find(n => n.id === active);
      if (!node || resolvedEvents.has(node.id)) return false;
      if (entry.command.op === 'buy') return node.kind === 'market';
      const option = entry.command.optionId;
      const choices: readonly ChoiceId[] = node.kind === 'spring' ? SPRING_CHOICES : decisions[node.kind];
      if (!choices.includes(option)) return false;
      if (option === 'explore') return ++depth <= 3;
      if (option === 'pact') {
        if (depth !== 3) return false;
        clouds++;
      }
      if (option === 'restTune' && --clouds < 0) return false;
      if (option !== 'refresh') resolvedEvents.add(node.id);
    }
    if (entry.command.op !== 'choose_node') return true;
    depth = 1;
    return entry.command.targetNodeId === visited[entered++];
  }) || entered !== visited.length) return;
  if (clouds !== value.worldState.tribulationClouds || (isRecord(ruins) && depth !== ruins.depth)) return;
  if (visited.some(id => !isFight(expected.find(node => node.id === id)!) &&
      resolvedEvents.has(id) !== (value.phase !== 'event' || id !== current?.id))) return;
  const pastBattles = visited.filter(id => isFight(expected.find(node => node.id === id)!));
  if (value.phase === 'battle' && pastBattles.pop() !== current?.id) return;
  if (value.battleReports.length !== pastBattles.length || value.battleReports.some((report, i) => report.node !== pastBattles[i])) return;
  return { ...value, emberPoolMilli } as unknown as RunState;
}

function readEnvelope(storage: Storage) {
  const raw = storage.get(RUN_SAVE_KEY);
  if (!raw) return null;
  let data: unknown;
  try { data = JSON.parse(raw) as unknown; }
  catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return isRecord(data) ? data : null;
}

function hasFutureProfile(data: Record<string, unknown> | null) {
  return isFutureProfile(data?.profile) || isFutureProfile(data?.initialProfile);
}

function readSave(storage: Storage): SaveEnvelope | 'futureProfile' | null {
  const data = readEnvelope(storage);
  if (!data) return null;
  const rev = revOf(data) ?? undefined;
  if (hasFutureProfile(data)) return 'futureProfile';
  const profile = migrate(data.profile);
  const run = migrateRun(data.run);
  const initial = data.initialProfile;
  const initialProfile = isRecord(initial) ? migrate(initial) : undefined;
  if (!run || !initialProfile || run.isFirstRunCurated !== (initialProfile.totalRuns === 0)) {
    if (Object.prototype.hasOwnProperty.call(data, 'run')) {
      // Best-effort cleanup: a full storage must not block a fresh in-memory run.
      try { storage.set(RUN_SAVE_KEY, JSON.stringify({ profile, rev })); } catch { /* the next checkpoint overwrites it */ }
    }
    return { profile, rev };
  }
  return { profile, initialProfile, run, presentation: data.presentation, rev };
}

/** The profile with more completed runs wins; ties keep `mine` (this session's in-memory copy). */
function newerProfile(mine: ProfileState | undefined, disk: ProfileState | undefined) {
  if (!mine) return disk;
  if (!disk) return mine;
  return disk.totalRuns > mine.totalRuns ? disk : mine;
}

export class Run {
  state: RunState;
  profile: ProfileState;
  battle: Battle | null = null;
  events: RunEvent[] = [];
  /** A newer on-disk profile is preserved and this run uses an in-memory profile. */
  readonly profileReadOnly: boolean;
  private ledgers: TickLedger[] = [];
  private initialProfile: ProfileState;
  private readonly clock = new FrameClock();
  private checkpointPending = false;
  private pendingSave: string | null = null;
  private battleStartStreams: RngStreams | null = null;
  private storage?: Storage;
  private detached = false;
  /** Disk revision this session last read or wrote: null = disk empty or pre-revision save, undefined = unknown. */
  private knownRev: string | null | undefined = undefined;
  /** Opaque UI data captured with every boundary snapshot (see SaveEnvelope.presentation); a function is called
   *  at capture time so the snapshot matches the boundary exactly. */
  presentation: unknown = undefined;

  constructor(seed: number, options: RunOptions = {}) {
    const canonicalSeed = seed >>> 0;
    let saved: ReturnType<typeof readSave> = null;
    // An unreadable storage starts a fresh run; persistBoundary() re-checks the disk before ever writing over it.
    if (options.storage) {
      try {
        saved = readSave(options.storage);
        this.knownRev = !saved ? EMPTY_DISK : saved !== 'futureProfile' ? saved.rev ?? null : null;
      } catch { saved = null; }
    }
    this.presentation = options.presentation;
    this.profileReadOnly = saved === 'futureProfile' || isFutureProfile(options.profile);
    if (!this.profileReadOnly) this.storage = options.storage;
    // Never regress: another session (or a write this session could not read back) may hold more progress.
    const mine = options.profile && !isFutureProfile(options.profile) ? migrate(options.profile) : undefined;
    const profile = options.profile && !mine ? options.profile
      : newerProfile(mine, saved === 'futureProfile' ? undefined : saved?.profile);
    // A newer on-disk profile stays untouched; this session still carries its own in-memory progress between runs.
    this.profile = this.profileReadOnly
      ? (options.profile && !isFutureProfile(options.profile) ? migrate(options.profile) : createProfile())
      : migrate(profile);
    this.initialProfile = clone(this.profile);
    const isFirstRunCurated = this.profile.totalRuns === 0;
    const bodyId = options.bodyId ?? 'sanxiu';
    const rngStreams = createStreams(canonicalSeed);
    const actGraph = createMap(isFirstRunCurated, rngStreams);
    this.state = {
      schemaVersion: RUN_SCHEMA_VERSION, runId: `${canonicalSeed}-${this.profile.totalRuns + 1}`,
      contentVersion: CONTENT_VERSION, seed: canonicalSeed, mode: 'expedition', seasonId: 's1',
      phase: isFirstRunCurated ? 'starter' : 'lot', bodyId, ultId: BODY[bodyId], springUlt: null, artTiers: {},
      isFirstRunCurated, realm: 'lianqi', actIndex: 1, actGraph, currentNodeId: null,
      visibleNodeIds: openingHand(actGraph), visitedNodeIds: [], rngStreams,
      slots: createSlots(),
      activeSlotIndex: 0, lastPlayerDir: 0, gateHp: 100, gateMaxHp: 100, spiritStones: 0, emberPoolMilli: 0,
      omenId: null, relics: {}, bagArtifacts: [], bagMods: [], honedBag: [], ruins: null,
      carryOver: {
        dantianChargeMilli: 0, pipeMilli: 0, manualSealedChargeMilli: [0, 0, 0, 0, 0],
        preStakedSlotIdx: null, preStakedStones: 0, puzzleLockActive: false, lastBattleUsedArtifacts: [],
      },
      worldState: { tribulationClouds: P.CLOUDS_BASE, unfinishedAffairs: [] },
      offers: [], battleReports: [], frame: 0, commandLog: [], settlement: null,
    };
    this.checkpoint();
  }

  static resume(storage: Storage) {
    const saved = readSave(storage);
    if (saved === 'futureProfile' || !saved?.run || !saved.initialProfile) return null;
    const run = new Run(saved.run.seed, { profile: saved.initialProfile });
    run.attachSave(storage, saved.run, saved.profile, saved.initialProfile);
    run.presentation = saved.presentation;
    run.knownRev = saved.rev ?? null;
    return run;
  }

  /** The profile on disk (for the 问道榜 at the title), or null when none can be read. */
  static readProfile(storage: Storage) {
    try {
      const data = readEnvelope(storage);
      return data && !hasFutureProfile(data) && isRecord(data.profile) ? migrate(data.profile) : null;
    } catch { return null; }
  }

  /** Records one 问道试剑 result on this run's profile and saves it with the next boundary write. */
  recordDao(entry: DaoEntry) {
    const result = recordDao(this.profile, entry);
    this.checkpointPending = true;
    this.flushCheckpoint();
    return result;
  }

  static isProfileReadOnly(storage: Storage) {
    return hasFutureProfile(readEnvelope(storage));
  }

  private attachSave(storage: Storage, state: RunState, profile: ProfileState, initialProfile: ProfileState) {
    // Assign on an instance constructed without storage, so resuming never writes a fresh checkpoint.
    this.storage = storage;
    this.state = state;
    this.profile = profile;
    this.initialProfile = initialProfile;
    if (this.state.phase === 'battle') {
      const node = this.currentNode;
      if (!node || !this.startBattle(node)) throw new Error('Missing battle at saved node');
    }
  }

  static replay(log: ReplayRecord) {
    const run = new Run(log.seed, { profile: log.profile, bodyId: log.bodyId });
    for (const entry of log.commands) {
      if (!Number.isSafeInteger(entry.frame) || entry.frame < run.state.frame) throw new Error('Invalid replay time');
      run.advanceFrames(entry.frame - run.state.frame);
      if (entry.frame !== run.state.frame || entry.seq !== run.state.commandLog.length || entry.nodeId !== run.state.currentNodeId ||
          entry.simTick !== (run.battle?.wheel.tick ?? 0) || !validCommand(entry.command) || !run.apply(entry.command)) {
        throw new Error(`Invalid replay command ${entry.seq}`);
      }
    }
    if (!Number.isSafeInteger(log.finalFrame) || log.finalFrame < run.state.frame) throw new Error('Invalid final frame');
    run.advanceFrames(log.finalFrame - run.state.frame);
    if (run.state.frame !== log.finalFrame) throw new Error('Replay ended early');
    return run;
  }

  get currentNode() { return this.state.actGraph.find(node => node.id === this.state.currentNodeId); }
  get availableNodes() { return this.state.actGraph.filter(node => this.state.visibleNodeIds.includes(node.id))
    .sort((a, b) => this.state.visibleNodeIds.indexOf(a.id) - this.state.visibleNodeIds.indexOf(b.id)); }
  get starterOptions() { return STARTER_ARTS; }
  get skipStones() { return SKIP_STONES; }

  get eventChoices(): readonly ChoiceId[] {
    if (this.state.phase !== 'event' || !this.currentNode) return [];
    if (this.state.ruins) return this.state.ruins.depth < 3 ? ['explore', 'withdraw'] : ['pact', 'withdraw'];
    if (this.currentNode.kind === 'spring' && this.state.springUlt) return SPRING_CHOICES;
    return decisions[this.currentNode.kind];
  }

  get tribulationPressure() { return this.state.worldState.tribulationClouds; }

  get riskPercent() { return this.state.ruins?.depth === 1 ? 40 : 80; }

  get riskDamage() {
    const nextFloor = (this.state.ruins?.depth ?? 0) + 1;
    return Math.min(nextFloor * 6, Math.max(0, this.state.gateHp - 1));
  }

  price(offer: Offer) { return PRICES[offer.kind]; }

  private get inventory() {
    const { slots, bodyId, relics, bagArtifacts, ultId } = this.state;
    return { slots, body: bodyId, relics, bagArtifacts, ultId, unlockedArtifacts: this.profile.unlockedArtifacts };
  }

  get heartDemonSilhouettes() {
    const slotted = this.state.slots.flatMap(slot => slot.art && ART[slot.art].power ? [slot.art] : []);
    const valid = this.state.carryOver.lastBattleUsedArtifacts.filter(art => slotted.includes(art));
    return [...new Set(valid.length ? valid : slotted)].slice(0, 3);
  }

  drainEvents() {
    const result = this.events;
    this.events = [];
    return result;
  }

  drainLedgers() {
    const ledgers = this.ledgers;
    this.ledgers = [];
    return ledgers;
  }

  apply(command: RunCommand) {
    const { frame, currentNodeId } = this.state;
    const simTick = this.battle?.wheel.tick ?? 0;
    if (!this.dispatch(command)) return false;
    this.state.commandLog.push({ frame, simTick, seq: this.state.commandLog.length, nodeId: currentNodeId, command: clone(command) });
    this.collectBattle();
    this.flushCheckpoint();
    return true;
  }

  step(dt: number) {
    if (this.battle) this.advanceFrames(this.clock.takeFrames(dt));
  }

  /** Replay time is measured in battle frames, with commands applied between frames. */
  advanceFrames(count: number) {
    for (let i = 0; i < count && this.battle; i++) {
      this.state.frame++;
      this.battle.advanceFrame();
      this.collectBattle();
      this.flushCheckpoint();
    }
  }

  replayRecord(): ReplayRecord {
    return clone({ seed: this.state.seed, bodyId: this.state.bodyId, profile: this.initialProfile,
      finalFrame: this.state.frame, commands: this.state.commandLog });
  }

  hash() { return stateHash({ run: this.state, profile: this.profile, battle: this.battle?.snapshot() }); }

  private dispatch(command: RunCommand): boolean {
    switch (command.op) {
      case 'draw_lot':
        return this.selectLot();
      case 'choose_starter':
        return this.chooseStarter(command.art, command.body);
      case 'choose_node':
        return this.enterNode(command.targetNodeId);
      case 'choose_event':
        return this.chooseEvent(command.optionId, command.slotIdx);
      case 'buy':
        return !('credit' in command) && this.buy(command.index, command.slotIdx);
      case 'choose_offer': {
        if (this.state.phase !== 'offer' || !this.earnOffer(this.state.offers[command.index], command.slotIdx)) return false;
        this.openMap();
        return true;
      }
      case 'skip':
        if (this.state.phase !== 'offer') return false;
        this.changeStones(SKIP_STONES);
        this.openMap();
        return true;
      case 'swap_slots':
        if (!this.canTune() || !isSlot(command.left) || !isSlot(command.right) || command.left === command.right) return false;
        this.swapSlots(command.left, command.right);
        return true;
      case 'unequip':
        if (!this.canTune() || !isSlot(command.slotIdx) || !unequipSlot(this.state, command.kind, command.slotIdx)) return false;
        this.state.carryOver.manualSealedChargeMilli[command.slotIdx] = this.state.slots[command.slotIdx].chargeMilli;
        this.checkpointPending = true;
        return true;
      case 'equip':
        if (!this.canTune() || !isSlot(command.slotIdx)) return false;
        return this.equip(command.kind, command.index, command.slotIdx);
      case 'bind':
        if (!this.canTune() || !isSlot(command.slotIdx) || !isSlot(command.targetSlotIdx) ||
            !isFar(command.slotIdx, command.targetSlotIdx)) return false;
        if (command.bridge) this.state.bridgeTarget = command.targetSlotIdx;
        else this.state.slots[command.slotIdx].boundTargetSlotIdx = command.targetSlotIdx;
        this.checkpointPending = true;
        return true;
      case 'drag':
        if (this.canTune() && isSlot(command.targetSlotIdx) && Number.isSafeInteger(command.teethPassed) &&
            command.teethPassed > 0 && (command.dir === 1 || command.dir === -1) &&
            wrapSlot(this.state.activeSlotIndex + command.dir * command.teethPassed) === command.targetSlotIdx) {
          this.state.activeSlotIndex = command.targetSlotIdx;
          this.checkpointPending = true;
          return true;
        }
        return this.battle?.apply(command) ?? false;
      default:
        return this.battle?.apply(command) ?? false;
    }
  }

  private enterNode(id: NodeId) {
    if (this.state.phase !== 'map' || !this.state.visibleNodeIds.includes(id)) return false;
    const node = this.state.actGraph.find(candidate => candidate.id === id);
    if (!node) return false;
    this.state.currentNodeId = id;
    this.state.actIndex = node.act;
    this.state.visitedNodeIds.push(id);
    this.events.push({ type: 'node', id });
    this.checkpointPending = true;
    const s = this.state;
    if (isFight(node)) return this.startBattle(node);
    s.phase = 'event';
    switch (node.kind) {
      case 'spring': s.springUlt = drawUlt(s.ultId, s.rngStreams); break;
      case 'market': s.offers = marketShelf(this.inventory, s.rngStreams); break;
      case 'forge': {
        const fresh = MOD_IDS.filter(id => !s.slots.some(slot => slot.mod === id));
        const mod = pick(fresh.length ? fresh : MOD_IDS, s.rngStreams, 'lootStream')!;
        s.offers = [modOffer(mod, this.inventory)];
        break;
      }
      case 'ruins': {
        const mod = pick(MOD_IDS, s.rngStreams, 'lootStream')!;
        s.ruins = { depth: 1, mod, risk: 'safe' };
        s.bagMods.push(mod);
        this.changeStones(RUINS_STONES);
        break;
      }
    }
    return true;
  }

  private startBattle(node: RunNode) {
    const spec = battleSpec(node, this.tribulationPressure, this.state.isFirstRunCurated);
    if (!spec) return false;
    const s = this.state;
    this.battleStartStreams = { ...s.rngStreams };
    s.phase = 'battle';
    const isFirstBattle = s.visitedNodeIds.length === 1;
    if (spec.puzzle) {
      for (const slot of s.slots) {
        if (!slot.art || ART[slot.art].kind !== 'manual') continue;
        slot.chargeMilli = 0;
        s.carryOver.manualSealedChargeMilli[slot.index] = 0;
      }
    }
    this.battle = this.createBattle(spec, {
      slots: s.slots, bodyId: s.bodyId, ultId: s.ultId, realm: s.realm, top: s.activeSlotIndex, lastPlayerDir: s.lastPlayerDir,
      relics: s.relics, bridgeTarget: s.bridgeTarget, dantianMilli: s.carryOver.dantianChargeMilli,
      pipeMilli: s.carryOver.pipeMilli, emberPoolMilli: s.emberPoolMilli,
      // 血玉算盘：每战首次拨盘注入 12 灵。
      ...(s.relics.abacus ? { abacusMilli: ABACUS_MILLI } : {}),
      lastBattleUsedArtifacts: s.carryOver.lastBattleUsedArtifacts,
      gateHp: s.gateHp, gateMaxHp: s.gateMaxHp, preStakedStones: s.carryOver.preStakedStones,
      shield: isFirstBattle && s.omenId === 'shouzhuo' ? 2 : 0,
      suppressStones: s.actIndex === 1 && s.omenId === 'shouzhuo',
      // 首局首场保底：山门最低留 1，不会战败。
      ...(s.isFirstRunCurated && isFirstBattle ? { gateFloor: FIRST_FIGHT_GATE_FLOOR } : {}),
    });
    s.carryOver.puzzleLockActive = this.battle.wheel.puzzleLockActive;
    return true;
  }

  protected createBattle(spec: BattleSpec, setup: BattleSetup) {
    return new Battle(spec, setup, this.state.rngStreams);
  }

  private buy(index: number, slotIdx?: SlotIndex) {
    const s = this.state;
    const offer = s.offers[index];
    if (s.phase !== 'event' || this.currentNode?.kind !== 'market' || !Number.isInteger(index) || !offer) return false;
    const price = this.price(offer);
    if (s.spiritStones < price || !this.earnOffer(offer, slotIdx)) return false;
    this.changeStones(-price);
    s.offers.splice(index, 1);
    // A new purchase may have displaced the target of another upgrade on this shelf.
    if (offer.kind === 'art' && !offer.upgrade) {
      s.offers = s.offers.filter(item => item.kind !== 'art' || !item.upgrade || !s.bagArtifacts.includes(item.id));
    }
    this.checkpointPending = true;
    return true;
  }

  private changeClouds(delta: number) {
    const world = this.state.worldState;
    world.tribulationClouds = Math.max(0, Math.min(P.CLOUDS_MAX, world.tribulationClouds + delta));
  }

  private explore(slot: WheelSlot) {
    const s = this.state;
    const ruins = s.ruins!;
    const damage = random(s.rngStreams, 'lootStream') < this.riskPercent / 100 ? this.riskDamage : 0;
    ruins.depth++;
    if (ruins.depth === 3 && slot.art && !slot.honed) {
      slot.honed = true;
      ruins.honed = slot.art;
    } else {
      const relic = relicOffers(HIGH_RELICS, this.inventory, s.rngStreams, 1)[0];
      this.addRelic(relic.id);
      ruins.relic = relic.id;
    }
    // Roll before the checkpoint so the player sees the same stake after resuming.
    if (ruins.depth === 3) ruins.bonus = relicOffers(HIGH_RELICS, this.inventory, s.rngStreams, 1)[0].id;
    ruins.risk = damage ? 'wound' : 'safe';
    if (damage) this.heal(-damage);
  }

  private chooseEvent(option: ChoiceId, slotIdx = this.state.activeSlotIndex) {
    if (!this.eventChoices.includes(option) || !isSlot(slotIdx)) return false;
    const s = this.state;
    const slot = s.slots[slotIdx];
    switch (option) {
      case 'refresh':
        if (s.spiritStones < PRICES.refresh) return false;
        this.changeStones(-PRICES.refresh);
        s.offers = marketShelf(this.inventory, s.rngStreams, s.offers);
        this.checkpointPending = true;
        return true;
      case 'leave': break;
      case 'hone':
        if (!slot.art) return false;
        if (this.upgrade(slot)) break;
        if (slot.honed) return false;
        slot.honed = true;
        break;
      case 'reforge': {
        const offer = s.offers[0];
        if (offer?.kind !== 'mod' || !this.earnOffer(offer, slotIdx)) return false;
        break;
      }
      case 'salvage':
        if (!this.canSalvage(slotIdx)) return false;
        if (slot.art) delete s.artTiers[slot.art];
        slot.art = null;
        slot.maxTier = 3;
        slot.honed = false;
        slot.chargeMilli = s.carryOver.manualSealedChargeMilli[slotIdx] = 0;
        this.changeStones(SALVAGE_STONES);
        break;
      case 'explore':
        this.explore(slot);
        this.checkpointPending = true;
        return true;
      case 'pact':
        if (!s.ruins?.bonus || !this.addRelic(s.ruins.bonus)) return false;
        this.changeClouds(1);
        break;
      case 'withdraw': break;
      case 'heal':
        if (s.gateHp >= s.gateMaxHp) return false;
        this.heal(Math.ceil(s.gateMaxHp * .35));
        break;
      case 'swapUlt':
        if (!s.springUlt) return false;
        s.ultId = s.springUlt;
        s.carryOver.pipeMilli = 0;
        s.carryOver.dantianChargeMilli = P.DANTIAN_CAP;
        break;
      case 'restFill': {
        s.carryOver.pipeMilli = 0;
        s.carryOver.dantianChargeMilli = P.DANTIAN_CAP;
        const manual = (target: WheelSlot) => target.art && ART[target.art].kind === 'manual';
        const red = manual(slot) ? slot : s.slots.find(manual);
        const start = red ?? (s.slots[s.activeSlotIndex].art ? s.slots[s.activeSlotIndex] : s.slots.find(item => item.art));
        if (start) {
          const step = isPassiveArt(start.art) ? passiveCum(1, start.mod) : tierStep(start);
          start.chargeMilli = red ? runChargeCap(red) : Math.min(runChargeCap(start), start.chargeMilli + step);
          s.carryOver.manualSealedChargeMilli[start.index] = start.chargeMilli;
        }
        break;
      }
      case 'restTune':
        if (!this.tribulationPressure) return false;
        this.changeClouds(-1);
        break;
    }
    this.openMap();
    return true;
  }

  canSalvage(index: SlotIndex) {
    return canRemoveArt(this.state.slots, index);
  }

  unequip(kind: 'art' | 'mod', slotIdx: SlotIndex) {
    return this.apply({ op: 'unequip', kind, slotIdx });
  }

  private collectBattle() {
    const battle = this.battle;
    if (!battle) return;
    this.events.push(...battle.drainEvents());
    this.ledgers.push(...battle.drainLedgers());
    this.state.carryOver.puzzleLockActive = battle.wheel.puzzleLockActive;
    if (battle.outcome) this.leaveBattle(battle, battle.outcome);
  }

  private leaveBattle(battle: Battle, outcome: NonNullable<Battle['outcome']>) {
    this.battle = null;
    this.battleStartStreams = null;
    this.clock.reset();
    const s = this.state;
    const node = this.currentNode!;
    s.gateHp = battle.gateHp;
    s.activeSlotIndex = battle.wheel.top;
    s.lastPlayerDir = battle.wheel.lastPlayerDir;
    this.changeStones(battle.refundedStones);
    // The live battle already emitted the drop events for these stones.
    s.spiritStones += battle.stonesEarned;
    s.carryOver.lastBattleUsedArtifacts = [...battle.usedArtifacts];
    s.carryOver.dantianChargeMilli = battle.wheel.dantianMilli;
    s.carryOver.pipeMilli = battle.wheel.pipeMilli;
    s.emberPoolMilli = battle.wheel.emberPoolMilli;
    s.carryOver.preStakedSlotIdx = null;
    s.carryOver.preStakedStones = 0;
    s.carryOver.puzzleLockActive = false;
    for (const index of SLOT_INDICES) {
      const slot = s.slots[index];
      const played = battle.wheel.slots[index];
      slot.chargeMilli = battle.wheel.kindOf(index) === 'manual' && played.chargeMilli >= runChargeCap(played) ?
        runChargeCap(played) : 0;
      Object.assign(slot, PASSIVE_SLOT_DEFAULTS);
      // 战间保留底势：从本战最高阶折算的起势阶数，落在该阶中段，不重复溅珠（开场即记为已过里程碑）。
      const base = isPassiveArt(slot.art) ? Math.min(passiveCarryTier(battle.passivePeak[index]), passiveMaxTier(slot.mod)) : 0;
      if (base) slot.chargeMilli = (passiveCum(base, slot.mod) + passiveCum(base + 1, slot.mod)) / 2;
      s.carryOver.manualSealedChargeMilli[index] = slot.chargeMilli;
    }
    s.battleReports.push({ ...battle.stats, damage: roundedDamage(battle.stats.damage),
      node: node.id, elapsedMs: battle.elapsedMs, clouds: battle.clouds.length });
    this.checkpointPending = true;
    if (outcome !== 'won' && outcome !== 'stop') {
      this.settle(false, outcome);
      return;
    }
    if (node.kind === 'elite') this.changeStones(ELITE_STONES);
    if (node.id === 'n12_tribulation') {
      this.settle(true, outcome);
      return;
    }
    if (node.kind === 'boss') {
      s.realm = node.act === 1 ? 'zhuji' : 'jindan';
      const priority = (slot: WheelSlot) => slot.index === 0 ? 0 : slot.art && ART[slot.art].kind === 'auto' ? 1 : 2;
      const [lowest] = upgradeableArts(this.inventory).sort((a, b) => a.maxTier - b.maxTier || priority(a) - priority(b));
      if (lowest) this.upgrade(lowest);
      this.events.push({ type: 'realm', id: s.realm });
      this.heal(BATTLE_HEAL.boss);
    } else this.heal(BATTLE_HEAL.fight);
    this.reward(node);
  }

  private reward(node: RunNode) {
    const s = this.state;
    const context = this.inventory;
    const elite = node.kind === 'elite';
    const pool: readonly RelicId[] = elite ? HIGH_RELICS : s.isFirstRunCurated ? FIRST_RUN_RELICS : this.profile.unlockedRelics;
    s.offers = relicOffers(pool, context, s.rngStreams);
    const early = node.step <= 2;
    const arts = availableArts(context, this.profile.unlockedArtifacts);
    const passives = arts.filter(isPassiveArt);
    const actives = arts.filter(id => ART[id].kind !== 'passive');
    const upgrades = upgradeableArts(context);
    const upgrade = early ? upgrades[0] : pick(upgrades, s.rngStreams, 'lootStream');
    const upgradeCard = upgrade && upgradeOffer(upgrade.art, upgrade.maxTier === 1 ? 2 : 3, context);
    if (node.step === 1) {
      // 首战在主武器升阶、补位和被动之间选一。按路线保留首局被动教学。
      const route = node.id === 'n1_batRaid' ? 'thunderBanner' : 'swordStele';
      const passive = s.isFirstRunCurated ? route : pick(passives, s.rngStreams, 'lootStream');
      const active = s.isFirstRunCurated ? (actives.includes('fire') ? 'fire' : 'sword') :
        pick(actives, s.rngStreams, 'lootStream');
      if (upgradeCard) s.offers[0] = upgradeCard;
      if (active) s.offers[1] = artOffer(active, context);
      if (passive) s.offers[2] = artOffer(passive, context);
    } else {
      const mod = pick(elite ? MOD_IDS : this.profile.unlockedMods, s.rngStreams, 'lootStream');
      if (mod) s.offers[1] = modOffer(mod, context);
      if (upgradeCard && (early || random(s.rngStreams, 'lootStream') < .8)) s.offers[1] = upgradeCard;
      if (!elite || early) {
        const art = pick(early && passives.length ? passives : arts, s.rngStreams, 'lootStream');
        if (art) s.offers[2] = artOffer(art, context);
      }
      if (node.id === 'n4_mountainLord' || ((elite || node.kind === 'boss') && random(s.rngStreams, 'lootStream') < .45)) {
        s.offers[2] = { kind: 'ult', id: drawUlt(s.ultId, s.rngStreams), resonance: [] };
      }
    }
    if (node.step !== 1) {
      // 成型保底：第二趟起、第二幕后，同套的高阶奇珍也进候选。
      const relics = elite || s.isFirstRunCurated || node.act === 1 ? pool : [...pool, ...HIGH_RELICS];
      steerOffers(s.offers, context, { relics, arts }, s.rngStreams);
    }
    s.offers = fillOffers(s.offers, context, elite || !this.profile.unlockedMods.length ? MOD_IDS : this.profile.unlockedMods,
      s.rngStreams);
    s.phase = 'offer';
    this.events.push({ type: 'offers', offers: s.offers });
  }

  private upgrade(slot: WheelSlot) {
    if (!slot.art || ART[slot.art].kind === 'passive' || slot.maxTier === 3) return false;
    slot.maxTier = slot.maxTier === 1 ? 2 : 3;
    this.state.artTiers[slot.art] = slot.maxTier;
    return true;
  }

  /** Default destination when acquiring an art or mod without a manual slot pick:
   *  arts fill the first empty legal wheel slot; mods mount onto the first equipped weapon without a mod.
   *  Returns undefined when the wheel cannot accept it without displacing an item (caller banks into bag). */
  defaultSlotFor(offer: Offer): SlotIndex | undefined {
    if (offer.kind === 'art' && !offer.upgrade) {
      // 优先落在主自动法宝的空邻位（吃得到溢渡、一格就拨得到），其次才是其余空槽。
      const slots = this.state.slots;
      const main = slots.find(slot => slot.art && ART[slot.art].kind === 'auto' && !ART[slot.art].conduit)?.index ?? 0;
      const order = [1, -1, 2, -2, 0].map(offset => wrapSlot(main + offset));
      return order.find(index => !slots[index].art && this.canEquipArt(offer.id, index));
    }
    if (offer.kind === 'mod') {
      return this.state.slots.find(slot => !!slot.art && !slot.mod && this.canEquipMod(offer.id, slot.index))?.index;
    }
    return undefined;
  }

  private earnOffer(offer: Offer | undefined, index?: SlotIndex) {
    if (!offer || (index !== undefined && !isSlot(index))) return false;
    if (offer.kind === 'relic') return this.addRelic(offer.id);
    if (offer.kind === 'stones') {
      this.changeStones(offer.amount);
      return true;
    }
    if (offer.kind === 'ult') {
      if (offer.id === this.state.ultId || !oneOf(offer.id, EXPEDITION_ULTS)) return false;
      this.state.ultId = offer.id;
      const carry = this.state.carryOver;
      carry.dantianChargeMilli = Math.max(carry.dantianChargeMilli, P.DANTIAN_CAP / 2);
      carry.pipeMilli = Math.min(carry.pipeMilli, P.DANTIAN_CAP - carry.dantianChargeMilli);
      return true;
    }
    const target = index ?? this.defaultSlotFor(offer);
    if (offer.kind === 'art') {
      if (offer.upgrade) {
        const slot = this.state.slots.find(s => s.art === offer.id);
        return !!slot && (offer.nextTier === undefined || offer.nextTier === slot.maxTier + 1) && this.upgrade(slot);
      }
      if (!availableArts(this.inventory, [offer.id]).length) return false;
      const bag = this.state.bagArtifacts;
      // Never drop an artifact: a full bag refuses both banking the offer and displacing an equipped one.
      if (bag.length >= BAG_ART_MAX && (target === undefined || this.state.slots[target].art)) return false;
      if (target !== undefined && !this.canEquipArt(offer.id, target)) return false;
      this.state.artTiers[offer.id] = isPassiveArt(offer.id) ? 3 : 1;
      bag.push(offer.id);
      return target === undefined || this.equip('art', bag.length - 1, target);
    }
    if (target !== undefined && !this.canEquipMod(offer.id, target)) return false;
    this.state.bagMods.push(offer.id);
    return target === undefined || this.equip('mod', this.state.bagMods.length - 1, target);
  }

  private addRelic(id: RelicId) {
    const count = this.state.relics[id] ?? 0;
    if (count >= (RELIC[id].max ?? Infinity)) return false;
    this.state.relics[id] = count + 1;
    this.events.push({ type: 'relic', id, stacks: count + 1 });
    return true;
  }

  /** 被动：盘上最多 2 件，同名唯一。 */
  canEquipArt(art: ArtId, slotIdx: SlotIndex) {
    if (!isPassiveArt(art)) return true;
    const others = this.state.slots.filter(item => item.index !== slotIdx && isPassiveArt(item.art));
    return others.length < PASSIVE_MAX_EQUIPPED && !others.some(item => item.art === art);
  }

  canEquipMod(mod: ModId, slotIdx: SlotIndex) {
    return isSlot(slotIdx) && oneOf(mod, MOD_IDS);
  }

  private equip(kind: 'art' | 'mod', bagIndex: number, slotIdx: SlotIndex) {
    const art = this.state.bagArtifacts[bagIndex];
    if (kind === 'art' && (!art || !this.canEquipArt(art, slotIdx))) return false;
    if (!equipSlot(this.state, kind, bagIndex, slotIdx)) return false;
    const slot = this.state.slots[slotIdx];
    this.state.carryOver.manualSealedChargeMilli[slotIdx] = slot.chargeMilli;
    this.checkpointPending = true;
    return true;
  }

  private swapSlots(left: SlotIndex, right: SlotIndex) {
    const s = this.state;
    const a = s.slots[left];
    const b = s.slots[right];
    s.slots[left] = { ...b, index: left };
    s.slots[right] = { ...a, index: right };
    s.carryOver.manualSealedChargeMilli[left] = b.chargeMilli;
    s.carryOver.manualSealedChargeMilli[right] = a.chargeMilli;
    this.checkpointPending = true;
  }

  private canTune() {
    return this.state.phase === 'map' || (this.state.phase === 'event' && this.currentNode?.kind === 'spring');
  }

  private selectLot() {
    const s = this.state;
    if (s.phase !== 'lot') return false;
    const lot = drawLot(this.profile.unlockedOmens, s.rngStreams);
    s.omenId = lot;
    if (lot) this.events.push({ type: 'lot', id: lot });
    if (lot === 'qingshi') this.changeStones(50);
    if (lot === 'qingzhuang') {
      const mod = pick(this.profile.unlockedMods, s.rngStreams, 'lootStream');
      if (mod) s.bagMods.push(mod);
    }
    if (lot === 'jianming') this.addRelic('splitSword');
    if (lot === 'xiangchi') this.addRelic('thunderBell');
    s.phase = 'starter';
    this.checkpointPending = true;
    return true;
  }

  private chooseStarter(art: StarterArtId, body?: BodyId) {
    const s = this.state;
    if (s.phase !== 'starter' || !oneOf(art, STARTER_ARTS)) return false;
    // 道体与本命法宝在择器页一并定下；只能选本档已解锁的。
    if (body !== undefined && body !== s.bodyId) {
      if (!this.profile.unlockedBodies.includes(body)) return false;
      s.bodyId = body;
      s.ultId = BODY[body];
    }
    const chargeMilli = s.omenId === 'shunfeng' ? P.DEFAULT_TIER_STEP : 0;
    s.activeSlotIndex = 0;
    s.slots = createSlots([{ art, maxTier: 1, chargeMilli }, { art: 'greatsword', maxTier: 1, chargeMilli }]);
    s.artTiers = { [art]: 1, greatsword: 1 };
    s.carryOver.manualSealedChargeMilli[1] = chargeMilli;
    this.events.push({ type: 'starter', art });
    s.phase = 'map';
    this.checkpointPending = true;
    return true;
  }

  private openMap() {
    this.state.phase = 'map';
    this.state.ruins = null;
    this.state.springUlt = null;
    this.state.offers = [];
    this.state.visibleNodeIds = [...(this.currentNode?.next ?? [])];
    this.checkpointPending = true;
  }

  private heal(n: number) {
    const amount = Math.min(n, this.state.gateMaxHp - this.state.gateHp);
    this.state.gateHp += amount;
    if (amount) this.events.push({ type: 'onEconomyOrHp', resource: 'gateHp',
      originCausalId: 0, chainDepth: 0, amount });
  }

  private changeStones(amount: number) {
    if (!amount) return;
    this.state.spiritStones += amount;
    this.events.push({ type: 'onEconomyOrHp', resource: 'stones', originCausalId: 0, chainDepth: 0, amount });
  }

  private settle(won: boolean, outcome: NonNullable<Battle['outcome']>) {
    const s = this.state;
    s.phase = 'settlement';
    s.visibleNodeIds = [];
    const unlocks = settleProfile(this.profile, won);
    const redSealSlots = s.slots.filter(slot => slot.art && ART[slot.art].kind === 'manual').length;
    const diagnoses = diagnose(s.battleReports, s.slots.flatMap(slot => slot.art ? [slot.art] : []),
      Object.keys(s.relics) as RelicId[], this.profile.unlockedRelics, redSealSlots);
    s.settlement = { won, outcome, unlocks, diagnoses };
    if (diagnoses.length < 2) s.settlement.hint = settlementHint(s.battleReports);
    this.events.push({ type: 'settlement', result: s.settlement });
  }

  private flushCheckpoint() {
    if (!this.checkpointPending) return;
    this.checkpointPending = false;
    this.checkpoint();
  }

  /** Retries an interrupted storage write using the captured node-boundary state. */
  persistBoundary() {
    if (!this.storage || this.pendingSave === null) return;
    const verdict = this.diskVerdict();
    if (verdict === 'unknown') return; // cannot see the disk: keep the snapshot and decide on a later retry
    if (verdict === 'keepDisk') {
      // Someone else saved a newer build, more progress, or a different same-progress state meanwhile: keep theirs.
      this.pendingSave = null;
      this.storage = undefined;
      this.detached = true;
      return;
    }
    const rev = nextRev();
    const pending = this.pendingSave;
    this.storage.set(RUN_SAVE_KEY, pending.slice(0, -1) + `,"rev":${JSON.stringify(rev)}}`);
    this.knownRev = rev;
    this.pendingSave = null;
  }

  /** True once this run stopped writing because the disk holds a newer profile than its own. */
  get saveDetached() {
    return this.detached;
  }

  /** write: the disk is empty or unchanged since we last saw it, or we strictly hold more completed runs.
   *  keepDisk: a newer build's profile, or the disk changed under us without us being strictly ahead.
   *  unknown: the disk could not be read. */
  private diskVerdict(): 'write' | 'keepDisk' | 'unknown' {
    let data: Record<string, unknown> | null;
    try { data = readEnvelope(this.storage!); } catch { return 'unknown'; }
    if (!data) return 'write'; // nothing to lose
    if (hasFutureProfile(data)) return 'keepDisk';
    if (this.knownRev !== undefined && revOf(data) === this.knownRev) return 'write';
    const disk = isRecord(data.profile) ? migrate(data.profile).totalRuns : 0;
    return this.profile.totalRuns > disk ? 'write' : 'keepDisk';
  }

  /** True while a node-boundary snapshot is captured but not yet written (storage full or unavailable). */
  get savePending() {
    return this.pendingSave !== null;
  }

  /** Captures the boundary and tries to write it. A failed write never interrupts play: the snapshot is kept for
   *  persistBoundary() (on hide, or at the next boundary, which supersedes it). */
  private checkpoint() {
    if (!this.storage) return;
    const run = this.battleStartStreams ? { ...this.state, rngStreams: this.battleStartStreams } : this.state;
    const presentation = typeof this.presentation === 'function' ? (this.presentation as () => unknown)() : this.presentation;
    const save: SaveEnvelope = { profile: this.profile, initialProfile: this.initialProfile, run, presentation };
    this.pendingSave = JSON.stringify(save);
    try { this.persistBoundary(); } catch { /* retried later */ }
  }
}
