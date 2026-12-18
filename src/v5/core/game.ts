// 回合流程：开局布阵 → [换/掷 → 物理结算 → 回合末（行走、火海/荆棘、落雷、山门、计时）→ 补怪 → 判定] 循环。
// 状态为纯 JSON，可快照与回放。
import { BASE_TUNE, GONGFA, MON, type ItemId, type MonKind } from './defs.js';
import { DEFAULT_BRIDGE, DEFAULT_GRID, type Gap, type LevelDef, type SpawnEntry } from './level.js';
import { createStreams, random, stateHash } from './rng.js';
import { beginShot, endShot, runShot, stepShot } from './shot.js';
import { T_HOLE, T_ICE, addProp, endOfTurn as advanceTurn, colOf, cx, cy, makeGrid, newCtx, rowOf, setCell } from './terrain.js';
import type { Command, GameConfig, GameState, Mon, Shot, ShotEvents } from './types.js';

/** 按种子生成缺口：每侧 perSide 段，总长约 openness×桥长；只在 y 方向。 */
function genRails(s: GameState, openness: number, perSide: number) {
  const B = s.bridge, len = B.y1 - B.y0;
  const side = () => {
    const gaps: Gap[] = []; const total = len * openness;
    for (let i = 0; i < perSide; i++) {
      const gl = total / perSide * (0.75 + random(s.rng, 'rails') * 0.5);
      const z0 = B.y0 + (len / perSide) * i, z1 = z0 + len / perSide - gl;
      const ya = z0 + random(s.rng, 'rails') * Math.max(1, z1 - z0);
      gaps.push([Math.round(ya), Math.round(ya + gl)]);
    }
    return gaps;
  };
  return { L: side(), R: side() };
}
/** y 区间缺口 → 分段耐久（段中心落在缺口内即为缺口）。 */
function wallsFrom(s: GameState, gaps: { L: Gap[]; R: Gap[] }) {
  const n = s.grid.rows, hp = s.tune.wallHp;
  const one = (gs: Gap[]) => Array.from({ length: n }, (_, r) => { const y = cy(s, r); return gs.some(g => y >= g[0] && y <= g[1]) ? 0 : hp; });
  return { L: one(gaps.L), R: one(gaps.R) };
}

export function makeMon(s: GameState, kind: MonKind, x: number, y: number): Mon {
  const d = MON[kind];
  return { id: s.nextId++, kind, x, y, vx: 0, vy: 0, r: d.r, m: d.m, hp: d.hp, maxHp: d.hp, armor: d.armor || 0, phase: 0,
    under: !!d.burrow, last: 0, cd: 0, zap: false, dead: false };
}

/** 在第 0 行找空列放妖。 */
function place(s: GameState, kind: MonKind, col: number | undefined, taken: Set<number>) {
  const n = s.grid.cols;
  let c = col ?? -1;
  if (c < 0) {
    const freeCols: number[] = []; for (let i = 0; i < n; i++) if (!taken.has(i) && s.grid.t[i] !== T_HOLE) freeCols.push(i);
    if (!freeCols.length) return null;
    c = freeCols[Math.floor(random(s.rng, 'spawn') * freeCols.length)];
  }
  taken.add(c);
  const m = makeMon(s, kind, cx(s, c), cy(s, 0)); s.mons.push(m); return m;
}

function spawnRow(s: GameState) {
  const L = s.level, t = s.turn, taken = new Set<number>();
  for (const m of s.mons) if (!MON[m.kind].air && !m.under && rowOf(s, m.y) <= 0) taken.add(colOf(s, m.x));
  for (const row of L.spawn.table || []) if (row.turn === t) for (const e of row.mons) place(s, e.kind, e.c, taken);
  const g = L.spawn.gen;
  if (g && (g.until == null || t < g.until)) {
    const n = Math.min(g.maxRow, Math.round((g.base + Math.floor(t / g.growEvery) + (random(s.rng, 'spawn') < 0.5 ? 1 : 0)) * s.rate));
    const ws = g.weights.filter(w => t >= (w.from || 0)).map(w => ({ kind: w.kind, w: Math.min(w.max ?? 99, w.w + (w.grow || 0) * t) }));
    const tot = ws.reduce((a, w) => a + w.w, 0);
    for (let i = 0; i < n && tot > 0; i++) {
      let p = random(s.rng, 'spawn') * tot, kind = ws[0].kind;
      for (const w of ws) { p -= w.w; if (p <= 0) { kind = w.kind; break; } }
      place(s, kind, undefined, taken);
    }
  }
  const sm = L.summon, boss = s.mons.find(m => m.kind === 'boss');
  if (sm && boss && t > 0 && t % sm.every === 0) {
    const bc = colOf(s, boss.x), br = Math.max(0, rowOf(s, boss.y));
    for (let i = 0; i < sm.n; i++) {
      const c = Math.max(0, Math.min(s.grid.cols - 1, bc + (i % 2 ? 2 : -2)));
      s.mons.push(makeMon(s, sm.kind, cx(s, c), cy(s, br)));
    }
  }
}

/** 回合末推进（行走、危险区、落雷、山门、计时）。保留旧名供 bot/测试使用。 */
export function advance(s: GameState) { const sh = advanceTurn(s); s.turnFx = sh.fx; return sh; }

function refillPouch(s: GameState) {
  const p = s.pouch;
  while (p.queue.length < 2 && p.carried.length) {
    if (p.order === 'cycle') { p.queue.push(p.carried[p.cycleAt % p.carried.length]); p.cycleAt++; continue; }
    const bag = p.carried.slice();
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random(s.rng, 'pouch') * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    p.queue.push(...bag);
  }
}

export function createGame(cfg: GameConfig): GameState {
  const L = cfg.level, tune = { ...BASE_TUNE, ...(cfg.tune || {}) };
  const bridge = { ...(L.bridge || DEFAULT_BRIDGE) }, gd = L.grid || DEFAULT_GRID;
  const s: GameState = {
    level: L, tune, bridge, grid: makeGrid(gd.cols, gd.rows, bridge), walls: { L: [], R: [] }, slip: L.slip ?? tune.slip,
    rng: createStreams(cfg.seed), rate: cfg.rate ?? L.spawn.gen?.rate ?? 1,
    turn: 0, gate: L.gate, gateMax: L.gate, mons: [], props: [], nextId: 1,
    kills: 0, falls: 0, breaches: 0, throws: 0,
    pouch: { carried: (cfg.items || L.items || ['gourd']).slice(), queue: [], order: cfg.pouchOrder || 'shuffle', cycleAt: 0 },
    gongfa: cfg.gongfa || 'stone', ultCd: 0, result: 'play', bossId: -1, turnFx: [],
  };
  s.walls = wallsFrom(s, 'gen' in L.rails ? genRails(s, L.rails.gen.openness, L.rails.gen.perSide) : L.rails);
  for (const [c, r] of L.terrain?.holes || []) setCell(s, c, r, T_HOLE, 0);
  for (const [c, r] of L.terrain?.ice || []) setCell(s, c, r, T_ICE, 0);
  for (const [c, r] of L.terrain?.rocks || []) addProp(s, 'rock', cx(s, c), cy(s, r), Math.min(s.grid.cw, s.grid.ch) * 0.45, 9999);
  for (const e of L.initial || []) s.mons.push(makeMon(s, e.kind, e.c != null ? cx(s, e.c) : e.x!, e.r != null ? cy(s, e.r) : e.y!));
  for (let i = 0; i < (L.prefill || 0); i++) { advanceTurn(s); spawnRow(s); }
  s.gate = L.gate; s.breaches = 0; s.turn = 0; s.turnFx = [];
  const boss = s.mons.find(m => m.kind === 'boss'); if (boss) s.bossId = boss.id;
  if (L.firstItem && s.pouch.carried.includes(L.firstItem)) s.pouch.queue.push(L.firstItem);
  refillPouch(s);
  return s;
}

export function cloneState(s: GameState): GameState {
  return {
    ...s, tune: s.tune, level: s.level, bridge: s.bridge, rng: { ...s.rng },
    grid: { ...s.grid, t: s.grid.t.slice(), ttl: s.grid.ttl.slice() }, walls: { L: s.walls.L.slice(), R: s.walls.R.slice() },
    mons: s.mons.map(m => ({ ...m })), props: s.props.map(p => ({ ...p })),
    pouch: { ...s.pouch, carried: s.pouch.carried.slice(), queue: s.pouch.queue.slice() }, turnFx: [],
  };
}

export const snapshot = (s: GameState) => JSON.stringify(s);
export const restore = (json: string) => JSON.parse(json) as GameState;
export const hashState = (s: GameState) => stateHash({ ...s, level: s.level.id, turnFx: undefined });

export const currentItem = (s: GameState): ItemId => s.pouch.queue[0];
export const nextItem = (s: GameState): ItemId | undefined => s.pouch.queue[1];
export const ultReady = (s: GameState) => s.ultCd <= 0;

/** 弹囊出一件并补满（下一件变成这件）。 */
export function consume(s: GameState) { s.pouch.queue.shift(); refillPouch(s); }

export function swap(s: GameState) {
  const q = s.pouch.queue; if (q.length >= 2) [q[0], q[1]] = [q[1], q[0]];
}

/** 开始本回合的一掷（用于动画逐步播放）；结束后须调用 finishThrow。 */
export function startThrow(s: GameState, angle: number, ult = false): Shot {
  const useUlt = ult && ultReady(s);
  const sh = beginShot(s, currentItem(s), angle, { ult: useUlt });
  (sh as Shot & { ult?: boolean }).ult = useUlt;
  return sh;
}

/** 收尾：结算本掷 → 判定 → 回合末 → 补怪 → 回合 +1 → 判定。 */
export function finishThrow(s: GameState, sh: Shot): ShotEvents {
  const ev = endShot(sh);
  s.throws++;
  if ((sh as Shot & { ult?: boolean }).ult) s.ultCd = GONGFA[s.gongfa].cd; else if (s.ultCd > 0) s.ultCd--;
  consume(s);
  endTurn(s);
  return ev;
}

export function checkResult(s: GameState) {
  if (s.result !== 'play') return;
  const L = s.level;
  if (L.objective.type === 'boss') {
    if (!s.mons.some(m => m.id === s.bossId)) { s.result = s.gate > 0 ? 'win' : 'lose'; return; }
  }
  if (L.objective.type === 'fall' && s.falls >= L.objective.n) { s.result = 'win'; return; }
  if (s.gate <= 0) { s.result = 'lose'; return; }
  if (s.turn >= L.turnLimit) s.result = L.objective.type === 'protect' ? 'win' : 'lose';
}

export function endTurn(s: GameState) {
  checkResult(s);
  if (s.result !== 'play') { s.turnFx = []; return; }
  const bossHere = s.mons.some(m => m.id === s.bossId);
  const g0 = s.gate;
  advance(s);
  // 首领闯过山门（不是死在回合末）即失守
  if (s.level.objective.type === 'boss' && bossHere && !s.mons.some(m => m.id === s.bossId) && s.gate < g0 - 50) s.gate = 0;
  s.turn++;
  spawnRow(s);
  checkResult(s);
}

/** 一次完成一掷与回合收尾。 */
export function throwNow(s: GameState, angle: number, ult = false): ShotEvents {
  const sh = startThrow(s, angle, ult);
  let n = 0; while (stepShot(sh) && n++ < 2000);
  return finishThrow(s, sh);
}

export function apply(s: GameState, c: Command): ShotEvents | null {
  if (s.result !== 'play') return null;
  if (c.t === 'swap') { swap(s); return null; }
  return throwNow(s, c.angle, !!c.ult);
}

/** 命令回放：同配置 + 同命令序列 → 同状态（hashState 相同）。 */
export function replay(cfg: GameConfig, cmds: Command[]) {
  const s = createGame(cfg); for (const c of cmds) apply(s, c); return s;
}

/** 威胁度：越靠近山门、越完整、越值钱的妖威胁越高（bot 的评价函数）。 */
export function threat(s: GameState) {
  let t = 0; const B = s.bridge;
  for (const m of s.mons) {
    const d = MON[m.kind], prog = (m.y - B.y0) / (B.y1 - B.y0);
    const health = m.kind === 'boss' ? 0.5 + 0.5 * (m.armor + 1) / ((d.armor || 0) + 1) : 0.5 + 0.5 * m.hp / d.hp;
    if (m.kind === 'boss' && m.phase > 0) { t += d.bounty; continue; }
    t += d.bounty * health * (0.4 + 1.6 * Math.max(0, prog));
  }
  return t;
}

/**
 * 评估一掷：克隆上跑完这一掷 + 回合末（行走、火海/荆棘、落雷，不补怪），看威胁下降、击杀与山门损失。
 * 返回的 c 是回合末之后的克隆（未补怪、未换弹囊）。
 */
export function evalShot(s: GameState, item: ItemId, angle: number, ult = false) {
  const c = cloneState(s); const t0 = threat(c);
  const { ev } = runShot(c, item, angle, { ult });
  const g0 = c.gate, k0 = c.kills;
  const bossAlive = c.mons.some(m => m.id === s.bossId);
  advanceTurn(c);
  let v = t0 - threat(c) - (g0 - c.gate) * 3 + (c.kills - k0) * 0.2;
  if (s.level.objective.type === 'boss' && !bossAlive) v += 100;
  if (s.level.objective.type === 'fall') v += ev.falls * 0.5;
  v += ev.armor * 3; // 石傀王破甲是推进首领战的关键
  return { v, ev, c };
}

export function makeSpawnEntry(kind: MonKind, x?: number, y?: number): SpawnEntry { return { kind, x, y }; }
export type { LevelDef };

