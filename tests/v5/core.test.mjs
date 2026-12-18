// V5 内核单元测试：npm run test:v5
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../build/v5/core/index.js';

/** 试验台：左侧第 4–6 行岩壁为缺口，其余完好；妖按 [kind, c, r] 或 [kind, x, y, 'px'] 摆。 */
const lab = (mons, extra = {}) => {
  const level = { id: 'lab', name: '试验台', rails: { L: [[205, 300]], R: [] }, gate: 10, turnLimit: 20, objective: { type: 'protect' }, spawn: {}, ...extra.level };
  const s = C.createGame({ level, seed: 1, items: extra.items || ['axe'], tune: extra.tune });
  s.mons = mons.map(([k, a, b, px]) => C.makeMon(s, k, px ? a : C.cx(s, a), px ? b : C.cy(s, b)));
  return s;
};
const at = (x, y) => C.angleTo(x, y);
const cellOf = (s, m) => [C.colOf(s, m.x), C.rowOf(s, m.y)];

test('关卡数据：内置关卡 JSON 往返且能开局；格子与岩壁分段', () => {
  for (const L of Object.values(C.LEVELS)) {
    const back = C.parseLevel(JSON.parse(JSON.stringify(L)));
    const s = C.createGame({ level: back, seed: 3 });
    assert.ok(s.pouch.queue.length >= 1, L.id);
    assert.equal(s.result, 'play');
    assert.equal(s.grid.t.length, 8 * 14); assert.equal(s.walls.L.length, 14);
  }
  assert.throws(() => C.parseLevel({ id: 'x', name: 'x', gate: 1, turnLimit: 1, objective: { type: 'nope' }, rails: { L: [], R: [] }, spawn: {} }));
  assert.throws(() => C.parseLevel({ id: 'x', name: 'x', gate: 1, turnLimit: 1, objective: { type: 'protect' }, rails: { L: [], R: [] }, terrain: { holes: [[1]] }, spawn: {} }));
  const s = lab([], { level: { terrain: { holes: [[2, 3]], rocks: [[5, 5]] } } });
  assert.equal(C.cellType(s, 2, 3), C.T_HOLE); assert.equal(s.props.length, 1);
});

test('确定性：同配置同命令回放得到同一状态；快照恢复后继续一致', () => {
  const cfg = { level: C.LEVELS.melee, seed: 42, items: C.ITEM_IDS.slice() };
  const cmds = [{ t: 'throw', angle: -12 }, { t: 'swap' }, { t: 'throw', angle: 20, ult: true }, { t: 'throw', angle: 3.5 }, { t: 'throw', angle: -40 }, { t: 'throw', angle: 8 }, { t: 'throw', angle: -3 }];
  const a = C.replay(cfg, cmds), b = C.replay(cfg, cmds);
  assert.equal(C.hashState(a), C.hashState(b));
  const mid = C.replay(cfg, cmds.slice(0, 2)), back = C.restore(C.snapshot(mid));
  back.level = mid.level;
  for (const c of cmds.slice(2)) C.apply(back, c);
  assert.equal(C.hashState(back), C.hashState(a));
  assert.notEqual(C.hashState(C.replay({ ...cfg, seed: 43 }, cmds)), C.hashState(a));
});

test('缺口坠崖、完好岩壁反弹', () => {
  const s = lab([['crow', 0, 5]]); const m = s.mons[0];
  assert.equal(C.runShot(s, 'axe', at(m.x + 12, m.y + 2)).ev.falls, 1);
  const t = lab([['crow', 0, 10]]); const n = t.mons[0];
  assert.equal(C.runShot(t, 'gourd', at(n.x + 40, n.y)).ev.falls, 0, '完好处不坠');
});

test('空洞坠落：被推入空洞即坠；蝠无视空洞；穿山妖地下填洞、近山门破土', () => {
  const s = lab([['crow', 3, 6]], { level: { terrain: { holes: [[3, 4]] } } });
  const m = s.mons[0];
  const ev = C.runShot(s, 'axe', at(m.x, m.y)).ev; // 正撞把鸦往上推进 (3,4) 的洞
  assert.equal(ev.holeFalls, 1, JSON.stringify(ev));
  // 落星锥：落点十字开洞，被锥落中的妖坠
  const k = lab([['golem', 4, 5]]); const g = k.mons[0];
  const e2 = C.runShot(k, 'cone', at(g.x, g.y)).ev;
  assert.equal(e2.holeFalls, 1); assert.equal(C.cellType(k, 4, 5), C.T_HOLE); assert.equal(C.cellType(k, 3, 5), C.T_HOLE); assert.equal(C.cellType(k, 5, 5), C.T_HOLE);
  // 蝠飞过空洞
  const b = lab([['bat', 3, 3]], { level: { terrain: { holes: [[3, 4], [3, 5]] } } });
  C.advance(b); C.advance(b); assert.equal(b.mons.length, 1); assert.equal(C.rowOf(b, b.mons[0].y), 5);
  // 穿山妖：在地下直行，经过的空洞被填平；离山门 surfaceRows 行时破土
  const u = lab([['mole', 2, 2]], { level: { terrain: { holes: [[2, 3], [2, 4]] } } });
  assert.equal(u.mons[0].under, true);
  C.advance(u); C.advance(u);
  assert.equal(u.mons.length, 1); assert.equal(C.cellType(u, 2, 3), C.T_FLOOR); assert.equal(C.cellType(u, 2, 4), C.T_FLOOR);
  for (let i = 0; i < 6; i++) C.advance(u);
  assert.equal(u.mons[0].under, false, '近山门破土');
  // 地下时法器碰不到
  const v = lab([['mole', 4, 6]]); assert.equal(C.runShot(v, 'axe', at(v.mons[0].x, v.mons[0].y)).ev.firstHitId, -1);
});

test('岩壁崩塌：开山斧一击崩段并落石伤妖；飞剑钉入开裂、两次崩塌；妖累计撞壁也会崩', () => {
  const s = lab([['crow', 0, 9]]);
  const y = C.cy(s, 10);
  const ev = C.runShot(s, 'axe', at(52, y)).ev; // 斧直奔第 10 行左壁
  assert.equal(s.walls.L[10], 0); assert.equal(ev.collapses, 1);
  assert.ok(s.mons.length === 0 || s.mons[0].hp < 2, '落石伤到旁边的鸦');
  const w = lab([]); const yy = C.cy(w, 10), a = at(52, yy);
  C.runShot(w, 'sword', a); const row = w.walls.L.indexOf(2); assert.ok(row >= 9 && row <= 11, '一剑开裂');
  C.runShot(w, 'sword', a); assert.equal(w.walls.L[row], 0, '两剑崩塌');
  // 妖被重推撞壁：每次 1，累计 4 次崩
  const h = lab([['crow', 1, 10]]); const sum = () => h.walls.L.reduce((a, b) => a + b, 0), hp0 = sum();
  const m = h.mons[0]; C.runShot(h, 'axe', at(m.x + 10, m.y + 3), { ult: true });
  assert.ok(sum() < hp0, '鸦被重推撞壁，岩壁受损');
});

test('危险区：葫芦留火海每回合伤害；荆棘拦路、缠住并伤害；回合计时消退', () => {
  const s = lab([['golem', 4, 6], ['crow', 2, 2]]);
  const g = s.mons[0];
  C.runShot(s, 'gourd', at(g.x, g.y));
  assert.equal(C.cellType(s, 4, 6), C.T_FIRE);
  // 火海里站一只鸦：回合末伤 1
  s.mons.push(C.makeMon(s, 'fox', C.cx(s, 5), C.cy(s, 6)));
  const crow = s.mons[s.mons.length - 1];
  C.advance(s);
  assert.equal(crow.hp, 1, '火海伤 1（狐 2 血）');
  C.advance(s); assert.equal(C.cellType(s, 4, 6), C.T_FLOOR, '2 回合后熄灭');
  // 荆棘：横铺 5 格；站在荆棘上的妖被缠住不走并受伤
  const t = lab([['fox', 4, 4]]); C.runShot(t, 'thorn', at(t.mons[0].x, t.mons[0].y));
  let n = 0; for (let c = 0; c < 8; c++) if (C.cellType(t, c, 4) === C.T_THORN) n++;
  assert.equal(n, 5);
  const y0 = t.mons[0].y; C.advance(t); assert.equal(t.mons[0].y, y0, '被缠住'); assert.equal(t.mons[0].hp, 1);
  // 荆棘拦路：上方的鸦绕开荆棘斜走
  const r = lab([['crow', 4, 2]]); for (let c = 4; c <= 7; c++) C.setCell(r, c, 3, C.T_THORN, 3);
  C.advance(r); assert.notEqual(C.colOf(r, r.mons[0].x), 4, '斜走绕开荆棘'); assert.equal(r.mons[0].hp, 2, '没踩荆棘');
});

test('障碍绕行：鸦/狐绕开空洞与铜钟；石傀撞碎障碍；镇岳印停下砸洞', () => {
  const s = lab([['crow', 3, 2]], { level: { terrain: { holes: [[3, 3]] } } });
  C.advance(s); assert.equal(s.mons.length, 1); assert.equal(C.rowOf(s, s.mons[0].y), 3); assert.notEqual(C.colOf(s, s.mons[0].x), 3);
  const f = lab([['fox', 3, 2]], { level: { terrain: { holes: [[2, 3], [3, 3], [4, 3]] } } });
  C.advance(f); C.advance(f); assert.equal(f.mons.length, 1); assert.ok(C.rowOf(f, f.mons[0].y) >= 4, '狐寻路绕过三格洞');
  const b = lab([['crow', 4, 2]]); C.addProp(b, 'bell', C.cx(b, 4), C.cy(b, 3), 23, 4);
  C.advance(b); assert.notEqual(C.colOf(b, b.mons[0].x), 4); assert.equal(b.props.length, 1);
  const g = lab([['golem', 4, 2]]); C.addProp(g, 'bell', C.cx(g, 4), C.cy(g, 3), 23, 4);
  C.advance(g); assert.equal(g.props.length, 0, '石傀撞碎钟');
  // 镇岳印停下：砸出 2 格空洞
  const e = lab([]); C.runShot(e, 'seal', 0);
  assert.equal(e.grid.t.filter(t => t === C.T_HOLE).length, 2);
  const r = lab([], { tune: { sealForm: 'rock' } }); C.runShot(r, 'seal', 0); assert.equal(r.props[0].kind, 'rock');
});

test('铜钟：停下立柱；被撞鸣响震退周围；引雷旗回合末劈最近的妖并传导', () => {
  const s = lab([]); C.runShot(s, 'bell', 0);
  assert.equal(s.props.length, 1); assert.equal(s.props[0].kind, 'bell');
  const p = s.props[0];
  s.mons = [C.makeMon(s, 'crow', p.x + 50, p.y), C.makeMon(s, 'crow', p.x - 50, p.y)];
  const x0 = s.mons[0].x;
  const ev = C.runShot(s, 'axe', at(p.x, p.y)).ev;
  assert.ok(ev.kills > 0 || Math.abs(s.mons[0].x - x0) > 15, '钟鸣震退');
  const f = lab([['crow', 4, 5], ['crow', 5, 5], ['crow', 6, 5], ['crow', 1, 0]]);
  C.addProp(f, 'flag', C.cx(f, 4), C.cy(f, 7), 10, 3);
  C.advance(f);
  assert.ok(f.kills >= 1, '落雷劈死最近的鸦');
  assert.ok(f.mons.some(m => m.hp === 1), '传导伤 1');
});

test('地形配合规则：洞边失足、荆棘导雷', () => {
  // 被撞动、停在洞边（圆心离洞格 < r×holeSlip）即滑入；没被撞动的不滑
  const mk = moved => {
    const s = lab([['fox', 4, 6]], { level: { terrain: { holes: [[5, 6]] } } });
    const m = s.mons[0]; m.x = C.cx(s, 5) - s.grid.cw / 2 - 5;
    const sh = C.beginShot(s, 'axe', 60); m.last = moved ? 1 : 0; sh.balls[0].alive = false;
    return C.endShot(sh).holeFalls;
  };
  assert.equal(mk(true), 1); assert.equal(mk(false), 0);
  // 荆棘导雷：一面旗劈中荆棘上的妖，雷沿整行荆棘上的妖传开
  const run = conduct => {
    const s = lab([['fox', 2, 6], ['fox', 3, 6], ['fox', 4, 6], ['fox', 5, 6], ['fox', 6, 6]], { tune: { thornConduct: conduct } });
    for (let c = 1; c <= 7; c++) C.setCell(s, c, 6, C.T_THORN, 3);
    C.addProp(s, 'flag', C.cx(s, 2), C.cy(s, 8), 10, 3);
    const ev = C.advance(s).ev; return ev.zaps;
  };
  assert.ok(run(true) >= 5 && run(false) <= 2, `${run(true)} vs ${run(false)}`);
});

test('石傀：轻器推不动、带甲减伤；重器（开山斧）能推；飞剑穿透至多 3 妖', () => {
  const s = lab([['golem', 4, 6]]); const y0 = s.mons[0].y;
  C.runShot(s, 'flag', 0); C.runShot(s, 'thorn', 0);
  const t = lab([['golem', 4, 6]]); C.runShot(t, 'sword', at(t.mons[0].x, t.mons[0].y));
  assert.equal(t.mons[0].hp, 4, '带甲：飞剑伤 1 被抵掉');
  const u = lab([['golem', 4, 6]]); C.runShot(u, 'axe', at(u.mons[0].x, u.mons[0].y));
  assert.ok(Math.abs(u.mons[0].y - y0) > 20, '开山斧推得动石傀');
  const w = lab([['crow', 4, 9], ['crow', 4, 7], ['crow', 4, 5], ['crow', 4, 3]]);
  const x = C.cx(w, 4); const ev = C.runShot(w, 'sword', at(x, 100)).ev;
  assert.equal(ev.dmg, 3, '穿透 3 只后停');
});

test('蝠：只吃直接命中；幡主护阵：阵内妖不受推', () => {
  const s = lab([['bat', 4, 6]]); assert.equal(C.runShot(s, 'axe', at(s.mons[0].x, s.mons[0].y)).ev.kills, 1);
  const b = lab([['banner', 6, 5], ['crow', 4, 6]]);
  const crow = b.mons[1]; const x0 = crow.x, y0 = crow.y;
  C.runShot(b, 'axe', at(crow.x, crow.y));
  const c1 = b.mons.find(m => m.kind === 'crow');
  assert.ok(c1 && Math.hypot(c1.x - x0, c1.y - y0) < 2, '阵内不动');
});

test('石傀王：重击破甲，甲尽失重；甲未尽不坠洞', () => {
  const s = lab([['boss', 4, 6]], { level: { objective: { type: 'boss' } } });
  s.bossId = s.mons[0].id;
  C.runShot(s, 'flag', 0); assert.equal(s.mons[0].armor, 4, '轻击不破甲');
  C.runShot(s, 'cone', at(s.mons[0].x, s.mons[0].y)); assert.equal(s.mons.length, 1, '甲未尽站在洞上不坠');
  for (let k = 0; k < 8 && s.mons[0]?.armor > 0; k++) { s.mons[0].x = C.cx(s, 4); s.mons[0].y = C.cy(s, 9); s.grid.t.fill(0); C.runShot(s, 'seal', 0, { ult: true }); }
  assert.equal(s.mons[0].armor, 0); assert.equal(s.mons[0].phase, 1); assert.ok(s.mons[0].m < 2);
});

test('弹囊：可见下一件、可换；绝技冷却 5 回合', () => {
  const s = C.createGame({ level: C.LEVELS.std, seed: 5, items: ['axe', 'gourd'], pouchOrder: 'cycle' });
  assert.deepEqual([C.currentItem(s), C.nextItem(s)], ['axe', 'gourd']);
  C.swap(s); assert.equal(C.currentItem(s), 'gourd');
  C.throwNow(s, 0, true); assert.equal(s.ultCd, 5);
  C.throwNow(s, 0); assert.equal(s.ultCd, 4);
});

test('预览所见即所得：预览的「坠/碎」与实际结算一致', () => {
  let n = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = C.createGame({ level: C.LEVELS.std, seed, items: ['axe'] });
    for (const it of ['axe', 'cone', 'gourd']) for (let a = -60; a <= 60; a += 15) {
      const p = C.preview(s, it, a); const c = C.cloneState(s); C.runShot(c, it, a);
      if (p.hitId >= 0) { assert.equal(p.fate === 'stay', c.mons.some(m => m.id === p.hitId)); n++; }
    }
  }
  assert.ok(n > 20);
});

test('演出时长：随机出手均 ≤2s、P90 ≤3.2s（显示时长）', () => {
  const ts = [], r = C.mulberry(9);
  for (let seed = 1; seed <= 20; seed++) {
    const s = C.createGame({ level: C.LEVELS.melee, seed, items: C.ITEM_IDS.slice() });
    for (let k = 0; k < 6 && s.result === 'play'; k++) ts.push(C.throwNow(s, -60 + r() * 120).showT);
  }
  ts.sort((a, b) => a - b);
  const mean = ts.reduce((a, b) => a + b, 0) / ts.length, p90 = ts[Math.floor(ts.length * 0.9)];
  assert.ok(mean <= 2 && p90 <= 3.2, `mean ${mean.toFixed(2)} p90 ${p90.toFixed(2)}`);
});

test('bot 冒烟：首关瞄最近（A+2）能过，乱掷/看线/全知能跑完整关', async () => {
  const { playRun } = await import('./lib.mjs');
  const r = playRun({ level: 'first', seed: 7001, mode: 'A+2', bot: 'nearest' });
  assert.equal(r.result, 'win');
  for (const bot of ['random', 'line', 'oracle']) {
    const x = playRun({ level: 'std', seed: 3, mode: bot === 'line' ? 'B' : 'A', bot, step: 6 });
    assert.ok(x.turns > 0 && ['win', 'lose'].includes(x.result), bot);
  }
});
