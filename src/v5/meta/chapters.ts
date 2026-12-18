// 章节数据格式：章节 = 一串主线关（按顺序解锁）+ 章末试炼。纯 JSON 可表达；关卡本体由 LevelBook 按 id 提供。
import { LEVELS, type LevelDef } from '../core/index.js';
import { isArtifact } from './catalog.js';

export interface Reward {
  jade?: number;
  /** 解锁（收入收藏）的法宝。 */
  artifacts?: string[];
  /** 法宝碎片（升阶用）。 */
  shards?: Record<string, number>;
}

export interface TrialPoolEntry {
  level: string;
  w?: number;
  /** 第几关（0 起）起才可出现 / 到第几关为止。 */
  from?: number; to?: number;
}

export interface TrialDef {
  /** 关数，缺省 5。 */
  stages?: number;
  /** 起始山门血（跨关继承），缺省 10。 */
  gate?: number;
  pool: TrialPoolEntry[];
  /** 最后一关固定用这关（首领/精英）；缺省也从池里抽。 */
  final?: string;
  /** 第 i 关补怪速率倍数 = rateBase + rateStep × i。 */
  rateBase?: number; rateStep?: number;
  /** 随身弹囊上限（含起手），缺省 4。 */
  pouchMax?: number;
  reward?: {
    /** 每过一关的灵玉。 */
    perStage?: number;
    /** 全通额外奖励。 */
    clear?: Reward;
    /** 首次全通额外奖励。 */
    firstClear?: Reward;
  };
}

export interface ChapterDef {
  id: string;
  name: string;
  levels: string[];
  /** 解锁本章还需总星数（在上一章全部过关之外）。 */
  requireStars?: number;
  /** 首次过关奖励（按关 id）。 */
  firstClear?: Record<string, Reward>;
  trial?: TrialDef;
}

export type LevelBook = Record<string, LevelDef>;
/** 缺省关卡书：内核内置关卡。工具组的 content/v5 关卡合并进来即可：{ ...DEFAULT_BOOK, ...contentLevels }。 */
export const DEFAULT_BOOK: LevelBook = LEVELS;

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const rec = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};

function checkReward(r: unknown, where: string, bad: (m: string) => never) {
  const o = rec(r);
  if (o.jade != null && !(isNum(o.jade) && o.jade >= 0)) bad(where + '.jade 须为非负数');
  if (o.artifacts != null && !(Array.isArray(o.artifacts) && o.artifacts.every(isArtifact))) bad(where + '.artifacts 含未知法宝');
  if (o.shards != null && !Object.entries(rec(o.shards)).every(([k, v]) => isArtifact(k) && isNum(v) && v >= 0)) bad(where + '.shards 格式错');
}

/** 校验章节（JSON.parse 后的对象）；给了 book 时同时检查关卡 id 都存在。 */
export function parseChapter(raw: unknown, book?: LevelBook): ChapterDef {
  const C = raw as ChapterDef;
  const bad = (msg: string): never => { throw new Error('章节 ' + (C && C.id) + ': ' + msg); };
  if (!C || typeof C !== 'object') throw new Error('章节不是对象');
  if (!isStr(C.id)) bad('缺 id');
  if (typeof C.name !== 'string') bad('缺 name');
  if (!Array.isArray(C.levels) || !C.levels.length || !C.levels.every(isStr)) bad('levels 须为非空关卡 id 列表');
  if (new Set(C.levels).size !== C.levels.length) bad('levels 有重复');
  const known = (id: string) => !book || Object.prototype.hasOwnProperty.call(book, id);
  for (const id of C.levels) if (!known(id)) bad('未知关卡 ' + id);
  if (C.requireStars != null && !(isNum(C.requireStars) && C.requireStars >= 0)) bad('requireStars 须为非负数');
  for (const [id, r] of Object.entries(rec(C.firstClear))) { if (!C.levels.includes(id)) bad('firstClear 的关不在本章: ' + id); checkReward(r, 'firstClear.' + id, bad); }
  if (C.trial) {
    const T = C.trial;
    if (!Array.isArray(T.pool) || !T.pool.length || !T.pool.every(e => isStr(e?.level))) bad('trial.pool 须为非空列表');
    for (const e of T.pool) if (!known(e.level)) bad('trial.pool 未知关卡 ' + e.level);
    if (T.final != null && (!isStr(T.final) || !known(T.final))) bad('trial.final 未知关卡');
    for (const k of ['stages', 'gate', 'rateBase', 'rateStep', 'pouchMax'] as const) if (T[k] != null && !(isNum(T[k]) && T[k]! >= 0)) bad('trial.' + k + ' 须为非负数');
    if (T.stages != null && T.stages < 1) bad('trial.stages 至少 1');
    if (T.gate != null && T.gate < 1) bad('trial.gate 至少 1');
    if (T.reward) { checkReward(T.reward.clear, 'trial.reward.clear', bad); checkReward(T.reward.firstClear, 'trial.reward.firstClear', bad); }
  }
  return C;
}

/**
 * 占位第一章：用内核现有关卡串起来，让外层在工具组的 content/v5 第一章落地前就能跑通。
 * 工具组交付后用 parseChapter 读 content/v5 的章节文件替换。
 */
export const DEFAULT_CHAPTERS: ChapterDef[] = [{
  id: 'ch1', name: '第一章·下山',
  levels: ['first', 'preset', 'mixed', 'golems', 'banner', 'cliff', 'boss'],
  firstClear: {
    first: { jade: 20 },
    preset: { jade: 20, artifacts: ['seal'] },
    mixed: { jade: 25, artifacts: ['axe'] },
    golems: { jade: 25, artifacts: ['cone'] },
    banner: { jade: 30, artifacts: ['vine'] },
    cliff: { jade: 30, artifacts: ['bell'] },
    boss: { jade: 60, artifacts: ['flag'] },
  },
  trial: {
    stages: 5, gate: 10,
    pool: [{ level: 'std' }, { level: 'mixed' }, { level: 'golems', from: 1 }, { level: 'banner', from: 1 }, { level: 'trial', from: 2 }, { level: 'cliff', from: 2 }, { level: 'pressure', from: 3 }],
    final: 'boss', rateBase: 0.9, rateStep: 0.08, pouchMax: 4,
    reward: { perStage: 10, clear: { jade: 40 }, firstClear: { jade: 80 } },
  },
}];
