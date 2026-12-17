// 单掷物理：固定步长 120Hz 的 2D 圆形刚体。纯函数式数据（Shot/GameState 均为普通对象），不碰 DOM、不用随机。
import { BOSS_P2, DT, GONGFA, ITEMS, LAUNCH, MON, type ItemId } from './defs.js';
import type { Ball, GameState, Mon, Shot, ShotEvents } from './types.js';
import type { Gap } from './level.js';

export function inGap(gaps: Gap[], y: number) { for (const g of gaps) if (y >= g[0] && y <= g[1]) return true; return false; }
export function onIce(s: GameState, x: number, y: number) {
  for (const o of s.ice) { const dx = x - o.x, dy = y - o.y; if (dx * dx + dy * dy < o.r * o.r) return true; }
  return false;
}
const has = (s: GameState, x: string) => (s.xinfa as string[]).includes(x);
export const isAir = (m: Mon) => !!MON[m.kind].air;

export function slipDistance(s: GameState, m: Mon) {
  return s.slip + (has(s, 'yafeng') ? 16 : 0) + (s.ice.length && onIce(s, m.x, m.y) ? 8 : 0);
}

function emptyEvents(): ShotEvents {
  return { kills: 0, falls: 0, hpKills: 0, slips: 0, direct: 0, chain: 0, dmg: 0, zaps: 0, dragged: 0, armor: 0, bounces: 0,
    firstHitT: -1, firstHitId: -1, lostBalls: 0, simT: 0, showT: 0 };
}

function makeBall(item: ItemId, angleDeg: number, speedMul: number, massMul: number, id: number): Ball {
  const d = ITEMS[item], a = angleDeg * Math.PI / 180, m = d.m * massMul;
  return { item, id, x: LAUNCH.x, y: LAUNCH.y, vx: Math.sin(a) * d.v * speedMul, vy: -Math.cos(a) * d.v * speedMul,
    r: d.r, m, e: d.e, k: d.k, dmg: d.dmg, alive: true, child: false, used: false, echo: false, heavy: m >= 4, hits: 0, hone: 0 };
}

/** 开始一掷。ult=true 用功法绝技（掷石诀：质量×3；连珠手：三连）。 */
export function beginShot(s: GameState, item: ItemId, angleDeg: number, opts: { ult?: boolean; track?: boolean; trackWindow?: number } = {}): Shot {
  for (const m of s.mons) { m.vx = 0; m.vy = 0; m.last = 0; m.cd = 0; m.zap = false; m.dead = false; }
  const sh: Shot = { s, balls: [], pending: [], t: 0, firstDone: false, ev: emptyEvents(), fx: [],
    track: opts.track ? { ball: [LAUNCH.x, LAUNCH.y], hitId: -1, hit: [], hitFate: 'stay', until: opts.trackWindow ?? 99 } : null };
  if (s.gongfa === 'beads') {
    const n = opts.ult ? 3 : 2;
    for (let i = 0; i < n; i++) { const b = makeBall(item, angleDeg, 0.8, 1, i); if (i === 0) sh.balls.push(b); else sh.pending.push({ at: 0.2 * i, ball: b }); }
  } else sh.balls.push(makeBall(item, angleDeg, 1, opts.ult ? 3 : 1, 0));
  return sh;
}

function kill(sh: Shot, m: Mon, cause: 'fall' | 'hp', slip = false) {
  if (m.dead) return;
  const s = sh.s; m.dead = true; s.kills++; sh.ev.kills++;
  if (cause === 'fall') { s.falls++; sh.ev.falls++; if (slip) sh.ev.slips++; } else sh.ev.hpKills++;
  if (m.last === 1) sh.ev.direct++; else sh.ev.chain++;
  sh.fx.push({ k: slip ? 'slip' : cause, x: m.x, y: m.y, t: sh.t, kind: m.kind });
  if (sh.track && sh.track.hitId === m.id) sh.track.hitFate = cause === 'fall' ? 'fall' : 'die';
  if (cause === 'fall') {
    for (const t of s.tethers) {
      if (t.a !== m.id && t.b !== m.id) continue;
      const p = s.mons.find(o => o.id === (t.a === m.id ? t.b : t.a));
      if (!p || p.dead) continue;
      if (p.m <= m.m * s.tune.tetherMassRatio) { if (p.last === 0) p.last = 2; sh.ev.dragged++; kill(sh, p, 'fall'); }
      else { const dir = m.x < (s.bridge.x0 + s.bridge.x1) / 2 ? -1 : 1, v = 300 * Math.sqrt(m.m / p.m); p.vx += dir * v; p.vy += Math.sign(m.y - p.y) * v * 0.3; if (p.last === 0) p.last = 2; }
    }
  }
}

/** 撞击伤害：冰面上的妖冰脆。 */
function crash(sh: Shot, m: Mon) {
  const s = sh.s; hurt(sh, m, s.ice.length && onIce(s, m.x, m.y) ? s.tune.iceBrittle : 1);
}

function hurt(sh: Shot, m: Mon, d: number) {
  if (m.dead || d <= 0) return;
  if (m.kind === 'boss') return; // 石傀王不吃伤害：一阶段只能破甲，二阶段须推下崖
  m.hp -= d; sh.ev.dmg += d;
  if (m.hp <= 0) kill(sh, m, 'hp');
}

function breakArmor(sh: Shot, m: Mon) {
  if (m.kind !== 'boss' || m.armor <= 0 || m.cd > 0) return;
  m.armor--; m.cd = 0.3; sh.ev.armor++; sh.fx.push({ k: 'armor', x: m.x, y: m.y, t: sh.t });
  if (m.armor === 0) { m.phase = 1; m.m = BOSS_P2.m; }
}

function zap(sh: Shot, m: Mon) {
  if (m.dead || m.zap) return;
  const s = sh.s; m.zap = true; m.charged = Math.max(m.charged, 2); sh.ev.zaps++;
  sh.fx.push({ k: 'zap', x: m.x, y: m.y, t: sh.t });
  hurt(sh, m, isAir(m) ? 1 : s.tune.zapDmg);
  const R = s.tune.arcR;
  for (const o of s.mons) {
    if (o === m || o.dead || o.zap) continue;
    if (!(o.charged > 0 || isAir(o))) continue;
    const dx = o.x - m.x, dy = o.y - m.y;
    if (dx * dx + dy * dy < R * R) { sh.fx.push({ k: 'zap', x: m.x, y: m.y, x2: o.x, y2: o.y, t: sh.t }); zap(sh, o); }
  }
}

function bannersOf(s: GameState) { let out: Mon[] | null = null; for (const m of s.mons) if (m.kind === 'banner' && !m.dead) (out ??= []).push(m); return out; }
function anchored(banners: Mon[] | null, m: Mon) {
  if (!banners || m.kind === 'banner' || m.kind === 'boss') return false;
  for (const b of banners) { const R = MON.banner.aura! + m.r, dx = m.x - b.x, dy = m.y - b.y; if (dx * dx + dy * dy < R * R) return true; }
  return false;
}
function capSpeed(s: GameState, m: Mon, b: Ball | null) {
  const cap = MON[m.kind].ballCap;
  if (!cap || (b && b.heavy) || (m.kind === 'boss' && m.phase > 0)) return;
  if (s.tune.iceUnanchor && m.kind !== 'boss' && s.ice.length && onIce(s, m.x, m.y)) return;
  const sp = Math.hypot(m.vx, m.vy); if (sp > cap) { m.vx *= cap / sp; m.vy *= cap / sp; }
}

function explode(sh: Shot, b: Ball, banners: Mon[] | null) {
  const s = sh.s, T = s.tune;
  blast(sh, b.x, b.y, T.blastR, T.blastJ, banners, true);
  // 收割件吃状态①：爆炸波及石墩 → 碎墩崩石，墩旁的妖再吃一次小爆
  for (const p of s.pillars) {
    if (p.ttl <= 0 || Math.hypot(p.x - b.x, p.y - b.y) > T.blastR + p.r) continue;
    p.ttl = 0; sh.fx.push({ k: 'boom', x: p.x, y: p.y, t: sh.t });
    blast(sh, p.x, p.y, T.shardR, T.blastJ * 0.8, banners, false);
  }
  sh.fx.push({ k: 'boom', x: b.x, y: b.y, t: sh.t });
  b.alive = false;
}

function blast(sh: Shot, x: number, y: number, R: number, J0: number, banners: Mon[] | null, main: boolean) {
  const s = sh.s, T = s.tune;
  const burned = new Set<number>();
  for (const m of s.mons) {
    if (m.dead) continue;
    let dx = m.x - x, dy = m.y - y; const d = Math.hypot(dx, dy) || 0.01;
    if (d > R + m.r) continue;
    dx /= d; dy /= d;
    if (isAir(m)) { m.last = 1; hurt(sh, m, 1); continue; }
    if (!anchored(banners, m)) { const J = J0 * (1 - 0.5 * Math.min(1, d / R)); m.vx += dx * J / m.m; m.vy += dy * J / m.m; capSpeed(s, m, null); }
    m.last = 1;
    if (m.charged > 0) zap(sh, m);
    if (main && s.tethers.some(t => t.a === m.id || t.b === m.id)) burned.add(m.id);
    if (MON[m.kind].blastProof) continue; // 石傀石皮：爆炸推不动也炸不伤
    if (d < (main ? T.blastDmgR : R) + m.r) hurt(sh, m, 1);
  }
  // 收割件吃状态②：火烧连索——爆炸碰到带索妖，整张索网都烧伤
  if (burned.size && T.ropeBurn > 0) {
    const net = new Set(burned); let grew = true;
    while (grew) { grew = false; for (const t of s.tethers) { if (net.has(t.a) !== net.has(t.b)) { net.add(t.a); net.add(t.b); grew = true; } } }
    for (const m of s.mons) if (net.has(m.id) && !m.dead) { hurt(sh, m, T.ropeBurn); sh.fx.push({ k: 'zap', x: m.x, y: m.y, t: sh.t }); }
  }
}

function tie(sh: Shot, m: Mon) {
  const s = sh.s, cand: { o: Mon; d: number }[] = [];
  for (const o of s.mons) {
    if (o === m || o.dead || isAir(o) || o.kind === 'boss') continue;
    const d = Math.hypot(o.x - m.x, o.y - m.y); if (d < s.tune.tetherR) cand.push({ o, d });
  }
  cand.sort((a, b) => a.d - b.d);
  for (const { o, d } of cand.slice(0, s.tune.tetherLinks)) { s.tethers.push({ a: m.id, b: o.id, L: d + 12 }); sh.fx.push({ k: 'tether', x: m.x, y: m.y, x2: o.x, y2: o.y, t: sh.t }); }
}

/** 推进一步；返回 false 表示本掷演出结束。 */
export function stepShot(sh: Shot): boolean {
  const s = sh.s, T = s.tune, dt = DT, B = s.bridge, mons = s.mons;
  sh.t += dt;
  for (let i = sh.pending.length - 1; i >= 0; i--) if (sh.pending[i].at <= sh.t) { sh.balls.push(sh.pending[i].ball); sh.pending.splice(i, 1); }
  const late = sh.t > T.lateT ? 1 + (sh.t - T.lateT) * T.lateK : 1;
  const thin = has(s, 'bobing') ? 0.55 : 1;
  const iceOn = s.ice.length > 0;
  // 积分
  for (const b of sh.balls) {
    if (!b.alive) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    const ic = iceOn && onIce(s, b.x, b.y) ? (b.item === 'seal' ? T.sealIceK : 0.6) : 1;
    const f = Math.exp(-b.k * thin * ic * late * dt); b.vx *= f; b.vy *= f;
  }
  for (const m of mons) {
    if (m.dead) continue;
    if (m.cd > 0) m.cd -= dt;
    const sp = Math.hypot(m.vx, m.vy); if (sp === 0) continue;
    m.x += m.vx * dt; m.y += m.vy * dt;
    const km = (m.kind === 'boss' && m.phase > 0) ? 1 : (MON[m.kind].kMul || 1);
    const ic = iceOn && onIce(s, m.x, m.y) ? T.iceK : 1;
    const fr = km * thin * ic * late;
    let ns = sp * Math.exp(-T.monK * fr * dt) - T.monDecel * fr * dt; if (ns < 0) ns = 0;
    m.vx *= ns / sp; m.vy *= ns / sp;
  }
  const banners = bannersOf(s);
  // 球-妖
  for (const b of sh.balls) {
    if (!b.alive) continue;
    const D = ITEMS[b.item];
    for (const m of mons) {
      if (m.dead) continue;
      let dx = m.x - b.x, dy = m.y - b.y; const rr = b.r + m.r, d2 = dx * dx + dy * dy;
      if (isAir(m)) {
        if (D.charge && m.charged < 3 && d2 < (rr + 14) * (rr + 14)) { m.charged = 3; sh.fx.push({ k: 'zap', x: m.x, y: m.y, t: sh.t }); }
        else if (D.explode && !b.used && d2 < rr * rr) { b.used = true; explode(sh, b, banners); break; }
        continue;
      }
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01; dx /= d; dy /= d;
      if (sh.ev.firstHitT < 0) { sh.ev.firstHitT = sh.t; sh.ev.firstHitId = m.id; }
      if (sh.track && sh.track.hitId < 0) { sh.track.hitId = m.id; sh.track.until += sh.t; sh.track.ball.push(b.x, b.y); sh.track.hit.push(m.x, m.y); }
      if (D.explode && !b.used) { b.used = true; explode(sh, b, banners); break; }
      if (m.charged > 0 && !m.zap && !D.charge) { m.last = 1; zap(sh, m); if (m.dead) continue; }
      if (D.charge) {
        // 铺垫件：挂雷/续雷，不放电；leiPierce 时穿过不推（碎而不推）
        if (m.charged < 3) { m.charged = 3; sh.fx.push({ k: 'zap', x: m.x, y: m.y, t: sh.t }); }
        if (T.leiPierce) { if (m.last === 0) m.last = 1; continue; }
      }
      if (D.pierce) { if (m.cd <= 0) { m.last = 1; hurt(sh, m, b.dmg); m.cd = 0.3; b.hits++; } continue; }
      if (D.ice && !b.used) { b.used = true; s.ice.push({ x: m.x, y: m.y, r: T.iceR, ttl: 3 }); sh.fx.push({ k: 'ice', x: m.x, y: m.y, t: sh.t }); if (T.iceShatter) { m.last = 1; b.alive = false; break; } }
      if (D.tether && !b.used && m.m <= 1.05) { b.used = true; tie(sh, m); }
      const o = rr - d;
      if (anchored(banners, m)) {
        b.x -= dx * o; b.y -= dy * o;
        const vn = b.vx * dx + b.vy * dy;
        if (vn > 0) { b.vx -= (1 + b.e) * vn * dx; b.vy -= (1 + b.e) * vn * dy; sh.ev.bounces++; b.hits++; if (m.last === 0) m.last = 1; if (b.dmg > 0 && m.cd <= 0) { hurt(sh, m, b.dmg); m.cd = 0.15; } }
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
        if (b.heavy && -rvn > 200) { breakArmor(sh, m); if (m.kind !== 'boss' && iceOn && onIce(s, m.x, m.y) && m.cd <= 0) { crash(sh, m); m.cd = 0.15; } }
        m.last = 1; b.hits++; sh.ev.bounces++;
        const iced = iceOn && m.kind !== 'boss' && onIce(s, m.x, m.y) ? 1 : 0; // 冰裂：冰上妖被球撞伤 1
        if ((b.dmg > 0 || iced) && m.cd <= 0) { hurt(sh, m, b.dmg + iced); m.cd = 0.15; }
        if (D.split && !b.child && !b.used) {
          b.used = true;
          const sp = Math.hypot(b.vx, b.vy) || 1, base = Math.atan2(b.vy, b.vx), v0 = Math.max(sp, D.v * 0.75);
          b.vx = Math.cos(base) * v0; b.vy = Math.sin(base) * v0;
          for (const da of [-0.6, 0.6]) sh.balls.push({ ...b, id: sh.balls.length + 10, child: true, used: true, vx: Math.cos(base + da) * v0, vy: Math.sin(base + da) * v0 });
        }
      }
    }
  }
  // 妖-妖
  for (let i = 0; i < mons.length; i++) {
    const a = mons[i]; if (a.dead || isAir(a)) continue;
    for (let j = i + 1; j < mons.length; j++) {
      const c = mons[j]; if (c.dead || isAir(c)) continue;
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
      if (a.charged > 0 && !c.zap) zap(sh, c);
      if (c.charged > 0 && !a.zap) zap(sh, a);
      if (-rvn > T.crashV) {
        for (const x of [a, c]) { if (x.dead) continue; if (x.kind === 'boss') breakArmor(sh, x); else if (x.cd <= 0) { crash(sh, x); x.cd = 0.15; } }
      }
    }
  }
  // 缚妖索
  for (const t of s.tethers) {
    const a = mons.find(o => o.id === t.a), c = mons.find(o => o.id === t.b);
    if (!a || !c || a.dead || c.dead) continue;
    let dx = c.x - a.x, dy = c.y - a.y; const d = Math.hypot(dx, dy) || 0.01; if (d <= t.L) continue;
    dx /= d; dy /= d; const o = d - t.L, wa = c.m / (a.m + c.m);
    a.x += dx * o * wa; a.y += dy * o * wa; c.x -= dx * o * (1 - wa); c.y -= dy * o * (1 - wa);
    const vn = (c.vx - a.vx) * dx + (c.vy - a.vy) * dy;
    if (vn > 0) { const jn = vn / (1 / a.m + 1 / c.m); a.vx += jn / a.m * dx; a.vy += jn / a.m * dy; c.vx -= jn / c.m * dx; c.vy -= jn / c.m * dy; if (a.last === 0) a.last = 2; if (c.last === 0) c.last = 2; }
  }
  // 石墩
  if (s.pillars.length) {
    const quake = has(s, 'yuzhen'), echo = has(s, 'huixiang');
    for (const p of s.pillars) {
      if (p.ttl <= 0) continue;
      for (const m of mons) {
        if (m.dead || isAir(m)) continue;
        let dx = m.x - p.x, dy = m.y - p.y; const d = Math.hypot(dx, dy) || 0.01, o = m.r + p.r - d; if (o <= 0) continue;
        dx /= d; dy /= d; m.x += dx * o; m.y += dy * o;
        const vn = m.vx * dx + m.vy * dy;
        if (vn < 0) {
          if (-vn > T.crashV * (quake ? 1 : T.pillarSlam) && m.cd <= 0) { if (m.kind === 'boss') breakArmor(sh, m); else crash(sh, m); m.cd = 0.15; }
          m.vx -= 1.6 * vn * dx; m.vy -= 1.6 * vn * dy; if (m.last === 0) m.last = 2;
        }
      }
      for (const b of sh.balls) {
        if (!b.alive) continue;
        let dx = b.x - p.x, dy = b.y - p.y; const d = Math.hypot(dx, dy) || 0.01, o = b.r + p.r - d; if (o <= 0) continue;
        dx /= d; dy /= d; b.x += dx * o; b.y += dy * o;
        const vn = b.vx * dx + b.vy * dy;
        if (vn < 0) { const e = Math.max(b.e, T.pillarE); b.vx -= (1 + e) * vn * dx; b.vy -= (1 + e) * vn * dy; b.vx *= T.pillarBoost; b.vy *= T.pillarBoost; if (echo && !b.echo) { b.echo = true; b.dmg += 1; } if (ITEMS[b.item].pierce && b.hone < T.pillarHone) { b.hone++; b.dmg += 1; } }
      }
    }
  }
  // 栏杆、缺口、桥头
  const R = s.rails;
  for (const m of mons) {
    if (m.dead) continue;
    if (isAir(m)) { m.x = Math.max(B.x0 + m.r, Math.min(B.x1 - m.r, m.x)); if (m.y < B.y0 - 6) m.y = B.y0 - 6; continue; }
    if (m.x - m.r < B.x0) {
      if (inGap(R.L, m.y)) { if (m.x < B.x0 - 2) { kill(sh, m, 'fall'); continue; } }
      else { m.x = B.x0 + m.r; if (m.vx < 0) { m.vx = -m.vx * T.railE; if (m.last === 0) m.last = 2; } }
    } else if (m.x + m.r > B.x1) {
      if (inGap(R.R, m.y)) { if (m.x > B.x1 + 2) { kill(sh, m, 'fall'); continue; } }
      else { m.x = B.x1 - m.r; if (m.vx > 0) { m.vx = -m.vx * T.railE; if (m.last === 0) m.last = 2; } }
    }
    if (m.y < B.y0 - 6) { m.y = B.y0 - 6; if (m.vy < 0) m.vy = 0; }
  }
  const echo = has(s, 'huixiang');
  let active = sh.pending.length > 0;
  for (const b of sh.balls) {
    if (!b.alive) continue;
    const e = Math.max(b.e, 0.6);
    let bounced = false;
    if (b.x - b.r < B.x0) {
      if (inGap(R.L, b.y)) { if (b.x < B.x0 - 2) { b.alive = false; sh.ev.lostBalls++; continue; } }
      else { b.x = B.x0 + b.r; if (b.vx < 0) { b.vx = -b.vx * e; bounced = true; } }
    } else if (b.x + b.r > B.x1) {
      if (inGap(R.R, b.y)) { if (b.x > B.x1 + 2) { b.alive = false; sh.ev.lostBalls++; continue; } }
      else { b.x = B.x1 - b.r; if (b.vx > 0) { b.vx = -b.vx * e; bounced = true; } }
    }
    if (b.y - b.r < B.y0) { b.y = B.y0 + b.r; if (b.vy < 0) { b.vy = -b.vy * e; bounced = true; } }
    if (bounced && echo && !b.echo) { b.echo = true; b.dmg += 1; }
    if (b.y > LAUNCH.y + 14 && b.vy > 0) { b.alive = false; continue; }
    if (Math.hypot(b.vx, b.vy) < T.ballStopV || sh.t > 4.5) {
      const stay = ITEMS[b.item].stay;
      if (stay && b.y < B.y1 - 30 && b.y > B.y0) { s.pillars.push({ x: b.x, y: b.y, r: b.r, ttl: stay + (has(s, 'yuzhen') ? 1 : 0) }); sh.fx.push({ k: 'pillar', x: b.x, y: b.y, t: sh.t }); }
      b.alive = false; continue;
    }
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

/** 结算：崖边失足、清除死妖、速度清零；返回本掷事件。 */
export function endShot(sh: Shot): ShotEvents {
  const s = sh.s, B = s.bridge, R = s.rails;
  for (const m of s.mons) {
    if (m.dead || m.last === 0 || isAir(m) || MON[m.kind].noSlip) continue;
    const sd = slipDistance(s, m);
    if ((m.x - m.r < B.x0 + sd && inGap(R.L, m.y)) || (m.x + m.r > B.x1 - sd && inGap(R.R, m.y))) kill(sh, m, 'fall', true);
  }
  s.mons = s.mons.filter(m => !m.dead);
  s.pillars = s.pillars.filter(p => p.ttl > 0);
  const alive = new Set(s.mons.map(m => m.id));
  s.tethers = s.tethers.filter(t => alive.has(t.a) && alive.has(t.b));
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
