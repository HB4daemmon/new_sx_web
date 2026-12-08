// Unit tests for the V4-B「墨焰聚灵」battle sim. Run: node scripts/build-v4b.mjs && node --test tests/v4b/
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, BASE_QI, CAP, DANTIAN_MAX } from '../../dist-v4b/v4b/core/sim.js';
import { play } from './bot.mjs';

const quiet = g => { g.spawnQ = []; g.enemies = []; };
const run = (g, sec) => { for (let k = 0; k < Math.round(sec * 60); k += 1) { g.step(1 / 60); } };

test('灵丝只灌注 12 点顶印，按阶数升阶', () => {
  const g = new Game(1); quiet(g);
  g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }]; // keep the wave open
  run(g, 1);
  assert.ok(Math.abs(g.slots[0].charge - BASE_QI) < 1, `top charge ${g.slots[0].charge}`);
  assert.equal(g.slots[1].charge, 0);
  run(g, 2.5);
  assert.equal(g.tierOf(0), 1);
  run(g, 3);
  assert.equal(g.tierOf(0), 2);
  g.setTop(2);
  const before = g.slots[0].charge;
  run(g, 1);
  assert.ok(g.slots[2].charge > 30 && g.slots[0].charge <= before, 'new top charges, old top does not');
});

test('满三阶后向左右邻印溢渡，并回流丹田', () => {
  const g = new Game(1); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  g.slots[0].charge = 3 * CAP;
  const d0 = g.dantian;
  run(g, 1);
  assert.ok(g.slots[1].charge > 5 && g.slots[4].charge > 5, `neighbours ${g.slots[1].charge} ${g.slots[4].charge}`);
  assert.equal(g.slots[2].charge, 0, 'non-neighbour untouched (练气无连锁)');
  assert.ok(g.dantian > d0);
  assert.ok(g.events.some(e => e.type === 'overflow'));
});

test('红封手动印：门槛开关、释放清空、回流底保留 40%', () => {
  const g = new Game(1, { manualGate: 'full', overflowMode: 'full' }); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  g.spawn('crow', 1, 0.5);
  g.slots[4].charge = 2 * CAP; // 破岳重剑 at 2 tiers
  assert.equal(g.release(4), false, 'full gate blocks tier 2');
  g.settings.manualGate = 'any';
  assert.equal(g.release(4), true);
  assert.equal(g.slots[4].charge, 0);
  g.slots[4].mod = 'backflow'; g.slots[4].charge = 3 * CAP;
  assert.equal(g.release(4), true);
  assert.ok(Math.abs(g.slots[4].charge - 0.4 * 3 * CAP) < 1e-6);
  assert.equal(g.release(0), false, 'auto slots cannot be tapped');
});

test('手动印转离顶位不掉能量；自动印离顶持续出手耗能', () => {
  const g = new Game(1); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  g.slots[4].charge = 150; g.slots[1].charge = 250; // fire (auto) off top
  g.spawn('golem', 1, 0.6);
  g.setTop(2);
  run(g, 4);
  assert.equal(g.slots[4].charge, 150);
  assert.ok(g.slots[1].charge < 250, `auto drained to ${g.slots[1].charge}`);
});

test('自动法宝只打过了半程的怪；锁定可远程点杀', () => {
  const g = new Game(1); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  const far = g.spawn('fox', 1, 0.2);
  far.hp = far.maxHp = 1e6;
  g.slots[0].charge = 100;
  g.step(1 / 60);
  assert.equal(g.primary(), null, 'nothing in auto range');
  far.z = 0.2;
  g.lock(far.id);
  assert.equal(g.primary().id, far.id);
});

test('护甲：轻招打重甲只有一成半，破岳重剑二阶可破', () => {
  const g = new Game(1); quiet(g);
  const e = g.spawn('golem', 1, 0.5);
  const hp = e.hp;
  g.hit(e, 100, 0, 'sword');
  assert.ok(Math.abs(hp - e.hp - 15) < 1e-6);
  assert.ok(g.events.some(ev => ev.type === 'hit' && ev.blocked));
  g.hit(e, 100, 2, 'greatsword');
  assert.ok(Math.abs(hp - e.hp - 115) < 1e-6);
});

test('点怪锁头：飞剑优先打锁定目标，目标死后解除', () => {
  const g = new Game(1); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  const near = g.spawn('crow', 0, 0.8), far = g.spawn('fox', 2, 0.2);
  assert.equal(g.primary().id, near.id);
  g.lock(far.id);
  assert.equal(g.primary().id, far.id);
  g.slots[0].charge = 100;
  run(g, 0.5);
  assert.ok(far.hp < far.maxHp && near.hp === near.maxHp, 'sword went to the locked fox');
  g.hit(far, 9999, 3, 'greatsword');
  run(g, 0.1);
  assert.equal(g.lockId, null);
});

test('丹田：未满不能掀，满了掀出诛邪剑雨清场', () => {
  const g = new Game(1); quiet(g); g.spawnQ = [{ at: 999, kind: 'crow', lane: 0 }];
  for (let k = 0; k < 6; k += 1) g.spawn('crow', k % 3, 0.4 + k * 0.05);
  assert.equal(g.releaseDantian(), false);
  g.dantian = DANTIAN_MAX;
  assert.equal(g.releaseDantian(), true);
  run(g, 2);
  assert.equal(g.enemies.length, 0);
  assert.equal(g.stats.dantian, 1);
});

test('清波 → 三选一 → 迎下一波；第 2 波后筑基给本命进化', () => {
  const g = new Game(1); quiet(g);
  run(g, 0.1);
  assert.equal(g.phase, 'break');
  assert.equal(g.offers.length, 3);
  const art = g.offers.findIndex(o => o.kind === 'art');
  assert.ok(art >= 0);
  assert.equal(g.applyOffer(art, 2), true);
  assert.equal(g.slots[2].art, g.offers[art].id);
  assert.equal(g.applyOffer(0, 1), false, 'only one pick per break');
  g.swapSlots(0, 2);
  assert.equal(g.slots[0].art, g.offers[art].id);
  g.nextWave();
  assert.equal(g.phase, 'fight'); assert.equal(g.waveIdx, 1);
  quiet(g); run(g, 0.1);
  assert.equal(g.realm, 1);
  assert.ok(g.offers.every(o => o.kind === 'evo'));
  g.nextWave();
  assert.ok(g.evo, 'evolution is applied even when skipped');
});

test('同一种子结果可复现', () => {
  const a = play(7, 'smart', { manualGate: 'any', overflowMode: 'full' });
  const b = play(7, 'smart', { manualGate: 'any', overflowMode: 'full' });
  assert.deepEqual(a, b);
});

test('平衡冒烟：挂机守不住石傀，会玩的脚本能通关', () => {
  const s = { manualGate: 'any', overflowMode: 'full' };
  for (let seed = 1; seed <= 4; seed += 1) assert.ok(play(seed, 'idle', s).wave <= 2, 'idle falls by wave 2');
  const wins = [1, 2, 3, 4, 5, 6].filter(seed => play(seed, 'lazy', s).won).length;
  assert.ok(wins >= 3, `engaged bot wins ${wins}/6`);
});
