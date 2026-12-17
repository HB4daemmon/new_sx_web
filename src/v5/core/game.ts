// 回合流程：开局布阵 → [换/掷 → 物理结算 → 妖前进一步 → 补怪 → 判定] 循环。状态为纯 JSON，可快照与回放。
import { BASE_TUNE, BOSS_P2, GONGFA, MON, type ItemId, type MonKind } from './defs.js';
import { DEFAULT_BRIDGE, type Gap, type LevelDef, type SpawnEntry } from './level.js';
import { createStreams, random, stateHash } from './rng.js';
import { beginShot, endShot, onIce, runShot, stepShot } from './shot.js';
import type { Command, GameConfig, GameState, Mon, Shot, ShotEvents } from './types.js';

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

export function makeMon(s: GameState, kind: MonKind, x: number, y: number): Mon {
  const d = MON[kind];
  const m: Mon = { id: s.nextId++, kind, x, y, vx: 0, vy: 0, r: d.r, m: d.m, hp: d.hp, maxHp: d.hp, armor: d.armor || 0, phase: 0,
    charged: 0, last: 0, cd: 0, zap: false, dead: false };
  return m;
}

function place(s: GameState, kind: MonKind, xHint: number | undefined, y: number, taken: { x: number; r: number }[]) {
  const d = MON[kind], B = s.bridge;
  let x = xHint ?? 0, ok = xHint != null;
  for (let tries = 0; tries < 20 && !ok; tries++) {
    x = B.x0 + d.r + 6 + random(s.rng, 'spawn') * (B.x1 - B.x0 - 2 * d.r - 12);
    ok = taken.every(o => Math.abs(o.x - x) > o.r + d.r + 4);
  }
  if (!ok) return null;
  taken.push({ x, r: d.r });
  const m = makeMon(s, kind, x, y); s.mons.push(m); return m;
}

function spawnRow(s: GameState) {
  const L = s.level, t = s.turn, B = s.bridge, taken: { x: number; r: number }[] = [];
  const y0 = B.y0 + 20;
  for (const row of L.spawn.table || []) if (row.turn === t) for (const e of row.mons) place(s, e.kind, e.x, e.y ?? y0 + random(s.rng, 'spawn') * 10, taken);
  const g = L.spawn.gen;
  if (g && (g.until == null || t < g.until)) {
    const n = Math.min(g.maxRow, Math.round((g.base + Math.floor(t / g.growEvery) + (random(s.rng, 'spawn') < 0.5 ? 1 : 0)) * s.rate));
    const ws = g.weights.filter(w => t >= (w.from || 0)).map(w => ({ kind: w.kind, w: Math.min(w.max ?? 99, w.w + (w.grow || 0) * t) }));
    const tot = ws.reduce((a, w) => a + w.w, 0);
    for (let i = 0; i < n && tot > 0; i++) {
      let p = random(s.rng, 'spawn') * tot, kind = ws[0].kind;
      for (const w of ws) { p -= w.w; if (p <= 0) { kind = w.kind; break; } }
      place(s, kind, undefined, y0 + random(s.rng, 'spawn') * 10, taken);
    }
  }
  const sm = L.summon, boss = s.mons.find(m => m.kind === 'boss');
  if (sm && boss && t > 0 && t % sm.every === 0) {
    for (let i = 0; i < sm.n; i++) {
      const side = i % 2 ? 1 : -1, x = Math.max(B.x0 + 20, Math.min(B.x1 - 20, boss.x + side * (boss.r + 26)));
      s.mons.push(makeMon(s, sm.kind, x, Math.max(B.y0, boss.y - 10)));
    }
  }
}

function separate(s: GameState, iters: number) {
  const ms = s.mons, B = s.bridge;
  for (let it = 0; it < iters; it++) for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = ms[i], b = ms[j]; if (!!MON[a.kind].air !== !!MON[b.kind].air) continue;
    let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 0.01, o = a.r + b.r - d;
    if (o > 0) { dx /= d; dy /= d; const wa = b.m / (a.m + b.m), wb = 1 - wa; a.x -= dx * o * wa; a.y -= dy * o * wa; b.x += dx * o * wb; b.y += dy * o * wb; }
  }
  for (const m of ms) m.x = Math.max(B.x0 + m.r, Math.min(B.x1 - m.r, m.x));
}

/** 妖前进一步（冰面减半，石墩挡路），越过山门线的扣山门血。 */
export function advance(s: GameState) {
  for (const m of s.mons) {
    const step = m.kind === 'boss' && m.phase > 0 ? BOSS_P2.step : MON[m.kind].step;
    m.y += step * (s.ice.length && onIce(s, m.x, m.y) ? (s.tune.iceFreeze ? 0 : 0.5) : 1);
  }
  for (let it = 0; it < 3; it++) {
    separate(s, 2);
    for (const m of s.mons) for (const p of s.pillars) {
      if (MON[m.kind].air) continue;
      const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 0.01, o = m.r + p.r - d;
      if (o > 0) { if (Math.abs(dx) < 6) m.y = Math.min(m.y, p.y - Math.sqrt(Math.max(0, (m.r + p.r) ** 2 - dx * dx))); else { m.x += dx / d * o; m.y += dy / d * o; } }
    }
  }
  separate(s, 2);
  const keep: Mon[] = [];
  for (const m of s.mons) {
    if (m.y >= s.bridge.y1) { s.gate -= MON[m.kind].gate; s.breaches++; } else keep.push(m);
  }
  s.mons = keep;
  for (const o of s.ice) o.ttl--; s.ice = s.ice.filter(o => o.ttl > 0);
  for (const o of s.pillars) o.ttl--; s.pillars = s.pillars.filter(o => o.ttl > 0);
  for (const m of s.mons) if (m.charged > 0) m.charged--;
  const ids = new Set(s.mons.map(m => m.id)); s.tethers = s.tethers.filter(t => ids.has(t.a) && ids.has(t.b));
}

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
  const s: GameState = {
    level: L, tune, bridge: { ...(L.bridge || DEFAULT_BRIDGE) }, rails: { L: [], R: [] }, slip: L.slip ?? tune.slip,
    rng: createStreams(cfg.seed), rate: cfg.rate ?? L.spawn.gen?.rate ?? 1,
    turn: 0, gate: L.gate, gateMax: L.gate, mons: [], pillars: [], ice: [], tethers: [], nextId: 1,
    kills: 0, falls: 0, breaches: 0, throws: 0,
    pouch: { carried: (cfg.items || L.items || ['stone']).slice(), queue: [], order: cfg.pouchOrder || 'shuffle', cycleAt: 0 },
    gongfa: cfg.gongfa || 'stone', ultCd: 0, xinfa: (cfg.xinfa || []).slice(), result: 'play', bossId: -1,
  };
  if ('gen' in L.rails) s.rails = genRails(s, L.rails.gen.openness, L.rails.gen.perSide);
  else s.rails = { L: L.rails.L.map(g => [g[0], g[1]] as Gap), R: L.rails.R.map(g => [g[0], g[1]] as Gap) };
  for (const e of L.initial || []) s.mons.push(makeMon(s, e.kind, e.x!, e.y!));
  for (let i = 0; i < (L.prefill || 0); i++) { advance(s); spawnRow(s); }
  s.gate = L.gate; s.breaches = 0; s.turn = 0;
  const boss = s.mons.find(m => m.kind === 'boss'); if (boss) s.bossId = boss.id;
  if (L.firstItem && s.pouch.carried.includes(L.firstItem)) s.pouch.queue.push(L.firstItem);
  refillPouch(s);
  return s;
}

export function cloneState(s: GameState): GameState {
  return {
    ...s, tune: s.tune, level: s.level, bridge: s.bridge, rails: s.rails, rng: { ...s.rng },
    mons: s.mons.map(m => ({ ...m })), pillars: s.pillars.map(p => ({ ...p })), ice: s.ice.map(o => ({ ...o })),
    tethers: s.tethers.map(t => ({ ...t })), pouch: { ...s.pouch, carried: s.pouch.carried.slice(), queue: s.pouch.queue.slice() },
    xinfa: s.xinfa.slice(),
  };
}

export const snapshot = (s: GameState) => JSON.stringify(s);
export const restore = (json: string) => JSON.parse(json) as GameState;
export const hashState = (s: GameState) => stateHash({ ...s, level: s.level.id });

export const currentItem = (s: GameState): ItemId => s.pouch.queue[0];
export const nextItem = (s: GameState): ItemId | undefined => s.pouch.queue[1];
export const ultReady = (s: GameState) => s.ultCd <= 0;

/** 弹囊出一颗并补满（下一颗变成这颗）。 */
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

/** 收尾：结算本掷 → 判定 → 妖前进 → 补怪 → 回合 +1 → 判定。 */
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
  if (s.result !== 'play') return;
  advance(s);
  if (s.level.objective.type === 'boss' && !s.mons.some(m => m.id === s.bossId)) { s.gate = 0; } // 首领闯过山门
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
    // 失重的石傀王只能推下崖：把它推回桥头不算减威胁（否则 bot 会一直把它往回推拖到回合上限）
    if (m.kind === 'boss' && m.phase > 0) { t += d.bounty; continue; }
    t += d.bounty * health * (0.4 + 1.6 * Math.max(0, prog));
  }
  return t;
}

/** 评估一掷（克隆上跑完，不推进回合）：威胁下降与击杀。 */
export function evalShot(s: GameState, item: ItemId, angle: number, ult = false) {
  const c = cloneState(s); const t0 = threat(c);
  const { ev } = runShot(c, item, angle, { ult });
  let v = t0 - threat(c);
  if (s.level.objective.type === 'boss' && !c.mons.some(m => m.id === s.bossId)) v += 100;
  if (s.level.objective.type === 'fall') v += ev.falls * 0.5;
  v += ev.armor * 3; // 石傀王破甲是推进首领战的关键
  return { v, ev, c };
}

export function makeSpawnEntry(kind: MonKind, x?: number, y?: number): SpawnEntry { return { kind, x, y }; }
export type { LevelDef };
