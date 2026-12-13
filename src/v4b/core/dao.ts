// 问道试剑：通关后 60 秒限时无限输出试炼。纯数据与评级，不依赖战斗或运行时模块。
import type { ArtId, BodyId, EnemyId } from './ids.js';

export const DAO_MS = 60_000;
/** 镇魔碑常驻中路，固定在中场。 */
export const DAO_STELE = { kind: 'golem' as EnemyId, lane: 1, z: .5 };
/** 每累计承受这么多伤害触发一次「破境波纹」，轮换护甲与玄符次数盾。 */
export const DAO_BREAK_DAMAGE = 1_500;
/** 碑的护体轮换：无甲 → 重甲 → 玄符盾 → 重甲 + 玄符盾。 */
export const DAO_STAGES: readonly { armor: number; hitShield: number }[] = [
  { armor: 0, hitShield: 0 }, { armor: 2, hitShield: 0 }, { armor: 0, hitShield: 5 }, { armor: 2, hitShield: 3 },
];
/** 伴生妖潮：首潮 1.5 秒，之后每 7 秒左右两路各来一队。 */
export const DAO_TIDE = { firstMs: 1_500, everyMs: 7_000, maxEnemies: 18 };
/** 一潮的编队；第 c 潮（0 起）血量 ×(1 + 0.18c)。 */
export function daoTide(cycle: number): EnemyId[] {
  const kinds: EnemyId[] = ['crow', 'crow', 'bat'];
  if (cycle % 2 === 1) kinds.push('fox');
  if (cycle % 3 === 2) kinds.push('banner');
  return kinds;
}
export const daoTideHp = (cycle: number) => 1 + cycle * .18;

export const DAO_RANKS = [
  [0, '筑基试锋'], [10_000, '金丹小成'], [18_000, '元婴大成'], [28_000, '化神镇岳'],
  [42_000, '渡劫问道'], [60_000, '飞升无双'],
] as const satisfies readonly (readonly [number, string])[];
export type DaoRank = typeof DAO_RANKS[number][1];
export const DAO_RANK_NAMES: readonly DaoRank[] = DAO_RANKS.map(([, name]) => name);

export function daoRank(damage: number): DaoRank {
  let rank: DaoRank = DAO_RANKS[0][1];
  for (const [floor, name] of DAO_RANKS) if (damage >= floor) rank = name;
  return rank;
}

export interface DaoEntry {
  damage: number;
  peakDps: number;
  rank: DaoRank;
  bodyId: BodyId;
  arts: ArtId[];
  /** Wall-clock milliseconds (storage bookkeeping only, never simulation state). */
  at: number;
}
export const DAO_BOARD_MAX = 10;
