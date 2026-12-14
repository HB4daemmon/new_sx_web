import assert from 'node:assert/strict';
import test from 'node:test';
import { Battle } from '../../build/v4b/core/battle.js';
import { assertLedger, Wheel } from '../../build/v4b/core/bus.js';
import { createStreams, stateHash } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { redLine, WHEEL_PHYSICS as P } from '../../build/v4b/core/slots.js';

const charged = (spec = {}) => new Battle({ groups: [], minMs: 60_000, ...spec },
  { dantianMilli: P.DANTIAN_CAP }, createStreams(14));
const rains = events => events.filter(event => event.effect === 'guiyuan');

test('socket inflow, overflow recovery and kill receipts are integral, capped and individually audited', () => {
  const wheel = new Wheel({ realm: 'zhuji', top: 2, slots: Array.from({ length: 5 }, () => ({ chargeMilli: 36_000 })) });
  const ledger = wheel.pulse(3);
  assertLedger(ledger);
  assert.equal(ledger.issued, 3503 + 700);
  assert.equal(wheel.dantianMilli, 700 + 350);
  assert.equal(ledger.voided, 3503 - 350);
  assert.deepEqual(ledger.transfers[1].receipts, [{ slotIdx: 'dantian', amountMilli: 700 }]);
  assert.equal(wheel.events.find(event => event.type === 'onGather').slotIdx, 2);
  const capped = new Wheel({ dantianMilli: 32_997, pipeMilli: 3000 });
  assert.equal(capped.pulse().issued, 3003);
  assert.equal(capped.dantianTotalMilli, 36_000);
  assert.equal(capped.pulse().issued, 3000);

  const battle = new Battle({ groups: [], minMs: 10_000 },
    { slots: [{ art: 'sword' }] }, createStreams(3));
  battle.spawn('crow', 0, .4, 1);
  battle.step(.5);
  const prior = battle.drainLedgers();
  const frozen = JSON.stringify(prior);
  battle.step(.2);
  const [kill] = battle.drainLedgers();
  assert.equal(JSON.stringify(prior), frozen);
  assert.equal(kill.opening, prior.at(-1).closing);
  assert.equal(kill.issued, P.DANTIAN_KILL_MILLI);
  assert.equal(battle.lastLedger, kill);
  assert.equal(kill.transfers[0].source, 'kill');
  assert.equal(kill.transfers[0].receipts[0].slotIdx, 'dantian');
  assertLedger(kill);
  assert.equal(battle.wheel.dantianMilli, 2 * 600 + 500);
});

test('kills on the closing pulse share its issuance ceiling, later projectiles start a new ledger', () => {
  const wheel = new Wheel();
  const ledgers = [wheel.pulse(), wheel.pulse(), wheel.pulse(), wheel.pulse(3000)];
  assert.equal(wheel.recordKill(1, wheel.cause(), false, true), undefined);
  assert.equal(ledgers.at(-1).redLineTruncated, P.DANTIAN_KILL_MILLI);
  assert.equal(ledgers.reduce((sum, ledger) => sum + ledger.issued, 0), redLine('lianqi'));
  const next = wheel.recordKill(2, wheel.cause(), false, false);
  assert.equal(next.amountMilli, P.DANTIAN_KILL_MILLI);
  assert.equal(wheel.ledger.opening, ledgers.at(-1).closing);
  [...ledgers, wheel.ledger].forEach(assertLedger);
});

test('guard checks distance and pending gate hits before damage, and never fires on an empty field or through a lock', () => {
  const near = charged();
  near.spawn('crow', 1, .72, 1);
  near.advanceFrame();
  assert.equal(rains(near.events).length, 1);
  assert.equal(near.gateHp, 100);
  assert.equal(near.lastLedger.spent, P.DANTIAN_CAP);
  assertLedger(near.lastLedger);
  const incoming = charged();
  incoming.spawn('boss', 1, .2, 1).breakUntil = 10;
  incoming.advanceFrame();
  assert.equal(rains(incoming.events).length, 1);
  assert.equal(incoming.gateHp, 100);
  const distant = charged();
  distant.spawn('golem', 0, .2).breakUntil = 10;
  distant.advanceFrame();
  assert.equal(rains(distant.events).length, 0);
  assert.equal(distant.gateHp, 100);
  const storm = charged({ clouds: 1 });
  storm.spawn('crow', 0);
  storm.clouds[0].strikeMs = 10;
  storm.clouds[0].hp = 5;
  storm.apply({ op: 'tap_cloud', cloud: 0 });
  storm.advanceFrame();
  assert.equal(storm.clouds[0].status, 'severed');
  assert.equal(storm.gateHp, 100);
  const empty = charged();
  empty.step(5);
  assert.equal(empty.guardRemainingMs, 0);
  assert.equal(rains(empty.events).length, 0);
  empty.spawn('crow', 1);
  empty.advanceFrame();
  assert.equal(rains(empty.events).length, 1);
  const locked = charged({ puzzle: 'heartDemon' });
  locked.spawn('heartDemon', 1, .73, 8000);
  locked.step(4.1);
  assert.equal(locked.guardRemainingMs, null);
  assert.equal(rains(locked.events).length, 0);
  locked.apply({ op: 'tap_dantian' });
  assert.equal(locked.wheel.dantianMilli, P.DANTIAN_CAP);
});

test('manual release wins on the last frame, guard fires once at 4000 ms, partitioning time does not change either hash', () => {
  for (const manual of [true, false]) {
    const simulate = partitioned => {
      const battle = charged();
      battle.spawn('golem', 1, 0, 40_000);
      if (partitioned) for (let i = 0; i < 399; i++) battle.step(.01);
      else battle.step(3.99);
      assert.equal(battle.guardRemainingMs, 10);
      assert.equal(rains(battle.events).length, 0);
      if (manual) {
        battle.apply({ op: 'tap_dantian' });
        assert.equal(battle.guardRemainingMs, null);
        assert.equal(rains(battle.events).length, 1);
      }
      battle.advanceFrame();
      assert.equal(rains(battle.events).length, 1);
      battle.step(.1);
      assert.equal(rains(battle.events).length, 1);
      const ledgers = battle.drainLedgers();
      ledgers.forEach(assertLedger);
      assert.equal(ledgers.filter(ledger => ledger.spent === P.DANTIAN_CAP).length, 1);
      return stateHash(battle.snapshot());
    };
    assert.equal(simulate(true), simulate(false));
  }
});

test('battle input log reproduces both automatic and manual sword rain without logging a synthetic tap', () => {
  for (const manual of [true, false]) {
    const run = new Run(77);
    run.apply({ op: 'choose_starter', art: 'sword' });
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    if (manual) {
      for (let frame = 0; frame < 2000 && !run.battle.wheel.canUseUltimate; frame++) run.advanceFrames(1);
      assert.ok(run.battle.wheel.canUseUltimate);
      assert.ok(run.apply({ op: 'tap_dantian' }));
    }
    run.step(20);
    assert.ok(rains(run.drainEvents()).length >= 1);
    assert.equal(run.state.commandLog.filter(entry => entry.command.op === 'tap_dantian').length, Number(manual));
    assert.equal(run.hash(), Run.replay(run.replayRecord()).hash());
  }
});

test('sword domain follows each kill with two swords and refunds spirit or momentum, including projectile kills between pulses', () => {
  for (const bodyId of ['sanxiu', 'leigu']) {
    const b = new Battle({ groups: [], minMs: 10_000 }, { bodyId, ultId: 'guiyuan', dantianMilli: P.DANTIAN_CAP }, createStreams(61));
    b.spawn('crow', 1, .7, 1);
    b.spawn('crow', 2, .6, 250);
    b.spawn('crow', 0, .4, 2000);
    b.apply({ op: 'tap_dantian' });
    assert.equal(b.swordDomainUntil, 4000);
    assert.deepEqual(b.events.find(e => e.type === 'dantianDomain'), { type: 'dantianDomain', ult: 'guiyuan', untilMs: 4000 });
    assert.equal(b.projectiles.length, 2);
    assert.ok(b.projectiles.every(p => p.src === 'guiyuan' && p.power === 42 && p.armorBreak === 1));
    b.step(.18);
    assert.equal(b.enemies.length, 1);
    assert.equal(b.projectiles.length, 2);
    const ledgers = b.drainLedgers();
    assert.equal(ledgers.length, 2);
    assert.equal(ledgers[1].opening, ledgers[0].closing);
    for (const ledger of ledgers) {
      assertLedger(ledger);
      const refund = ledger.transfers.find(t => t.source === 'swordDomain');
      assert.equal(refund?.received ?? 0, bodyId === 'sanxiu' ? 3600 : 0);
    }
    assert.equal(b.wheel.leiguMomentum, bodyId === 'leigu' ? 2 : 0);
    assert.equal(b.wheel.dantianMilli, bodyId === 'sanxiu' ? 8200 : 1000);
    b.step(3.82);
    const foe = b.spawn('crow', 0, .6, 1);
    b.wheel.scheduleReplica({ slotIdx: 0, art: 'bell', tier: 3 });
    b.step(.5);
    assert.ok(!b.enemies.includes(foe));
    assert.equal(b.projectiles.length, 0);
    assert.ok(!b.lastLedger.transfers.some(t => t.source === 'swordDomain'));
    b.drainLedgers().forEach(assertLedger);
  }
});

test('wellspring bonus scales with actual overflow, respects truncation and never overfills the dantian', () => {
  for (const art of ['fire', 'thunder']) {
    const slots = [{ art, mod: 'wellspring', chargeMilli: 35_000 }];
    const wheel = new Wheel({ slots });
    const pulse = wheel.pulse();
    assertLedger(pulse);
    assert.equal(wheel.dantianMilli, 600 + 300);
    assert.equal(wheel.events.find(e => e.type === 'onOverflowPulse').fast, true);
    assert.equal(pulse.issued, 3900);
    const capped = new Wheel({ slots, dantianMilli: 35_250 });
    assertLedger(capped.pulse());
    assert.equal(capped.dantianMilli, 36_000);
    const limited = new Wheel({ slots });
    const spike = limited.pulse(12_000);
    assertLedger(spike);
    assert.equal(spike.issued, redLine('lianqi'));
    assert.equal(spike.redLineTruncated, 2100);
  }
});

test('sword domain kills cap both pearl balances and never issue a refund beyond the remaining room', () => {
  const b = charged();
  for (let i = 0; i < 12; i++) b.spawn('crow', i % 3, .5, 1);
  b.apply({ op: 'tap_dantian' });
  const ledger = b.lastLedger;
  assertLedger(ledger);
  assert.equal(b.wheel.dantianTotalMilli, P.DANTIAN_CAP);
  assert.equal(ledger.issued, P.DANTIAN_CAP);
  assert.equal(ledger.voided, 0);
  assert.deepEqual(ledger.transfers.filter(t => t.source === 'swordDomain').map(t => t.received),
    [...Array(8).fill(3600), 3200]);
});
