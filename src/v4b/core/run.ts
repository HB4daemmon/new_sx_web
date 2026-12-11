import { Battle, type BattleCommand, type BattleEvent } from './battle.js';
import type { RelicStacks, TickLedger } from './bus.js';
import { FrameClock } from './clock.js';
import { ART, RELIC } from './content.js';
import { diagnose, settlementHint, type BattleReport, type Diagnosis } from './diagnostics.js';
import {
  ART_IDS, BODY_IDS, CHOICE_IDS, DIAG_IDS, FACTION_IDS, LOT_IDS, MOD_IDS, NODE_IDS, REALM_IDS, RELIC_IDS,
  type ArtId, type BodyId, type ChoiceId, type FactionId, type LotId, type ModId, type NodeId, type RealmId, type RelicId,
} from './ids.js';
import { battleSpec, createMap, type ActMapGraph, type RunNode } from './map.js';
import { artOffer, drawLot, modOffer, relicOffer, relicOffers, type Offer } from './offers.js';
import { createProfile, isFutureProfile, migrate, settleProfile, type ProfileState, type Storage, type UnlockBatch } from './profile.js';
import { createStreams, pick, stateHash, type RngStreams } from './rng.js';
import {
  createSlots, isFar, isSlot, SLOT_INDICES, slotCap, WHEEL_PHYSICS, wrapSlot,
  type SlotIndex, type Slots, type WheelSlot,
} from './slots.js';

const P = WHEEL_PHYSICS;
const CONTENT_VERSION = 'v4b-p1';
/** 行囊 holds at most this many spare artifacts. */
export const BAG_ART_MAX = 3;
export const RUN_SAVE_KEY = 'v4b.expedition';
const RUN_SCHEMA_VERSION = 1;
const SKIP_STONES = 15;
const DEFAULT_ARTS = ['sword', 'fire', 'greatsword'] as const;

type Phase = 'lot' | 'map' | 'battle' | 'event' | 'offer' | 'settlement';
type Attitude = 'ally' | 'neutral' | 'hostile';

export interface UnfinishedAffair {
  affairId: string;
  faction: FactionId;
  kind: 'escort_vow' | 'wild_shortcut';
  dueNodeId: NodeId;
  visitsRemaining: 1 | 2;
}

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
    factions: Record<FactionId, Attitude>;
    tribulationClouds: number;
    unfinishedAffairs: UnfinishedAffair[];
    righteousGuestSwordNextFight: boolean;
  };
  offers: Offer[];
  battleReports: BattleReport[];
  frame: number;
  commandLog: LoggedCommand[];
  settlement: Settlement | null;
}

export type RunCommand = BattleCommand
  | { op: 'draw_lot' }
  | { op: 'choose_node'; targetNodeId: NodeId }
  | { op: 'choose_event'; optionId: ChoiceId | null }
  | { op: 'choose_offer'; index: number; slotIdx?: SlotIndex }
  | { op: 'skip' }
  | { op: 'swap_slots'; left: SlotIndex; right: SlotIndex }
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

function validGraph(value: unknown, expected: ActMapGraph): value is ActMapGraph {
  return Array.isArray(value) && value.length === expected.length && expected.every((node, index) => {
    const saved: unknown = value[index];
    return isRecord(saved) && saved.id === node.id && saved.act === node.act && saved.step === node.step &&
      saved.kind === node.kind && saved.variation === node.variation &&
      ids(saved.next, NODE_IDS) && saved.next.length === node.next.length &&
      saved.next.every((id, i) => id === node.next[i]);
  });
}

function validSlot(value: unknown, index: number): value is WheelSlot {
  if (!isRecord(value) || value.index !== index ||
      !(value.art === null || oneOf(value.art, ART_IDS)) || !(value.mod === null || oneOf(value.mod, MOD_IDS))) return false;
  return integer(value.chargeMilli, 0, slotCap({ mod: value.mod })) &&
    integer(value.boundTargetSlotIdx, 0, 4) &&
    (value.inflowSplitSlotIdx === undefined || integer(value.inflowSplitSlotIdx, 0, 4)) &&
    typeof value.honed === 'boolean' && integer(value.wenPills, 0, 3) && integer(value.wuPills, 0, 3 - value.wenPills) &&
    integer(value.pillProgressMilli, 0, 11_999) && integer(value.siphonPulseCount) &&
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

function validOffer(value: unknown) {
  if (!isRecord(value) || !arrayOf(value.resonance, validResonance)) return false;
  if (value.kind === 'art') return oneOf(value.id, ART_IDS);
  if (value.kind === 'mod') return oneOf(value.id, MOD_IDS);
  return value.kind === 'relic' && oneOf(value.id, RELIC_IDS);
}

function validSettlement(value: unknown) {
  return isRecord(value) && typeof value.won === 'boolean' &&
    oneOf(value.outcome, ['won', 'lost', 'timeout', 'retreat', 'stop']) &&
    value.won === oneOf(value.outcome, ['won', 'stop']) &&
    isRecord(value.unlocks) && ids(value.unlocks.lots, LOT_IDS) && ids(value.unlocks.mods, MOD_IDS) &&
    ids(value.unlocks.relics, RELIC_IDS) && typeof value.unlocks.shortShare === 'boolean' &&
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
    case 'choose_node': return oneOf(command.targetNodeId, NODE_IDS);
    case 'choose_event': return command.optionId === null || oneOf(command.optionId, CHOICE_IDS);
    case 'choose_offer': return integer(command.index, 0, 2) && (command.slotIdx === undefined || integer(command.slotIdx, 0, 4));
    case 'swap_slots': return integer(command.left, 0, 4) && integer(command.right, 0, 4) && command.left !== command.right;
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
      !oneOf(value.phase, ['lot', 'map', 'battle', 'event', 'offer', 'settlement'] as const) ||
      !oneOf(value.bodyId, BODY_IDS) || !oneOf(value.realm, REALM_IDS) || !integer(value.actIndex, 1, 3)) return;
  const expected = createMap(value.isFirstRunCurated, createStreams(value.seed));
  if (!validGraph(value.actGraph, expected) ||
      !ids(value.visibleNodeIds, NODE_IDS) || !ids(value.visitedNodeIds, NODE_IDS)) return;
  const root = [expected[0].id];
  let successors = root;
  let entryNodes = root;
  let current: RunNode | undefined;
  for (const id of value.visitedNodeIds) {
    if (!successors.includes(id)) return;
    entryNodes = successors;
    current = expected.find(node => node.id === id)!;
    successors = current.next;
  }
  if (value.currentNodeId !== (current?.id ?? null) || value.actIndex !== (current?.act ?? 1)) return;
  if (!current && !oneOf(value.phase, ['lot', 'map'])) return;
  if (value.phase === 'map' && !successors.length) return;
  // The incoming frontier is retained while a node is active, then openMap publishes its successors.
  const visible = value.phase === 'map' ? successors : value.phase === 'settlement' ? [] : entryNodes;
  if (value.visibleNodeIds.length !== visible.length || value.visibleNodeIds.some((id, i) => id !== visible[i])) return;
  if (!isRecord(value.worldState) || !integer(value.worldState.tribulationClouds, P.CLOUDS_BASE, P.CLOUDS_MAX)) return;
  const world = value.worldState;
  if (value.phase === 'battle' && (!current || !battleSpec(current, value.worldState.tribulationClouds))) return;
  if (value.phase === 'event' && current?.kind !== 'event') return;
  if (value.phase === 'lot' && current) return;
  if (value.phase === 'offer' && (current?.kind !== 'battle' || current.id === 'n12_tribulation' ||
      (value.isFirstRunCurated && current.id === 'n1_firstFight'))) return;
  const factions = world.factions;
  if (!isRecord(factions) || !FACTION_IDS.every(id => oneOf(factions[id], ['ally', 'neutral', 'hostile'])) ||
      typeof world.righteousGuestSwordNextFight !== 'boolean' ||
      !Array.isArray(world.unfinishedAffairs) || world.unfinishedAffairs.length > P.MAX_AFFAIRS ||
      !world.unfinishedAffairs.every(affair => isRecord(affair) && typeof affair.affairId === 'string' &&
        oneOf(affair.faction, FACTION_IDS) && oneOf(affair.kind, ['escort_vow', 'wild_shortcut']) &&
        oneOf(affair.dueNodeId, NODE_IDS) && integer(affair.visitsRemaining, 1, 2))) return;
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
  if (!Array.isArray(slots) || slots.length !== SLOT_INDICES.length || !slots.every(validSlot) ||
      !ids(value.bagArtifacts, ART_IDS) || value.bagArtifacts.length > BAG_ART_MAX || !ids(value.bagMods, MOD_IDS) ||
      !isRecord(value.relics) || !Object.entries(value.relics).every(([id, stacks]) =>
        oneOf(id, RELIC_IDS) && integer(stacks, 1, RELIC[id].max))) return;
  const carry = value.carryOver;
  if (!isRecord(carry) || !integer(carry.dantianChargeMilli, 0, P.DANTIAN_CAP) ||
      !integer(carry.pipeMilli, 0, P.DANTIAN_CAP - carry.dantianChargeMilli) ||
      !Array.isArray(carry.manualSealedChargeMilli) || carry.manualSealedChargeMilli.length !== SLOT_INDICES.length ||
      !carry.manualSealedChargeMilli.every((charge, index) => integer(charge, 0, slotCap(slots[index]))) ||
      !(carry.preStakedSlotIdx === null || integer(carry.preStakedSlotIdx, 0, 4)) ||
      !oneOf(carry.preStakedStones, [0, 25]) || typeof carry.puzzleLockActive !== 'boolean' ||
      !ids(carry.lastBattleUsedArtifacts, ART_IDS) || carry.lastBattleUsedArtifacts.length > 3) return;
  if (!Array.isArray(value.offers) || value.offers.length > 3 || !value.offers.every(validOffer) ||
      (value.phase === 'offer') !== (value.offers.length > 0)) return;
  if (value.phase === 'settlement' ? !validSettlement(value.settlement) ||
      (isRecord(value.settlement) && value.settlement.won && current?.id !== 'n12_tribulation') : value.settlement !== null) return;
  if (!Array.isArray(value.battleReports) || !value.battleReports.every(report =>
    isRecord(report) && oneOf(report.node, NODE_IDS) && within(report.wallLost, Number.MAX_SAFE_INTEGER) &&
    [report.elapsedMs, report.voidedMilli, report.timeFullDantianMs, report.redCount,
      report.redTotalMs, report.missedLockMs].every(n => integer(n)) && integer(report.clouds, 0, P.CLOUDS_MAX) &&
    (report.redSealSlots === undefined || integer(report.redSealSlots, 0, SLOT_INDICES.length)))) return;
  const frame = value.frame;
  let entered = 0;
  let lastFrame = 0;
  let teaTrial = false;
  const resolvedEvents = new Set<NodeId>();
  const visited = value.visitedNodeIds;
  if (!Array.isArray(value.commandLog) || !value.commandLog.every((entry, seq) => {
    const active = visited[entered - 1] ?? null;
    if (!isRecord(entry) || entry.seq !== seq || !integer(entry.frame, lastFrame, frame) ||
        !integer(entry.simTick) || entry.nodeId !== active || !validCommand(entry.command)) return false;
    lastFrame = entry.frame;
    if (entry.command.op === 'choose_event') {
      const options = active === 'n3_teahouse' ? ['teaWarm', 'teaTrial'] :
        active === 'n11_rest' ? ['restTune', 'restFill'] : active === 'n5_omen' ? [null] : [];
      if (!active || resolvedEvents.has(active) || !oneOf(entry.command.optionId, options)) return false;
      resolvedEvents.add(active);
      if (entry.command.optionId === 'teaTrial') teaTrial = true;
    }
    return entry.command.op !== 'choose_node' || entry.command.targetNodeId === visited[entered++];
  }) || entered !== visited.length) return;
  if (visited.some(id => expected.find(node => node.id === id)?.kind === 'event' &&
      resolvedEvents.has(id) !== (value.phase !== 'event' || id !== current?.id))) return;
  const pastBattles = visited.filter(id => expected.find(node => node.id === id)?.kind === 'battle' ||
    (id === 'n3_teahouse' && teaTrial));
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
    const rngStreams = createStreams(canonicalSeed);
    const actGraph = createMap(isFirstRunCurated, rngStreams);
    this.state = {
      schemaVersion: RUN_SCHEMA_VERSION, runId: `${canonicalSeed}-${this.profile.totalRuns + 1}`,
      contentVersion: CONTENT_VERSION, seed: canonicalSeed, mode: 'expedition', seasonId: 's1',
      phase: isFirstRunCurated ? 'map' : 'lot', bodyId: options.bodyId ?? 'sanxiu',
      isFirstRunCurated, realm: 'lianqi', actIndex: 1, actGraph, currentNodeId: null,
      visibleNodeIds: [actGraph[0].id], visitedNodeIds: [], rngStreams,
      slots: createSlots(DEFAULT_ARTS.map(art => ({ art }))),
      activeSlotIndex: 0, lastPlayerDir: 0, gateHp: 100, gateMaxHp: 100, spiritStones: 0, emberPoolMilli: 0,
      omenId: null, relics: {}, bagArtifacts: [], bagMods: [],
      carryOver: {
        dantianChargeMilli: 0, pipeMilli: 0, manualSealedChargeMilli: [0, 0, 0, 0, 0],
        preStakedSlotIdx: null, preStakedStones: 0, puzzleLockActive: false, lastBattleUsedArtifacts: [],
      },
      worldState: {
        factions: { zhengdao: 'neutral', guishi: 'neutral', yaomeng: 'neutral' },
        tribulationClouds: P.CLOUDS_BASE, unfinishedAffairs: [], righteousGuestSwordNextFight: false,
      },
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
          entry.simTick !== (run.battle?.wheel.tick ?? 0) || !run.apply(entry.command)) {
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
  get skipStones() { return SKIP_STONES; }

  get eventChoices(): readonly (ChoiceId | null)[] {
    if (this.state.phase !== 'event') return [];
    if (this.state.currentNodeId === 'n3_teahouse') {
      return this.state.carryOver.dantianChargeMilli + this.state.carryOver.pipeMilli >= 1000 ||
        this.state.slots.some(slot => slot.chargeMilli >= 1000) ? ['teaWarm', 'teaTrial'] : ['teaTrial'];
    }
    if (this.state.currentNodeId === 'n11_rest') return ['restTune', 'restFill'];
    return [null];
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
      case 'choose_node':
        return this.enterNode(command.targetNodeId);
      case 'choose_event':
        return this.chooseEvent(command.optionId);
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
    if (node.kind === 'battle') return this.startBattle(node);
    if (node.kind === 'event') {
      this.state.phase = 'event';
      return true;
    }
    const fawn = id === 'n6a_fawn';
    const faction = fawn ? 'yaomeng' : 'zhengdao';
    this.state.worldState.factions[faction] = 'ally';
    this.state.worldState.unfinishedAffairs.push({
      affairId: id, faction, kind: fawn ? 'wild_shortcut' : 'escort_vow',
      dueNodeId: 'n7_eliteBreak', visitsRemaining: 1,
    });
    if (fawn) {
      const relic = this.state.isFirstRunCurated ? 'chainClasp' :
        pick(this.profile.unlockedRelics.filter(id => (this.state.relics[id] ?? 0) < (RELIC[id].max ?? Infinity)),
          this.state.rngStreams, 'lootStream');
      if (!relic || !this.addRelic(relic)) this.changeStones(35);
    } else {
      this.state.worldState.righteousGuestSwordNextFight = true;
    }
    this.openMap();
    return true;
  }

  private startBattle(node: RunNode) {
    const spec = battleSpec(node, this.state.worldState.tribulationClouds);
    if (!spec) return false;
    const s = this.state;
    this.battleStartStreams = { ...s.rngStreams };
    s.phase = 'battle';
    const isFirstBattle = s.visitedNodeIds.length === 1;
    if (spec.puzzle) {
      for (const slot of s.slots) {
        if (!slot.art || (ART[slot.art].kind !== 'manual' && slot.mod !== 'lock')) continue;
        slot.chargeMilli = 0;
        s.carryOver.manualSealedChargeMilli[slot.index] = 0;
      }
    }
    this.battle = new Battle(spec, {
      slots: s.slots, bodyId: s.bodyId, realm: s.realm, top: s.activeSlotIndex, lastPlayerDir: s.lastPlayerDir,
      relics: s.relics, bridgeTarget: s.bridgeTarget, dantianMilli: s.carryOver.dantianChargeMilli,
      pipeMilli: s.carryOver.pipeMilli, emberPoolMilli: s.emberPoolMilli,
      lastBattleUsedArtifacts: s.carryOver.lastBattleUsedArtifacts,
      gateHp: s.gateHp, gateMaxHp: s.gateMaxHp, preStakedStones: s.carryOver.preStakedStones,
      shield: isFirstBattle && s.omenId === 'shouzhuo' ? 2 : 0,
      suppressStones: s.actIndex === 1 && s.omenId === 'shouzhuo',
      guestSword: s.worldState.righteousGuestSwordNextFight,
    }, s.rngStreams);
    s.carryOver.puzzleLockActive = this.battle.wheel.puzzleLockActive;
    return true;
  }

  private chooseEvent(option: ChoiceId | null) {
    if (!this.eventChoices.includes(option)) return false;
    const s = this.state;
    if (option === 'teaWarm') {
      if (s.carryOver.dantianChargeMilli >= 1000) s.carryOver.dantianChargeMilli -= 1000;
      else if (s.carryOver.pipeMilli >= 1000) s.carryOver.pipeMilli -= 1000;
      else if (s.carryOver.dantianChargeMilli + s.carryOver.pipeMilli >= 1000) {
        s.carryOver.pipeMilli -= 1000 - s.carryOver.dantianChargeMilli;
        s.carryOver.dantianChargeMilli = 0;
      } else {
        const donor = s.slots.find(slot => slot.chargeMilli >= 1000);
        if (donor) donor.chargeMilli -= 1000;
      }
      this.heal(30);
    }
    if (option === 'teaTrial') {
      this.checkpointPending = true;
      return this.startBattle(this.currentNode!);
    }
    if (option === 'restFill') {
      s.carryOver.pipeMilli = 0;
      s.carryOver.dantianChargeMilli = P.DANTIAN_CAP;
    }
    this.openMap();
    return true;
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
    s.worldState.righteousGuestSwordNextFight = false;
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
      slot.chargeMilli = battle.wheel.kindOf(index) === 'manual' && played.chargeMilli === slotCap(played) ?
        played.chargeMilli : 0;
      s.carryOver.manualSealedChargeMilli[index] = slot.chargeMilli;
    }
    s.battleReports.push({ ...battle.stats, node: node.id, elapsedMs: battle.elapsedMs, clouds: battle.clouds.length });
    this.checkpointPending = true;
    if (outcome !== 'won' && outcome !== 'stop') {
      this.settle(false, outcome);
      return;
    }
    if (node.step === 12) {
      this.settle(true, outcome);
      return;
    }
    if (node.step === 4 || node.step === 8) {
      s.realm = node.step === 4 ? 'zhuji' : 'jindan';
      this.events.push({ type: 'realm', id: s.realm });
      this.heal(27);
    } else this.heal(8);
    s.worldState.unfinishedAffairs = s.worldState.unfinishedAffairs.filter(affair => affair.dueNodeId !== node.id);
    if (node.id === 'n3_teahouse') {
      this.rewardTeaTrial();
      this.openMap();
    } else {
      this.reward(node.id);
    }
  }

  private rewardTeaTrial() {
    const s = this.state;
    const art = s.isFirstRunCurated ? 'bell' : pick(this.profile.unlockedArtifacts.filter(id =>
      ART[id].kind === 'auto' && !s.slots.some(slot => slot.art === id) && !s.bagArtifacts.includes(id)),
    s.rngStreams, 'lootStream');
    const empty = s.slots.find(slot => !slot.art);
    if (art && empty) empty.art = art;
    else if (art && s.bagArtifacts.length < BAG_ART_MAX) s.bagArtifacts.push(art);
    else this.changeStones(SKIP_STONES);
  }

  private reward(node: NodeId) {
    const s = this.state;
    const context = { slots: s.slots, body: s.bodyId, relics: s.relics };
    if (s.isFirstRunCurated && node === 'n1_firstFight') {
      this.addRelic('splitSword');
      this.openMap();
      return;
    }
    if (s.isFirstRunCurated && node === 'n4_mountainLord') {
      s.offers = [relicOffer('twinChannel', context), relicOffer('quakeDrum', context)];
    } else if (s.isFirstRunCurated) {
      s.offers = relicOffers(['splitSword', 'thunderBell', 'pierceFeather', 'stoneLion', 'twinChannel', 'quakeDrum'],
        context, s.rngStreams);
    } else {
      s.offers = relicOffers(this.profile.unlockedRelics, context, s.rngStreams);
      const mod = pick(this.profile.unlockedMods.filter(id => !s.slots.some(slot => slot.mod === id) && !s.bagMods.includes(id)),
        s.rngStreams, 'lootStream');
      const art = pick(this.profile.unlockedArtifacts.filter(id => !s.slots.some(slot => slot.art === id) && !s.bagArtifacts.includes(id)),
        s.rngStreams, 'lootStream');
      const mix = node === 'n2a_crowTide' || node === 'n2b_bannerHunt' || node === 'n7_eliteBreak' ||
        node === 'n9_harvest';
      if (mod && s.offers.length < 3) s.offers.push(modOffer(mod, context));
      else if (mod && mix) s.offers[1] = modOffer(mod, context);
      if (art && s.offers.length < 3) s.offers.push(artOffer(art, context));
      else if (art && node === 'n9_harvest') s.offers[0] = artOffer(art, context);
    }
    if (!s.offers.length) {
      this.changeStones(35);
      this.openMap();
      return;
    }
    s.phase = 'offer';
    this.events.push({ type: 'offers', offers: s.offers });
  }

  private earnOffer(offer: Offer | undefined, index?: SlotIndex) {
    if (!offer || (index !== undefined && !isSlot(index))) return false;
    if (offer.kind === 'relic') return this.addRelic(offer.id);
    if (offer.kind === 'art') {
      const bag = this.state.bagArtifacts;
      // Never drop an artifact: a full bag refuses both banking the offer and displacing an equipped one.
      if (bag.length >= BAG_ART_MAX && (index === undefined || this.state.slots[index].art)) return false;
      bag.push(offer.id);
      return index === undefined || this.equip('art', bag.length - 1, index);
    }
    this.state.bagMods.push(offer.id);
    return index === undefined || this.equip('mod', this.state.bagMods.length - 1, index);
  }

  private addRelic(id: RelicId) {
    const count = this.state.relics[id] ?? 0;
    if (count >= (RELIC[id].max ?? Infinity)) return false;
    this.state.relics[id] = count + 1;
    this.events.push({ type: 'relic', id, stacks: count + 1 });
    return true;
  }

  private equip(kind: 'art' | 'mod', bagIndex: number, slotIdx: SlotIndex) {
    const slot = this.state.slots[slotIdx];
    if (kind === 'art') {
      const art = this.state.bagArtifacts[bagIndex];
      if (!art) return false;
      this.state.bagArtifacts.splice(bagIndex, 1);
      if (slot.art) this.state.bagArtifacts.push(slot.art); // the splice above always frees room for it
      slot.art = art;
      slot.chargeMilli = 0;
    } else {
      const mod = this.state.bagMods[bagIndex];
      if (!mod) return false;
      this.state.bagMods.splice(bagIndex, 1);
      if (slot.mod) this.state.bagMods.push(slot.mod);
      slot.mod = mod;
      slot.chargeMilli = Math.min(slot.chargeMilli, slotCap(slot));
    }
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
    return this.state.phase === 'map' || (this.state.phase === 'event' && this.state.currentNodeId === 'n11_rest');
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
    if (lot === 'shunfeng') {
      for (const slot of s.slots) if (slot.art) slot.chargeMilli = 12_000;
    }
    if (lot === 'jianming') this.addRelic('splitSword');
    if (lot === 'xiangchi') this.addRelic('thunderBell');
    s.phase = 'map';
    this.checkpointPending = true;
    return true;
  }

  private openMap() {
    this.state.phase = 'map';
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
    const redSealSlots = s.slots.filter(slot => slot.art && (ART[slot.art].kind === 'manual' || slot.mod === 'lock')).length;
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
