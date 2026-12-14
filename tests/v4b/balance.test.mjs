import test from 'node:test';
import assert from 'node:assert/strict';
import { playFirstRun } from './bot-p1.mjs';
import { Battle } from '../../build/v4b/core/battle.js';
import { createStreams } from '../../build/v4b/core/rng.js';

test('difficulty gradient over the 24 bot seeds: idle falls in act 1, sword domains help light play, rotation protects the gate', () => {
  const play = style => Array.from({ length: 24 }, (_, i) => playFirstRun(i + 1, { style }).run.state);
  for (const state of play('idle')) {
    assert.equal(state.settlement?.outcome, 'lost', `${state.seed}: idle must lose to gate damage`);
    assert.equal(state.gateHp, 0);
    assert.ok(state.visitedNodeIds.length <= 2, `${state.seed}: idle falls in the first two fights of act 1`);
  }
  const meanGate = runs => runs.reduce((sum, s) => sum + s.gateHp, 0) / runs.length;
  const rotation = play('rotation');
  for (const style of ['light', 'random']) {
    const runs = play(style);
    const wins = runs.filter(state => state.settlement?.won).length;
    assert.ok(wins >= 12 && wins < 24, `${style}: ${wins}/24 clears with automatic sword domains`);
    assert.ok(meanGate(rotation) > meanGate(runs) + 25, style + ' should take substantially more gate damage');
    for (const state of runs.filter(state => !state.settlement?.won)) {
      assert.equal(state.settlement?.outcome, 'lost');
      assert.ok(state.actIndex >= 2, `${style} seed ${state.seed}: the real defeats come in acts 2–3`);
    }
  }
  const cleared = rotation.filter(state => state.settlement?.won);
  assert.ok(cleared.length >= 22, `rotation ${cleared.length}/24`);
  const meanHp = cleared.reduce((n, state) => n + state.gateHp, 0) / cleared.length;
  assert.ok(meanHp >= 75 && meanHp <= 98, `rotation mean gate HP ${meanHp}`);
  assert.ok(cleared.some(state => state.gateHp < 100), 'no longer a full-HP stroll');
  for (const state of cleared) {
    assert.equal(state.visitedNodeIds.length, 12);
    assert.ok(state.battleReports.reduce((n, b) => n + b.interrupts, 0) >= 10);
  }
  // 普通战空场率 < 12%：动态清波把发呆压到每次换波的 0.8 秒。
  const normal = rotation.flatMap(state => state.battleReports.filter(report =>
    state.actGraph.find(node => node.id === report.node).kind === 'battle'));
  const idle = normal.reduce((n, r) => n + r.idleMs, 0) / normal.reduce((n, r) => n + r.elapsedMs, 0);
  assert.ok(idle < .12, `normal-fight idle ${idle}`);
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
  assert.equal(front.hp, front.maxHp);
  assert.equal(banner.hp, banner.maxHp);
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
  const far = fire.spawn('crow', 1, .279);
  const near = fire.spawn('crow', 1, .28);
  fire.apply({ op: 'tap_enemy', enemyUid: far.uid });
  fire.pulse();
  fire.pulse();
  assert.equal(far.hp, far.maxHp);
  assert.equal(far.slowUntil, 0);
  assert.ok(near.hp < near.maxHp);
  assert.equal(near.slowUntil, 900);
});
