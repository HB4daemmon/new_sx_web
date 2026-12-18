// 关卡数据格式（纯 JSON 可表达）：同一份格式既可做闯关的固定关，也可做肉鸽的随机关（rails.gen + spawn.gen）。
// 第二阶段 A：桥面是格子底图（grid），岩壁按行分段；初始缺口仍可用 y 区间写，也可按种子生成。
import { ITEM_IDS, MON, type ItemId, type MonKind } from './defs.js';

export type Gap = [number, number];
/** 初始妖：给 c,r（格）或 x,y（像素）。 */
export interface SpawnEntry { kind: MonKind; x?: number; y?: number; c?: number; r?: number }
export interface SpawnWeight { kind: MonKind; w: number; from?: number; grow?: number; max?: number }
export type Objective =
  | { type: 'fall'; n: number }      // 坠落 N 只（坠崖或坠洞）
  | { type: 'protect' }              // 撑过 turnLimit 回合且山门未破
  | { type: 'boss' };                // 击杀首领（石傀王须送下崖或推入空洞）

export type Cell = [number, number];
export interface LevelDef {
  id: string;
  name: string;
  /** 桥面：左右岩壁 x，桥头 y0，山门线 y1。缺省为 52/341/80/520。 */
  bridge?: { x0: number; x1: number; y0: number; y1: number };
  /** 格子：缺省 8 列 × 14 行；岩壁每行一段。 */
  grid?: { cols: number; rows: number };
  /** 初始缺口：显式列出 [y0,y1]（覆盖到的岩壁段为缺口），或给生成参数（肉鸽用，按种子生成）。 */
  rails: { L: Gap[]; R: Gap[] } | { gen: { openness: number; perSide: number } };
  /** 预设地形：永久空洞、石块障碍、冰面（[列, 行]）。 */
  terrain?: { holes?: Cell[]; rocks?: Cell[]; ice?: Cell[] };
  /** 崖边失足距离（px），缺省用 tune.slip。 */
  slip?: number;
  gate: number;
  turnLimit: number;
  objective: Objective;
  initial?: SpawnEntry[];
  /** 开局前「推进 + 生成」几次，铺出初始阵。 */
  prefill?: number;
  spawn: {
    /** 补怪表：第 turn 回合结束时在第 0 行补这些（列缺省随机）。 */
    table?: { turn: number; mons: SpawnEntry[] }[];
    /** 随机补怪：每行数量 = min(maxRow, round((base + floor(t/growEvery) + 硬币) × rate))。 */
    gen?: { rate: number; base: number; growEvery: number; maxRow: number; weights: SpawnWeight[]; until?: number };
  };
  /** 推荐随身法宝与首件（关卡脚本用；肉鸽外层可忽略）。 */
  items?: ItemId[];
  firstItem?: ItemId;
  /** 首领召唤：每 every 回合在首领身旁补 n 只 kind。 */
  summon?: { every: number; kind: MonKind; n: number };
}

export const DEFAULT_BRIDGE = { x0: 52, x1: 341, y0: 80, y1: 520 };
export const DEFAULT_GRID = { cols: 8, rows: 14 };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isGap = (g: unknown) => Array.isArray(g) && g.length === 2 && isNum(g[0]) && isNum(g[1]) && g[0] < g[1];
const isCell = (g: unknown) => Array.isArray(g) && g.length === 2 && Number.isInteger(g[0]) && Number.isInteger(g[1]);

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
  if (L.grid && !(Number.isInteger(L.grid.cols) && Number.isInteger(L.grid.rows) && L.grid.cols >= 3 && L.grid.rows >= 4)) bad('grid 须为 cols≥3、rows≥4 的整数');
  if (!L.rails) bad('缺 rails');
  if ('gen' in L.rails) { if (!isNum(L.rails.gen.openness) || !isNum(L.rails.gen.perSide)) bad('rails.gen 不全'); }
  else if (!Array.isArray(L.rails.L) || !Array.isArray(L.rails.R) || ![...L.rails.L, ...L.rails.R].every(isGap)) bad('rails.L/R 须为 [y0,y1] 列表');
  if (L.terrain) for (const k of ['holes', 'rocks', 'ice'] as const) { const v = L.terrain[k]; if (v && !(Array.isArray(v) && v.every(isCell))) bad('terrain.' + k + ' 须为 [列,行] 列表'); }
  const kindOk = (e: SpawnEntry) => typeof e.kind === 'string' && e.kind in MON;
  for (const e of L.initial || []) { if (!kindOk(e)) bad('initial 含未知妖 ' + e.kind); if (!((isNum(e.x) && isNum(e.y)) || (isNum(e.c) && isNum(e.r)))) bad('initial 须给 c,r 或 x,y'); }
  if (!L.spawn || typeof L.spawn !== 'object') bad('缺 spawn');
  for (const row of L.spawn.table || []) { if (!isNum(row.turn) || !Array.isArray(row.mons) || !row.mons.every(kindOk)) bad('spawn.table 格式错'); }
  if (L.spawn.gen) { const g = L.spawn.gen; if (![g.rate, g.base, g.growEvery, g.maxRow].every(isNum) || !Array.isArray(g.weights) || !g.weights.every(w => w.kind in MON && isNum(w.w))) bad('spawn.gen 格式错'); }
  for (const it of [...(L.items || []), ...(L.firstItem ? [L.firstItem] : [])]) if (!ITEM_IDS.includes(it)) bad('未知法宝 ' + it);
  return L;
}

const STD_WEIGHTS: SpawnWeight[] = [
  { kind: 'crow', w: 4 }, { kind: 'bat', w: 1.5 }, { kind: 'fox', w: 2, from: 3 },
  { kind: 'golem', w: 0.6, from: 4, grow: 1 / 12, max: 2 }, { kind: 'mole', w: 0.6, from: 5 }, { kind: 'banner', w: 0.5, from: 6 },
];
const gen = (rate: number, weights: SpawnWeight[], maxRow = 4) => ({ gen: { rate, base: 2, growEvery: 6, maxRow, weights } });

/** 内置关卡。全部可被 JSON.stringify → parseLevel 往返。 */
export const LEVELS: Record<string, LevelDef> = {
  first: {
    id: 'first', name: '首关·山门初掷',
    rails: { L: [[205, 330]], R: [[205, 330]] }, slip: 16,
    gate: 10, turnLimit: 8, objective: { type: 'protect' },
    initial: [
      { kind: 'crow', c: 0, r: 5 }, { kind: 'crow', c: 1, r: 6 }, { kind: 'crow', c: 2, r: 7 },
      { kind: 'crow', c: 5, r: 7 }, { kind: 'crow', c: 6, r: 6 }, { kind: 'crow', c: 7, r: 5 },
      { kind: 'fox', c: 4, r: 2 },
    ],
    spawn: { table: [{ turn: 1, mons: [{ kind: 'crow' }, { kind: 'crow' }] }, { turn: 2, mons: [{ kind: 'crow' }, { kind: 'fox' }] }, { turn: 3, mons: [{ kind: 'crow' }, { kind: 'crow' }, { kind: 'bat' }] }, { turn: 4, mons: [{ kind: 'crow' }, { kind: 'fox' }] }] },
    items: ['gourd', 'axe', 'cone'], firstItem: 'gourd',
  },
  std: {
    id: 'std', name: '常规石桥（随机缺口）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 10, turnLimit: 18, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(1.3, STD_WEIGHTS, 6),
    items: ['axe', 'gourd', 'cone', 'sword'],
  },
  pressure: {
    id: 'pressure', name: '常规石桥·压力档（补怪×2.2，难度实验定档）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 10, turnLimit: 18, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(2.2, STD_WEIGHTS, 6),
    items: ['axe', 'gourd', 'cone', 'sword'],
  },
  mixed: {
    id: 'mixed', name: '杂群关（鸦狐成群）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(1.6, [{ kind: 'crow', w: 4 }, { kind: 'fox', w: 2.5 }, { kind: 'bat', w: 0.8 }, { kind: 'banner', w: 0.5, from: 4 }], 5),
    items: ['gourd', 'sword'],
  },
  golems: {
    id: 'golems', name: '重傀关（石傀成排）',
    rails: { gen: { openness: 0.35, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(1.2, [{ kind: 'golem', w: 3 }, { kind: 'crow', w: 2 }]),
    items: ['axe', 'cone'],
  },
  air: {
    id: 'air', name: '飞行关（蝠群压境）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(1.6, [{ kind: 'bat', w: 4 }, { kind: 'crow', w: 2 }, { kind: 'fox', w: 1 }], 5),
    items: ['gourd', 'flag'],
  },
  melee: {
    id: 'melee', name: '混战关（诸妖齐至）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 10, turnLimit: 16, objective: { type: 'protect' }, prefill: 5,
    spawn: gen(1.5, [{ kind: 'crow', w: 3 }, { kind: 'fox', w: 2 }, { kind: 'bat', w: 1.5 }, { kind: 'golem', w: 1, from: 2 }, { kind: 'mole', w: 1.2, from: 1 }, { kind: 'banner', w: 0.6, from: 3 }], 5),
    items: ['cone', 'gourd', 'axe', 'thorn'],
  },
  trial: {
    id: 'trial', name: '混战试炼（限 10 掷，妖多于能杀，配合实验用）',
    rails: { gen: { openness: 0.4, perSide: 2 } }, gate: 30, turnLimit: 10, objective: { type: 'protect' }, prefill: 6,
    spawn: { gen: { rate: 3, base: 2, growEvery: 6, maxRow: 7, until: 8, weights: [{ kind: 'crow', w: 3 }, { kind: 'fox', w: 2 }, { kind: 'bat', w: 1.5 }, { kind: 'golem', w: 1 }, { kind: 'mole', w: 1.2 }, { kind: 'banner', w: 0.6 }] } },
    items: ['cone', 'gourd', 'thorn', 'flag'],
  },
  cliff: {
    id: 'cliff', name: '崖风道（坠落 12 只）',
    rails: { gen: { openness: 0.55, perSide: 2 } }, slip: 18, gate: 8, turnLimit: 14, objective: { type: 'fall', n: 12 }, prefill: 5,
    spawn: gen(1.0, [{ kind: 'crow', w: 4 }, { kind: 'fox', w: 3 }, { kind: 'golem', w: 0.5, from: 4 }]),
    items: ['axe', 'cone', 'gourd'],
  },
  boss: {
    id: 'boss', name: '首领·石傀王',
    rails: { L: [[300, 380]], R: [[300, 380]] }, gate: 10, turnLimit: 18, objective: { type: 'boss' },
    initial: [{ kind: 'boss', c: 3, r: 1 }, { kind: 'crow', c: 1, r: 3 }, { kind: 'crow', c: 6, r: 3 }, { kind: 'golem', c: 0, r: 4 }],
    spawn: gen(0.6, [{ kind: 'crow', w: 4 }, { kind: 'fox', w: 1 }], 3),
    summon: { every: 2, kind: 'crow', n: 2 },
    items: ['seal', 'axe', 'cone', 'gourd'],
  },
};
