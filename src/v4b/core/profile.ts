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
  /** Passive artifacts unlocked by this settlement (第 1 趟); omitted when none. */
  arts?: ArtId[];
}

export const FIRST_UNLOCKS = {
  lots: LOT_IDS,
  mods: ['shallow', 'twin', 'lock', 'backflow', 'hover', 'burst'],
  relics: ['splitSword', 'twinChannel', 'quakeDrum', 'thunderBell', 'pierceFeather', 'stoneLion'],
  shortShare: true,
} as const satisfies { lots: readonly LotId[]; mods: readonly ModId[]; relics: readonly RelicId[]; shortShare: boolean };

export function createProfile(): ProfileState {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION, totalRuns: 0, clearedAct3Count: 0, bestEndlessFloor: 0,
    unlockedBodies: ['sanxiu'],
    unlockedArtifacts: [
      'sword', 'fire', 'bell', 'greatsword', 'thunder', 'pearl', 'stamp', 'pipe', 'ladle', 'censer',
      ...PASSIVE_STARTERS,
    ],
    unlockedMods: [], unlockedRelics: [], unlockedDantians: [...EXPEDITION_ULTS], unlockedOmens: [],
    unlockedActs: [1, 2, 3], shortShareUnlocked: false, enlightenments: [],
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
  return {
    ...base,
    totalRuns, clearedAct3Count: counter(old.clearedAct3Count), bestEndlessFloor: counter(old.bestEndlessFloor),
    unlockedBodies: ids(old.unlockedBodies, BODY_IDS, base.unlockedBodies),
    unlockedArtifacts: ids(old.unlockedArtifacts, ART_IDS,
      [...base.unlockedArtifacts, ...(totalRuns ? PASSIVE_UNLOCKS.flatMap(([runs, arts]) => runs <= totalRuns ? arts : []) : [])]),
    unlockedMods: ids(old.unlockedMods, MOD_IDS, totalRuns ? FIRST_UNLOCKS.mods : []),
    unlockedRelics: ids(old.unlockedRelics, RELIC_IDS, totalRuns ? FIRST_UNLOCKS.relics : []),
    unlockedDantians: ids(old.unlockedDantians, ULT_IDS, base.unlockedDantians),
    unlockedOmens: ids(old.unlockedOmens ?? old.unlockedLots, LOT_IDS, totalRuns ? FIRST_UNLOCKS.lots : []),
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
  const unlocked: UnlockBatch = { lots: [], mods: [], relics: [], shortShare: false };
  if (profile.totalRuns === 1) {
    unlocked.lots = FIRST_UNLOCKS.lots.filter(id => !profile.unlockedOmens.includes(id));
    unlocked.mods = FIRST_UNLOCKS.mods.filter(id => !profile.unlockedMods.includes(id));
    unlocked.relics = FIRST_UNLOCKS.relics.filter(id => !profile.unlockedRelics.includes(id));
    unlocked.shortShare = !profile.shortShareUnlocked;
    profile.unlockedOmens.push(...unlocked.lots);
    profile.unlockedMods.push(...unlocked.mods);
    profile.unlockedRelics.push(...unlocked.relics);
    profile.shortShareUnlocked = true;
  }
  const arts = PASSIVE_UNLOCKS.find(([runs]) => runs === profile.totalRuns)?.[1]
    .filter(id => !profile.unlockedArtifacts.includes(id)) ?? [];
  if (arts.length) {
    unlocked.arts = [...arts];
    profile.unlockedArtifacts.push(...arts);
  }
  return unlocked;
}
