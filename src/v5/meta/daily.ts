// 每日一关：按日期键（本地日期 YYYY-MM-DD）得种子，人人同关同种子同法宝；本地记成绩与连续天数。
import type { LevelDef } from '../core/index.js';
import { ARTIFACT_IDS } from './catalog.js';
import type { LevelBook } from './chapters.js';
import { buildPlayConfig, type PlayConfig } from './play.js';
import { trimDaily, type Profile } from './profile.js';
import { pickWeighted, seedOf, shuffled, type Counter } from './rng.js';
import { metricValue, starsFor, type StageOutcome } from './stars.js';

/** 每日关卡池缺省：内核内置的随机缺口关。 */
export const DAILY_POOL = ['std', 'mixed', 'golems', 'banner', 'trial', 'cliff'];
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');
/** 本地日期键（调用方给 Date，内核不读时钟）。 */
export const dateKey = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

/** 日期键 ± days。 */
export function shiftKey(key: string, days: number) {
  const m = DATE_RE.exec(key); if (!m) throw new Error('日期键格式错: ' + key);
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + days * 86400000);
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

export const dailySeed = (key: string) => seedOf('daily', key);

export interface DailyChallenge { key: string; seed: number; level: string; artifacts: string[]; tier: number }

/** 当天的挑战：从池里按种子挑关、挑 3 件法宝（全目录，不要求已收藏），统一 tier 阶（缺省 1）。 */
export function dailyChallenge(key: string, book: LevelBook, pool: string[] = DAILY_POOL, tier = 1): DailyChallenge {
  if (!DATE_RE.test(key)) throw new Error('日期键格式错: ' + key);
  const seed = dailySeed(key), c: Counter = { seed, n: 0 };
  const ok = pool.filter(id => book[id]);
  if (!ok.length) throw new Error('每日关卡池为空');
  const level = pickWeighted(c, ok, () => 1)!;
  return { key, seed, level, artifacts: shuffled(c, ARTIFACT_IDS).slice(0, 3), tier };
}

export function dailyConfig(ch: DailyChallenge, book: LevelBook): PlayConfig {
  const level: LevelDef = book[ch.level];
  return buildPlayConfig(level, { seed: ch.seed, artifacts: ch.artifacts, tiers: Object.fromEntries(ch.artifacts.map(id => [id, ch.tier])) });
}

/** 每日分：击杀 10、坠崖另 +5、剩余山门血 20/点、剩余掷数 15/次、过关 +200。 */
export function dailyScore(o: StageOutcome) {
  return o.kills * 10 + o.falls * 5 + Math.max(0, o.gate) * 20 + metricValue(o, 'spare') * 15 + (o.result === 'win' ? 200 : 0);
}

/** 记当天成绩（可多次挑战，取最好）。连续天数：首次记某天时，上一次记录是昨天则 +1，否则重置为 1。 */
export function recordDaily(p: Profile, key: string, level: LevelDef, o: StageOutcome) {
  if (!DATE_RE.test(key)) throw new Error('日期键格式错: ' + key);
  const score = dailyScore(o), stars = starsFor(level, o);
  const prev = p.daily.records[key];
  const r = prev || { score: 0, stars: 0, tries: 0, won: false };
  const newBest = !prev || score > r.score;
  r.tries++; r.score = Math.max(r.score, score); r.stars = Math.max(r.stars, stars); r.won ||= o.result === 'win';
  if (!prev) {
    // 补记更早的日子不影响连续天数
    if (!p.daily.last || key > p.daily.last) {
      p.daily.streak = p.daily.last && shiftKey(p.daily.last, 1) === key ? p.daily.streak + 1 : 1;
      p.daily.last = key;
    }
  }
  p.daily.records = trimDaily({ ...p.daily.records, [key]: r });
  return { score, best: r.score, newBest, stars, streak: p.daily.streak, tries: r.tries };
}
