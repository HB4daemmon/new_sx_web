// V5 bot 库：四种出手策略 × 三种出手模式，同一套内核。运行前先 npm run build:v5。
import * as C from '../../build/v5/core/index.js';
export { C };

export const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
export const pct = (a, p) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
export function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r()); }

const hitsAir = item => item === 'gourd' || item === 'lei';
/** 最近的「这颗能碰到」的妖（蝠只吃爆炸与雷，拿铜丸的人不会去瞄蝠）。 */
const nearestMon = (s, item) => { let b = null; for (const m of s.mons) { if (C.MON[m.kind].air && !hitsAir(item)) continue; if (!b || m.y > b.y) b = m; } return b; };
const targetable = (s, item) => s.mons.filter(m => !C.MON[m.kind].air || hitsAir(item));
const BIG = new Set(['golem', 'boss']);

/** 把「想掷的角」按模式变成「实际出手角」：A 加手抖；A+ 手抖后软吸；B 精确（点选无角度误差）。 */
function execute(s, item, intended, ctx, ult, exact = false) {
  if (ctx.mode === 'B' || exact) return C.clampAngle(intended);
  const raw = intended + gauss(ctx.rnd) * (ctx.jitter ?? 1.5);
  return C.assist(s, item, raw, C.assistWidth(ctx.mode), ult);
}

function wantUlt(s) {
  if (!C.ultReady(s)) return false;
  const B = s.bridge, mid = B.y0 + (B.y1 - B.y0) * 0.35;
  return s.mons.some(m => BIG.has(m.kind) && m.y > mid) || s.mons.length >= 9;
}

function itemsToTry(s, allowSwap) {
  const cur = C.currentItem(s), nx = C.nextItem(s);
  return allowSwap && nx && nx !== cur ? [[cur, false], [nx, true]] : [[cur, false]];
}

// —— 看线 bot 的「只看预览」评分 ——
function pathCrosses(s, pts, selfId) {
  let n = 0;
  for (const o of s.mons) {
    if (o.id === selfId) continue;
    for (let i = 0; i < pts.length; i += 2) { if (Math.hypot(pts[i] - o.x, pts[i + 1] - o.y) < o.r + 16) { n++; break; } }
  }
  return n;
}
function scorePreviewA(s, p) {
  if (p.hitId < 0) return -1;
  const m = s.mons.find(o => o.id === p.hitId); const B = s.bridge;
  const prog = (m.y - B.y0) / (B.y1 - B.y0), bounty = C.MON[m.kind].bounty;
  let v = 0.3 * prog * bounty;
  if (p.fate === 'fall') v += 2 + bounty; else if (p.fate === 'die') v += 1.5 + bounty * 0.6;
  v += 0.45 * pathCrosses(s, p.hit, m.id);
  return v;
}
/** B 模式只看 250ms 轨迹：按末速外推停点，判断是否出缺口（astra 的读盘法）。 */
function scorePreviewB(s, p) {
  if (p.hitId < 0) return -1;
  const m = s.mons.find(o => o.id === p.hitId), B = s.bridge, h = p.hit, n = h.length;
  const prog = (m.y - B.y0) / (B.y1 - B.y0), bounty = C.MON[m.kind].bounty;
  let v = 0.3 * prog * bounty;
  if (p.fate === 'fall') return v + 2 + bounty;
  if (p.fate === 'die') return v + 1.5 + bounty * 0.6;
  if (n >= 4) {
    const dx = h[n - 2] - h[n - 4], dy = h[n - 1] - h[n - 3], step = Math.hypot(dx, dy);
    const sp = step / (3 / 120); const len = sp / (s.tune.monK * (C.MON[m.kind].kMul || 1)) * 0.8;
    const ux = dx / (step || 1), uy = dy / (step || 1);
    const ex = h[n - 2] + ux * len, ey = h[n - 1] + uy * len;
    if ((ex - m.r < B.x0 && C.inGap(s.rails.L, ey)) || (ex + m.r > B.x1 && C.inGap(s.rails.R, ey))) v += 1.6 + bounty * 0.6;
    const ext = []; for (let k = 0; k <= 8; k++) ext.push(h[n - 2] + ux * len * k / 8, h[n - 1] + uy * len * k / 8);
    v += 0.45 * pathCrosses(s, h.concat(ext), m.id);
  }
  return v;
}

function candidatesA(s, item) {
  const out = [];
  for (const m of targetable(s, item)) {
    const opts = C.tapAngles(s, item, m.id); const c = opts[1].angle, off = opts[2].angle - c;
    for (const f of [-1, -0.5, 0, 0.5, 1]) out.push(C.clampAngle(c + f * off));
  }
  return out;
}

export const BOTS = {
  random(s, ctx) {
    const item = C.currentItem(s), ult = false;
    if (ctx.mode === 'B') { const ms = targetable(s, item); const mm = ms[Math.floor(ctx.rnd() * ms.length)]; const os = mm ? C.tapAngles(s, item, mm.id) : []; const o = os[Math.floor(ctx.rnd() * os.length)]; return { angle: o ? o.angle : 0, swap: false, ult }; }
    const raw = -70 + ctx.rnd() * 140;
    return { angle: C.assist(s, item, raw, C.assistWidth(ctx.mode), ult), swap: false, ult };
  },
  nearest(s, ctx) {
    let swap = false;
    if (ctx.bodyRule) { // 看体型：前排重傀多 → 用飞剑，否则用葫芦（只在两件都带时生效）
      const front = s.mons.filter(m => m.y > s.bridge.y0 + 150);
      const heavy = front.filter(m => BIG.has(m.kind)).length, light = front.length - heavy;
      const want = heavy * 2 >= light ? ctx.bodyRule.heavy : ctx.bodyRule.light;
      if (C.currentItem(s) !== want && C.nextItem(s) === want) swap = true;
    }
    const item = swap ? C.nextItem(s) : C.currentItem(s); const ult = wantUlt(s);
    const m = nearestMon(s, item); if (!m) return { angle: 0, swap, ult };
    const a = ctx.mode === 'B' ? C.tapAngles(s, item, m.id)[1].angle : C.angleTo(m.x, m.y);
    return { angle: execute(s, item, a, ctx, ult), swap, ult };
  },
  line(s, ctx) {
    const ult = wantUlt(s); let best = { v: -1e9, a: 0, swap: false, item: C.currentItem(s) };
    for (const [item, swap] of itemsToTry(s, true)) {
      if (ctx.mode === 'B') {
        for (const o of targetable(s, item).flatMap(m => C.tapAngles(s, item, m.id))) { const p = C.preview(s, item, o.angle, ult, 0.25); const v = scorePreviewB(s, p); if (v > best.v) best = { v, a: o.angle, swap, item }; }
      } else {
        for (const a of candidatesA(s, item)) { const p = C.preview(s, item, a, ult); const v = scorePreviewA(s, p); if (v > best.v) best = { v, a, swap, item }; }
      }
    }
    return { angle: execute(s, best.item, best.a, ctx, ult), swap: best.swap, ult };
  },
  oracle(s, ctx) {
    const ult = wantUlt(s); let best = { v: -1e9, a: 0, swap: false, item: C.currentItem(s) };
    const step = ctx.step || 1;
    for (const [item, swap] of itemsToTry(s, true)) {
      const angles = ctx.mode === 'B' ? C.tapOptions(s, item).map(o => o.angle) : (() => { const r = []; for (let a = -72; a <= 72 + 1e-9; a += step) r.push(a); return r; })();
      for (const a of angles) { const v = C.evalShot(s, item, a, ult).v; if (v > best.v) best = { v, a, swap, item }; }
    }
    return { angle: execute(s, best.item, best.a, ctx, ult), swap: best.swap, ult };
  },
  /** 两步前瞻（配合实验用）：这一掷 + 推进 + 下一掷最优，粗网格。 */
  planner(s, ctx) {
    const s1 = ctx.step1 || 6, s2 = ctx.step2 || 6; const ult = wantUlt(s);
    const grid = st => { const r = []; for (let a = -72; a <= 72 + 1e-9; a += st) r.push(a); return r; };
    let best = { v: -1e9, a: 0, swap: false, item: C.currentItem(s) };
    for (const [item, swap] of itemsToTry(s, true)) {
      for (const a of grid(s1)) {
        const r1 = C.evalShot(s, item, a, ult); const c = r1.c;
        if (swap) C.swap(c); C.consume(c);
        const rest = [C.currentItem(c), C.nextItem(c)].filter(Boolean);
        const g0 = c.gate; C.advance(c); const lost = g0 - c.gate;
        let b2 = -1e9;
        for (const it2 of new Set(rest)) for (const a2 of grid(s2)) { const v2 = C.evalShot(c, it2, a2).v; if (v2 > b2) b2 = v2; }
        const v = r1.v + 0.9 * b2 - 2 * lost;
        if (v > best.v) best = { v, a, swap, item };
      }
    }
    return { angle: execute(s, best.item, best.a, ctx, ult), swap: best.swap, ult };
  },
};

/**
 * 跑一整关。opts: { level, seed, items, gongfa, xinfa, mode, bot, step, rate, tune, pouchOrder, jitter, bodyRule }
 * 返回：胜负、回合、击杀/手、首掷与前三掷、每掷演出时长。
 */
export function playRun(opts) {
  const level = typeof opts.level === 'string' ? C.LEVELS[opts.level] : opts.level;
  const s = C.createGame({ level, seed: opts.seed, items: opts.items, gongfa: opts.gongfa, xinfa: opts.xinfa, rate: opts.rate, tune: opts.tune, pouchOrder: opts.pouchOrder });
  const ctx = { mode: opts.mode || 'A', rnd: C.mulberry(opts.seed * 7919 + 17), step: opts.step, jitter: opts.jitter, bodyRule: opts.bodyRule, step1: opts.step1, step2: opts.step2 };
  const bot = BOTS[opts.bot || 'nearest'];
  const per = []; let guard = 0;
  while (s.result === 'play' && guard++ < 60) {
    const d = bot(s, ctx);
    if (d.swap) C.swap(s);
    const item = C.currentItem(s);
    const k0 = s.kills, f0 = s.falls;
    const ev = C.throwNow(s, d.angle, d.ult);
    per.push({ item, kills: ev.kills, falls: ev.falls, simT: ev.simT, showT: ev.showT, hit: ev.firstHitT >= 0, ult: !!d.ult, k: s.kills - k0, f: s.falls - f0 });
  }
  const n = per.length || 1;
  return {
    seed: opts.seed, win: s.result === 'win', result: s.result, turns: per.length, kills: s.kills, falls: s.falls, gate: Math.max(0, s.gate),
    kpt: s.kills / n,
    first: per[0] ? { kill: per[0].kills > 0, fall: per[0].falls > 0, kills: per[0].kills } : null,
    zero3: per.slice(0, 3).every(p => p.kills === 0),
    showT: per.map(p => p.showT), simT: per.map(p => p.simT),
    items: per.map(p => p.item),
  };
}

/** 只测首掷（不跑整关），返回首掷事件。 */
export function firstShot(opts) {
  const level = typeof opts.level === 'string' ? C.LEVELS[opts.level] : opts.level;
  const s = C.createGame({ level, seed: opts.seed, items: opts.items, gongfa: opts.gongfa, xinfa: opts.xinfa, tune: opts.tune });
  const ctx = { mode: opts.mode || 'A', rnd: C.mulberry(opts.seed * 7919 + 17), step: opts.step, jitter: opts.jitter };
  const d = BOTS[opts.bot || 'nearest'](s, ctx); if (d.swap) C.swap(s);
  const ev = C.throwNow(s, d.angle, d.ult);
  return { kill: ev.kills > 0, fall: ev.falls > 0, kills: ev.kills, falls: ev.falls, showT: ev.showT };
}
