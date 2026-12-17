// V5 内核单元测试：npm run test:v5
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../build/v5/core/index.js';

const lab = (mons, extra = {}) => {
  const level = { id: 'lab', name: '试验台', rails: { L: [[200, 320]], R: [] }, gate: 10, turnLimit: 20, objective: { type: 'protect' }, spawn: {}, ...extra.level };
  const s = C.createGame({ level, seed: 1, items: extra.items || ['stone'], xinfa: extra.xinfa, gongfa: extra.gongfa, tune: extra.tune });
  s.mons = mons.map(([k, x, y]) => C.makeMon(s, k, x, y));
  return s;
};
const at = (s, x, y) => C.angleTo(x, y);

test('关卡数据：内置关卡 JSON 往返且能开局', () => {
  for (const L of Object.values(C.LEVELS)) {
    const back = C.parseLevel(JSON.parse(JSON.stringify(L)));
    const s = C.createGame({ level: back, seed: 3 });
    assert.ok(s.pouch.queue.length >= 1, L.id);
    assert.equal(s.result, 'play');
  }
  assert.throws(() => C.parseLevel({ id: 'x', name: 'x', gate: 1, turnLimit: 1, objective: { type: 'nope' }, rails: { L: [], R: [] }, spawn: {} }));
});

test('确定性：同配置同命令回放得到同一状态；快照恢复后继续一致', () => {
  const cfg = { level: C.LEVELS.std, seed: 42, items: ['stone', 'gourd', 'sword', 'split'] };
  const cmds = [{ t: 'throw', angle: -12 }, { t: 'swap' }, { t: 'throw', angle: 20, ult: true }, { t: 'throw', angle: 3.5 }, { t: 'throw', angle: -40 }];
  const a = C.replay(cfg, cmds), b = C.replay(cfg, cmds);
  assert.equal(C.hashState(a), C.hashState(b));
  const mid = C.replay(cfg, cmds.slice(0, 2)), back = C.restore(C.snapshot(mid));
  back.level = mid.level;
  for (const c of cmds.slice(2)) C.apply(back, c);
  assert.equal(C.hashState(back), C.hashState(a));
  assert.notEqual(C.hashState(C.replay({ ...cfg, seed: 43 }, cmds)), C.hashState(a));
});

test('缺口坠崖、实栏反弹', () => {
  const s = lab([['crow', 80, 260]]);
  const ev = C.runShot(s, 'stone', at(s, 92, 262)).ev; // 打右侧，推向左缺口
  assert.equal(ev.falls, 1);
  const t = lab([['crow', 80, 420]]);
  assert.equal(C.runShot(t, 'stone', at(t, 92, 422)).ev.falls, 0, '实栏处不坠');
});

test('崖边失足：被撞动且停在缺口边 slip 内即坠，没被撞动的不坠', () => {
  const mk = (slip, moved) => {
    const s = lab([['crow', 52 + 18 + 10, 260]], { tune: { slip } });
    const sh = C.beginShot(s, 'stone', 60); s.mons[0].last = moved ? 1 : 0; sh.balls[0].alive = false;
    return C.endShot(sh);
  };
  assert.equal(mk(12, true).falls, 1);
  assert.equal(mk(6, true).falls, 0);
  assert.equal(mk(12, false).falls, 0);
});

test('石傀铁脚：铜丸推不快，崩山（质量×3）能推远', () => {
  const s = lab([['golem', 196, 300]]);
  const sh = C.beginShot(s, 'stone', 0); let vmax = 0;
  while (C.stepShot(sh)) vmax = Math.max(vmax, Math.hypot(s.mons[0].vx, s.mons[0].vy));
  assert.ok(vmax <= C.MON.golem.ballCap + 1, 'cap ' + vmax);
  const u = lab([['golem', 196, 300]]); const y0 = u.mons[0].y;
  C.runShot(u, 'stone', 0, { ult: true });
  const s2 = lab([['golem', 196, 300]]); C.runShot(s2, 'stone', 0);
  assert.ok(y0 - u.mons[0].y > (y0 - s2.mons[0].y) * 1.5, '崩山推得更远');
});

test('蝠在空中：铜丸穿过不碰，葫芦爆炸与引雷能打', () => {
  const s = lab([['bat', 196, 300]]);
  assert.equal(C.runShot(s, 'stone', 0).ev.firstHitId, -1);
  assert.equal(s.mons.length, 1);
  const g = lab([['bat', 196, 300]]); assert.equal(C.runShot(g, 'gourd', 0).ev.kills, 1);
  const l = lab([['bat', 196, 300]]); C.runShot(l, 'lei', 0); assert.equal(l.mons[0].charged, 3, '引雷给蝠挂雷');
});

test('幡主护阵：阵内妖不受推，碎幡后可推', () => {
  const s = lab([['banner', 260, 200], ['crow', 196, 260]]);
  const crow = s.mons[1]; const x0 = crow.x, y0 = crow.y;
  C.runShot(s, 'stone', at(s, 196, 260));
  const c1 = s.mons.find(m => m.kind === 'crow');
  assert.ok(Math.hypot(c1.x - x0, c1.y - y0) < 2, '阵内不动');
  const t = lab([['crow', 196, 260]]);
  C.runShot(t, 'stone', at(t, 196, 260));
  assert.ok(Math.hypot(t.mons[0].x - x0, t.mons[0].y - y0) > 20, '无幡时被推开');
});

test('引雷珠：带雷 3 回合，带雷妖碰妖放电', () => {
  const one = lab([['golem', 196, 300]]);
  C.runShot(one, 'lei', 0);
  assert.equal(one.mons[0].charged, 3);
  C.advance(one); assert.equal(one.mons[0].charged, 2);
  // 碎而不推：引雷珠穿过一列妖只挂雷、不推
  const s = lab([['crow', 196, 300], ['crow', 196, 240]]);
  const ev = C.runShot(s, 'lei', 0).ev;
  assert.equal(ev.kills, 0); assert.ok(s.mons.every(m => m.charged === 3 && Math.abs(m.x - 196) < 1));
  // 收割件吃状态：铜丸碰到带雷妖 → 放电，沿带雷妖传雷（雷击 2 伤）
  const ev2 = C.runShot(s, 'stone', 0).ev;
  assert.ok(ev2.zaps >= 2 && ev2.kills === 2, JSON.stringify(ev2));
});

test('镇岳印留场成石墩；余震多 1 回合；冰魄留冰面；分光一分为三', () => {
  const s = lab([['crow', 196, 260]]); C.runShot(s, 'seal', 0);
  assert.equal(s.pillars.length, 1); assert.equal(s.pillars[0].ttl, 2);
  const y = lab([['crow', 196, 260]], { xinfa: ['yuzhen'] }); C.runShot(y, 'seal', 0); assert.equal(y.pillars[0].ttl, 3);
  const i = lab([['crow', 196, 260]]); C.runShot(i, 'ice', 0); assert.equal(i.ice.length, 1);
  const p = lab([['crow', 196, 260]]); const sh = C.beginShot(p, 'split', 0); while (C.stepShot(sh)); assert.equal(sh.balls.length, 3);
});

test('缚妖索：命中轻妖连最近邻，坠崖互拖', () => {
  const s = lab([['crow', 120, 260], ['crow', 100, 300]], { level: { rails: { L: [[180, 340]], R: [] } } });
  const ev = C.runShot(s, 'rope', at(s, 132, 262)).ev;
  assert.ok(s.tethers.length === 1 || ev.dragged >= 1);
});

test('石傀王：重击破甲，甲尽失重，只能推下崖', () => {
  const s = lab([['boss', 196, 250]], { level: { objective: { type: 'boss' } } });
  s.bossId = s.mons[0].id;
  C.runShot(s, 'stone', 0); assert.equal(s.mons[0].armor, 4, '轻击不破甲');
  for (let k = 0; k < 6 && s.mons[0]?.armor > 0; k++) { s.mons[0].x = 196; s.mons[0].y = 250; s.pillars = []; C.runShot(s, 'seal', 0, { ult: true }); }
  assert.equal(s.mons[0].armor, 0); assert.equal(s.mons[0].phase, 1); assert.ok(s.mons[0].m < 2);
});

test('弹囊：可见下一颗、可换；连珠手两颗、三连三颗；绝技冷却 5 回合', () => {
  const s = C.createGame({ level: C.LEVELS.std, seed: 5, items: ['stone', 'gourd'], pouchOrder: 'cycle' });
  assert.deepEqual([C.currentItem(s), C.nextItem(s)], ['stone', 'gourd']);
  C.swap(s); assert.equal(C.currentItem(s), 'gourd');
  C.throwNow(s, 0, true); assert.equal(s.ultCd, 5);
  C.throwNow(s, 0); assert.equal(s.ultCd, 4);
  const b = lab([], { gongfa: 'beads' });
  const sh = C.beginShot(b, 'stone', 0); assert.equal(sh.balls.length + sh.pending.length, 2);
  const sh3 = C.beginShot(b, 'stone', 0, { ult: true }); assert.equal(sh3.balls.length + sh3.pending.length, 3);
});

test('预览所见即所得：预览的「坠」与实际结算一致', () => {
  let n = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = C.createGame({ level: C.LEVELS.std, seed, items: ['stone'] });
    for (let a = -60; a <= 60; a += 15) {
      const p = C.preview(s, 'stone', a); const c = C.cloneState(s); C.runShot(c, 'stone', a);
      if (p.hitId >= 0) { assert.equal(p.fate === 'stay', c.mons.some(m => m.id === p.hitId)); n++; }
    }
  }
  assert.ok(n > 20);
});

test('演出时长：随机出手均 ≤2s、P90 ≤3.2s（显示时长）', () => {
  const ts = [], r = C.mulberry(9);
  for (let seed = 1; seed <= 20; seed++) {
    const s = C.createGame({ level: C.LEVELS.std, seed, items: ['stone', 'gourd', 'split', 'seal'] });
    for (let k = 0; k < 6 && s.result === 'play'; k++) ts.push(C.throwNow(s, -60 + r() * 120).showT);
  }
  ts.sort((a, b) => a - b);
  const mean = ts.reduce((a, b) => a + b, 0) / ts.length, p90 = ts[Math.floor(ts.length * 0.9)];
  assert.ok(mean <= 2 && p90 <= 3.2, `mean ${mean.toFixed(2)} p90 ${p90.toFixed(2)}`);
});

test('bot 冒烟：首关瞄最近（A+2）能过，乱掷/全知能跑完整关', async () => {
  const { playRun } = await import('./lib.mjs');
  const r = playRun({ level: 'first', seed: 7001, mode: 'A+2', bot: 'nearest' });
  assert.equal(r.result, 'win');
  for (const bot of ['random', 'line', 'oracle']) {
    const x = playRun({ level: 'std', seed: 3, mode: bot === 'line' ? 'B' : 'A', bot, step: 6, items: ['stone'] });
    assert.ok(x.turns > 0 && ['win', 'lose'].includes(x.result), bot);
  }
});
