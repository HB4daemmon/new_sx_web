// 存档：主线进度、法宝收藏与阶数、灵玉/碎片、试炼与每日记录、设置。
// 写盘格式 { v, sum, data }：sum 为 data 的校验和；主键损坏时退用备份键；遇到更新版本的存档不读不写，避免覆盖。
import { ARTIFACT_IDS, MAX_TIER, STARTER_ARTIFACTS, UPGRADE_COST, isArtifact } from './catalog.js';
import type { Reward } from './chapters.js';
import { checksum } from './rng.js';

export const PROFILE_VERSION = 1;
export const PROFILE_KEY = 'yizhi5.profile';
export const PROFILE_BACKUP_KEY = 'yizhi5.profile.bak';

export interface Storage { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void }

export interface LevelRecord { stars: 0 | 1 | 2 | 3; clears: number; tries: number; bestSpare: number; bestGate: number }
export interface TrialRecord { runs: number; wins: number; bestDepth: number; cleared: boolean }
export interface DailyRecord { score: number; stars: number; tries: number; won: boolean }

export interface Profile {
  schemaVersion: number;
  levels: Record<string, LevelRecord>;
  /** 已收藏的法宝 → 阶数（0..MAX_TIER）。 */
  artifacts: Record<string, number>;
  shards: Record<string, number>;
  jade: number;
  /** 上次的关前选带。 */
  loadout: string[];
  trials: Record<string, TrialRecord>;
  /** 已结算的试炼 id（防重复结算，只留最近 20 个）。 */
  settledTrials: string[];
  daily: { records: Record<string, DailyRecord>; streak: number; last: string };
  stats: { throws: number; kills: number; falls: number; wins: number };
  settings: { sfx: boolean; shake: 0 | 1 | 2; aim: 'A+2' | 'A' | 'B' };
}

export function createProfile(): Profile {
  return {
    schemaVersion: PROFILE_VERSION, levels: {}, artifacts: Object.fromEntries(STARTER_ARTIFACTS.map(id => [id, 0])), shards: {}, jade: 0,
    loadout: STARTER_ARTIFACTS.slice(), trials: {}, settledTrials: [], daily: { records: {}, streak: 0, last: '' },
    stats: { throws: 0, kills: 0, falls: 0, wins: 0 }, settings: { sfx: true, shake: 2, aim: 'A+2' },
  };
}

const rec = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const count = (v: unknown, max = 1e9) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : 0;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 逐字段清洗（未知/越界字段丢弃或归零），保证读出来的档一定合法。 */
export function sanitize(raw: unknown): Profile {
  const o = rec(raw), base = createProfile();
  const levels: Record<string, LevelRecord> = {};
  for (const [id, v] of Object.entries(rec(o.levels))) {
    const r = rec(v); const stars = count(r.stars, 3) as 0 | 1 | 2 | 3;
    levels[id] = { stars, clears: count(r.clears), tries: count(r.tries), bestSpare: count(r.bestSpare), bestGate: count(r.bestGate) };
  }
  const artifacts: Record<string, number> = { ...base.artifacts };
  for (const [id, t] of Object.entries(rec(o.artifacts))) if (isArtifact(id)) artifacts[id] = count(t, MAX_TIER);
  const shards: Record<string, number> = {};
  for (const [id, n] of Object.entries(rec(o.shards))) if (isArtifact(id) && count(n)) shards[id] = count(n);
  const trials: Record<string, TrialRecord> = {};
  for (const [id, v] of Object.entries(rec(o.trials))) { const r = rec(v); trials[id] = { runs: count(r.runs), wins: count(r.wins), bestDepth: count(r.bestDepth, 99), cleared: r.cleared === true }; }
  const d = rec(o.daily), records: Record<string, DailyRecord> = {};
  for (const [k, v] of Object.entries(rec(d.records))) if (DATE_RE.test(k)) { const r = rec(v); records[k] = { score: count(r.score), stars: count(r.stars, 3), tries: count(r.tries), won: r.won === true }; }
  const st = rec(o.stats), se = rec(o.settings);
  const loadout = Array.isArray(o.loadout) ? [...new Set(o.loadout.filter((id): id is string => isArtifact(id) && id in artifacts))].slice(0, 3) : base.loadout;
  return {
    schemaVersion: PROFILE_VERSION, levels, artifacts, shards, jade: count(o.jade), loadout: loadout.length ? loadout : base.loadout,
    trials, settledTrials: Array.isArray(o.settledTrials) ? o.settledTrials.filter((x): x is string => typeof x === 'string').slice(-20) : [],
    daily: { records: trimDaily(records), streak: count(d.streak), last: typeof d.last === 'string' && DATE_RE.test(d.last) ? d.last : '' },
    stats: { throws: count(st.throws), kills: count(st.kills), falls: count(st.falls), wins: count(st.wins) },
    settings: { sfx: se.sfx !== false, shake: se.shake === 0 || se.shake === 1 ? se.shake : 2, aim: se.aim === 'A' || se.aim === 'B' ? se.aim : 'A+2' },
  };
}

/** 每日记录只留最近 60 天。 */
export function trimDaily(records: Record<string, DailyRecord>) {
  const keys = Object.keys(records).sort().slice(-60);
  return Object.fromEntries(keys.map(k => [k, records[k]]));
}

export function encodeProfile(p: Profile) {
  const data = sanitize(p);
  return JSON.stringify({ v: PROFILE_VERSION, sum: checksum(data), data });
}

export type DecodeResult = { ok: true; profile: Profile } | { ok: false; reason: 'empty' | 'parse' | 'checksum' | 'future' | 'shape' };

export function decodeProfile(text: string | null): DecodeResult {
  if (text == null || text === '') return { ok: false, reason: 'empty' };
  let env: Record<string, unknown>;
  try { env = rec(JSON.parse(text)); } catch { return { ok: false, reason: 'parse' }; }
  if (typeof env.v !== 'number' || !env.data || typeof env.data !== 'object') return { ok: false, reason: 'shape' };
  if (env.v > PROFILE_VERSION) return { ok: false, reason: 'future' };
  if (env.sum !== checksum(env.data)) return { ok: false, reason: 'checksum' };
  return { ok: true, profile: sanitize(env.data) };
}

export interface LoadResult {
  profile: Profile;
  source: 'main' | 'backup' | 'new';
  /** 主档的问题（存在但读不了时）。 */
  issue?: 'parse' | 'checksum' | 'future' | 'shape' | 'storage';
  /** true 时不要保存（盘上是更新版本的档，覆盖会丢数据）。 */
  readOnly: boolean;
}

const safeGet = (s: Storage, k: string) => { try { return s.get(k); } catch { return undefined; } };

export function loadProfile(storage: Storage): LoadResult {
  const main = safeGet(storage, PROFILE_KEY);
  if (main === undefined) return { profile: createProfile(), source: 'new', issue: 'storage', readOnly: false };
  const a = decodeProfile(main);
  if (a.ok) return { profile: a.profile, source: 'main', readOnly: false };
  if (a.reason === 'future') return { profile: createProfile(), source: 'new', issue: 'future', readOnly: true };
  const b = decodeProfile(safeGet(storage, PROFILE_BACKUP_KEY) ?? null);
  const issue = a.reason === 'empty' ? undefined : a.reason;
  if (b.ok) return { profile: b.profile, source: 'backup', issue, readOnly: false };
  if (!b.ok && b.reason === 'future') return { profile: createProfile(), source: 'new', issue: 'future', readOnly: true };
  return { profile: createProfile(), source: 'new', issue, readOnly: false };
}

/** 写档：先把盘上仍有效的主档挪到备份键，再写主键。盘上是更新版本的档时拒写。返回是否写成功。 */
export function saveProfile(storage: Storage, p: Profile): boolean {
  try {
    const cur = storage.get(PROFILE_KEY);
    const d = decodeProfile(cur);
    if (!d.ok && d.reason === 'future') return false;
    if (d.ok && cur) storage.set(PROFILE_BACKUP_KEY, cur);
    storage.set(PROFILE_KEY, encodeProfile(p));
    return true;
  } catch { return false; }
}

export function memoryStorage(init: Record<string, string> = {}): Storage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, get: k => (k in data ? data[k] : null), set: (k, v) => { data[k] = v; }, remove: k => { delete data[k]; } };
}

/** 浏览器 localStorage / 微信 wx.getStorageSync 之类的同步接口适配（异常由 load/save 兜住）。 */
export function webStorage(ls: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }): Storage {
  return { get: k => ls.getItem(k), set: (k, v) => ls.setItem(k, v), remove: k => ls.removeItem(k) };
}

/** 发放奖励（返回实际新得的法宝）。 */
export function grantReward(p: Profile, r: Reward | undefined): { jade: number; artifacts: string[]; shards: Record<string, number> } {
  const got = { jade: 0, artifacts: [] as string[], shards: {} as Record<string, number> };
  if (!r) return got;
  if (r.jade) { p.jade += Math.floor(r.jade); got.jade = Math.floor(r.jade); }
  for (const id of r.artifacts || []) if (isArtifact(id) && !(id in p.artifacts)) { p.artifacts[id] = 0; got.artifacts.push(id); }
  for (const [id, n] of Object.entries(r.shards || {})) if (isArtifact(id) && n > 0) { p.shards[id] = (p.shards[id] || 0) + Math.floor(n); got.shards[id] = (got.shards[id] || 0) + Math.floor(n); }
  return got;
}

export type UpgradeCheck = { ok: true; tier: number; cost: { jade: number; shards: number } } | { ok: false; reason: 'unknown' | 'notOwned' | 'maxTier' | 'jade' | 'shards'; cost?: { jade: number; shards: number } };

export function canUpgrade(p: Profile, id: string): UpgradeCheck {
  if (!isArtifact(id)) return { ok: false, reason: 'unknown' };
  if (!(id in p.artifacts)) return { ok: false, reason: 'notOwned' };
  const tier = p.artifacts[id] + 1;
  if (tier > MAX_TIER) return { ok: false, reason: 'maxTier' };
  const cost = UPGRADE_COST[tier];
  if (p.jade < cost.jade) return { ok: false, reason: 'jade', cost };
  if ((p.shards[id] || 0) < cost.shards) return { ok: false, reason: 'shards', cost };
  return { ok: true, tier, cost };
}

/** 升阶（扣灵玉与碎片）。 */
export function upgradeArtifact(p: Profile, id: string): UpgradeCheck {
  const c = canUpgrade(p, id);
  if (!c.ok) return c;
  p.jade -= c.cost.jade;
  if (c.cost.shards) p.shards[id] -= c.cost.shards;
  p.artifacts[id] = c.tier;
  return c;
}

/** 收藏一览（给界面）：全部 8 件，含未收藏的。 */
export function collectionView(p: Profile) {
  return ARTIFACT_IDS.map(id => {
    const owned = id in p.artifacts, tier = owned ? p.artifacts[id] : 0;
    const up = canUpgrade(p, id);
    return { id, owned, tier, shards: p.shards[id] || 0, nextCost: tier < MAX_TIER ? UPGRADE_COST[tier + 1] : null, canUpgrade: up.ok };
  });
}
