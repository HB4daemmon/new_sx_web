import test from 'node:test';
import assert from 'node:assert/strict';
import { playFirstRun } from './bot-p1.mjs';
import { Battle } from '../../build/v4b/core/battle.js';
import { createStreams } from '../../build/v4b/core/rng.js';

test('both openings punish inaction and reward timed rotation across the 24 bot seeds', () => {
  const samples = [];
  for (let seed = 1; seed <= 24; seed++) {
    const idle = playFirstRun(seed, { style: 'idle' }).run.state;
    assert.equal(idle.settlement?.outcome, 'lost', `seed ${seed}: idle must lose to gate damage`);
    assert.equal(idle.gateHp, 0);
    assert.equal(idle.visitedNodeIds.length, 2, 'the opening is recoverable, the second fight needs armor break');

    const active = playFirstRun(seed).run.state;
    assert.equal(active.settlement?.won, true, `seed ${seed}: scripted bot must clear`);
    assert.equal(active.visitedNodeIds.length, 12);
    assert.ok(active.gateHp >= 70);
    assert.ok(active.battleReports.reduce((n, b) => n + b.interrupts, 0) >= 10);
    for (const style of ['light', 'random']) {
      const lazy = playFirstRun(seed, { style }).run.state;
      assert.equal(lazy.phase, 'settlement');
      assert.equal(lazy.settlement?.won, true, `seed ${seed}: ${style} must clear`);
      assert.deepEqual(lazy.visitedNodeIds, active.visitedNodeIds);
      const hpCost = active.gateHp - lazy.gateHp;
      const wallLost = lazy.battleReports.reduce((n, b) => n + b.wallLost, 0);
      assert.ok(hpCost >= 10 && wallLost >= 20, `seed ${seed}: ${style} should cost gate HP`);
      samples.push({ route: seed % 2, style, hpCost, wallLost });
    }
  }
  // 全屏飞剑能提前清掉个别波次。按路线分别核对两种操作的平均代价。
  for (const route of [0, 1]) for (const style of ['light', 'random']) {
    const group = samples.filter(s => s.route === route && s.style === style);
    assert.ok(group.reduce((n, s) => n + s.hpCost, 0) >= 15 * group.length);
    assert.ok(group.reduce((n, s) => n + s.wallLost, 0) >= 30 * group.length);
  }
});

test('one full seal interrupts and cracks the locked golem without erasing the elite wave', () => {
  const battle = new Battle({ groups: [] }, {
    slots: [{ art: 'greatsword', chargeMilli: 36_000 }, { art: 'sword' }],
  }, createStreams(33));
  const front = battle.spawn('golem', 0, .6);
  const target = battle.spawn('golem', 1, .4);
  const banner = battle.spawn('banner', 2, .3);
  target.breakUntil = 1200;
  battle.apply({ op: 'tap_enemy', enemyUid: target.uid });
  battle.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.equal(target.breakUntil, 0);
  assert.equal(target.armor, 0);
  assert.ok(target.hp > 0 && target.hp < target.maxHp * .3 && target.z < .4);
  assert.equal(front.armor, 2);
  assert.ok(front.hp > banner.hp && banner.hp > 0 && front.z < .6 && banner.z < .3);
  assert.equal(battle.stats.interrupts, 1);
  battle.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  battle.step(1.2);
  assert.ok(!battle.enemies.includes(target), 'automatic follow-up finishes the cracked enemy');
});

test('automatic swords reach the back line immediately, fire opens at z = .34 even with a lock', () => {
  const battle = new Battle({ groups: [] }, { slots: [{ art: 'sword', chargeMilli: 36_000 }] }, createStreams(3));
  const caster = battle.spawn('banner', 1);
  battle.step(.68);
  assert.equal(caster.hitShield, 0);
  assert.ok(caster.hp < caster.maxHp && caster.z < .1);
  battle.step(1);
  assert.equal(battle.outcome, 'won');

  const fire = new Battle({ groups: [] }, { slots: [{ art: 'fire', chargeMilli: 36_000 }] }, createStreams(3));
  const far = fire.spawn('crow', 1, .339);
  const near = fire.spawn('crow', 1, .34);
  fire.apply({ op: 'tap_enemy', enemyUid: far.uid });
  fire.pulse();
  fire.pulse();
  assert.equal(far.hp, far.maxHp);
  assert.equal(far.slowUntil, 0);
  assert.ok(near.hp < near.maxHp);
  assert.equal(near.slowUntil, 1100);
});
