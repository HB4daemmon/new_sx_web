// 参数化关卡生成器：按种子与参数生成一份作者格式关卡（地形、岩壁缺口、初始妖群体型配比、逐回合补怪表）。
// 输出是确定的、可读的 LevelFile：试炼随机关直接用，闯关关卡可以拿它出草稿再手改。
import type { CellType, FileSpawn, Gap, LevelFile, Objective, PropKind, TerrainCell, PropSpec } from './levelfile.js';
import { walkable } from './levelfile.js';

/** 体型配比（权重）：鸦=轻、狐=中快、石傀=重、蝠=飞、穿山妖=潜、幡主=护阵。 */
export type Mix = Partial<Record<'crow' | 'fox' | 'golem' | 'bat' | 'mole' | 'banner', number>>;
export const MIX_PRESETS: Record<string, Mix> = {
  swarm: { crow: 5, fox: 2, bat: 1 },
  air: { crow: 3, bat: 4, fox: 1 },
  heavy: { crow: 3, golem: 2 },
  mixed: { crow: 4, fox: 2, bat: 2, golem: 1, banner: 0.5 },
  burrow: { crow: 3, mole: 2, fox: 1 },
};

export interface GenParams {
  seed: number;
  id?: string; name?: string; chapter?: number; index?: number;
  objective?: Objective; turnLimit?: number; gate?: number;
  cols?: number; rows?: number;
  /** 岩壁：每侧缺口段数、缺口行占比、每段最少行数。 */
  walls?: { perSide: number; openness: number; minRows?: number };
  /** 预置地形数量（格）与空洞持续（0 = 永久）。 */
  terrain?: Partial<Record<Exclude<CellType, 'flat'>, number>> & { rocks?: number; bells?: number; holeTtl?: number };
  mix: Mix;
  /** 开局妖数（放在桥的前 70% 行）。 */
  initial?: number;
  /** 开局前「推进 + 补怪」几次（加压）。 */
  prefill?: number;
  /** 补怪表：前 turns 回合，每回合 base + floor(turn/growEvery) 只（上限 maxRow），每回合 ±1 抖动。 */
  waves?: { turns: number; base: number; growEvery: number; maxRow: number };
  items?: string[];
}

function rng(seed: number) {
  let a = (seed ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickKind(mix: Mix, r: () => number): string {
  const ent = Object.entries(mix).filter(([, w]) => (w || 0) > 0) as [string, number][];
  const tot = ent.reduce((a, [, w]) => a + w, 0); let p = r() * tot;
  for (const [k, w] of ent) { p -= w; if (p <= 0) return k; }
  return ent[ent.length - 1][0];
}

function wallGaps(rows: number, perSide: number, openness: number, minRows: number, r: () => number): Gap[] {
  const out: Gap[] = [], zone = rows / perSide;
  for (let i = 0; i < perSide; i++) {
    const len = Math.max(minRows, Math.round(zone * openness * (0.75 + r() * 0.5)));
    const z0 = Math.floor(zone * i), z1 = Math.floor(zone * (i + 1)) - 1;
    const room = Math.max(0, z1 - z0 + 1 - len);
    const r0 = Math.min(rows - len, z0 + Math.floor(r() * (room + 1)));
    out.push([Math.max(0, r0), Math.min(rows - 1, r0 + len - 1)]);
  }
  return out;
}

/** 生成一关（纯函数：同参数同种子 → 同一份关卡）。 */
export function generateLevel(p: GenParams): LevelFile {
  const r = rng(p.seed), cols = p.cols ?? 8, rows = p.rows ?? 14;
  const objective: Objective = p.objective ?? { type: 'protect' };
  const W = p.walls ?? { perSide: 2, openness: 0.45 };
  const walls = { L: wallGaps(rows, W.perSide, W.openness, W.minRows ?? 2, r), R: wallGaps(rows, W.perSide, W.openness, W.minRows ?? 2, r) };
  // 地形：放在第 2 行到倒数第 3 行，不放在已占格上，每放一格都保证仍有通路
  const taken = new Set<number>(), cells: TerrainCell[] = [], props: PropSpec[] = [];
  const T = p.terrain || {};
  const base = { cols, rows, cells, props, walls };
  const tryPlace = (make: (c: number, rr: number) => void, undo: () => void) => {
    for (let k = 0; k < 40; k++) {
      const c = Math.floor(r() * cols), rr = 2 + Math.floor(r() * Math.max(1, rows - 4)), key = rr * cols + c;
      if (taken.has(key)) continue;
      make(c, rr);
      if (walkable({ terrain: base })) { taken.add(key); return; }
      undo();
    }
  };
  for (const t of ['hole', 'fire', 'thorn', 'ice'] as const) for (let i = 0; i < (T[t] || 0); i++) {
    tryPlace((c, rr) => { cells.push(t === 'hole' && T.holeTtl ? { c, r: rr, t, ttl: T.holeTtl } : { c, r: rr, t }); }, () => { cells.pop(); });
  }
  for (const [kind, n] of [['rock', T.rocks || 0], ['bell', T.bells || 0]] as [PropKind, number][]) for (let i = 0; i < n; i++) {
    tryPlace((c, rr) => { props.push({ kind, c, r: rr }); }, () => { props.pop(); });
  }
  // 初始妖：前 70% 行，每格至多一只，避开地形
  const initial: FileSpawn[] = [], used = new Set(taken), lastRow = Math.max(2, Math.floor(rows * 0.7));
  for (let i = 0; i < (p.initial ?? 6); i++) {
    for (let k = 0; k < 40; k++) {
      const c = Math.floor(r() * cols), rr = 1 + Math.floor(r() * lastRow), key = rr * cols + c;
      if (used.has(key)) continue;
      used.add(key); initial.push({ kind: pickKind(p.mix, r), c, r: rr }); break;
    }
  }
  const Wv = p.waves ?? { turns: (p.turnLimit ?? 12) - 2, base: 2, growEvery: 5, maxRow: 4 };
  const table: { turn: number; mons: FileSpawn[] }[] = [];
  for (let t = 1; t <= Wv.turns; t++) {
    const n = Math.min(Wv.maxRow, Math.max(0, Wv.base + Math.floor(t / Wv.growEvery) + (r() < 0.5 ? 0 : 1) - (r() < 0.25 ? 1 : 0)));
    if (!n) continue;
    const colsLeft = Array.from({ length: cols }, (_, i) => i);
    const mons: FileSpawn[] = [];
    for (let i = 0; i < n && colsLeft.length; i++) { const c = colsLeft.splice(Math.floor(r() * colsLeft.length), 1)[0]; mons.push({ kind: pickKind(p.mix, r), c }); }
    table.push({ turn: t, mons });
  }
  const terrain = { cols, rows, walls, ...(cells.length ? { cells } : {}), ...(props.length ? { props } : {}) };
  return {
    id: p.id ?? `gen-${p.seed}`, chapter: p.chapter ?? 0, index: p.index ?? 0, name: p.name ?? `随机关 ${p.seed}`,
    seed: p.seed, objective, gate: p.gate ?? 10, turnLimit: p.turnLimit ?? 12,
    initial, ...(p.prefill ? { prefill: p.prefill } : {}), spawn: { table }, items: (p.items ?? ['sword', 'gourd']).slice(), terrain,
  };
}

/** 章末试炼的五档参数（档 1 最易）。外层组从这里取种子生成试炼关。 */
export const TRIAL_TIERS: Omit<GenParams, 'seed'>[] = [
  { turnLimit: 10, gate: 8, prefill: 1, walls: { perSide: 2, openness: 0.55 }, mix: MIX_PRESETS.swarm, initial: 7, waves: { turns: 9, base: 2, growEvery: 6, maxRow: 3 }, terrain: { hole: 1 } },
  { turnLimit: 11, gate: 6, prefill: 2, walls: { perSide: 2, openness: 0.5 }, mix: MIX_PRESETS.swarm, initial: 9, waves: { turns: 10, base: 3, growEvery: 5, maxRow: 4 }, terrain: { hole: 1, fire: 1 } },
  { turnLimit: 12, gate: 7, prefill: 2, walls: { perSide: 2, openness: 0.45 }, mix: MIX_PRESETS.mixed, initial: 9, waves: { turns: 11, base: 3, growEvery: 5, maxRow: 4 }, terrain: { hole: 2, thorn: 2, rocks: 1 } },
  { turnLimit: 12, gate: 7, prefill: 2, walls: { perSide: 2, openness: 0.4 }, mix: { crow: 4, fox: 1, golem: 1.2 }, initial: 9, waves: { turns: 11, base: 3, growEvery: 4, maxRow: 4 }, terrain: { hole: 2, fire: 1, rocks: 2 } },
  { turnLimit: 13, gate: 7, prefill: 3, walls: { perSide: 2, openness: 0.35 }, mix: MIX_PRESETS.mixed, initial: 10, waves: { turns: 12, base: 3, growEvery: 4, maxRow: 5 }, terrain: { hole: 2, fire: 1, thorn: 2, bells: 1 } },
];
export function trialLevel(seed: number, tier: number, items?: string[]): LevelFile {
  const t = TRIAL_TIERS[Math.max(0, Math.min(TRIAL_TIERS.length - 1, tier - 1))];
  return generateLevel({ ...t, seed, items, id: `trial-t${tier}-${seed}`, name: `试炼·${'一二三四五'[tier - 1] ?? tier}重 ${seed}` });
}
