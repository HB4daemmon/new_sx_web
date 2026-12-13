import test from 'node:test';
import assert from 'node:assert/strict';
import { playFirstRun } from './bot-p1.mjs';
import { Battle } from '../../build/v4b/core/battle.js';
import { createStreams } from '../../build/v4b/core/rng.js';

test('both first-run routes punish inaction before the boss and reward timed rotation and locks', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const idle = playFirstRun(seed, { style: 'idle' }).run.state;
    assert.equal(idle.settlement?.outcome, 'lost', `seed ${seed}: idle must lose to gate damage`);
    assert.equal(idle.gateHp, 0);
    assert.equal(idle.visitedNodeIds.length, 2, 'the opening is recoverable, the second fight needs armor break');

    const active = playFirstRun(seed).run.state;
    assert.equal(active.settlement?.won, true, `seed ${seed}: scripted bot must clear`);
    assert.ok(active.gateHp >= 70);
    assert.ok(active.battleReports.reduce((n, b) => n + b.interrupts, 0) >= 10);
    for (const style of ['light', 'random']) {
      const lazy = playFirstRun(seed, { style }).run.state;
      assert.equal(lazy.phase, 'settlement');
      assert.ok(lazy.gateHp <= active.gateHp - 15, `seed ${seed}: ${style} should cost gate HP`);
      assert.ok(lazy.battleReports.reduce((n, b) => n + b.wallLost, 0) >= 30);
    }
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

test('locks reach the far end of the bridge before passive automatic acquisition', () => {
  const battle = new Battle({ groups: [] }, { slots: [{ art: 'sword' }] }, createStreams(3));
  const crow = battle.spawn('crow', 1);
  battle.step(1);
  assert.equal(crow.hp, crow.maxHp);
  battle.apply({ op: 'tap_enemy', enemyUid: crow.uid });
  battle.step(.7);
  assert.ok(crow.hp < crow.maxHp && crow.z < .3);
});
