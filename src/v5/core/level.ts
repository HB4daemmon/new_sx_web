// 关卡数据格式（纯 JSON 可表达）：同一份格式既可做闯关的固定关，也可做肉鸽的随机关（rails.gen + spawn.gen）。
import { ITEM_IDS, MON, type ItemId, type MonKind } from './defs.js';

export type Gap = [number, number];
export interface SpawnEntry { kind: MonKind; x?: number; y?: number }
export interface SpawnWeight { kind: MonKind; w: number; from?: number; grow?: number; max?: number }
export type Objective =
  | { type: 'fall'; n: number }      // 坠崖 N 只
  | { type: 'protect' }              // 保香炉：撑过 turnLimit 回合且山门/香炉未破
  | { type: 'boss' };                // 击杀首领（石傀王须推下崖）

export interface LevelDef {
  id: string;
  name: string;
  /** 桥面：左右栏杆 x，桥头 y0，山门线 y1。缺省为 52/341/80/520。 */
  bridge?: { x0: number; x1: number; y0: number; y1: number };
  /** 缺口：显式列出 [y0,y1]，或给生成参数（肉鸽用，按种子生成）。 */
  rails: { L: Gap[]; R: Gap[] } | { gen: { openness: number; perSide: number } };
  /** 崖边失足距离（px），缺省用 tune.slip。 */
  slip?: number;
  gate: number;
  turnLimit: number;
  objective: Objective;
  /** 初始妖布局（必须给 x,y）。 */
  initial?: SpawnEntry[];
  /** 开局前「推进 + 生成」几次，铺出初始阵。 */
  prefill?: number;
  spawn: {
    /** 补怪表：第 turn 回合结束时补这些（x 缺省随机）。 */
    table?: { turn: number; mons: SpawnEntry[] }[];
    /** 随机补怪：每行数量 = min(maxRow, round((base + floor(t/growEvery) + 硬币) × rate))。 */
    gen?: { rate: number; base: number; growEvery: number; maxRow: number; weights: SpawnWeight[]; until?: number };
  };
  /** 推荐随身法宝与首颗（关卡脚本用；肉鸽外层可忽略）。 */
  items?: ItemId[];
  firstItem?: ItemId;
  /** 首领召唤：每 every 回合在首领身旁补 n 只 kind。 */
  summon?: { every: number; kind: MonKind; n: number };
}

export const DEFAULT_BRIDGE = { x0: 52, x1: 341, y0: 80, y1: 520 };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isGap = (g: unknown) => Array.isArray(g) && g.length === 2 && isNum(g[0]) && isNum(g[1]) && g[0] < g[1];

/** 校验并返回关卡（JSON.parse 后的对象）；不合法时抛出说明哪一项错的 Error。 */
export function parseLevel(raw: unknown): LevelDef {
  const L = raw as LevelDef; const bad = (msg: string) => { throw new Error('关卡 ' + (L && L.id) + ': ' + msg); };
  if (!L || typeof L !== 'object') throw new Error('关卡不是对象');
  if (typeof L.id !== 'string' || !L.id) bad('缺 id');
  if (typeof L.name !== 'string') bad('缺 name');
  if (!isNum(L.gate) || L.gate <= 0) bad('gate 须为正数');
  if (!isNum(L.turnLimit) || L.turnLimit <= 0) bad('turnLimit 须为正数');
  if (!L.objective || !['fall', 'protect', 'boss'].includes(L.objective.type)) bad('objective.type 未知');
  if (L.objective.type === 'fall' && !(isNum(L.objective.n) && L.objective.n > 0)) bad('objective.n 须为正数');
  if (L.bridge && !(['x0', 'x1', 'y0', 'y1'] as const).every(k => isNum(L.bridge![k]))) bad('bridge 字段不全');
  if (!L.rails) bad('缺 rails');
  if ('gen' in L.rails) { if (!isNum(L.rails.gen.openness) || !isNum(L.rails.gen.perSide)) bad('rails.gen 不全'); }
  else if (!Array.isArray(L.rails.L) || !Array.isArray(L.rails.R) || ![...L.rails.L, ...L.rails.R].every(isGap)) bad('rails.L/R 须为 [y0,y1] 列表');
  const kindOk = (e: SpawnEntry) => typeof e.kind === 'string' && e.kind in MON;
  for (const e of L.initial || []) { if (!kindOk(e)) bad('initial 含未知妖 ' + e.kind); if (!isNum(e.x) || !isNum(e.y)) bad('initial 须给 x,y'); }
  if (!L.spawn || typeof L.spawn !== 'object') bad('缺 spawn');
  for (const row of L.spawn.table || []) { if (!isNum(row.turn) || !Array.isArray(row.mons) || !row.mons.every(kindOk)) bad('spawn.table 格式错'); }
  if (L.spawn.gen) { const g = L.spawn.gen; if (![g.rate, g.base, g.growEvery, g.maxRow].every(isNum) || !Array.isArray(g.weights) || !g.weights.every(w => w.kind in MON && isNum(w.w))) bad('spawn.gen 格式错'); }
  for (const it of [...(L.items || []), ...(L.firstItem ? [L.firstItem] : [])]) if (!ITEM_IDS.includes(it)) bad('未知法宝 ' + it);
  return L;
}

const STD_WEIGHTS: SpawnWeight[] = [
  { kind: 'crow', w: 4 }, { kind: 'bat', w: 2 }, { kind: 'fox', w: 2, from: 3 },
  { kind: 'golem', w: 0.6, from: 4, grow: 1 / 12, max: 2.5 }, { kind: 'banner', w: 0.5, from: 6 },
];

/** 内置关卡。全部可被 JSON.stringify → parseLevel 往返。 */
export const LEVELS: Record<string, LevelDef> = {
  first: {
    id: 'first', name: '首关·山门初掷',
    rails: { L: [[205, 345]], R: [[205, 345]] }, slip: 16,
    gate: 10, turnLimit: 6, objective: { type: 'protect' },
    initial: [
      { kind: 'crow', x: 82, y: 262 }, { kind: 'crow', x: 120, y: 280 }, { kind: 'crow', x: 158, y: 298 },
      { kind: 'crow', x: 235, y: 298 }, { kind: 'crow', x: 273, y: 280 }, { kind: 'crow', x: 311, y: 262 },
      { kind: 'fox', x: 196, y: 190 },
    ],
    spawn: { table: [{ turn: 1, mons: [{ kind: 'crow' }, { kind: 'crow' }] }, { turn: 2, mons: [{ kind: 'crow' }, { kind: 'fox' }] }, { turn: 3, mons: [{ kind: 'crow' }, { kind: 'crow' }, { kind: 'bat' }] }, { turn: 4, mons: [{ kind: 'crow' }, { kind: 'fox' }] }] },
    items: ['gourd', 'stone'], firstItem: 'gourd',
  },
  std: {
    id: 'std', name: '常规石桥（随机缺口）',
    rails: { gen: { openness: 0.5, perSide: 2 } }, gate: 10, turnLimit: 20, objective: { type: 'protect' }, prefill: 4,
    spawn: { gen: { rate: 0.7, base: 2, growEvery: 6, maxRow: 4, weights: STD_WEIGHTS } },
    items: ['stone', 'gourd', 'sword'],
  },
  pressure: {
    id: 'pressure', name: '常规石桥·压力档（补怪×1.2）',
    rails: { gen: { openness: 0.5, perSide: 2 } }, gate: 10, turnLimit: 20, objective: { type: 'protect' }, prefill: 4,
    spawn: { gen: { rate: 1.2, base: 2, growEvery: 6, maxRow: 4, weights: STD_WEIGHTS } },
    items: ['stone', 'gourd', 'sword'],
  },
  preset: {
    id: 'preset', name: '常规石桥（预摆缺口小妖）',
    rails: { L: [[150, 250], [330, 430]], R: [[180, 280], [350, 440]] }, gate: 10, turnLimit: 20, objective: { type: 'protect' },
    initial: [
      { kind: 'crow', x: 84, y: 200 }, { kind: 'crow', x: 122, y: 214 }, { kind: 'crow', x: 309, y: 230 }, { kind: 'crow', x: 271, y: 244 },
      { kind: 'fox', x: 196, y: 160 }, { kind: 'bat', x: 150, y: 120 }, { kind: 'crow', x: 86, y: 372 }, { kind: 'crow', x: 307, y: 392 },
      { kind: 'crow', x: 240, y: 118 }, { kind: 'fox', x: 120, y: 110 },
    ],
    spawn: { gen: { rate: 0.7, base: 2, growEvery: 6, maxRow: 4, weights: STD_WEIGHTS } },
    items: ['stone', 'gourd', 'sword'],
  },
  mixed: {
    id: 'mixed', name: '杂群关（轻妖与蝠）',
    rails: { gen: { openness: 0.45, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 3,
    spawn: { gen: { rate: 0.95, base: 2, growEvery: 6, maxRow: 5, weights: [{ kind: 'crow', w: 4 }, { kind: 'bat', w: 4 }, { kind: 'fox', w: 2 }] } },
    items: ['gourd', 'sword'],
  },
  golems: {
    id: 'golems', name: '重傀关（石傀成排）',
    rails: { gen: { openness: 0.45, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 3,
    spawn: { gen: { rate: 0.75, base: 2, growEvery: 6, maxRow: 4, weights: [{ kind: 'golem', w: 3 }, { kind: 'crow', w: 2 }] } },
    items: ['gourd', 'sword'],
  },
  banner: {
    id: 'banner', name: '幡阵关',
    rails: { gen: { openness: 0.5, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 3,
    spawn: { gen: { rate: 0.8, base: 2, growEvery: 6, maxRow: 4, weights: [{ kind: 'banner', w: 1.2, from: 0 }, { kind: 'crow', w: 4 }, { kind: 'fox', w: 2 }] } },
    items: ['stone', 'sword', 'gourd'],
  },
  trial: {
    id: 'trial', name: '混战试炼（配合实验用）',
    rails: { gen: { openness: 0.45, perSide: 2 } }, gate: 10, turnLimit: 18, objective: { type: 'protect' }, prefill: 4,
    spawn: { gen: { rate: 0.9, base: 2, growEvery: 6, maxRow: 5, weights: [
      { kind: 'crow', w: 4 }, { kind: 'bat', w: 2 }, { kind: 'fox', w: 2 }, { kind: 'golem', w: 1.2, from: 2 }, { kind: 'banner', w: 0.8, from: 3 }] } },
    items: ['lei', 'split'],
  },
  cliff: {
    id: 'cliff', name: '崖风道（坠崖 12 只）',
    rails: { gen: { openness: 0.6, perSide: 2 } }, slip: 18, gate: 8, turnLimit: 14, objective: { type: 'fall', n: 12 }, prefill: 4,
    spawn: { gen: { rate: 0.9, base: 2, growEvery: 6, maxRow: 4, weights: [{ kind: 'crow', w: 4 }, { kind: 'fox', w: 3 }, { kind: 'golem', w: 0.5, from: 4 }] } },
    items: ['stone', 'rope', 'gourd'],
  },
  boss: {
    id: 'boss', name: '首领·石傀王',
    rails: { L: [[170, 300], [380, 470]], R: [[200, 330], [380, 470]] }, gate: 10, turnLimit: 18, objective: { type: 'boss' },
    initial: [{ kind: 'boss', x: 196, y: 130 }, { kind: 'crow', x: 120, y: 200 }, { kind: 'crow', x: 270, y: 200 }, { kind: 'golem', x: 100, y: 240 }],
    spawn: { gen: { rate: 0.6, base: 2, growEvery: 8, maxRow: 3, weights: [{ kind: 'crow', w: 4 }, { kind: 'fox', w: 1 }] } },
    summon: { every: 2, kind: 'crow', n: 2 },
    items: ['seal', 'stone', 'gourd'],
  },
};
