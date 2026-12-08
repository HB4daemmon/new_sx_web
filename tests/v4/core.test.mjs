// V4 聚灵玉轮 core rules (run via `npm run test:v4`, which builds first).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../build/v4/core/game.js';
import { STEP, WHEEL, slotPos, topIndex } from '../../build/v4/core/layout.js';
import { play } from './bot.mjs';

const run = (g, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) g.step(1 / 60); };
const quiet = g => { g.queue = [{ t: 1e9, kind: 'crow', lane: 1 }]; g.enemies = []; };
const clear = g => { g.queue = []; g.enemies = []; };

test('12 点金框是固定的：转角对应的顶位印位于正上方', () => {
  for (let i = 0; i < 5; i += 1) {
    const rot = -i * STEP;
    assert.equal(topIndex(rot), i);
    const p = slotPos(i, rot);
    assert.ok(Math.abs(p.x - WHEEL.x) < 1e-6 && p.y < WHEEL.y);
  }
});

test('拖拽松手吸附到最近一窍（72°）', () => {
  const g = new Game('snap');
  g.beginDrag();
  g.rotateBy(STEP * 0.6);
  g.endDrag();
  run(g, 0.5);
  assert.ok(Math.abs(g.rot - STEP) < 1e-6);
  assert.equal(g.top, 4);
});

test('灵气只灌顶位印：手动印转离 12 点后锁住能量不掉', () => {
  const g = new Game('lock');
  quiet(g);
  const heavy = g.slots.findIndex(s => s.art === 'greatsword');
  g.spinTo(heavy);
  run(g, 4);
  const charged = g.slots[heavy].charge;
  assert.ok(g.tier(heavy) >= 1, 'top manual should reach tier 1');
  g.spinTo(0);
  run(g, 6);
  assert.equal(g.slots[heavy].charge, charged);
});

test('满三阶后向左右邻印单向溢渡金珠，丹田接回流', () => {
  const g = new Game('overflow');
  quiet(g);
  g.slots[0].charge = g.cap(0);
  const left = g.slots[4].charge, right = g.slots[1].charge;
  run(g, 1.5);
  assert.ok(g.slots[4].charge > left && g.slots[1].charge > right);
  assert.ok(g.dantian > 0);
});

test('未满三阶时不溢渡（满阶模式），每阶溅珠模式升阶即溅', () => {
  const a = new Game('nofull');
  quiet(a);
  a.slots[0].charge = 0;
  run(a, 2);
  assert.equal(a.beads.length + a.dantian, 0);
  const b = new Game('pertier', { overflow: 'perTier' });
  quiet(b);
  b.slots[0].charge = b.tierSize(0) - 0.01;
  run(b, 0.1);
  assert.ok(b.beads.length === 2);
});

test('红封门槛：任意阶可放 / 须满三阶', () => {
  const g = new Game('gate', { manualGate: 'full' });
  const thunder = g.slots.findIndex(s => s.art === 'thunder');
  g.slots[thunder].charge = g.tierSize(thunder) * 2;
  assert.equal(g.tapSlot(thunder), false);
  g.settings.manualGate = 'any';
  assert.equal(g.tapSlot(thunder), true);
  assert.equal(g.slots[thunder].charge, 0);
});

test('轻招对石傀厚甲只打出两成以下，破甲重剑全额', () => {
  const g = new Game('armor');
  quiet(g);
  g.spawn({ t: 0, kind: 'golem', lane: 1 });
  const e = g.enemies[0];
  const hp = e.hp;
  g.damage(e, 10, 0, 0);
  assert.ok(hp - e.hp <= 2);
  const before = e.hp;
  g.damage(e, 10, 1, 0);
  assert.equal(before - e.hp, 10);
});

test('点怪打朱砂角标；锁定后重剑优先斩它', () => {
  const g = new Game('target');
  quiet(g);
  g.spawn({ t: 0, kind: 'crow', lane: 0 });
  g.spawn({ t: 0, kind: 'banner', lane: 2 });
  const [crow, banner] = g.enemies;
  crow.d = 0.8; banner.d = 0.2;
  assert.ok(g.tapEnemy(banner.id));
  const heavy = g.slots.findIndex(s => s.art === 'greatsword');
  g.slots[heavy].charge = g.cap(heavy);
  g.tapSlot(heavy);
  run(g, 0.4);
  assert.ok(!g.enemies.includes(banner) || banner.hp <= 0);
  assert.ok(crow.hp > 0);
});

test('波间：法宝替换后被换下的进行囊，三选一只能取一件，可互换位置', () => {
  const g = new Game('break');
  clear(g);
  run(g, 0.1);
  assert.equal(g.phase, 'break');
  g.bag = [{ kind: 'artifact', id: 'pearl' }, { kind: 'mod', id: 'abyss' }, { kind: 'art', id: 'volley' }];
  assert.ok(g.applyOffer(0, 2));
  assert.equal(g.slots[2].art, 'pearl');
  assert.deepEqual(g.bag[0], { kind: 'artifact', id: 'bell', stash: true });
  assert.equal(g.applyOffer(1, 0), false, 'second pick refused');
  assert.ok(g.applyOffer(0, 4), 'stashed artifact can still be placed');
  g.swapSlots(0, 1);
  assert.equal(g.slots[0].art, 'fire');
  g.nextWave();
  assert.equal(g.phase, 'battle');
  assert.equal(g.wave, 1);
});

test('第 2 波后破境筑基并三选一进化；调试可一键金丹', () => {
  const g = new Game('realm');
  for (let w = 0; w < 2; w += 1) { clear(g); run(g, 0.1); if (g.phase === 'break') g.nextWave(); }
  assert.equal(g.phase, 'evolve');
  assert.equal(g.realm, 1);
  g.chooseEvolution('twinspring');
  assert.equal(g.phase, 'break');
  const slow = g.inflowRate();
  g.setRealm(2);
  assert.ok(g.inflowRate() > slow);
});

test('丹田满三阶可掀底牌：全屏伤害并清空', () => {
  const g = new Game('ult');
  quiet(g);
  g.spawn({ t: 0, kind: 'crow', lane: 1 });
  g.enemies[0].d = 0.5;
  assert.equal(g.tapDantian(), false);
  g.dantian = 12;
  assert.ok(g.tapDantian());
  assert.equal(g.dantian, 0);
  assert.equal(g.enemies.filter(e => e.hp > 0).length, 0);
});

test('平衡冒烟：挂机守不住第 3 波，会玩的脚本能通关', () => {
  for (const seed of ['a', 'b']) {
    const idle = play('idle', { seed });
    assert.equal(idle.phase, 'lost');
    assert.ok(idle.wave <= 3, `idle reached wave ${idle.wave}`);
    const skilled = play('skilled', { seed });
    assert.equal(skilled.phase, 'won', JSON.stringify(skilled));
  }
});
