// 关卡文件（content/v5/**）：闯关与试炼共用的作者格式，以及把它适配成内核 LevelDef 的转换。
// 作者格式比内核格式多几样：格子坐标（c,r，可带小数）、地形写成格子/器物列表、星级规则、难度目标。
// toCoreLevel 一一映射到内核真实字段：grid（列行）、terrain（holes/ice/fire/thorn/rocks/bells/flags）、walls（按行的缺口/耐久/裂壁）。
import * as C from '../core/index.js';

export type ObjectiveType = 'fall' | 'kill' | 'clear' | 'protect' | 'boss';
export type Objective = { type: 'fall'; n: number } | { type: 'kill'; n: number } | { type: 'clear' } | { type: 'protect' } | { type: 'boss' };
export type CellType = 'flat' | 'ice' | 'hole' | 'fire' | 'thorn';
export type PropKind = 'rock' | 'bell' | 'flag';
export type Gap = [number, number];

/** 位置：格子坐标 c,r（可带小数，格心为 c+0.5）或像素 x,y；同时给时像素优先。 */
export interface Pos { c?: number; r?: number; x?: number; y?: number }
export interface FileSpawn extends Pos { kind: string }
export interface TerrainCell { c: number; r: number; t: CellType; /** 0 或缺省 = 永久 */ ttl?: number }
export interface PropSpec { kind: PropKind; c: number; r: number; ttl?: number }
export interface Terrain {
  cols?: number; rows?: number;
  cells?: TerrainCell[];
  props?: PropSpec[];
  /** 岩壁：L/R 为缺口行段 [r0,r1]（含两端）；hp 为每段耐久（缺省用内核 tune.wallHp）；weak 为指定行段的耐久（易破的「裂壁」）。 */
  walls?: { L?: Gap[]; R?: Gap[]; hp?: number; weak?: { side: 'L' | 'R'; r0: number; r1: number; hp: number }[] };
}
export type StarBy = 'throwsLeft' | 'gate';
/** 星级：一星 = 过关；二/三星 = 分数 ≥ two/three。throwsLeft = 回合上限 − 已掷数；gate = 剩余山门血。 */
export interface StarRule { by: StarBy; two: number; three: number; basis?: string }
export interface Target { random?: [number, number]; nearest?: [number, number]; line?: [number, number]; oracle?: [number, number] }
export interface SpawnGen { rate: number; base: number; growEvery: number; maxRow: number; weights: { kind: string; w: number; from?: number; grow?: number; max?: number }[]; until?: number }

export interface LevelFile {
  id: string;
  chapter: number;
  index: number;
  name: string;
  /** 本关教什么（关卡选择页、引导文字用）。 */
  teach?: string;
  hint?: string;
  /** 推荐的固定种子（闯关用同一种子，补怪位置每次一致）。 */
  seed?: number;
  objective: Objective;
  gate: number;
  turnLimit: number;
  slip?: number;
  bridge?: { x0: number; x1: number; y0: number; y1: number };
  /** 像素缺口（旧格式）；给了 terrain.walls 时可省略。 */
  rails?: { L: Gap[]; R: Gap[] } | { gen: { openness: number; perSide: number } };
  initial?: FileSpawn[];
  prefill?: number;
  spawn: { table?: { turn: number; mons: FileSpawn[] }[]; gen?: SpawnGen };
  items: string[];
  firstItem?: string;
  /** 关前选带：fixed = 教学关强制带这些（缺省自由选，推荐 items）。外层读，内核不读。 */
  loadout?: { fixed?: string[]; slots?: number };
  summon?: { every: number; kind: string; n: number };
  terrain?: Terrain;
  /** 设计目标：各 bot 过关率区间，v5:levels 超出即报警。 */
  target?: Target;
  stars?: StarRule;
}

/** 内核的法宝与妖怪 id。 */
export const KNOWN_ITEMS: readonly string[] = C.ITEM_IDS;
export const KNOWN_MONS: readonly string[] = Object.keys(C.MON);
const CELL_TYPES: CellType[] = ['flat', 'ice', 'hole', 'fire', 'thorn'];
const PROP_KINDS: PropKind[] = ['rock', 'bell', 'flag'];

export interface GridGeom { x0: number; x1: number; y0: number; y1: number; cols: number; rows: number; cw: number; ch: number }
export function geometry(f: Pick<LevelFile, 'bridge' | 'terrain'>): GridGeom {
  const B = f.bridge || C.DEFAULT_BRIDGE, cols = f.terrain?.cols ?? C.DEFAULT_GRID.cols, rows = f.terrain?.rows ?? C.DEFAULT_GRID.rows;
  return { ...B, cols, rows, cw: (B.x1 - B.x0) / cols, ch: (B.y1 - B.y0) / rows };
}
/** 格子坐标 → 像素（格心）。 */
export const cellX = (g: GridGeom, c: number) => g.x0 + (c + 0.5) * g.cw;
export const cellY = (g: GridGeom, r: number) => g.y0 + (r + 0.5) * g.ch;
/** 岩壁缺口行段 → 像素缺口（只给旧格式/报告用）。 */
export const rowsToGap = (g: GridGeom, [r0, r1]: Gap): Gap => [Math.round(g.y0 + r0 * g.ch), Math.round(g.y0 + (r1 + 1) * g.ch)];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isGap = (v: unknown): v is Gap => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) && v[0] <= v[1];

/** 作者层校验：返回错误列表（空 = 通过）。 */
export function validateLevelFile(raw: unknown): string[] {
  const errs: string[] = [], f = raw as LevelFile, e = (m: string) => errs.push(m);
  if (!f || typeof f !== 'object') return ['不是对象'];
  if (typeof f.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(f.id)) e('id 须为小写字母数字与连字符');
  if (!isNum(f.chapter) || !isNum(f.index)) e('chapter/index 须为数字');
  if (typeof f.name !== 'string' || !f.name) e('缺 name');
  if (!f.objective || !(C.OBJECTIVE_TYPES as readonly string[]).includes(f.objective.type)) e('objective.type 未知');
  else if ((f.objective.type === 'fall' || f.objective.type === 'kill') && !(isNum(f.objective.n) && f.objective.n > 0)) e('objective.n 须为正数');
  if (f.objective?.type === 'clear' && f.spawn?.gen && f.spawn.gen.until == null) e('清场关的随机补怪须给 until');
  if (!isNum(f.gate) || f.gate <= 0) e('gate 须为正数');
  if (!isNum(f.turnLimit) || f.turnLimit <= 0) e('turnLimit 须为正数');
  if (!Array.isArray(f.items) || !f.items.length) e('items 须为非空列表');
  for (const it of [...(f.items || []), ...(f.firstItem ? [f.firstItem] : []), ...(f.loadout?.fixed || [])]) if (!KNOWN_ITEMS.includes(it)) e('未知法宝 ' + it);
  if (f.firstItem && f.items && !f.items.includes(f.firstItem)) e('firstItem 不在 items 中');
  const g = geometry(f);
  const posOk = (p: Pos, needY: boolean) => {
    const x = isNum(p.x) ? p.x : isNum(p.c) ? cellX(g, p.c) : undefined;
    const y = isNum(p.y) ? p.y : isNum(p.r) ? cellY(g, p.r) : undefined;
    if (x != null && (x < g.x0 || x > g.x1)) return false;
    if (needY && (x == null || y == null)) return false;
    if (y != null && (y < g.y0 - 1 || y > g.y1)) return false;
    return true;
  };
  for (const m of f.initial || []) {
    if (!KNOWN_MONS.includes(m.kind)) e('initial 含未知妖 ' + m.kind);
    if (!posOk(m, true)) e(`initial ${m.kind} 位置缺失或出桥 ${JSON.stringify(m)}`);
  }
  if (!f.spawn || typeof f.spawn !== 'object') e('缺 spawn');
  for (const row of f.spawn?.table || []) {
    if (!isNum(row.turn) || !Array.isArray(row.mons)) { e('spawn.table 行格式错'); continue; }
    for (const m of row.mons) { if (!KNOWN_MONS.includes(m.kind)) e('spawn.table 含未知妖 ' + m.kind); if (!posOk(m, false)) e('spawn.table 位置出桥'); }
  }
  if (f.spawn?.gen && !f.spawn.gen.weights.every(w => KNOWN_MONS.includes(w.kind))) e('spawn.gen 含未知妖');
  if (f.summon && !KNOWN_MONS.includes(f.summon.kind)) e('summon 含未知妖');
  if (f.objective?.type === 'boss' && !(f.initial || []).some(m => m.kind === 'boss')) e('首领关须在 initial 放 boss');
  const t = f.terrain;
  if (t) {
    for (const c of t.cells || []) {
      if (!CELL_TYPES.includes(c.t)) e('未知格子类型 ' + c.t);
      if (!(Number.isInteger(c.c) && Number.isInteger(c.r) && c.c >= 0 && c.c < g.cols && c.r >= 0 && c.r < g.rows)) e(`格子出界 ${c.c},${c.r}`);
      if (c.t === 'hole' && c.r === 0) e('桥头第 0 行不能放空洞（补怪行）');
    }
    for (const p of t.props || []) {
      if (!PROP_KINDS.includes(p.kind)) e('未知障碍 ' + p.kind);
      if (!(Number.isInteger(p.c) && Number.isInteger(p.r) && p.c >= 0 && p.c < g.cols && p.r >= 0 && p.r < g.rows)) e(`障碍出界 ${p.c},${p.r}`);
    }
    for (const side of ['L', 'R'] as const) for (const gp of t.walls?.[side] || []) if (!isGap(gp) || gp[0] < 0 || gp[1] >= g.rows) e(`岩壁缺口 ${side} 行段非法 ${JSON.stringify(gp)}`);
    for (const k of t.walls?.weak || []) if (!(k && (k.side === 'L' || k.side === 'R') && isGap([k.r0, k.r1]) && k.r0 >= 0 && k.r1 < g.rows && isNum(k.hp) && k.hp > 0)) e('裂壁 weak 格式错 ' + JSON.stringify(k));
    if (!walkable(f)) e('地形把桥面完全堵死（空洞/障碍连成一排）');
  }
  if (!f.rails && !t?.walls) e('须给 rails 或 terrain.walls');
  if (f.rails && 'L' in f.rails && ![...f.rails.L, ...f.rails.R].every(isGap)) e('rails 须为 [y0,y1] 列表');
  if (f.stars) {
    const s = f.stars;
    if (!['throwsLeft', 'gate'].includes(s.by)) e('stars.by 未知');
    if (!isNum(s.two) || !isNum(s.three) || s.two > s.three) e('stars 须满足 two ≤ three');
    if (s.by === 'gate' && s.three > f.gate) e('stars.three 超过山门血');
    if (s.by === 'throwsLeft' && s.three >= f.turnLimit) e('stars.three 须小于回合上限');
    if (s.by === 'throwsLeft' && f.objective?.type === 'protect') e('守关（protect）只能按剩余山门血评星');
  }
  for (const [k, v] of Object.entries(f.target || {})) if (!isGap(v) || v[0] < 0 || v[1] > 1) e(`target.${k} 须为 [下限,上限]（0–1）`);
  return errs;
}

/** 桥面从第 0 行到最后一行是否存在一条地面通路（空洞与障碍阻挡，危险区不挡）。 */
export function walkable(f: Pick<LevelFile, 'bridge' | 'terrain'>): boolean {
  const g = geometry(f), block = new Set<number>();
  for (const c of f.terrain?.cells || []) if (c.t === 'hole') block.add(c.r * g.cols + c.c);
  for (const p of f.terrain?.props || []) if (p.kind !== 'flag') block.add(p.r * g.cols + p.c);
  const seen = new Set<number>(), q: number[] = [];
  for (let c = 0; c < g.cols; c++) if (!block.has(c)) { q.push(c); seen.add(c); }
  while (q.length) {
    const k = q.shift()!, r = Math.floor(k / g.cols), c = k % g.cols;
    if (r === g.rows - 1) return true;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc, nr = r + dr, nk = nr * g.cols + nc;
      if (nc < 0 || nc >= g.cols || nr < 0 || nr >= g.rows || block.has(nk) || seen.has(nk)) continue;
      seen.add(nk); q.push(nk);
    }
  }
  return false;
}

const CELL_KEY: Record<Exclude<CellType, 'flat'>, 'holes' | 'ice' | 'fire' | 'thorn'> = { hole: 'holes', ice: 'ice', fire: 'fire', thorn: 'thorn' };
const PROP_KEY: Record<PropKind, 'rocks' | 'bells' | 'flags'> = { rock: 'rocks', bell: 'bells', flag: 'flags' };

/**
 * 把作者格式转成内核 LevelDef（可直接交给 C.parseLevel / C.createGame）：
 *  妖的格子坐标折成像素；terrain.cols/rows → grid；cells/props → terrain 各列表（带回合的写成 [c,r,ttl]）；
 *  terrain.walls → walls（按行）；作者层的 teach/hint/seed/stars/loadout 等透传给外层。
 */
export function toCoreLevel(f: LevelFile): C.LevelDef {
  const g = geometry(f);
  const px = (p: FileSpawn, needY: boolean) => {
    const o: { kind: C.MonKind; x?: number; y?: number } = { kind: p.kind as C.MonKind };
    const x = isNum(p.x) ? p.x : isNum(p.c) ? cellX(g, p.c) : undefined;
    const y = isNum(p.y) ? p.y : isNum(p.r) ? cellY(g, p.r) : undefined;
    if (x != null) o.x = Math.round(x * 10) / 10;
    if (y != null) o.y = Math.round(y * 10) / 10; else if (needY) o.y = g.y0 + g.ch / 2;
    return o;
  };
  const L: C.LevelDef = {
    id: f.id, name: f.name, gate: f.gate, turnLimit: f.turnLimit, objective: f.objective as C.Objective,
    spawn: {
      ...(f.spawn.table ? { table: f.spawn.table.map(row => ({ turn: row.turn, mons: row.mons.map(m => px(m, false)) })) } : {}),
      ...(f.spawn.gen ? { gen: { ...f.spawn.gen, weights: f.spawn.gen.weights.map(w => ({ ...w, kind: w.kind as C.MonKind })) } } : {}),
    },
    items: f.items as C.ItemId[],
  };
  if (f.rails) L.rails = f.rails;
  const t = f.terrain;
  if (t) {
    if (t.cols != null || t.rows != null) L.grid = { cols: g.cols, rows: g.rows };
    if (t.walls) {
      const w = t.walls; L.walls = { L: (w.L || []).map(x => [x[0], x[1]]), R: (w.R || []).map(x => [x[0], x[1]]) };
      if (w.hp != null) L.walls.hp = w.hp;
      if (w.weak?.length) L.walls.weak = w.weak.map(k => ({ ...k }));
    }
    const terr: NonNullable<C.LevelDef['terrain']> = {};
    const cellOf = (c: number, r: number, ttl?: number): C.Cell => ttl ? [c, r, ttl] : [c, r];
    for (const c of t.cells || []) if (c.t !== 'flat') (terr[CELL_KEY[c.t]] ||= []).push(cellOf(c.c, c.r, c.ttl));
    for (const p of t.props || []) (terr[PROP_KEY[p.kind]] ||= []).push(cellOf(p.c, p.r, p.ttl));
    if (Object.keys(terr).length) L.terrain = terr;
  }
  if (f.initial) L.initial = f.initial.map(m => px(m, true));
  if (f.bridge) L.bridge = f.bridge;
  if (f.slip != null) L.slip = f.slip;
  if (f.prefill) L.prefill = f.prefill;
  if (f.firstItem && f.items.includes(f.firstItem)) L.firstItem = f.firstItem as C.ItemId;
  if (f.summon) L.summon = { ...f.summon, kind: f.summon.kind as C.MonKind };
  if (f.stars) L.stars = { by: f.stars.by, two: f.stars.two, three: f.stars.three };
  if (f.loadout) L.loadout = { ...f.loadout, ...(f.loadout.fixed ? { fixed: f.loadout.fixed.slice() } : {}) };
  for (const k of ['teach', 'hint', 'seed', 'chapter', 'index'] as const) if (f[k] != null) (L as unknown as Record<string, unknown>)[k] = f[k];
  return L;
}

// —— 星级 ——
export interface Outcome { win: boolean; throws: number; gate: number }
export const defaultStarBy = (o: Objective): StarBy => o.type === 'protect' ? 'gate' : 'throwsLeft';
/** 分数（输了为 null）。 */
export function scoreOf(by: StarBy, turnLimit: number, o: Outcome): number | null {
  if (!o.win) return null;
  return by === 'gate' ? Math.max(0, o.gate) : turnLimit - o.throws;
}
/** 一局的星数 0–3（外层组按此结算；阈值从关卡文件 stars 读）。 */
export function starsOf(f: Pick<LevelFile, 'stars' | 'objective' | 'turnLimit'>, o: Outcome): 0 | 1 | 2 | 3 {
  const by = f.stars?.by ?? defaultStarBy(f.objective), sc = scoreOf(by, f.turnLimit, o);
  if (sc == null) return 0;
  if (!f.stars) return 1;
  return sc >= f.stars.three ? 3 : sc >= f.stars.two ? 2 : 1;
}

/** 「至少 p 比例的局达到」的分数（输局算 −∞）；达不到返回 null。 */
export function achievedBy(scores: (number | null)[], p: number): number | null {
  if (!scores.length) return null;
  const s = scores.map(x => x == null ? -Infinity : x).sort((a, b) => b - a);
  const v = s[Math.max(0, Math.ceil(p * s.length) - 1)];
  return Number.isFinite(v) ? v : null;
}

/**
 * 由 bot 成绩给出二/三星阈值：
 *  三星 = 看线 bot（熟练玩家代理）一半局能达到的分数（看线过关不足一半时退到全知 bot）；
 *  二星 = 瞄最近 bot（新手代理）一半局能达到的分数，且严格低于三星（若可能）。
 */
export function suggestStars(by: StarBy, turnLimit: number, runs: Partial<Record<'random' | 'nearest' | 'line' | 'oracle', Outcome[]>>): StarRule | null {
  const sc = (b: keyof typeof runs) => (runs[b] || []).map(o => scoreOf(by, turnLimit, o));
  // 过关最低分：剩血至少 1、余掷至少 0；二星须高于它，一星才有意义
  const lo = by === 'gate' ? 2 : 1;
  let three = achievedBy(sc('line'), 0.5), basis = '三星=看线中位';
  if (three == null) { three = achievedBy(sc('oracle'), 0.5); basis = '三星=全知中位'; }
  if (three == null) return null;
  if (three < lo + 1) { three = lo + 1; basis += '（抬到下限）'; }
  let two = achievedBy(sc('nearest'), 0.5);
  basis += two == null ? '，二星=下限' : '，二星=瞄最近中位';
  two = Math.max(lo, Math.min(two ?? lo, three - 1));
  return { by, two, three, basis };
}

/** 难度标签：按瞄最近 bot（新手代理）的过关率。 */
export function difficultyLabel(nearestWin: number): string {
  return nearestWin >= 0.95 ? '入门' : nearestWin >= 0.85 ? '易' : nearestWin >= 0.65 ? '中' : nearestWin >= 0.4 ? '难' : '极难';
}
/** 可解性：按全知 bot 过关率。 */
export function solvability(oracleWin: number): string {
  return oracleWin >= 0.9 ? '可解' : oracleWin > 0 ? '勉强可解' : '未解出';
}

// —— 规范格式：短对象/数组单行，长的分行（content 文件统一用它写回，便于 diff） ——
function inline(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(inline).join(', ') + ']';
  if (v !== null && typeof v === 'object') return '{' + Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).map(([k, x]) => JSON.stringify(k) + ': ' + inline(x)).join(', ') + '}';
  return JSON.stringify(v) ?? 'null';
}
export function formatJson(v: unknown, indent = ''): string {
  const one = inline(v);
  if (v === null || typeof v !== 'object' || one.length + indent.length <= 100) return one;
  const ni = indent + '  ';
  if (Array.isArray(v)) return '[\n' + v.map(x => ni + formatJson(x, ni)).join(',\n') + '\n' + indent + ']';
  const ent = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  return '{\n' + ent.map(([k, x]) => ni + JSON.stringify(k) + ': ' + formatJson(x, ni)).join(',\n') + '\n' + indent + '}';
}
