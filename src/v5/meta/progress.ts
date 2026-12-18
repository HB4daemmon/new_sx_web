// 主线进度：章节/关卡解锁、记成绩与三星、首通奖励、关前选带法宝。
import type { LevelDef } from '../core/index.js';
import { ARTIFACT_IDS, isArtifact } from './catalog.js';
import type { ChapterDef, LevelBook } from './chapters.js';
import { buildPlayConfig, type PlayConfig } from './play.js';
import { grantReward, type Profile } from './profile.js';
import { metricValue, starsFor, type StageOutcome } from './stars.js';

/** 每多得 1 星给的灵玉。 */
export const STAR_JADE = 5;
/** 总星数达到此值后关前可带 3 件（之前 2 件）。 */
export const SLOT3_STARS = 6;

const stars = (p: Profile, id: string) => p.levels[id]?.stars || 0;
export const chapterCleared = (p: Profile, ch: ChapterDef) => ch.levels.every(id => stars(p, id) > 0);
export const totalStars = (p: Profile) => Object.values(p.levels).reduce((a, r) => a + r.stars, 0);

export function chapterUnlocked(p: Profile, chapters: ChapterDef[], idx: number): boolean {
  if (idx <= 0) return idx === 0;
  if (idx >= chapters.length) return false;
  return chapterCleared(p, chapters[idx - 1]) && chapterUnlocked(p, chapters, idx - 1) && totalStars(p) >= (chapters[idx].requireStars || 0);
}

export function levelUnlocked(p: Profile, chapters: ChapterDef[], chapterId: string, levelId: string) {
  const ci = chapters.findIndex(c => c.id === chapterId); if (ci < 0 || !chapterUnlocked(p, chapters, ci)) return false;
  const li = chapters[ci].levels.indexOf(levelId); if (li < 0) return false;
  return li === 0 || stars(p, chapters[ci].levels[li - 1]) > 0;
}

export const trialUnlocked = (p: Profile, chapters: ChapterDef[], chapterId: string) => {
  const ci = chapters.findIndex(c => c.id === chapterId);
  return ci >= 0 && !!chapters[ci].trial && chapterUnlocked(p, chapters, ci) && chapterCleared(p, chapters[ci]);
};

/** 章节地图快照（给界面）。 */
export function progressView(p: Profile, chapters: ChapterDef[], book?: LevelBook) {
  return chapters.map((ch, ci) => {
    const open = chapterUnlocked(p, chapters, ci);
    const levels = ch.levels.map((id, li) => ({
      id, name: book?.[id]?.name ?? id, stars: stars(p, id), cleared: stars(p, id) > 0,
      unlocked: open && (li === 0 || stars(p, ch.levels[li - 1]) > 0),
    }));
    const t = p.trials[ch.id];
    return {
      id: ch.id, name: ch.name, unlocked: open, cleared: chapterCleared(p, ch),
      stars: levels.reduce((a, l) => a + l.stars, 0), maxStars: levels.length * 3,
      /** 下一关：第一个已解锁未通过的关（全通则 null）。 */
      next: levels.find(l => l.unlocked && !l.cleared)?.id ?? null,
      levels,
      trial: ch.trial ? { unlocked: open && chapterCleared(p, ch), runs: t?.runs || 0, wins: t?.wins || 0, bestDepth: t?.bestDepth || 0, cleared: !!t?.cleared } : null,
    };
  });
}

export interface LevelResult {
  stars: 0 | 1 | 2 | 3; prevStars: number; firstClear: boolean; newBest: boolean;
  reward: { jade: number; artifacts: string[]; shards: Record<string, number> };
  /** 因本次成绩新解锁的：关卡 id、章节 id、试炼（章节 id）。 */
  unlocked: { levels: string[]; chapters: string[]; trials: string[] };
}

function unlockSet(p: Profile, chapters: ChapterDef[]) {
  const levels: string[] = [], chs: string[] = [], trials: string[] = [];
  chapters.forEach((ch, ci) => {
    if (chapterUnlocked(p, chapters, ci)) chs.push(ch.id);
    for (const id of ch.levels) if (levelUnlocked(p, chapters, ch.id, id)) levels.push(id);
    if (trialUnlocked(p, chapters, ch.id)) trials.push(ch.id);
  });
  return { levels, chapters: chs, trials };
}

/** 记一关成绩：更新星级/最佳、统计；首通发 firstClear 奖励；新增的每颗星给 STAR_JADE 灵玉。 */
export function recordLevel(p: Profile, chapters: ChapterDef[], chapterId: string, level: LevelDef, o: StageOutcome): LevelResult {
  const before = unlockSet(p, chapters);
  const id = level.id, r = (p.levels[id] ||= { stars: 0, clears: 0, tries: 0, bestSpare: 0, bestGate: 0 });
  const prevStars = r.stars, got = starsFor(level, o), won = o.result === 'win';
  r.tries++;
  p.stats.throws += o.throws; p.stats.kills += o.kills; p.stats.falls += o.falls;
  let newBest = false; const reward = { jade: 0, artifacts: [] as string[], shards: {} as Record<string, number> };
  const add = (x: ReturnType<typeof grantReward>) => { reward.jade += x.jade; reward.artifacts.push(...x.artifacts); for (const [k, n] of Object.entries(x.shards)) reward.shards[k] = (reward.shards[k] || 0) + n; };
  if (won) {
    r.clears++; p.stats.wins++;
    const spare = metricValue(o, 'spare');
    if (got > r.stars || spare > r.bestSpare || o.gate > r.bestGate) newBest = r.clears > 1;
    r.bestSpare = Math.max(r.bestSpare, spare); r.bestGate = Math.max(r.bestGate, o.gate);
    if (got > r.stars) { add(grantReward(p, { jade: (got - r.stars) * STAR_JADE })); r.stars = got; }
    if (prevStars === 0) add(grantReward(p, chapters.find(c => c.id === chapterId)?.firstClear?.[id]));
  }
  const after = unlockSet(p, chapters);
  return {
    stars: got, prevStars, firstClear: won && prevStars === 0, newBest, reward,
    unlocked: { levels: after.levels.filter(x => !before.levels.includes(x)), chapters: after.chapters.filter(x => !before.chapters.includes(x)), trials: after.trials.filter(x => !before.trials.includes(x)) },
  };
}

/** 关卡可读的选带约束：loadout: { fixed?: string[]; slots?: number }。 */
function levelLoadout(level: LevelDef) {
  const raw = (level as unknown as Record<string, unknown>).loadout;
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const fixed = Array.isArray(o.fixed) ? o.fixed.filter(isArtifact) : null;
  const slots = typeof o.slots === 'number' && o.slots >= 1 ? Math.min(4, Math.floor(o.slots)) : null;
  return { fixed: fixed && fixed.length ? fixed : null, slots };
}

export interface LoadoutRules {
  slots: number; min: number;
  /** 关卡强制带的法宝（教学关）；有则不可选。 */
  fixed: string[] | null;
  owned: string[];
  /** 推荐（关卡 items 中已收藏的 + 上次选带补足）。 */
  suggested: string[];
}

export function loadoutRules(p: Profile, level: LevelDef): LoadoutRules {
  const owned = ARTIFACT_IDS.filter(id => id in p.artifacts);
  const L = levelLoadout(level);
  const slots = L.slots ?? (totalStars(p) >= SLOT3_STARS ? 3 : 2);
  const min = Math.min(2, slots, owned.length);
  const fromLevel = ((level.items || []) as string[]).filter(id => owned.includes(id));
  const suggested = [...new Set([...fromLevel, ...p.loadout.filter(id => owned.includes(id)), ...owned])].slice(0, slots);
  return { slots, min, fixed: L.fixed, owned, suggested };
}

/** 校验选带；返回 null 表示合法，否则是原因。 */
export function checkLoadout(rules: LoadoutRules, picks: string[]): string | null {
  if (rules.fixed) return null;
  if (new Set(picks).size !== picks.length) return '重复';
  if (picks.some(id => !rules.owned.includes(id))) return '未收藏';
  if (picks.length < rules.min) return '至少带 ' + rules.min + ' 件';
  if (picks.length > rules.slots) return '最多带 ' + rules.slots + ' 件';
  return null;
}

/** 关前准备：校验选带、记住选择，返回内核配置。教学关（fixed）忽略 picks。 */
export function prepareLevel(p: Profile, level: LevelDef, picks: string[], seed: number): { ok: true; config: PlayConfig } | { ok: false; error: string } {
  const rules = loadoutRules(p, level);
  const err = checkLoadout(rules, picks);
  if (err) return { ok: false, error: err };
  const artifacts = rules.fixed || picks;
  if (!rules.fixed) p.loadout = picks.slice();
  return { ok: true, config: buildPlayConfig(level, { seed, artifacts, tiers: p.artifacts }) };
}

