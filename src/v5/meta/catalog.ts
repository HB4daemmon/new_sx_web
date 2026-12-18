// 法宝收藏目录（外层视角）：第二阶段 A 的 8 件有形法器、升阶后改的规则、升阶花费。
// 外层的法宝 id 与内核 ItemId 解耦：内核尚未有某件时按 fallback 退到已有法宝，保证当前内核也能开局。
import { BASE_TUNE, ITEM_IDS } from '../core/index.js';

/**
 * 升阶改规则的一条修改：
 *  - tune：改内核全局调参（GameConfig.tune，键须在 BASE_TUNE 中，否则忽略）。
 *  - item：改这件法宝自己的参数（PlayConfig.itemMods[内核 id][key]，需内核支持，见汇报）。
 *  - flag：打开一条命名规则（PlayConfig.flags，需内核支持）。
 */
export type RuleMod =
  | { k: 'tune'; key: string; add?: number; mul?: number; set?: number | boolean }
  | { k: 'item'; key: string; add?: number; mul?: number; set?: number | boolean }
  | { k: 'flag'; id: string };

export interface TierDef { name: string; desc: string; mods: RuleMod[] }

export interface ArtifactDef {
  id: string; name: string; desc: string;
  /** 内核没有同名法宝时退用的内核 id（按顺序取第一个存在的）。 */
  fallback: string[];
  /** tiers[0] 是升到 1 阶后的效果，tiers[1] 是 2 阶。 */
  tiers: TierDef[];
}

export const ARTIFACTS: Record<string, ArtifactDef> = {
  sword: { id: 'sword', name: '飞剑', desc: '细长而快，直线穿透至多 3 妖各伤 1；高速钉壁使岩壁开裂', fallback: ['sword'], tiers: [
    { name: '剑意', desc: '穿透上限 3 → 4', mods: [{ k: 'item', key: 'pierceMax', add: 1 }] },
    { name: '断岳', desc: '钉壁直接崩塌该段（不再需两次）', mods: [{ k: 'flag', id: 'sword.wallBreak' }] },
  ] },
  axe: { id: 'axe', name: '开山斧', desc: '重而旋转，撞妖重推；撞岩壁直接崩塌一段', fallback: ['stone'], tiers: [
    { name: '崩石', desc: '崩塌落石范围 +40%', mods: [{ k: 'item', key: 'rockR', mul: 1.4 }] },
    { name: '回旋', desc: '撞壁后反弹回旋再撞一次', mods: [{ k: 'flag', id: 'axe.return' }] },
  ] },
  seal: { id: 'seal', name: '镇岳印', desc: '很重很慢，平推沿路妖；停下砸出空洞或留作石块', fallback: ['seal'], tiers: [
    { name: '深陷', desc: '砸出的空洞 1 → 2 格', mods: [{ k: 'item', key: 'holeCells', add: 1 }, { k: 'tune', key: 'pillarBoost', mul: 1.15 }] },
    { name: '镇压', desc: '砸洞的同时在洞旁留石块', mods: [{ k: 'flag', id: 'seal.both' }] },
  ] },
  cone: { id: 'cone', name: '落星锥', desc: '钻穿桥面开出空洞，边上的妖受震滑入', fallback: ['stone'], tiers: [
    { name: '久坠', desc: '空洞多留 2 回合', mods: [{ k: 'item', key: 'holeTurns', add: 2 }] },
    { name: '星陨', desc: '空洞半径 1 → 1.5 格', mods: [{ k: 'item', key: 'holeR', mul: 1.5 }] },
  ] },
  gourd: { id: 'gourd', name: '风火葫芦', desc: '首碰爆炸外推，爆点留火海', fallback: ['gourd'], tiers: [
    { name: '烈焰', desc: '爆炸范围 +20%，火海多烧 1 回合', mods: [{ k: 'tune', key: 'blastR', mul: 1.2 }, { k: 'item', key: 'fireTurns', add: 1 }] },
    { name: '连爆', desc: '火海里的妖被撞时再爆一次', mods: [{ k: 'flag', id: 'gourd.chain' }] },
  ] },
  vine: { id: 'vine', name: '荆棘藤', desc: '落地沿横线铺开荆棘：减速、穿过受伤', fallback: ['stone'], tiers: [
    { name: '蔓生', desc: '荆棘长 +2 格', mods: [{ k: 'item', key: 'vineCells', add: 2 }] },
    { name: '缠足', desc: '停在荆棘上的妖下回合不前进', mods: [{ k: 'flag', id: 'vine.root' }] },
  ] },
  bell: { id: 'bell', name: '铜钟', desc: '落地立为障碍柱，被撞即鸣响震退周围', fallback: ['seal', 'stone'], tiers: [
    { name: '洪钟', desc: '鸣响震退范围 +30%', mods: [{ k: 'item', key: 'ringR', mul: 1.3 }] },
    { name: '钟鸣伤', desc: '鸣响时周围妖各伤 1', mods: [{ k: 'flag', id: 'bell.dmg' }] },
  ] },
  flag: { id: 'flag', name: '引雷旗', desc: '插在落点，每回合自动落雷劈最近的妖并传导', fallback: ['lei', 'stone'], tiers: [
    { name: '双雷', desc: '每回合落雷 2 次', mods: [{ k: 'item', key: 'strikes', add: 1 }] },
    { name: '连锁', desc: '雷击传导 +1 跳', mods: [{ k: 'item', key: 'arcs', add: 1 }, { k: 'tune', key: 'arcR', mul: 1.2 }] },
  ] },
};
export const ARTIFACT_IDS = Object.keys(ARTIFACTS);
export const MAX_TIER = 2;
/** 新档开局即拥有（首关教葫芦，第二关教飞剑）。 */
export const STARTER_ARTIFACTS = ['gourd', 'sword'];

/** 升到 tier 阶的花费（tier = 1 或 2）。碎片来自试炼。 */
export const UPGRADE_COST: Record<number, { jade: number; shards: number }> = { 1: { jade: 40, shards: 0 }, 2: { jade: 90, shards: 3 } };

export const isArtifact = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(ARTIFACTS, id);

/** 外层法宝 id → 当前内核可用的 ItemId；内核没有时按 fallback 退。都不可用返回 null。 */
export function coreItemOf(id: string, coreIds: readonly string[] = ITEM_IDS): string | null {
  if (coreIds.includes(id)) return id;
  for (const f of ARTIFACTS[id]?.fallback || []) if (coreIds.includes(f)) return f;
  return null;
}

/** tier 阶（含以下各阶）累积的规则修改。 */
export function tierMods(id: string, tier: number): RuleMod[] {
  const def = ARTIFACTS[id]; if (!def) return [];
  return def.tiers.slice(0, Math.max(0, Math.min(MAX_TIER, tier))).flatMap(t => t.mods);
}

export interface CompiledMods {
  tune: Record<string, number | boolean>;
  itemMods: Record<string, Record<string, { add?: number; mul?: number; set?: number | boolean }>>;
  flags: string[];
  /** 当前内核不认的 tune 键（只做记录，不报错）。 */
  ignored: string[];
}

const merge = (a: { add?: number; mul?: number; set?: number | boolean } = {}, m: { add?: number; mul?: number; set?: number | boolean }) => ({
  ...(a.add != null || m.add != null ? { add: (a.add || 0) + (m.add || 0) } : {}),
  ...(a.mul != null || m.mul != null ? { mul: (a.mul ?? 1) * (m.mul ?? 1) } : {}),
  ...(m.set != null ? { set: m.set } : a.set != null ? { set: a.set } : {}),
});

/** 把各件法宝的阶数编译成内核配置：tune 直接给数值，item 按内核 id 汇总，flag 去重排序。 */
export function compileMods(tiers: Record<string, number>, carried: readonly string[], coreIds: readonly string[] = ITEM_IDS): CompiledMods {
  const out: CompiledMods = { tune: {}, itemMods: {}, flags: [], ignored: [] };
  const tuneOps: Record<string, { add?: number; mul?: number; set?: number | boolean }> = {};
  for (const id of carried) {
    const core = coreItemOf(id, coreIds);
    for (const m of tierMods(id, tiers[id] || 0)) {
      if (m.k === 'flag') { if (!out.flags.includes(m.id)) out.flags.push(m.id); continue; }
      if (m.k === 'tune') { tuneOps[m.key] = merge(tuneOps[m.key], m); continue; }
      // item 修改记到外层 id 名下（内核支持后应按外层 id 认），同时记到退用的内核 id，便于内核按 ItemId 查
      for (const key of new Set([id, core].filter((x): x is string => !!x))) {
        const bag = (out.itemMods[key] ||= {}); bag[m.key] = merge(bag[m.key], m);
      }
    }
  }
  const base = BASE_TUNE as unknown as Record<string, number | boolean>;
  for (const key of Object.keys(tuneOps).sort()) {
    const op = tuneOps[key], b = base[key];
    if (b === undefined) { out.ignored.push(key); continue; }
    if (op.set !== undefined) out.tune[key] = op.set;
    else if (typeof b === 'number') out.tune[key] = (b + (op.add || 0)) * (op.mul ?? 1);
  }
  out.flags.sort();
  return out;
}
