// 道体：通关逐个解锁、择器页选择、三种道体的专属资源与自动护主。只跑无头内核。
import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../build/v4b/core/battle.js';
import { Wheel } from '../../build/v4b/core/bus.js';
import { BODY } from '../../build/v4b/core/content.js';
import { BODY_IDS } from '../../build/v4b/core/ids.js';
import { BODY_UNLOCKS, bodyClears, createProfile, migrate, settleProfile } from '../../build/v4b/core/profile.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { WHEEL_PHYSICS as P } from '../../build/v4b/core/slots.js';
import { COPY } from '../../build/v4b/game/copy.js';
import { playFirstRun, veteranProfile } from './bot-p1.mjs';

const memory = () => {
  const map = new Map();
  return { get: key => map.get(key) ?? null, set: (key, value) => map.set(key, value), remove: key => map.delete(key) };
};

test('道体 unlock one per clear: 药童 on the first, 雷骨 on the second, defeats unlock none', () => {
  const profile = createProfile();
  assert.deepEqual(profile.unlockedBodies, ['sanxiu']);
  assert.equal(settleProfile(profile, false).bodies, undefined);
  assert.deepEqual(settleProfile(profile, true).bodies, ['yaotong']);
  assert.equal(settleProfile(profile, false).bodies, undefined);
  assert.deepEqual(settleProfile(profile, true).bodies, ['leigu']);
  assert.equal(settleProfile(profile, true).bodies, undefined);
  assert.deepEqual(profile.unlockedBodies, [...BODY_IDS]);
  assert.deepEqual(BODY_IDS.map(bodyClears), [0, 1, 2]);
  assert.deepEqual(BODY_UNLOCKS.map(([id]) => id), BODY_IDS.slice(1), 'every non-starting body has a rule');
});

test('old saves are granted the 道体 their clears already earned, and never lose one', () => {
  assert.deepEqual(migrate({ runs: 4 }).unlockedBodies, ['sanxiu']);
  assert.deepEqual(migrate({ totalRuns: 4, clearedAct3Count: 1 }).unlockedBodies, ['sanxiu', 'yaotong']);
  assert.deepEqual(migrate({ totalRuns: 9, clearedAct3Count: 5, unlockedBodies: ['sanxiu'] }).unlockedBodies, [...BODY_IDS]);
  assert.deepEqual(migrate({ unlockedBodies: ['leigu', 'nobody', 7] }).unlockedBodies, ['sanxiu', 'leigu']);
});

test('the starter page picks the 道体 together with the weapon: locked ones are refused, the choice replays', () => {
  const locked = new Run(5, { profile: veteranProfile() });
  assert.ok(locked.apply({ op: 'draw_lot' }));
  assert.equal(locked.apply({ op: 'choose_starter', art: 'sword', body: 'yaotong' }), false);
  assert.equal(locked.apply({ op: 'choose_starter', art: 'sword', body: 'nobody' }), false);
  assert.equal(locked.state.phase, 'starter');
  assert.ok(locked.apply({ op: 'choose_starter', art: 'sword', body: 'sanxiu' }));

  for (const body of ['yaotong', 'leigu']) {
    const storage = memory();
    const run = new Run(5, { storage, profile: { ...veteranProfile(), clearedAct3Count: 2 } });
    assert.ok(run.apply({ op: 'draw_lot' }));
    assert.ok(run.apply({ op: 'choose_starter', art: 'fire', body }));
    assert.equal(run.state.bodyId, body);
    assert.equal(run.state.ultId, BODY[body]);
    assert.ok(run.apply({ op: 'choose_node', targetNodeId: run.availableNodes[0].id }));
    assert.equal(run.battle.wheel.bodyId, body);
    assert.equal(run.hash(), Run.replay(run.replayRecord()).hash());
    assert.equal(Run.resume(storage).state.bodyId, body);
  }
});

test('the clearing settlement announces the new 道体 once and survives a reload', () => {
  const storage = memory();
  const { run } = playFirstRun(1, { storage, profile: veteranProfile() });
  assert.equal(run.state.settlement.won, true);
  assert.deepEqual(run.state.settlement.unlocks.bodies, ['yaotong']);
  assert.deepEqual(Run.resume(storage).state.settlement.unlocks.bodies, ['yaotong']);
  assert.ok(Run.readProfile(storage).unlockedBodies.includes('yaotong'));
  // 再通一趟才轮到雷骨；之后的通关不再提示。
  const second = playFirstRun(2, { profile: run.profile, body: 'yaotong' }).run;
  assert.equal(second.state.settlement.won, true);
  assert.deepEqual(second.state.settlement.unlocks.bodies, ['leigu']);
});

test('every 道体 has a two-character name, a one-line trait, and an unlock line when it is not the starter', () => {
  for (const id of BODY_IDS) {
    const copy = COPY.bodies[id];
    assert.equal(copy.short.length, 2, id);
    assert.ok(copy.tagline.length <= 14, `${id}: 一句话特点`);
    assert.equal(!!copy.unlock, bodyClears(id) > 0, id);
    assert.equal(!!copy.hint, id !== 'sanxiu', id);
  }
});

test('药童 gathers the pearl at nine tenths, condenses a pill every 6 points, and the furnace guards the gate by itself', () => {
  const pulse = body => {
    const wheel = new Wheel({ bodyId: body, slots: [{ art: 'sword' }] });
    wheel.pulse();
    return wheel.dantianMilli;
  };
  assert.equal(pulse('yaotong') * 10, pulse('sanxiu') * P.YAOTONG_GATHER_PERCENT / 10);
  // 逆拨结武丹；槽下一次升到自己的满阶（这里只有 1 阶）就爆开。
  const wheel = new Wheel({ bodyId: 'yaotong', lastPlayerDir: -1, dantianMilli: P.DANTIAN_CAP, idealOverflow: true,
    slots: [{ art: 'sword', chargeMilli: 12_000, maxTier: 1 }, { art: 'stamp', maxTier: 1 }] });
  for (let i = 0; i < 4; i++) wheel.pulse();
  assert.equal(wheel.slots[1].wuPills, 1, '四拍各收 1.5 点溢渡 = 6 点一枚');
  wheel.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.equal(wheel.slots[1].wuPills, 1, '放红封不动武丹');
  let popped = 0;
  for (let i = 0; i < 12 && !popped; i++) {
    wheel.pulse();
    popped = wheel.events.filter(event => event.effect === 'wuPill').length;
  }
  assert.equal(popped, 1, '重新蓄满的那一拍爆丹');

  const battle = new Battle({ groups: [], minMs: 60_000 }, { bodyId: 'yaotong', dantianMilli: P.DANTIAN_CAP }, createStreams(3));
  const foes = [300, 20, 40, 60].map(hp => battle.spawn('fox', 1, .2, hp));
  battle.spawn('boss', 1, .1, 9000);
  foes[0].z = P.DANTIAN_DANGER_Z + .05;
  battle.advanceFrame();
  assert.equal(battle.wheel.dantianTotalMilli < P.DANTIAN_CAP, true, '险情下自动开炉');
  assert.equal(battle.shield, 1, '一炉只结一层护盾');
  assert.deepEqual(battle.enemies.map(enemy => enemy.kind).sort(), ['boss', 'fox'], '炼化最弱的三只小妖，首领不炼');
});

test('雷骨 grows 雷劲 by itself, lights the hub at five, strikes one chained bolt per layer and guards only in danger', () => {
  const wheel = new Wheel({ bodyId: 'leigu', slots: [{ art: 'sword' }] });
  for (let i = 0; i < 16; i++) wheel.pulse();
  assert.equal(wheel.leiguMomentum, 4);
  assert.equal(wheel.dantianMilli, 0, '雷骨不聚灵珠');
  assert.equal(wheel.canUseUltimate, false);
  for (let i = 0; i < 4; i++) wheel.pulse();
  assert.equal(wheel.canUseUltimate, true);
  for (let i = 0; i < 200; i++) wheel.pulse();
  assert.equal(wheel.leiguMomentum, P.LEIGU_MOMENTUM_CAP, '攒满即止，不会散');

  const battle = new Battle({ groups: [], minMs: 60_000 }, { bodyId: 'leigu' }, createStreams(3));
  const far = [0, 1, 2].map(lane => battle.spawn('crow', lane, .2, 5000));
  battle.wheel.leiguMomentum = 6;
  for (let i = 0; i < 300; i++) battle.advanceFrame();
  assert.ok(battle.wheel.leiguMomentum >= 6, '没有险情就一直攒着');
  assert.equal(far.every(enemy => enemy.hp === 5000), true);
  battle.wheel.leiguMomentum = 6;
  far[0].z = P.DANTIAN_DANGER_Z + .05;
  const before = battle.elapsedMs;
  battle.advanceFrame();
  assert.equal(battle.wheel.leiguMomentum, 0, '妖物逼近阵门时自动劈出');
  assert.ok(Math.abs(battle.timeStopUntil - before - 6 * P.LEIGU_STOP_MS_PER_LAYER) <= 10, '每层定身 0.08 秒');
  assert.ok(far.every(enemy => enemy.hp < 5000), '连锁雷先各劈一道');
  assert.ok(far[0].hp < far[1].hp, '逼近的那只吃得最多');
});

test('all three 道体 clear the expedition with the same rotation bot', () => {
  for (const body of BODY_IDS) {
    const wins = [1, 2, 3, 4].filter(seed =>
      playFirstRun(seed, { body, diligent: true, profile: { ...veteranProfile(), clearedAct3Count: 2 } }).run.state.settlement.won);
    assert.ok(wins.length >= 3, `${body}: ${wins.length}/4`);
  }
});
