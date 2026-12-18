// 地形与结算公用件：格子底图、分段岩壁、击杀/受伤、空洞/火海/荆棘/障碍的生成与回合末效果、妖怪行走寻路。
// 全部是对普通对象的确定性操作，不碰 DOM、不用随机。
import { BOSS_P2, MON } from './defs.js';
import type { GameState, Grid, Mon, Prop, Shot, ShotEvents } from './types.js';

export const T_FLOOR = 0, T_ICE = 1, T_HOLE = 2, T_FIRE = 3, T_THORN = 4;

export function makeGrid(cols: number, rows: number, B: { x0: number; x1: number; y0: number; y1: number }): Grid {
  const n = cols * rows;
  return { cols, rows, cw: (B.x1 - B.x0) / cols, ch: (B.y1 - B.y0) / rows, t: new Array(n).fill(T_FLOOR), ttl: new Array(n).fill(0) };
}

export const colOf = (s: GameState, x: number) => Math.max(0, Math.min(s.grid.cols - 1, Math.floor((x - s.bridge.x0) / s.grid.cw)));
export const rowOf = (s: GameState, y: number) => Math.floor((y - s.bridge.y0) / s.grid.ch);
export const cx = (s: GameState, c: number) => s.bridge.x0 + (c + 0.5) * s.grid.cw;
export const cy = (s: GameState, r: number) => s.bridge.y0 + (r + 0.5) * s.grid.ch;
export const inGrid = (s: GameState, c: number, r: number) => c >= 0 && c < s.grid.cols && r >= 0 && r < s.grid.rows;
export const cellType = (s: GameState, c: number, r: number) => inGrid(s, c, r) ? s.grid.t[r * s.grid.cols + c] : T_FLOOR;
/** 某像素点所在格的地形（桥外视为平地）。 */
export function typeAt(s: GameState, x: number, y: number) {
  if (x < s.bridge.x0 || x > s.bridge.x1) return T_FLOOR;
  return cellType(s, colOf(s, x), rowOf(s, y));
}

/** 改格子：空洞压过一切（平地可填平空洞）；火海烧掉荆棘；荆棘只铺在平地/冰面。返回是否改动。 */
export function setCell(s: GameState, c: number, r: number, type: number, ttl: number) {
  if (!inGrid(s, c, r)) return false;
  const i = r * s.grid.cols + c, cur = s.grid.t[i];
  if (type === T_HOLE) {
    s.grid.t[i] = T_HOLE; s.grid.ttl[i] = cur === T_HOLE ? (s.grid.ttl[i] === 0 ? 0 : Math.max(s.grid.ttl[i], ttl)) : ttl;
    for (const p of s.props) if (p.ttl > 0 && colOf(s, p.x) === c && rowOf(s, p.y) === r) p.ttl = 0; // 器物随桥面坠落
    return true;
  }
  if (type === T_FLOOR) { s.grid.t[i] = T_FLOOR; s.grid.ttl[i] = 0; return true; } // 填平/清除
  if (cur === T_HOLE) return false;
  if (type === T_FIRE) { s.grid.t[i] = T_FIRE; s.grid.ttl[i] = cur === T_FIRE ? Math.max(s.grid.ttl[i], ttl) : ttl; return true; }
  if (type === T_THORN) { if (cur === T_FIRE) return false; s.grid.t[i] = T_THORN; s.grid.ttl[i] = cur === T_THORN ? Math.max(s.grid.ttl[i], ttl) : ttl; return true; }
  s.grid.t[i] = type; s.grid.ttl[i] = ttl; return true;
}

// —— 岩壁 ——
export function wallBroken(s: GameState, side: 'L' | 'R', y: number) {
  const r = rowOf(s, y); return r >= 0 && r < s.grid.rows && s.walls[side][r] <= 0;
}

export function newCtx(s: GameState): Shot {
  return { s, balls: [], t: 0, firstDone: true, ev: emptyEvents(), fx: [], track: null };
}
export function emptyEvents(): ShotEvents {
  return { kills: 0, falls: 0, holeFalls: 0, hpKills: 0, slips: 0, direct: 0, chain: 0, dmg: 0, zaps: 0, armor: 0, bounces: 0, collapses: 0,
    firstHitT: -1, firstHitId: -1, lostBalls: 0, simT: 0, showT: 0 };
}

/** 岩壁某段受损；耐久归零即崩塌成缺口，落石砸伤附近妖（半径/伤害可由法宝参数覆盖）。返回是否崩塌。 */
export function damageWall(sh: Shot, side: 'L' | 'R', row: number, dmg: number, rock?: { r: number; dmg: number }) {
  const s = sh.s; if (row < 0 || row >= s.grid.rows || dmg <= 0) return false;
  const seg = s.walls[side]; if (seg[row] <= 0) return false;
  seg[row] -= dmg;
  const x = side === 'L' ? s.bridge.x0 : s.bridge.x1, y = cy(s, row);
  if (seg[row] > 0) { sh.fx.push({ k: 'crack', x, y, t: sh.t }); return false; }
  seg[row] = 0; sh.ev.collapses++;
  sh.fx.push({ k: 'collapse', x, y, t: sh.t });
  const R = (rock?.r ?? s.tune.rockfallR) * s.grid.cw, rd = rock?.dmg ?? s.tune.rockfallDmg;
  for (const m of s.mons) {
    if (m.dead || m.under) continue;
    if (Math.hypot(m.x - x, m.y - y) > R + m.r) continue;
    if (m.kind === 'boss') { m.cd = 0; breakArmor(sh, m); continue; }
    if (m.last === 0) m.last = 2;
    hurt(sh, m, rd, true);
  }
  return true;
}

// —— 击杀与伤害 ——
export function kill(sh: Shot, m: Mon, cause: 'fall' | 'hole' | 'hp', slip = false) {
  if (m.dead) return;
  const s = sh.s; m.dead = true; s.kills++; sh.ev.kills++;
  if (cause !== 'hp') { s.falls++; sh.ev.falls++; if (cause === 'hole') { s.holeFalls++; sh.ev.holeFalls++; } if (slip) sh.ev.slips++; } else sh.ev.hpKills++;
  if (m.last === 1) sh.ev.direct++; else sh.ev.chain++;
  sh.fx.push({ k: slip ? 'slip' : cause, x: m.x, y: m.y, t: sh.t, kind: m.kind });
  if (sh.track && sh.track.hitId === m.id) sh.track.hitFate = cause === 'hp' ? 'die' : 'fall';
}

/** 受伤：raw=false 时带甲（石傀）减伤；石傀王不吃伤害。 */
export function hurt(sh: Shot, m: Mon, d: number, raw = false) {
  if (m.dead || d <= 0) return;
  if (m.kind === 'boss') return;
  if (!raw) d -= MON[m.kind].plate || 0;
  if (d <= 0) return;
  m.hp -= d; sh.ev.dmg += d;
  if (m.hp <= 0) kill(sh, m, 'hp');
}

export function breakArmor(sh: Shot, m: Mon) {
  if (m.kind !== 'boss' || m.armor <= 0 || m.cd > 0) return;
  m.armor--; m.cd = 0.3; sh.ev.armor++; sh.fx.push({ k: 'armor', x: m.x, y: m.y, t: sh.t });
  if (m.armor === 0) { m.phase = 1; m.m = BOSS_P2.m; }
}

export const isAir = (m: Mon) => !!MON[m.kind].air;
/** 能坠入空洞：地面妖；石傀王须先甲尽。 */
export const canFallHole = (m: Mon) => !isAir(m) && !m.under && !(m.kind === 'boss' && m.phase === 0);

/** 洞边失足：圆心离最近空洞格（矩形）的距离 < r×holeSlip。 */
export function nearHole(s: GameState, m: Mon) {
  const G = s.grid, B = s.bridge, lim = m.r * s.tune.holeSlip;
  const c0 = colOf(s, m.x), r0 = rowOf(s, m.y);
  for (let r = r0 - 1; r <= r0 + 1; r++) for (let c = c0 - 1; c <= c0 + 1; c++) {
    if (cellType(s, c, r) !== T_HOLE) continue;
    const x0 = B.x0 + c * G.cw, y0 = B.y0 + r * G.ch;
    const dx = Math.max(x0 - m.x, 0, m.x - x0 - G.cw), dy = Math.max(y0 - m.y, 0, m.y - y0 - G.ch);
    if (dx * dx + dy * dy < lim * lim) return true;
  }
  return false;
}

export function checkHoles(sh: Shot) {
  const s = sh.s;
  for (const m of s.mons) if (!m.dead && canFallHole(m) && typeAt(s, m.x, m.y) === T_HOLE) kill(sh, m, 'hole');
}

export function addProp(s: GameState, kind: Prop['kind'], x: number, y: number, r: number, ttl: number) {
  const B = s.bridge;
  x = Math.max(B.x0 + r, Math.min(B.x1 - r, x)); y = Math.max(B.y0 + 4, Math.min(B.y1 - 4, y));
  if (typeAt(s, x, y) === T_HOLE) return null; // 落进洞里就没了
  const p: Prop = { id: s.nextId++, kind, x, y, r, ttl, cd: 0 }; s.props.push(p); return p;
}

// —— 回合末：行走、火海/荆棘伤害、引雷旗落雷、山门、计时 ——
const blocks = (p: Prop) => p.kind !== 'flag' && p.ttl > 0;
function propAt(s: GameState, c: number, r: number) {
  for (const p of s.props) if (blocks(p) && colOf(s, p.x) === c && rowOf(s, p.y) === r) return p;
  return null;
}
const hazard = (t: number) => t === T_FIRE || t === T_THORN;

interface WalkCtx { occ: Map<number, number>; }
const key = (s: GameState, c: number, r: number) => r * s.grid.cols + c;

/** 该格能否作为走路目标（不看其他妖）。smash 的妖可以把障碍格当目标（撞碎）。 */
function walkable(s: GameState, m: Mon, c: number, r: number, allowHaz: boolean) {
  if (c < 0 || c >= s.grid.cols) return false;
  if (r >= s.grid.rows) return true;
  const t = cellType(s, c, r);
  if (t === T_HOLE) return false;
  if (!allowHaz && hazard(t)) return false;
  if (propAt(s, c, r) && !MON[m.kind].smash) return false;
  return true;
}
const free = (s: GameState, w: WalkCtx, m: Mon, c: number, r: number) => { if (r >= s.grid.rows) return true; const o = w.occ.get(key(s, c, r)); return o == null || o === m.id; };

function greedyStep(s: GameState, w: WalkCtx, m: Mon, c: number, r: number): [number, number] | null {
  const mid = (s.grid.cols - 1) / 2;
  const sides = Math.abs(c - 1 - mid) <= Math.abs(c + 1 - mid) ? [-1, 1] : [1, -1];
  for (const haz of [false, true]) {
    if (walkable(s, m, c, r + 1, haz)) return free(s, w, m, c, r + 1) ? [c, r + 1] : null; // 前面只是被妖挡住：原地等
    for (const d of sides) if (walkable(s, m, c + d, r + 1, haz) && free(s, w, m, c + d, r + 1)) return [c + d, r + 1];
    if (!haz) for (const d of sides) if (walkable(s, m, c + d, r, false) && walkable(s, m, c + d, r + 1, false) && free(s, w, m, c + d, r)) return [c + d, r];
  }
  return null;
}

/** 狐：在格子上做最短路（空洞/障碍不可走，火海荆棘 +3，被妖占 +2），走第一步。 */
function smartStep(s: GameState, w: WalkCtx, m: Mon, c0: number, r0: number): [number, number] | null {
  const { cols, rows } = s.grid, N = cols * rows, INF = 1e9;
  const dist = new Array(N).fill(INF), first = new Array<number>(N).fill(-1), done = new Array(N).fill(false);
  const start = key(s, c0, r0); dist[start] = 0;
  let bestEnd = -1, bestD = INF;
  for (;;) {
    let u = -1, du = INF;
    for (let i = 0; i < N; i++) if (!done[i] && dist[i] < du) { du = dist[i]; u = i; }
    if (u < 0 || du >= bestD) break;
    done[u] = true;
    const uc = u % cols, ur = (u - uc) / cols;
    for (const [dc, dr] of [[0, 1], [-1, 1], [1, 1], [-1, 0], [1, 0]]) {
      const nc = uc + dc, nr = ur + dr;
      if (nc < 0 || nc >= cols) continue;
      const step = dc && dr ? 1.4 : 1;
      if (nr >= rows) { const d = du + step; if (d < bestD) { bestD = d; bestEnd = u === start ? -2 : first[u]; } continue; }
      if (!walkable(s, m, nc, nr, true)) continue;
      const k2 = key(s, nc, nr), o = w.occ.get(k2);
      const d = du + step + (hazard(cellType(s, nc, nr)) ? 3 : 0) + (o != null && o !== m.id ? 2 : 0);
      if (d < dist[k2]) { dist[k2] = d; first[k2] = u === start ? k2 : first[u]; }
    }
  }
  if (bestEnd === -2) return [c0, rows];
  if (bestEnd < 0) return greedyStep(s, w, m, c0, r0);
  const nc = bestEnd % cols, nr = (bestEnd - nc) / cols;
  return free(s, w, m, nc, nr) ? [nc, nr] : null;
}

export function separate(s: GameState, iters: number) {
  const ms = s.mons, B = s.bridge;
  for (let it = 0; it < iters; it++) for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = ms[i], b = ms[j]; if (a.dead || b.dead || a.under || b.under || isAir(a) !== isAir(b)) continue;
    let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 0.01, o = a.r + b.r - d;
    if (o > 0) { dx /= d; dy /= d; const wa = b.m / (a.m + b.m), wb = 1 - wa; a.x -= dx * o * wa; a.y -= dy * o * wa; b.x += dx * o * wb; b.y += dy * o * wb; }
  }
  for (const m of ms) m.x = Math.max(B.x0 + m.r, Math.min(B.x1 - m.r, m.x));
}

/**
 * 回合末：妖向山门行走（贪心绕行，狐寻路；蝠直飞；穿山妖地下直行并填洞，近山门破土；石傀/石傀王撞碎挡路障碍），
 * 停留或经过火海/荆棘受伤（荆棘让妖停步），引雷旗落雷，越过山门线扣山门，地形与器物计时。
 */
export function endOfTurn(s: GameState, sh: Shot = newCtx(s)) {
  const T = s.tune, G = s.grid;
  const w: WalkCtx = { occ: new Map() };
  for (const m of s.mons) if (!m.dead && !isAir(m) && !m.under) { const r = rowOf(s, m.y); if (r >= 0 && r < G.rows) w.occ.set(key(s, colOf(s, m.x), r), m.id); }
  const order = s.mons.slice().sort((a, b) => b.y - a.y || a.id - b.id);
  const out = new Set<number>();
  for (const m of order) {
    if (m.dead) continue;
    const d = MON[m.kind];
    let c = colOf(s, m.x), r = Math.max(-1, rowOf(s, m.y));
    if (isAir(m)) {
      // 缠空（thorn.root）：飞经荆棘行即被缠住停步并受伤
      if (s.flags.includes('thorn.root')) {
        let caught = r >= 0 && cellType(s, c, r) === T_THORN;
        for (let k = 1; k <= d.step && !caught; k++) if (cellType(s, c, r + k) === T_THORN) { r += k; caught = true; }
        if (caught) { m.y = cy(s, r); hurt(sh, m, s.ip.thorn.dmg, true); sh.fx.push({ k: 'thorn', x: m.x, y: m.y, t: 0 }); continue; }
      }
      r += d.step; m.y = cy(s, r); if (r >= G.rows) out.add(m.id); continue;
    }
    if (m.under) {
      for (let k = 0; k < d.step; k++) {
        r++; if (r >= G.rows) { out.add(m.id); break; }
        m.x = cx(s, c); m.y = cy(s, r);
        if (cellType(s, c, r) === T_HOLE) { setCell(s, c, r, T_FLOOR, 0); sh.fx.push({ k: 'fill', x: m.x, y: m.y, t: 0 }); }
      }
      if (!out.has(m.id) && r >= G.rows - T.surfaceRows) { m.under = false; sh.fx.push({ k: 'fill', x: m.x, y: m.y, t: 0 }); }
      continue;
    }
    let burn = false, thorn = false;
    const tag = (cc: number, rr: number) => { const t = cellType(s, cc, rr); if (t === T_FIRE) burn = true; if (t === T_THORN) thorn = true; return t; };
    // 站在荆棘上：被缠住，本回合不走
    const stuck = r >= 0 && tag(c, r) === T_THORN;
    for (let k = 0; k < (stuck ? 0 : d.step); k++) {
      const nx = r < 0 ? [c, 0] as [number, number] : d.smart ? smartStep(s, w, m, c, r) : greedyStep(s, w, m, c, r);
      if (!nx) break;
      if (nx[1] >= G.rows) { out.add(m.id); break; }
      const p = propAt(s, nx[0], nx[1]);
      if (p) { p.ttl = 0; sh.fx.push({ k: 'smash', x: p.x, y: p.y, t: 0 }); break; } // 石傀撞碎障碍，本步用掉
      if (r >= 0 && w.occ.get(key(s, c, r)) === m.id) w.occ.delete(key(s, c, r));
      w.occ.set(key(s, nx[0], nx[1]), m.id);
      c = nx[0]; r = nx[1]; m.x = cx(s, c); m.y = cy(s, r);
      if (tag(c, r) === T_THORN) break; // 荆棘拦路：踏入即停
    }
    if (burn) { hurt(sh, m, s.ip.gourd.fireDmg); sh.fx.push({ k: 'burn', x: m.x, y: m.y, t: 0 }); }
    if (thorn && !m.dead) { hurt(sh, m, s.ip.thorn.dmg); sh.fx.push({ k: 'thorn', x: m.x, y: m.y, t: 0 }); }
  }
  s.props = s.props.filter(p => p.ttl > 0);
  separate(s, 3);
  checkHoles(sh);
  // 引雷旗落雷：劈最近的（本回合未被这面旗劈过的）妖，再沿最近未劈的妖传导；每面旗每回合 ip.flag.strikes 次
  const F = s.ip.flag;
  for (const f of s.props) {
    if (f.kind !== 'flag') continue;
    const hit = new Set<number>();
    for (let st = 0; st < F.strikes; st++) {
      let tgt: Mon | null = null, bd = T.flagR;
      for (const m of s.mons) { if (m.dead || m.under || hit.has(m.id) || out.has(m.id)) continue; const dd = Math.hypot(m.x - f.x, m.y - f.y); if (dd < bd) { bd = dd; tgt = m; } }
      if (!tgt) break;
      let px = f.x, py = f.y, cur: Mon | null = tgt, dmg = F.dmg;
      for (let k = 0; cur && k <= F.arcs; k++) {
        hit.add(cur.id); sh.ev.zaps++;
        sh.fx.push({ k: 'zap', x: px, y: py, x2: cur.x, y2: cur.y, t: 0 });
        hurt(sh, cur, dmg); px = cur.x; py = cur.y; dmg = Math.max(1, F.dmg - 1);
        let nx: Mon | null = null, nd = T.arcR;
        for (const m of s.mons) { if (m.dead || m.under || hit.has(m.id) || out.has(m.id)) continue; const dd = Math.hypot(m.x - px, m.y - py); if (dd < nd) { nd = dd; nx = m; } }
        cur = nx;
      }
      // 荆棘导雷：被劈的妖若站在荆棘上，雷沿荆棘上的妖一路传下去
      if (T.thornConduct) {
        const onThorn = (m: Mon) => typeAt(s, m.x, m.y) === T_THORN;
        let grew = true;
        while (grew) {
          grew = false;
          for (const m of s.mons) {
            if (m.dead || m.under || hit.has(m.id) || out.has(m.id) || !onThorn(m)) continue;
            const src = s.mons.find(o => hit.has(o.id) && onThorn(o) && Math.hypot(o.x - m.x, o.y - m.y) < T.arcR * 1.3);
            if (!src) continue;
            hit.add(m.id); grew = true; sh.ev.zaps++;
            sh.fx.push({ k: 'zap', x: src.x, y: src.y, x2: m.x, y2: m.y, t: 0 });
            hurt(sh, m, F.dmg);
          }
        }
      }
    }
  }
  const keep: Mon[] = [];
  for (const m of s.mons) {
    if (m.dead) continue;
    if (out.has(m.id) || m.y >= s.bridge.y1) { s.gate -= MON[m.kind].gate; s.breaches++; } else keep.push(m);
  }
  s.mons = keep;
  for (let i = 0; i < G.t.length; i++) if (G.t[i] !== T_FLOOR && G.ttl[i] > 0 && --G.ttl[i] === 0) G.t[i] = T_FLOOR;
  for (const p of s.props) p.ttl--;
  s.props = s.props.filter(p => p.ttl > 0);
  for (const m of s.mons) { m.vx = 0; m.vy = 0; m.last = 0; m.cd = 0; m.zap = false; }
  return sh;
}
