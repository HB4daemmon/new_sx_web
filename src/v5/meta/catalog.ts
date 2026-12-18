// 法宝收藏目录（外层视角）：8 件有形法器（id 与内核 ItemId 一致）、升阶后改的规则、升阶花费。
// 升阶修改都落到内核真实生效的接口：item → GameConfig.itemMods（键见内核 ITEM_PARAM_DOC），flag → GameConfig.flags（见 RULE_FLAGS），
// tune → GameConfig.tune（键须在 BASE_TUNE 中）。
import { BASE_TUNE, ITEMS, ITEM_IDS, ITEM_PARAM_DOC, RULE_FLAGS, type ItemId, type ModOp } from '../core/index.js';

/** 升阶改规则的一条修改。 */
export type RuleMod =
  | { k: 'tune'; key: string; add?: number; mul?: number; set?: number | boolean }
  | { k: 'item'; key: string; add?: number; mul?: number; set?: number }
  | { k: 'flag'; id: keyof typeof RULE_FLAGS };

export interface TierDef { name: string; desc: string; mods: RuleMod[] }

export interface ArtifactDef {
  id: ItemId; name: string; desc: string;
  /** tiers[0] 是升到 1 阶后的效果，tiers[1] 是 2 阶。 */
  tiers: TierDef[];
}

const art = (id: ItemId, tiers: TierDef[]): ArtifactDef => ({ id, name: ITEMS[id].name, desc: ITEMS[id].desc, tiers });
export const ARTIFACTS: Record<string, ArtifactDef> = {
  sword: art('sword', [
    { name: '剑意', desc: '穿透上限 3 → 4', mods: [{ k: 'item', key: 'pierce', add: 1 }] },
    { name: '断岳', desc: '钉壁直接崩塌该段（不再需两次）', mods: [{ k: 'flag', id: 'sword.wallBreak' }] },
  ]),
  axe: art('axe', [
    { name: '崩石', desc: '劈塌岩壁的落石范围 +40%、伤害 +1', mods: [{ k: 'item', key: 'rockR', mul: 1.4 }, { k: 'item', key: 'rockDmg', add: 1 }] },
    { name: '回旋', desc: '劈塌岩壁后回旋折返，再撞一次', mods: [{ k: 'flag', id: 'axe.return' }] },
  ]),
  seal: art('seal', [
    { name: '深陷', desc: '砸出的空洞 2 → 3 格', mods: [{ k: 'item', key: 'holeCells', add: 1 }] },
    { name: '镇压', desc: '砸洞的同时在洞旁留石块', mods: [{ k: 'flag', id: 'seal.both' }] },
  ]),
  cone: art('cone', [
    { name: '久坠', desc: '空洞多留 2 回合', mods: [{ k: 'item', key: 'holeTurns', add: 2 }] },
    { name: '星陨', desc: '空洞宽 3 → 5 格，受震范围 +30%', mods: [{ k: 'item', key: 'holeW', add: 2 }, { k: 'item', key: 'shakeR', mul: 1.3 }] },
  ]),
  gourd: art('gourd', [
    { name: '烈焰', desc: '爆炸范围 +20%，火海多烧 1 回合', mods: [{ k: 'item', key: 'blastR', mul: 1.2 }, { k: 'item', key: 'fireTurns', add: 1 }] },
    { name: '连爆', desc: '火海里的妖被撞时再爆一次', mods: [{ k: 'flag', id: 'gourd.chain' }] },
  ]),
  thorn: art('thorn', [
    { name: '蔓生', desc: '荆棘长 +2 格', mods: [{ k: 'item', key: 'cells', add: 2 }] },
    { name: '缠空', desc: '荆棘也缠住飞行的蝠', mods: [{ k: 'flag', id: 'thorn.root' }] },
  ]),
  bell: art('bell', [
    { name: '洪钟', desc: '鸣响震退范围 +30%', mods: [{ k: 'item', key: 'ringR', mul: 1.3 }] },
    { name: '钟鸣伤', desc: '鸣响时周围妖各伤 1', mods: [{ k: 'flag', id: 'bell.dmg' }] },
  ]),
  flag: art('flag', [
    { name: '双雷', desc: '每回合落雷 2 次', mods: [{ k: 'item', key: 'strikes', add: 1 }] },
    { name: '连锁', desc: '雷击传导 +1 跳、传导距离 +20%', mods: [{ k: 'item', key: 'arcs', add: 1 }, { k: 'tune', key: 'arcR', mul: 1.2 }] },
  ]),
};
export const ARTIFACT_IDS = Object.keys(ARTIFACTS);
export const MAX_TIER = 2;
/** 新档开局即拥有（首关教葫芦，第二关教飞剑）。 */
export const STARTER_ARTIFACTS = ['gourd', 'sword'];

/** 升到 tier 阶的花费（tier = 1 或 2）。碎片来自试炼。 */
export const UPGRADE_COST: Record<number, { jade: number; shards: number }> = { 1: { jade: 40, shards: 0 }, 2: { jade: 90, shards: 3 } };

export const isArtifact = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(ARTIFACTS, id);

/** 外层法宝 id → 内核 ItemId（两者一致；内核不认的返回 null）。 */
export function coreItemOf(id: string, coreIds: readonly string[] = ITEM_IDS): ItemId | null {
  return coreIds.includes(id) && isArtifact(id) ? id as ItemId : null;
}

/** tier 阶（含以下各阶）累积的规则修改。 */
export function tierMods(id: string, tier: number): RuleMod[] {
  const def = ARTIFACTS[id]; if (!def) return [];
  return def.tiers.slice(0, Math.max(0, Math.min(MAX_TIER, tier))).flatMap(t => t.mods);
}

export interface CompiledMods {
  tune: Record<string, number | boolean>;
  /** 内核 GameConfig.itemMods：法宝 → 参数 → {add, mul, set}。 */
  itemMods: Partial<Record<ItemId, Record<string, ModOp>>>;
  flags: string[];
  /** 内核不认的 tune / item 参数键（只做记录，不报错）。 */
  ignored: string[];
}

type Op = { add?: number; mul?: number; set?: number | boolean };
const merge = (a: Op = {}, m: Op): Op => ({
  ...(a.add != null || m.add != null ? { add: (a.add || 0) + (m.add || 0) } : {}),
  ...(a.mul != null || m.mul != null ? { mul: (a.mul ?? 1) * (m.mul ?? 1) } : {}),
  ...(m.set != null ? { set: m.set } : a.set != null ? { set: a.set } : {}),
});

/** 把各件法宝的阶数编译成内核配置：tune 直接给数值，item 按法宝汇总，flag 去重排序。 */
export function compileMods(tiers: Record<string, number>, carried: readonly string[], coreIds: readonly string[] = ITEM_IDS): CompiledMods {
  const out: CompiledMods = { tune: {}, itemMods: {}, flags: [], ignored: [] };
  const tuneOps: Record<string, Op> = {};
  for (const id of carried) {
    const core = coreItemOf(id, coreIds); if (!core) continue;
    for (const m of tierMods(id, tiers[id] || 0)) {
      if (m.k === 'flag') { if (!out.flags.includes(m.id)) out.flags.push(m.id); continue; }
      if (m.k === 'tune') { tuneOps[m.key] = merge(tuneOps[m.key], m); continue; }
      if (!(m.key in ITEM_PARAM_DOC[core])) { out.ignored.push(core + '.' + m.key); continue; }
      const bag = (out.itemMods[core] ||= {}); bag[m.key] = merge(bag[m.key], m) as ModOp;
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
