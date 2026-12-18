// 单掷物理：固定步长 120Hz。妖是圆底棋子（圆）；法宝是有形法器：飞剑=细长胶囊、镇岳印=方块、其余为不同大小的圆柱。
// 纯数据（Shot/GameState 均为普通对象），不碰 DOM、不用随机。
import { DT, GONGFA, HEAVY_M, ITEMS, LAUNCH, MON, type ItemId } from './defs.js';
import type { Ball, GameState, Mon, Prop, Shot, ShotEvents } from './types.js';
import {
  T_FIRE, T_FLOOR, T_HOLE, T_ICE, T_THORN, addProp, breakArmor, canFallHole, cellType, checkHoles, nearHole, colOf, cx, cy, damageWall, emptyEvents, hurt, inGrid, isAir,
  kill, rowOf, setCell, typeAt, wallBroken,
} from './terrain.js';

export { isAir };

function makeBall(s: GameState, item: ItemId, angleDeg: number, massMul: number, id: number): Ball {
  const d = ITEMS[item], a = angleDeg * Math.PI / 180, m = d.m * massMul, ux = Math.sin(a), uy = -Math.cos(a);
  const dmg = item === 'sword' ? s.ip.sword.dmg : d.dmg;
  return { item, shape: d.shape, id, x: LAUNCH.x, y: LAUNCH.y, vx: ux * d.v, vy: uy * d.v, ux, uy, r: d.r, hl: d.hl || 0,
    m, e: d.e, k: d.k, dmg, alive: true, heavy: m >= HEAVY_M, hits: 0, spin: 0, dist: 0, bounced: false, returned: false };
}
/** 法器反弹（岩壁、桥头、障碍）：心法·回响让首次反弹后撞妖伤害 +1。 */
function bounced(s: GameState, b: Ball) {
  if (b.bounced) return;
  b.bounced = true;
  if (s.xinfa.includes('echo')) b.dmg += 1;
}
/** 落星锥等「飞越」型法器：不与妖、障碍碰撞。 */
const fliesOver = (b: Ball) => ITEMS[b.item].trigger === 'drill';

/** 开始一掷。ult=true 用功法绝技（掷石诀·崩山：质量×3）。 */
export function beginShot(s: GameState, item: ItemId, angleDeg: number, opts: { ult?: boolean; track?: boolean; trackWindow?: number } = {}): Shot {
  for (const m of s.mons) { m.vx = 0; m.vy = 0; m.last = 0; m.cd = 0; m.zap = false; m.dead = false; }
  for (const p of s.props) p.cd = 0;
  const sh: Shot = { s, balls: [makeBall(s, item, angleDeg, opts.ult ? 3 : 1, 0)], t: 0, firstDone: false, ev: emptyEvents(), fx: [],
    track: opts.track ? { ball: [LAUNCH.x, LAUNCH.y], hitId: -1, hit: [], hitFate: 'stay', until: opts.trackWindow ?? 99 } : null };
  return sh;
}

/** 法器核心形状上离 (x,y) 最近的点与核心半径（圆/胶囊为 r，方块为 0）。 */
function closest(b: Ball, x: number, y: number): [number, number, number] {
  if (b.shape === 'box') return [Math.max(b.x - b.r, Math.min(b.x + b.r, x)), Math.max(b.y - b.r, Math.min(b.y + b.r, y)), 0];
  if (b.shape === 'capsule') {
    const t = Math.max(-b.hl, Math.min(b.hl, (x - b.x) * b.ux + (y - b.y) * b.uy));
    return [b.x + b.ux * t, b.y + b.uy * t, b.r];
  }
  return [b.x, b.y, b.r];
}
const extX = (b: Ball) => b.shape === 'capsule' ? Math.abs(b.ux) * b.hl + b.r : b.r;
const extY = (b: Ball) => b.shape === 'capsule' ? Math.abs(b.uy) * b.hl + b.r : b.r;

function bannersOf(s: GameState) { let out: Mon[] | null = null; for (const m of s.mons) if (m.kind === 'banner' && !m.dead) (out ??= []).push(m); return out; }
function anchored(banners: Mon[] | null, m: Mon) {
  if (!banners || m.kind === 'banner' || m.kind === 'boss') return false;
  for (const b of banners) { const R = MON.banner.aura! + m.r, dx = m.x - b.x, dy = m.y - b.y; if (dx * dx + dy * dy < R * R) return true; }
  return false;
}
function capSpeed(s: GameState, m: Mon, b: Ball | null) {
  const cap = MON[m.kind].ballCap;
  if (!cap || (b && b.heavy) || (m.kind === 'boss' && m.phase > 0)) return;
  const sp = Math.hypot(m.vx, m.vy); if (sp > cap) { m.vx *= cap / sp; m.vy *= cap / sp; }
}
/** 撞击伤害（妖撞妖/撞壁/撞障碍）：不吃甲。 */
function crash(sh: Shot, m: Mon) { if (m.kind === 'boss') breakArmor(sh, m); else if (m.cd <= 0) { hurt(sh, m, 1, true); m.cd = 0.15; } }

/** 径向冲击（爆炸、钟鸣）。 */
function shock(sh: Shot, x: number, y: number, R: number, J0: number, dmgR: number, banners: Mon[] | null, hitAir: boolean) {
  const s = sh.s;
  for (const m of s.mons) {
    if (m.dead || m.under) continue;
    let dx = m.x - x, dy = m.y - y; const d = Math.hypot(dx, dy) || 0.01;
    if (d > R + m.r) continue;
    dx /= d; dy /= d;
    if (isAir(m)) { if (hitAir && d < R * 0.6 + m.r) { m.last = 1; hurt(sh, m, 1); } continue; } // 空中妖只吃爆心附近
    if (MON[m.kind].blastProof) continue; // 石傀石皮：推不动
    if (!anchored(banners, m)) { const J = J0 * (1 - 0.5 * Math.min(1, d / R)); m.vx += dx * J / m.m; m.vy += dy * J / m.m; capSpeed(s, m, null); }
    if (m.last === 0) m.last = 1;
    if (dmgR > 0 && d < dmgR + m.r) hurt(sh, m, 1);
  }
}

function ring(sh: Shot, p: Prop, banners: Mon[] | null) {
  if (p.kind !== 'bell' || p.cd > 0 || p.ttl <= 0) return;
  const s = sh.s, R = s.ip.bell.ringR;
  p.cd = 0.5; sh.fx.push({ k: 'ring', x: p.x, y: p.y, t: sh.t });
  shock(sh, p.x, p.y, R, s.tune.bellJ, s.flags.includes('bell.dmg') ? R * 0.75 : 0, banners, false);
}

/** 连爆（gourd.chain）：站在火海上的妖被撞，就地再爆一次，该格火海烧尽。 */
function chainBlast(sh: Shot, m: Mon, banners: Mon[] | null) {
  const s = sh.s;
  if (!s.flags.includes('gourd.chain') || m.dead || typeAt(s, m.x, m.y) !== T_FIRE) return;
  setCell(s, colOf(s, m.x), rowOf(s, m.y), T_FLOOR, 0);
  sh.fx.push({ k: 'boom', x: m.x, y: m.y, t: sh.t });
  shock(sh, m.x, m.y, s.ip.gourd.blastR * 0.7, s.tune.blastJ * 0.7, s.tune.blastDmgR, banners, true);
}

function cross(s: GameState, c: number, r: number) { return [[c, r], [c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]; }

/** 触发类法器生效：爆炸留火 / 钻洞 / 铺荆棘 / 插旗。m 为触发它的地面妖（落点取该妖所在格）。 */
function trigger(sh: Shot, b: Ball, m: Mon | null, banners: Mon[] | null) {
  const s = sh.s, T = s.tune, B = s.bridge, D = ITEMS[b.item], ip = s.ip;
  b.alive = false;
  const px = Math.max(B.x0 + 1, Math.min(B.x1 - 1, m ? m.x : b.x)), py = Math.max(B.y0 + 1, Math.min(B.y1 - 1, m ? m.y : b.y));
  const c = colOf(s, px), r = rowOf(s, py);
  if (D.trigger === 'blast') {
    const R = ip.gourd.blastR;
    shock(sh, b.x, b.y, R, T.blastJ, T.blastDmgR, banners, true);
    const bc = colOf(s, b.x), br = rowOf(s, b.y), xs = cross(s, bc, br);
    if (T.blastCaveTtl > 0 && xs.some(([cc, rr]) => cellType(s, cc, rr) === T_HOLE)) {
      // 爆炸塌洞：洞口一炸，十字格塌成空洞，被炸飞的妖落进去
      for (const [cc, rr] of xs) setCell(s, cc, rr, T_HOLE, T.blastCaveTtl);
      sh.fx.push({ k: 'drill', x: b.x, y: b.y, t: sh.t });
    } else for (const [cc, rr] of cross(s, c, r)) setCell(s, cc, rr, T_FIRE, ip.gourd.fireTurns);
    for (const p of s.props) if (Math.hypot(p.x - b.x, p.y - b.y) < R + p.r) ring(sh, p, banners);
    if (b.x - B.x0 < R * 0.5) damageWall(sh, 'L', rowOf(s, b.y), 1);
    if (B.x1 - b.x < R * 0.5) damageWall(sh, 'R', rowOf(s, b.y), 1);
    sh.fx.push({ k: 'boom', x: b.x, y: b.y, t: sh.t });
  } else if (D.trigger === 'drill') {
    // 落星锥：在落点所在行开 holeW 格宽的空洞，只开在空地（有地面妖站着的格不开）
    const P = ip.cone, w = Math.max(1, Math.round(P.holeW)), c0 = c - Math.floor((w - 1) / 2);
    const busy = new Set<number>();
    for (const o of s.mons) if (!o.dead && !o.under && !isAir(o)) busy.add(rowOf(s, o.y) * s.grid.cols + colOf(s, o.x));
    let opened = 0;
    for (let cc = c0; cc < c0 + w; cc++) if (!busy.has(r * s.grid.cols + cc) && setCell(s, cc, r, T_HOLE, P.holeTurns)) opened++;
    const hx = cx(s, c), hy = cy(s, r);
    sh.fx.push({ k: 'drill', x: hx, y: hy, t: sh.t });
    if (!opened) return;
    // 受震滑入：边上的妖被吸向洞口
    const R = P.shakeR * s.grid.cw;
    for (const o of s.mons) {
      if (o.dead || !canFallHole(o) || anchored(banners, o)) continue;
      const dx = hx - o.x, dy = hy - o.y, d = Math.hypot(dx, dy) || 0.01;
      if (d > R + o.r) continue;
      o.vx += dx / d * T.coneShakeV; o.vy += dy / d * T.coneShakeV; capSpeed(s, o, null); if (o.last === 0) o.last = 2;
    }
  } else if (D.trigger === 'thorn') {
    const n = Math.max(1, Math.round(ip.thorn.cells)), c0 = c - Math.floor((n - 1) / 2);
    for (let cc = c0; cc < c0 + n; cc++) setCell(s, cc, r, T_THORN, ip.thorn.turns);
    sh.fx.push({ k: 'thorn', x: cx(s, c), y: cy(s, r), t: sh.t });
  } else if (D.trigger === 'flag') {
    const flags = s.props.filter(o => o.kind === 'flag' && o.ttl > 0);
    for (let i = 0; i <= flags.length - T.flagMax; i++) flags[i].ttl = 0; // 顶掉最旧的
    const p = addProp(s, 'flag', px, py, 10, ip.flag.turns);
    if (p) sh.fx.push({ k: 'flag', x: p.x, y: p.y, t: sh.t });
  }
}

/** 停下：镇岳印砸洞/留石块，铜钟立柱；触发类在停处生效。 */
function stop(sh: Shot, b: Ball, banners: Mon[] | null) {
  const s = sh.s, T = s.tune, B = s.bridge, D = ITEMS[b.item];
  const onBridge = b.y > B.y0 && b.y < B.y1 && b.x > B.x0 && b.x < B.x1;
  if (D.trigger) { if (onBridge) trigger(sh, b, null, banners); b.alive = false; return; }
  b.alive = false;
  if (!onBridge) return;
  if (D.onStop === 'seal') {
    const P = s.ip.seal;
    if (T.sealForm === 'rock') { const p = addProp(s, 'rock', b.x, b.y, b.r, P.rockTurns); if (p) sh.fx.push({ k: 'rock', x: p.x, y: p.y, t: sh.t }); return; }
    // 砸洞：落点格 + 朝落点偏的一侧共 holeCells 格（1–3）；seal.both 再在另一侧留石块
    const c = colOf(s, b.x), r = rowOf(s, b.y), dir = b.x >= cx(s, c) ? 1 : -1, n = Math.max(1, Math.min(3, Math.round(P.holeCells)));
    const cells = n === 1 ? [c] : n === 2 ? [c, c + dir] : [c - dir, c, c + dir];
    for (const cc of cells) setCell(s, cc, r, T_HOLE, P.holeTurns);
    sh.fx.push({ k: 'drill', x: b.x, y: b.y, t: sh.t });
    if (s.flags.includes('seal.both')) {
      const rc = n === 3 ? c - 2 * dir : c - dir;
      if (inGrid(s, rc, r) && cellType(s, rc, r) !== T_HOLE) {
        const p = addProp(s, 'rock', cx(s, rc), cy(s, r), Math.min(s.grid.cw, s.grid.ch) * 0.45, P.rockTurns);
        if (p) sh.fx.push({ k: 'rock', x: p.x, y: p.y, t: sh.t });
      }
    }
    checkHoles(sh);
  } else if (D.onStop === 'bell') {
    const p = addProp(s, 'bell', b.x, b.y, b.r, s.ip.bell.turns); if (p) sh.fx.push({ k: 'bell', x: p.x, y: p.y, t: sh.t });
  }
}

/** 法器撞岩壁（未崩段）。返回 true 表示法器已消失/穿出（不再反弹）。 */
function hitWall(sh: Shot, b: Ball, side: 'L' | 'R', banners: Mon[] | null) {
  const s = sh.s, T = s.tune, D = ITEMS[b.item], vn = Math.abs(b.vx), row = rowOf(s, b.y);
  if (D.trigger) { trigger(sh, b, null, banners); return true; }
  if (vn < T.wallV) return false;
  if (D.wall === 'nail') { damageWall(sh, side, row, s.flags.includes('sword.wallBreak') ? 99 : s.ip.sword.wallDmg); b.alive = false; return true; }  // 钉入
  if (D.wall === 'cleave') {
    damageWall(sh, side, row, 99, { r: s.ip.axe.rockR, dmg: s.ip.axe.rockDmg });
    if (s.flags.includes('axe.return') && !b.returned) {
      // 回旋：劈塌后折返桥面，再撞一次
      b.returned = true; const B = s.bridge, ex = b.r + 1;
      b.x = side === 'L' ? B.x0 + ex : B.x1 - ex; b.vx = -b.vx * 0.9; b.ux = -b.ux; bounced(s, b);
      return true;
    }
    return true;                                                                                       // 劈塌后从缺口飞出
  }
  if (D.wall === 'bump' || b.heavy) { if (damageWall(sh, side, row, b.heavy ? Math.max(1, D.wallDmg || 1) : (D.wallDmg || 1))) return true; }
  return false;
}

/** 推进一步；返回 false 表示本掷演出结束。 */
export function stepShot(sh: Shot): boolean {
  const s = sh.s, T = s.tune, dt = DT, B = s.bridge, mons = s.mons;
  sh.t += dt;
  const late = sh.t > T.lateT ? 1 + (sh.t - T.lateT) * T.lateK : 1;
  // 积分
  for (const b of sh.balls) {
    if (!b.alive) continue;
    const sp = Math.hypot(b.vx, b.vy);
    b.x += b.vx * dt; b.y += b.vy * dt; b.spin += dt * sp / 40; b.dist += sp * dt;
    const f = Math.exp(-b.k * late * dt); b.vx *= f; b.vy *= f;
  }
  for (const m of mons) {
    if (m.dead) continue;
    if (m.cd > 0) m.cd -= dt;
    const sp = Math.hypot(m.vx, m.vy); if (sp === 0) continue;
    m.x += m.vx * dt; m.y += m.vy * dt;
    const km = (m.kind === 'boss' && m.phase > 0) ? 1 : (MON[m.kind].kMul || 1);
    const tt = typeAt(s, m.x, m.y);
    const fr = km * (tt === T_ICE ? T.iceK : tt === T_THORN ? T.thornK : 1) * late;
    let ns = sp * Math.exp(-T.monK * fr * dt) - T.monDecel * fr * dt; if (ns < 0) ns = 0;
    m.vx *= ns / sp; m.vy *= ns / sp;
    if (canFallHole(m) && tt === T_HOLE) kill(sh, m, 'hole');
  }
  for (const p of s.props) if (p.cd > 0) p.cd -= dt;
  const banners = bannersOf(s);
  // 法器-妖
  for (const b of sh.balls) {
    if (!b.alive || fliesOver(b)) continue;
    const D = ITEMS[b.item];
    for (const m of mons) {
      if (m.dead || m.under) continue;
      const [qx, qy, cr] = closest(b, m.x, m.y);
      let dx = m.x - qx, dy = m.y - qy; const rr = cr + m.r, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      if (isAir(m)) { // 蝠：只吃直接命中
        if (m.cd <= 0) { m.last = 1; m.cd = 0.3; hurt(sh, m, Math.max(1, b.dmg)); }
        if (D.trigger === 'blast') { trigger(sh, b, null, banners); break; }
        continue;
      }
      const d = Math.sqrt(d2); if (d > 0.01) { dx /= d; dy /= d; } else { dx = 0; dy = -1; }
      if (sh.ev.firstHitT < 0) { sh.ev.firstHitT = sh.t; sh.ev.firstHitId = m.id; }
      if (sh.track && sh.track.hitId < 0) { sh.track.hitId = m.id; sh.track.until += sh.t; sh.track.ball.push(b.x, b.y); sh.track.hit.push(m.x, m.y); }
      if (D.trigger) { if (m.last === 0) m.last = 1; trigger(sh, b, m, banners); break; }
      if (D.pierce) {
        if (m.cd <= 0) {
          m.last = 1; hurt(sh, m, MON[m.kind].m < 1 ? b.dmg : b.dmg - 1); m.cd = 0.3; b.hits++; // 飞剑：轻妖（质量<1）吃满伤，其余少 1
          // 削过：沿剑身法向把妖拨向它所在的一侧
          if (!anchored(banners, m)) { const side = (m.x - b.x) * -b.uy + (m.y - b.y) * b.ux >= 0 ? 1 : -1; m.vx += -b.uy * side * T.swordKnock; m.vy += b.ux * side * T.swordKnock; capSpeed(s, m, b); }
          if (b.hits >= s.ip.sword.pierce) { b.alive = false; break; }
        }
        continue;
      }
      const o = rr - d;
      if (anchored(banners, m)) {
        b.x -= dx * o; b.y -= dy * o;
        const vn = b.vx * dx + b.vy * dy;
        if (vn > 0) { b.vx -= (1 + b.e) * vn * dx; b.vy -= (1 + b.e) * vn * dy; sh.ev.bounces++; b.hits++; if (m.last === 0) m.last = 1; }
        continue;
      }
      const wa = m.m / (b.m + m.m);
      b.x -= dx * o * wa; b.y -= dy * o * wa; m.x += dx * o * (1 - wa); m.y += dy * o * (1 - wa);
      const rvn = (m.vx - b.vx) * dx + (m.vy - b.vy) * dy;
      if (rvn < 0) {
        const j = -(1 + b.e) * rvn / (1 / b.m + 1 / m.m);
        const boost = sh.firstDone ? 1 : T.firstBoost; sh.firstDone = true;
        b.vx -= j / b.m * dx; b.vy -= j / b.m * dy; m.vx += boost * j / m.m * dx; m.vy += boost * j / m.m * dy;
        capSpeed(s, m, b);
        if (b.heavy && -rvn > 200) breakArmor(sh, m);
        m.last = 1; b.hits++; sh.ev.bounces++;
        if (b.dmg > 0 && m.cd <= 0) { hurt(sh, m, b.dmg); m.cd = 0.15; }
        chainBlast(sh, m, banners);
      }
    }
  }
  // 妖-妖（地面妖）
  for (let i = 0; i < mons.length; i++) {
    const a = mons[i]; if (a.dead || a.under || isAir(a)) continue;
    for (let j = i + 1; j < mons.length; j++) {
      const c = mons[j]; if (c.dead || c.under || isAir(c)) continue;
      let dx = c.x - a.x, dy = c.y - a.y; const rr = a.r + c.r, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01; dx /= d; dy /= d;
      const aA = anchored(banners, a), cA = anchored(banners, c), o = rr - d;
      if (aA && cA) continue;
      if (aA) { c.x += dx * o; c.y += dy * o; } else if (cA) { a.x -= dx * o; a.y -= dy * o; }
      else { const wa = c.m / (a.m + c.m); a.x -= dx * o * wa; a.y -= dy * o * wa; c.x += dx * o * (1 - wa); c.y += dy * o * (1 - wa); }
      const rvn = (c.vx - a.vx) * dx + (c.vy - a.vy) * dy;
      if (rvn >= 0) continue;
      const e = T.monE;
      const sa = a.vx * a.vx + a.vy * a.vy, sc = c.vx * c.vx + c.vy * c.vy;
      if (aA) { c.vx -= (1 + e) * rvn * dx; c.vy -= (1 + e) * rvn * dy; }
      else if (cA) { a.vx += (1 + e) * rvn * dx; a.vy += (1 + e) * rvn * dy; }
      else { const jn = -(1 + e) * rvn / (1 / a.m + 1 / c.m); a.vx -= jn / a.m * dx; a.vy -= jn / a.m * dy; c.vx += jn / c.m * dx; c.vy += jn / c.m * dy; }
      (sa < sc ? a : c).last = 2;
      if (-rvn > T.crashV) for (const x of [a, c]) if (!x.dead) crash(sh, x);
      if (-rvn > 60) { chainBlast(sh, a, banners); chainBlast(sh, c, banners); }
    }
  }
  // 障碍：钟（圆柱）、石块（方块）；旗不挡
  for (const p of s.props) {
    if (p.ttl <= 0 || p.kind === 'flag') continue;
    const box = p.kind === 'rock';
    const near = (x: number, y: number): [number, number] => box ? [Math.max(p.x - p.r, Math.min(p.x + p.r, x)), Math.max(p.y - p.r, Math.min(p.y + p.r, y))] : [p.x, p.y];
    const pr = box ? 0 : p.r;
    for (const m of mons) {
      if (m.dead || m.under || isAir(m)) continue;
      const [qx, qy] = near(m.x, m.y);
      let dx = m.x - qx, dy = m.y - qy; const d = Math.hypot(dx, dy) || 0.01, o = m.r + pr - d; if (o <= 0) continue;
      dx /= d; dy /= d; m.x += dx * o; m.y += dy * o;
      const vn = m.vx * dx + m.vy * dy;
      if (vn < 0) {
        if (MON[m.kind].smash && -vn > T.crashV * 0.5) { p.ttl = 0; sh.fx.push({ k: 'smash', x: p.x, y: p.y, t: sh.t }); }
        else if (-vn > T.crashV * 1.3) crash(sh, m);
        if (-vn > 120) ring(sh, p, banners);
        m.vx -= 1.6 * vn * dx; m.vy -= 1.6 * vn * dy; if (m.last === 0) m.last = 2;
      }
    }
    if (p.ttl <= 0) continue;
    for (const b of sh.balls) {
      if (!b.alive || fliesOver(b)) continue;
      const [qx, qy, cr] = closest(b, ...near(b.x, b.y));
      const [px2, py2] = near(qx, qy);
      let dx = qx - px2, dy = qy - py2; const d = Math.hypot(dx, dy) || 0.01, o = cr + pr - d; if (o <= 0) continue;
      if (ITEMS[b.item].trigger) { trigger(sh, b, null, banners); continue; }
      dx /= d; dy /= d; b.x += dx * o; b.y += dy * o;
      const vn = b.vx * dx + b.vy * dy;
      if (vn < 0) { const e = Math.max(b.e, 0.5); b.vx -= (1 + e) * vn * dx; b.vy -= (1 + e) * vn * dy; bounced(s, b); if (-vn > 120) ring(sh, p, banners); }
    }
  }
  // 岩壁、缺口、桥头
  for (const m of mons) {
    if (m.dead || m.under) continue;
    if (isAir(m)) { m.x = Math.max(B.x0 + m.r, Math.min(B.x1 - m.r, m.x)); if (m.y < B.y0 - 6) m.y = B.y0 - 6; continue; }
    for (const side of ['L', 'R'] as const) {
      const over = side === 'L' ? B.x0 - (m.x - m.r) : (m.x + m.r) - B.x1; if (over <= 0) continue;
      const out = side === 'L' ? m.x < B.x0 - 2 : m.x > B.x1 + 2;
      if (wallBroken(s, side, m.y)) { if (out) kill(sh, m, 'fall'); continue; }
      const vn = side === 'L' ? -m.vx : m.vx;
      if (vn > T.crashV) {
        const big = m.kind === 'golem' || m.kind === 'boss';
        crash(sh, m);
        if (damageWall(sh, side, rowOf(s, m.y), big ? 2 : 1)) continue; // 撞塌了：不反弹，继续飞出
      }
      m.x = side === 'L' ? B.x0 + m.r : B.x1 - m.r;
      if (vn > 0) { m.vx = -m.vx * T.railE; if (m.last === 0) m.last = 2; }
    }
    if (m.y < B.y0 - 6) { m.y = B.y0 - 6; if (m.vy < 0) m.vy = 0; }
  }
  let active = false;
  for (const b of sh.balls) {
    if (!b.alive) continue;
    const e = Math.max(b.e, 0.6), ex = extX(b), ey = extY(b);
    for (const side of ['L', 'R'] as const) {
      const over = side === 'L' ? B.x0 - (b.x - ex) : (b.x + ex) - B.x1; if (over <= 0 || !b.alive) continue;
      if (wallBroken(s, side, b.y)) { if (side === 'L' ? b.x < B.x0 - 2 : b.x > B.x1 + 2) { b.alive = false; sh.ev.lostBalls++; } continue; }
      if ((side === 'L' ? b.vx < 0 : b.vx > 0) && hitWall(sh, b, side, bannersOf(s))) continue;
      if (!b.alive) continue;
      b.x = side === 'L' ? B.x0 + ex : B.x1 - ex;
      if (side === 'L' ? b.vx < 0 : b.vx > 0) { b.vx = -b.vx * e; b.ux = -b.ux; bounced(s, b); }
    }
    if (!b.alive) continue;
    if (b.y - ey < B.y0) {
      if (ITEMS[b.item].trigger) { trigger(sh, b, null, banners); continue; }
      b.y = B.y0 + ey; if (b.vy < 0) { b.vy = -b.vy * e; b.uy = -b.uy; bounced(s, b); }
    }
    if (b.y > LAUNCH.y + 14 && b.vy > 0) { b.alive = false; continue; }
    if (fliesOver(b) && b.dist >= s.ip.cone.range && b.y < B.y1) { trigger(sh, b, null, banners); continue; } // 落星锥到射程落下
    if (Math.hypot(b.vx, b.vy) < T.ballStopV || sh.t > 4.5) { stop(sh, b, banners); continue; }
    active = true;
  }
  if (sh.track && sh.track.hitId < 0 && sh.balls[0]?.alive && (Math.round(sh.t / dt) % 3 === 0)) sh.track.ball.push(sh.balls[0].x, sh.balls[0].y);
  if (sh.track && sh.track.hitId >= 0 && sh.t <= sh.track.until) {
    const m = mons.find(o => o.id === sh.track!.hitId);
    if (m && !m.dead && (Math.round(sh.t / dt) % 3 === 0)) sh.track.hit.push(m.x, m.y);
  }
  if (!active) for (const m of mons) if (!m.dead && (m.vx * m.vx + m.vy * m.vy) > 100) { active = true; break; }
  return active && sh.t < T.shotMaxT;
}

/** 结算：崖边失足、坠洞、清除死妖、速度清零；返回本掷事件。 */
export function endShot(sh: Shot): ShotEvents {
  const s = sh.s, B = s.bridge;
  for (const m of s.mons) {
    if (m.dead || m.last === 0 || m.under || isAir(m) || MON[m.kind].noSlip) continue;
    const sd = s.slip;
    if ((m.x - m.r < B.x0 + sd && wallBroken(s, 'L', m.y)) || (m.x + m.r > B.x1 - sd && wallBroken(s, 'R', m.y))) kill(sh, m, 'fall', true);
  }
  checkHoles(sh);
  for (const m of s.mons) if (!m.dead && m.last !== 0 && canFallHole(m) && nearHole(s, m)) kill(sh, m, 'hole', true); // 洞边失足
  s.mons = s.mons.filter(m => !m.dead);
  s.props = s.props.filter(p => p.ttl > 0);
  for (const m of s.mons) { m.vx = 0; m.vy = 0; m.last = 0; m.cd = 0; m.zap = false; }
  const T = s.tune; sh.ev.simT = sh.t; sh.ev.showT = sh.t <= T.ffT ? sh.t : T.ffT + (sh.t - T.ffT) / T.ffRate;
  return sh.ev;
}

/** 一次完成整掷（不推进回合）。 */
export function runShot(s: GameState, item: ItemId, angleDeg: number, opts: { ult?: boolean; track?: boolean; trackWindow?: number } = {}) {
  const sh = beginShot(s, item, angleDeg, opts);
  let n = 0; while (stepShot(sh) && n++ < 2000);
  const ev = endShot(sh);
  return { ev, shot: sh };
}

export const ULT_NAME = (s: GameState) => GONGFA[s.gongfa].ult;
