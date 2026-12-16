import { PASSIVE_STARTERS, PASSIVE_UNLOCKS } from './content.js';
import { DAO_BOARD_MAX, DAO_RANK_NAMES, type DaoEntry } from './dao.js';
import {
  ART_IDS, BODY_IDS, LOT_IDS, MOD_IDS, RELIC_IDS, ULT_IDS,
  type ArtId, type BodyId, type LotId, type ModId, type RelicId, type UltId,
} from './ids.js';

export interface Storage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const PROFILE_SCHEMA_VERSION = 1;
export const EXPEDITION_ULTS = ['guiyuan', 'qinglian', 'wanfa', 'zixiao'] as const satisfies readonly UltId[];

export interface ProfileState {
  schemaVersion: number;
  totalRuns: number;
  clearedAct3Count: number;
  bestEndlessFloor: number;
  unlockedBodies: BodyId[];
  unlockedArtifacts: ArtId[];
  unlockedMods: ModId[];
  unlockedRelics: RelicId[];
  unlockedDantians: UltId[];
  unlockedOmens: LotId[];
  unlockedActs: (1 | 2 | 3)[];
  shortShareUnlocked: boolean;
  /** 解锁按 UNLOCK_QUEUE 逐趟发放的档。缺此标记的旧档在迁移时保留「首趟全开」的全部解锁。 */
  stagedUnlocks: true;
  enlightenments: string[];
  veinContract: { mode: 'none'; bannedEngine: null; preferredEngine: null };
  season: { activeSeasonId: 's1'; seasonPoints: number; claimedSeasonMilestones: string[] };
  settings: { spiritSlowCruise: boolean; sfxEnabled: boolean; screenShakeLevel: 0 | 1 | 2 };
  /** 问道榜：本地 Top 10，按总伤害降序。 */
  daoBoard: DaoEntry[];
}

export interface UnlockBatch {
  lots: LotId[];
  mods: ModId[];
  relics: RelicId[];
  shortShare: boolean;
  /** Passive artifacts unlocked by this settlement; omitted when none. */
  arts?: ArtId[];
  /** 道体 unlocked by this settlement's clear; omitted when none. */
  bodies?: BodyId[];
}

/** 道体按通关次数逐个解锁：首次通关得药童，第二次通关得雷骨。 */
export const BODY_UNLOCKS = [['yaotong', 1], ['leigu', 2]] as const satisfies readonly (readonly [BodyId, number])[];
/** How many clears a 道体 needs (0 for the starting body). */
export const bodyClears = (id: BodyId) => BODY_UNLOCKS.find(([body]) => body === id)?.[1] ?? 0;
const bodiesThrough = (clears: number) => BODY_UNLOCKS.flatMap(([body, at]) => at <= clears ? [body] : []);

/** One settlement's grant from the queue (道体 are granted by clears, not by the queue). */
type QueueStep = Required<Omit<UnlockBatch, 'bodies'>>;
type UnlockStep = { lots: readonly LotId[]; mods: readonly ModId[]; relics: readonly RelicId[] };
/**
 * 局外解锁队列：第 N 趟结算发第 N 批，最能改变打法的排在前面；被动法宝另见 PASSIVE_UNLOCKS。
 * 第 1 批必须同时带签、灵纹和至少三件奇珍：第二趟的抽签与战利品池直接取自这些列表。
 */
export const UNLOCK_QUEUE = [
  { lots: ['qingshi'], mods: ['swift'], relics: ['splitSword', 'thunderBell', 'stoneLion'] },
  { lots: ['jianming'], mods: ['breaker'], relics: ['twinChannel', 'chimeJade'] },
  { lots: ['xiangchi'], mods: ['retain'], relics: ['quakeDrum', 'chainClasp'] },
  { lots: ['shunfeng'], mods: ['wellspring'], relics: ['pierceFeather', 'whirlTassel'] },
  { lots: ['qingzhuang', 'shouzhuo'], mods: ['ward'], relics: ['abacus'] },
] as const satisfies readonly UnlockStep[];

/** Everything the queue hands out, in unlock order (the whole pre-queue first-settlement grant). */
export const ALL_UNLOCKS = unlocksThrough(Infinity);

/** The queue's cumulative grant after `runs` settlements. */
export function unlocksThrough(runs: number) {
  const steps: readonly UnlockStep[] = UNLOCK_QUEUE.slice(0, Math.max(0, runs));
  return {
    lots: steps.flatMap(step => step.lots), mods: steps.flatMap(step => step.mods),
    relics: steps.flatMap(step => step.relics),
    arts: PASSIVE_UNLOCKS.flatMap(([at, arts]) => at <= runs ? arts : []),
  };
}

/** What settlement number `run` adds to this profile (already-owned entries left out). */
function unlockStep(profile: ProfileState, run: number): QueueStep {
  const step: UnlockStep | undefined = UNLOCK_QUEUE[run - 1];
  return {
    lots: (step?.lots ?? []).filter(id => !profile.unlockedOmens.includes(id)),
    mods: (step?.mods ?? []).filter(id => !profile.unlockedMods.includes(id)),
    relics: (step?.relics ?? []).filter(id => !profile.unlockedRelics.includes(id)),
    arts: (PASSIVE_UNLOCKS.find(([at]) => at === run)?.[1] ?? []).filter(id => !profile.unlockedArtifacts.includes(id)),
    shortShare: run === 1 && !profile.shortShareUnlocked,
  };
}

/** The batch the next settlement will unlock, for the "下一趟解锁" line; null once the queue is spent. */
export function nextUnlocks(profile: ProfileState): QueueStep | null {
  const step = unlockStep(profile, profile.totalRuns + 1);
  return step.lots.length + step.mods.length + step.relics.length + step.arts.length ? step : null;
}

export function createProfile(): ProfileState {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION, totalRuns: 0, clearedAct3Count: 0, bestEndlessFloor: 0,
    unlockedBodies: ['sanxiu'],
    unlockedArtifacts: [
      'sword', 'fire', 'bell', 'greatsword', 'thunder', 'pearl', 'stamp', 'pipe', 'ladle', 'censer',
      ...PASSIVE_STARTERS,
    ],
    unlockedMods: [], unlockedRelics: [], unlockedDantians: [...EXPEDITION_ULTS], unlockedOmens: [],
    unlockedActs: [1, 2, 3], shortShareUnlocked: false, stagedUnlocks: true, enlightenments: [],
    veinContract: { mode: 'none', bannedEngine: null, preferredEngine: null },
    season: { activeSeasonId: 's1', seasonPoints: 0, claimedSeasonMilestones: [] },
    settings: { spiritSlowCruise: false, sfxEnabled: true, screenShakeLevel: 2 },
    daoBoard: [],
  };
}

const finite = (value: unknown, max = 1e12): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

function daoEntry(value: unknown): DaoEntry | null {
  const item = record(value);
  if (!finite(item.damage) || !finite(item.peakDps) || !finite(item.at, 8.64e15) ||
      !DAO_RANK_NAMES.includes(item.rank as DaoEntry['rank']) || !BODY_IDS.includes(item.bodyId as BodyId)) return null;
  return { damage: item.damage, peakDps: item.peakDps, rank: item.rank as DaoEntry['rank'], bodyId: item.bodyId as BodyId,
    arts: ids(item.arts, ART_IDS).slice(0, 5), at: item.at };
}

const byDamage = (a: DaoEntry, b: DaoEntry) => b.damage - a.damage || a.at - b.at;

/** Inserts one 问道试剑 result. Returns its 1-based rank on the board (0 when it fell off) and whether it beat the best. */
export function recordDao(profile: ProfileState, entry: DaoEntry) {
  const best = profile.daoBoard[0]?.damage ?? 0;
  const board = [...profile.daoBoard, entry].sort(byDamage).slice(0, DAO_BOARD_MAX);
  profile.daoBoard = board;
  return { place: board.indexOf(entry) + 1, record: entry.damage > best };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function counter(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function ids<T extends string | number>(value: unknown, valid: readonly T[], base: readonly T[] = []): T[] {
  return [...new Set([...base, ...(Array.isArray(value) ? value.filter((id): id is T => valid.includes(id)) : [])])];
}

function strings(value: unknown) {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string'))] : [];
}

export function isFutureProfile(value: unknown) {
  const { schemaVersion } = record(value);
  return typeof schemaVersion === 'number' && schemaVersion > PROFILE_SCHEMA_VERSION;
}

export function migrate(value: unknown): ProfileState {
  const old = record(value);
  if (isFutureProfile(old)) {
    throw new RangeError('Unsupported profile schema version');
  }
  const base = createProfile();
  const settings = record(old.settings);
  const season = record(old.season);
  const totalRuns = counter(old.totalRuns ?? old.runs);
  // 已有的解锁只增不减：存档里的列表原样保留，再并上按趟数应得的批次。
  // 没有 stagedUnlocks 标记的旧档来自解锁队列之前（首趟结算即全开），按旧规则整批补全。
  const earned = old.stagedUnlocks !== true && totalRuns ? ALL_UNLOCKS : unlocksThrough(totalRuns);
  return {
    ...base,
    totalRuns, clearedAct3Count: counter(old.clearedAct3Count), bestEndlessFloor: counter(old.bestEndlessFloor),
    // 旧档没记道体解锁：按已有的通关次数补发。
    unlockedBodies: ids(old.unlockedBodies, BODY_IDS, [...base.unlockedBodies, ...bodiesThrough(counter(old.clearedAct3Count))]),
    unlockedArtifacts: ids(old.unlockedArtifacts, ART_IDS, [...base.unlockedArtifacts, ...earned.arts]),
    unlockedMods: ids(old.unlockedMods, MOD_IDS, earned.mods),
    unlockedRelics: ids(old.unlockedRelics, RELIC_IDS, earned.relics),
    unlockedDantians: ids(old.unlockedDantians, ULT_IDS, base.unlockedDantians),
    unlockedOmens: ids(old.unlockedOmens ?? old.unlockedLots, LOT_IDS, earned.lots),
    unlockedActs: ids(old.unlockedActs, [1, 2, 3], base.unlockedActs),
    shortShareUnlocked: totalRuns > 0 || old.shortShareUnlocked === true,
    enlightenments: strings(old.enlightenments),
    season: { ...base.season, seasonPoints: counter(season.seasonPoints),
      claimedSeasonMilestones: strings(season.claimedSeasonMilestones) },
    settings: {
      spiritSlowCruise: settings.spiritSlowCruise === true,
      sfxEnabled: settings.sfxEnabled !== false,
      screenShakeLevel: settings.screenShakeLevel === 0 || settings.screenShakeLevel === 1 ? settings.screenShakeLevel : 2,
    },
    daoBoard: (Array.isArray(old.daoBoard) ? old.daoBoard.map(daoEntry).filter((e): e is DaoEntry => !!e) : [])
      .sort(byDamage).slice(0, DAO_BOARD_MAX),
  };
}

export function settleProfile(profile: ProfileState, won: boolean): UnlockBatch {
  profile.totalRuns++;
  if (won) profile.clearedAct3Count++;
  const { arts, ...rest } = unlockStep(profile, profile.totalRuns);
  const unlocked: UnlockBatch = rest;
  profile.unlockedOmens.push(...unlocked.lots);
  profile.unlockedMods.push(...unlocked.mods);
  profile.unlockedRelics.push(...unlocked.relics);
  profile.shortShareUnlocked = true;
  if (arts.length) {
    unlocked.arts = arts;
    profile.unlockedArtifacts.push(...arts);
  }
  const bodies = bodiesThrough(profile.clearedAct3Count).filter(id => !profile.unlockedBodies.includes(id));
  if (bodies.length) {
    unlocked.bodies = bodies;
    profile.unlockedBodies.push(...bodies);
  }
  return unlocked;
}
