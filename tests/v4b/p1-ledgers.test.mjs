import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMOR_CHIP, Battle, sealScale } from '../../build/v4b/core/battle.js';
import { assertLedger, Wheel } from '../../build/v4b/core/bus.js';
import { createStreams, stateHash } from '../../build/v4b/core/rng.js';

const slot = (art, chargeMilli, mod = null, other = {}) => ({ art, chargeMilli, mod, ...other });
const charges = wheel => wheel.slots.map(item => item.chargeMilli);
const events = (wheel, type) => wheel.events.filter(event => event.type === type);
const amounts = ledger => [ledger.sourceDecrease, ledger.received, ledger.voided, ledger.spent, ledger.decayed];
const close = (ledger, expected) => {
  assertLedger(ledger);
  assert.deepEqual(amounts(ledger), expected);
};

test('07 ledger 1 · eight overflow pulses, ladle transfer, then volley retaining the other pill', () => {
  const wheel = new Wheel({
    realm: 'zhuji', bodyId: 'yaotong', lastPlayerDir: 1, idealOverflow: true, dantianMilli: 36_000,
    slots: [slot('sword', 36_000, 'wellspring'), slot('greatsword', 24_000), {}, {}, slot('ladle', 24_000)],
    relics: { volley: 1, quakeDrum: 1 },
  });
  const opening = charges(wheel).reduce((a, b) => a + b, 36_000); // 丹田珠先放满，账上只看外槽
  let voided = 0;
  const trace = [25_750, 27_500, 29_250, 31_000, 32_750, 34_500, 36_000, 36_000];
  for (const [i, charge] of trace.entries()) {
    const ledger = wheel.pulse();
    voided += ledger.voided;
    const rejected = i === 6 ? 500 : i === 7 ? 3500 : 0;
    close(ledger, [3500, 3500 - rejected, rejected, 0, 0]);
    assert.deepEqual(charges(wheel), [36_000, charge, 0, 0, charge]);
    // 每收 6 点溢渡结一枚丹：第 4 拍结第一枚，第 7 拍结第二枚。
    const credit = Math.min(12_000, (i + 1) * 1750);
    const pill = Math.floor(credit / 6000);
    assert.deepEqual(wheel.slots.map(s => s.wenPills), [0, pill, 0, 0, pill]);
    assert.equal(wheel.slots[1].pillProgressMilli, credit % 6000);
    assert.equal(wheel.slots[4].pillProgressMilli, wheel.slots[1].pillProgressMilli);
    assert.equal(events(wheel, 'onOverflowPulse').length, 1);
    assert.equal(events(wheel, 'onOverflowPulse')[0].fast, true);
  }
  assert.equal(voided, 4000);
  const ledger = wheel.apply({ op: 'tap_slot', slotIdx: 4 });
  close(ledger, [36_000, 18_000, 18_000, 36_000, 0]);
  assert.deepEqual(ledger.casts, [
    { slotIdx: 4, castKind: 'player_manual', spentMilli: 36_000,
      charges: [36_000, 36_000, 0, 18_000, 0], emberPoolMilli: 0 },
    { slotIdx: 1, castKind: 'free_cast', spentMilli: 36_000,
      charges: [36_000, 0, 0, 18_000, 0], emberPoolMilli: 0 },
  ]);
  assert.deepEqual(wheel.slots.map(s => s.wenPills), [0, 2, 0, 0, 0]);
  assert.deepEqual(events(wheel, 'onProjectileFire').map(e => [e.effect, e.slotIdx, e.count]),
    [['wenPill', 4, 2], ['quakeDrum', 4, 3], ['quakeDrum', 1, 3]]);
  assert.equal(opening + 8 * 3500, ledger.closing + voided + ledger.voided + ledger.spent);
});

test('07 ledger 2 · long arc, thunder kills, replica, then manual ember detonation', () => {
  const battle = new Battle({ groups: [], minMs: 999_000 }, {
    bodyId: 'leigu', realm: 'zhuji', top: 0, idealOverflow: true,
    slots: [slot('fire', 20_500, 'swift'), slot('thunder', 34_000, 'ward'), slot('greatsword', 36_000), {}, {}],
    relics: { thunderBell: 1, thunderCore: 1, arcRing: 1, chimeJade: 1 },
  }, createStreams(101));
  const wheel = battle.wheel;
  wheel.scheduleReplica({ slotIdx: 1, art: 'thunder', tier: 3 });
  // Prime the beat allowance before installing the printed starting top.
  close(battle.pulse(), [3500, 3500, 0, 0, 0]);
  wheel.rotateSystem(2);
  assert.deepEqual(charges(wheel), [24_000, 34_000, 36_000, 0, 0]);
  assert.equal(wheel.emberPoolMilli, 0);
  for (const lane of [0, 1, 2, 0]) battle.spawn('crow', lane, 0.7, 10);
  battle.drainEvents();
  battle.apply({ op: 'drag', dir: 1, teethPassed: 3, targetSlotIdx: 0 });
  close(battle.lastLedger, [0, 0, 0, 0, 0]);
  assert.deepEqual(charges(wheel), [24_000, 34_000, 36_000, 0, 0]);
  assert.equal(wheel.top, 0);
  assert.equal(wheel.leiguMomentum, 0);
  const lightning = events(wheel, 'onProjectileFire').filter(event => event.effect === 'lightning');
  assert.deepEqual(lightning.map(event => event.slotIdx), [3, 4, 0, 3]);
  assert.equal(events(wheel, 'onProjectileFire').at(-1).effect, 'chimeJade');
  const firstHits = battle.drainEvents();
  assert.equal(firstHits.filter(event => event.type === 'kill').length, 4);
  assert.ok(firstHits.some(event => event.type === 'kill' && event.src === 'thunderArc'));
  assert.equal(wheel.emberPoolMilli, 16_000);
  assert.deepEqual(battle.lastLedger.embers.lines.map(line => line.receivedMilli), [4000, 4000, 4000, 4000]);

  for (const lane of [0, 1, 2]) battle.spawn('crow', lane, 0.5, 75);
  const ledger = battle.pulse();
  close(ledger, [5250, 4625, 625, 0, 0]);
  assert.deepEqual(charges(wheel), [24_000, 36_000, 36_000, 0, 2625]);
  assert.equal(ledger.transfers[0].receipts.find(receipt => receipt.slotIdx === 1).amountMilli, 2000);
  assert.deepEqual(events(wheel, 'onCast').map(e => [e.slotIdx, e.castKind]), [[1, 'free_cast']]);
  assert.equal(battle.drainEvents().filter(event => event.type === 'kill').length, 3);
  assert.equal(wheel.emberPoolMilli, 28_000);
  assert.equal(ledger.embers.openingMilli, 16_000);
  assert.equal(ledger.embers.closingMilli, 28_000);

  const boss = battle.spawn('caveKing', 1, 0.6, 399);
  boss.breakUntil = 1200;
  battle.apply({ op: 'tap_slot', slotIdx: 2 });
  close(battle.lastLedger, [0, 0, 0, 36_000, 0]);
  assert.deepEqual(charges(wheel), [24_000, 36_000, 0, 0, 2625]);
  assert.equal(wheel.emberPoolMilli, 0);
  assert.deepEqual(battle.lastLedger.embers.lines.map(({ kind, spentMilli }) => [kind, spentMilli]), [['detonation', 28_000]]);
  assert.equal(events(wheel, 'onProjectileFire').find(event => event.effect === 'arcRing').amountMilli, 28_000);
  assert.equal(battle.drainEvents().find(event => event.type === 'break').uid, boss.uid);
  assert.equal(24_000 + 34_000 + 36_000 + 5250, 24_000 + 36_000 + 2625 + 625 + 36_000);
});

test('07 ledger 3 · pipe handoff, three smoke projections and main-projectile count', () => {
  const battle = new Battle({ groups: [], minMs: 60_000 }, {
    realm: 'zhuji', mainProjectiles: 22, idealOverflow: true, relics: { splitSword: 1, prism: 1, whirlTassel: 1, swordManual: 1 },
    slots: [slot('censer', 36_000, null, { incense: 3 }), slot('sword', 24_000, 'retain')],
  }, createStreams(503));
  const wheel = battle.wheel;
  battle.spawn('fox', 1, 0.4, 200_000);
  const apply = command => { battle.apply(command); return battle.lastLedger; };
  close(apply({ op: 'tap_dantian' }), [18_000, 18_000, 0, 0, 0]);
  assert.deepEqual(charges(wheel), [18_000, 24_000, 0, 0, 0]);
  assert.equal(wheel.pipeMilli, 18_000);
  // 拨到飞剑当拍即时出手：带走第一缕香，并预支掉下一次到点出手（第 2 拍作废）。
  const arrival = apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  close(arrival, [0, 0, 0, 0, 0]);
  assert.deepEqual(arrival.casts.map(c => [c.slotIdx, c.castKind, c.spentMilli]), [[1, 'auto_base', 0], [1, 'projection', 0]]);
  assert.equal(wheel.slots[0].incense, 0);
  assert.deepEqual(wheel.slots[1].bonusEchoQueue, ['incense', 'incense']);
  assert.equal(wheel.mainProjectiles, 24);
  close(apply({ op: 'tap_slot', slotIdx: 1 }), [12_000, 12_000, 0, 0, 0]);
  assert.deepEqual(charges(wheel), [18_000, 36_000, 0, 0, 0]);
  assert.equal(wheel.pipeMilli, 6000);
  let decks = 0;
  for (let i = 1; i <= 6; i++) {
    const tick = battle.pulse();
    close(tick, [4200, 4200, 0, 0, 400]);
    const fires = i === 4 || i === 6;
    const fired = Number(i >= 4) + Number(i >= 6);
    assert.deepEqual(tick.casts.map(c => [c.slotIdx, c.castKind, c.spentMilli]),
      fires ? [[1, 'auto_base', 0], [1, 'projection', 0]] : [], 'the tick ledger audits projections as their own source');
    assert.deepEqual(charges(wheel), [18_000 + i * 1350, 36_000, i * 1750, 0, 0]);
    assert.deepEqual(wheel.slots[1].bonusEchoQueue, Array(2 - fired).fill('incense'));
    assert.equal(wheel.mainProjectiles, 24 + 3 * fired);
    assert.deepEqual(events(wheel, 'onCast').map(e => e.castKind), fires ? ['auto_base', 'projection'] : []);
    const effects = battle.drainEvents().filter(e => e.type === 'onProjectileFire' && e.effect === 'swordManual');
    decks += effects.length;
    if (i === 4) assert.equal(effects[0]?.count, 6);
  }
  assert.equal(decks, 1);
  assert.equal(wheel.ledger.closing, 60_000 + 6 * 4200 - 6 * 400);
  close(wheel.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 3 }), [0, 0, 0, 0, 0]);
  close(wheel.pulse(), [4200, 4200, 0, 0, 600]);
  assert.deepEqual(charges(wheel), [25_700, 35_800, 10_500, 3500, 0]);
});

test('07 ledger 4 · funded abacus, two tri-color rising edges and retain payment', () => {
  const wheel = new Wheel({
    realm: 'zhuji', abacusMilli: 12_000, relics: { abacus: 1, triBell: 1 },
    slots: [slot('greatsword', 36_000), slot('stamp', 24_000, 'retain', { maxTier: 2 }), {}, {}, slot('sword', 0)],
  });
  const tri = () => events(wheel, 'onProjectileFire').some(event => event.effect === 'triBell');
  close(wheel.apply({ op: 'drag', dir: -1, teethPassed: 1, targetSlotIdx: 4 }), [12_000, 12_000, 0, 0, 0]);
  assert.deepEqual(charges(wheel), [36_000, 24_000, 0, 0, 12_000]);
  assert.equal(wheel.abacusMilli, 0);
  assert.equal(tri(), true);
  close(wheel.apply({ op: 'tap_slot', slotIdx: 1 }), [0, 0, 0, 12_000, 0]);
  assert.deepEqual(charges(wheel), [36_000, 12_000, 0, 0, 12_000]);
  assert.equal(tri(), false);
  for (let i = 1; i <= 4; i++) {
    close(wheel.pulse(), [4200, 4200, 0, 0, 0]);
    assert.deepEqual(charges(wheel), [36_000, 12_000, 0, 0, 12_000 + i * 3500]);
    assert.equal(tri(), i === 4);
  }
  assert.equal(wheel.ledger.closing, 72_000 + 16_800 - 12_000);
});

for (const [mod, initial, final, paid] of [
  ['swift', 24_000, 0, 24_000],
  ['retain', 36_000, 12_000, 24_000],
  ['ward', 36_000, 0, 36_000],
]) {
  test(`07 ladle example · ${mod} uses actual debit and geometric neighbors`, () => {
    const wheel = new Wheel({ top: 0, slots: [{}, {}, slot('ladle', initial, mod)] });
    const ledger = wheel.apply({ op: 'tap_slot', slotIdx: 2 });
    close(ledger, [paid, paid, 0, 0, 0]);
    assert.deepEqual(charges(wheel), [0, paid / 2, final, paid / 2, 0]);
  });
}

test('07 ledger 3 field effects · one extra split sword per Auto cast, plus rebounds and return flights', () => {
  const battle = new Battle({ groups: [], minMs: 60_000 }, {
    realm: 'zhuji', top: 1, mainProjectiles: 22, relics: { splitSword: 1, prism: 1, whirlTassel: 1, swordManual: 1 },
    slots: [{}, slot('sword', 36_000, 'retain', { bonusEchoQueue: ['incense', 'sword_echo', 'incense'] })],
  }, createStreams(501));
  battle.spawn('fox', 0, 0.7, 200_000);
  const target = battle.spawn('fox', 2, 0.4, 200_000);
  battle.apply({ op: 'tap_enemy', enemyUid: target.uid });
  battle.step(0.5);
  const initial = battle.drainEvents();
  const shots = initial.filter(event => event.type === 'shot');
  assert.equal(shots.filter(event => event.src === 'splitSword').length, 1);
  assert.equal(shots.filter(event => event.src === 'swordManual').length, 6);
  assert.equal(shots.find(event => event.src === 'sword').targetUid, target.uid);
  assert.equal(battle.wheel.mainProjectiles, 25);
  assert.deepEqual(battle.wheel.slots[1].bonusEchoQueue, ['sword_echo', 'incense']);
  battle.step(0.18);
  assert.ok(battle.projectiles.some(projectile => projectile.src === 'sword' && projectile.bounces === 1 &&
    projectile.wallContactPending && projectile.returning));
  battle.step(0.11);
  assert.ok(battle.projectiles.some(projectile => projectile.src === 'sword' && projectile.bounces === 1 &&
    projectile.wallContactPending && projectile.lane < projectile.viaLane));
  battle.step(0.01);
  assert.ok(battle.projectiles.some(projectile => projectile.src === 'sword' && projectile.bounces === 0 && projectile.returning));
  battle.step(0.11);
  assert.ok(battle.projectiles.some(projectile => projectile.src === 'sword' && projectile.bornMs === 910 &&
    projectile.viaZ === 0 && !projectile.returning));
  battle.step(0.59);
  assert.equal(battle.wheel.mainProjectiles, 31);
  assert.deepEqual(battle.wheel.slots[1].bonusEchoQueue, []);
});

test('bridge direct shares settle before clockwise relay, with zero-receipt paths', () => {
  const wheel = new Wheel({
    realm: 'zhuji', bodyId: 'yaotong', top: 0, bridgeTarget: 2, relics: { bridge: 1, chainClasp: 1 }, idealOverflow: true,
    dantianMilli: 36_000, slots: [slot(null, 36_000), slot(null, 36_000), slot(null, 35_900), {}, {}],
  });
  const ledger = wheel.pulse();
  assert.deepEqual(charges(wheel), [36_000, 36_000, 36_000, 2175, 1225]);
  close(ledger, [3500, 3500, 0, 0, 0]);
  const paths = [
    [1, 0, 0, 0, false], [2, 100, 0, 0, false], [4, 1225, 0, 0, false],
    [3, 1225, 0, 1, true], [3, 950, 0, 1, true],
  ];
  const fields = ({ to, receivedMilli, voidedMilli, hop, relay }) => [to, receivedMilli, voidedMilli, hop, relay];
  assert.deepEqual(ledger.overflowHops.map(fields), paths);
  assert.deepEqual(ledger.overflowHops.map(({ from, tick }) => [from, tick]), [[0, 1], [0, 1], [0, 1], [1, 1], [2, 1]]);
  assert.deepEqual(events(wheel, 'onOverflowHop').map(fields), paths);
});

test('ward pipe handoff protects immediately and waits for a player-manual detonation', () => {
  const setup = { slots: [slot('greatsword', 35_000, 'ward')], pipeMilli: 1000, emberPoolMilli: 4000 };
  const wheel = new Wheel(setup);
  const tap = { op: 'tap_slot', slotIdx: 0 };
  const pour = wheel.apply(tap);
  assert.deepEqual(pour.casts, []);
  assert.equal(wheel.slots[0].chargeMilli, 36_000);
  assert.equal(events(wheel, 'onProjectileFire')[0].effect, 'ward');
  assert.equal(wheel.emberPoolMilli, 4000);

  const open = new Wheel(setup);
  open.breakWindow = true;
  assert.deepEqual(open.apply(tap).casts, []);
  assert.equal(open.canRelease(0), true);
  assert.equal(open.apply(tap).casts[0].castKind, 'player_manual');
  assert.equal(open.emberPoolMilli, 0);

  const battle = new Battle({ groups: [], minMs: 60_000 }, setup, createStreams(506));
  battle.spawn('caveKing', 1, 0, 1000).breakUntil = 15;
  battle.apply(tap);
  assert.equal(battle.wheel.slots[0].chargeMilli, 36_000);
  battle.step(0.02);
  assert.deepEqual(battle.lastLedger.casts, []);
  assert.equal(battle.wheel.emberPoolMilli, 4000);
});

test('ward also activates after abacus, ladle, and short-drag charge transfers', () => {
  const drag = { op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 };
  const leigu = new Wheel({ bodyId: 'leigu', slots: [{}, slot('greatsword', 35_000, 'ward')] });
  leigu.pulse();
  const fixtures = [
    [new Wheel({ abacusMilli: 1000, relics: { abacus: 1 }, slots: [{}, slot('greatsword', 35_000, 'ward')] }), drag],
    [new Wheel({ slots: [slot('ladle', 36_000), slot('greatsword', 35_000, 'ward')] }), { op: 'tap_slot', slotIdx: 0 }],
    [leigu, drag],
  ];
  for (const [wheel, command] of fixtures) {
    assertLedger(wheel.apply(command));
    assert.ok(wheel.canRelease(1));
    assert.ok(events(wheel, 'onProjectileFire').some(e => e.effect === 'ward' && e.slotIdx === 1));
  }
});

test('volley freezes eligibility before a manual or free-cast ladle fills another slot', () => {
  const tap = { op: 'tap_slot', slotIdx: 0 };
  const manualLadle = new Wheel({
    slots: [slot('ladle', 36_000), slot('greatsword', 35_000), slot('thunder', 36_000)],
    relics: { volley: 1 },
  });
  assert.deepEqual(manualLadle.apply(tap).casts.map(cast => cast.slotIdx), [0, 2]);
  assert.equal(manualLadle.slots[1].chargeMilli, 36_000);

  const volleyLadle = new Wheel({
    slots: [slot('thunder', 36_000), slot('ladle', 36_000), slot('greatsword', 35_000), slot('stamp', 36_000)],
    relics: { volley: 1 },
  });
  assert.deepEqual(volleyLadle.apply(tap).casts.map(cast => cast.slotIdx), [0, 1, 3]);
  assert.equal(volleyLadle.slots[2].chargeMilli, 36_000);
});

const openField = (setup = {}, spec = {}) =>
  new Battle({ groups: [], minMs: 60_000, ...spec }, setup, createStreams(512));

test('sword manual ignores empty-field casts and triggers on the 25th emitted main shot that tick', () => {
  const setup = {
    slots: [slot('sword', 36_000, null, { bonusEchoQueue: ['incense'] })],
    relics: { splitSword: 1, swordManual: 1 }, mainProjectiles: 24,
  };
  const empty = openField(setup);
  empty.step(0.5);
  assert.equal(empty.wheel.mainProjectiles, 24);
  assert.equal(events(empty, 'shot').length, 0);
  assert.equal(events(empty, 'onProjectileFire').some(event => event.effect === 'swordManual'), false);

  const onField = openField(setup);
  onField.spawn('fox', 1, 0.6, 10_000);
  onField.step(0.5);
  const shots = events(onField, 'shot');
  assert.equal(onField.elapsedMs, 500);
  assert.equal(onField.wheel.mainProjectiles, 27);
  assert.equal(shots.filter(e => e.projectileKind === 'main').length, 3);
  assert.equal(shots.filter(e => e.projectileKind === 'projection').length, 3);
  assert.equal(shots.filter(e => e.projectileKind === 'echo').length, 7);
  assert.equal(shots[0].projectileKind, 'main');
  assert.deepEqual(shots.slice(1, 7).map(e => e.src), Array(6).fill('swordManual'));
  assert.equal(shots[7].projectileKind, 'main');

  const cloudOnly = openField(setup, { clouds: 3 });
  assert.equal(cloudOnly.apply({ op: 'tap_cloud', cloud: 1 }), true);
  cloudOnly.step(0.5);
  assert.equal(cloudOnly.enemies.length, 0);
  assert.equal(cloudOnly.wheel.mainProjectiles, 27);
  assert.equal(cloudOnly.projectiles.filter(p => p.projectileKind === 'main' && p.cloudIndex === 1).length, 3);
  assert.equal(events(cloudOnly, 'shot').filter(e => e.src === 'swordManual').length, 6);
});

test('arc ring ledger records kill income, truncation, and causal manual detonation', () => {
  const battle = openField({
    slots: [slot('thunder', 36_000, 'ward'), slot('greatsword', 36_000)],
    relics: { arcRing: 1 }, emberPoolMilli: 34_000,
  });
  const target = battle.spawn('crow', 1, 0.6, 1);
  battle.wheel.scheduleReplica({ slotIdx: 0, art: 'thunder', tier: 3 });
  assertLedger(battle.pulse());
  const income = battle.pulse();
  const [kill] = events(battle, 'onEnemyKill');
  assert.deepEqual(income.embers, {
    openingMilli: 34_000, closingMilli: 36_000,
    lines: [{ kind: 'kill_income', enemyUid: target.uid, originCausalId: kill.originCausalId,
      chainDepth: kill.chainDepth, requestedMilli: 4000, receivedMilli: 2000, truncatedMilli: 2000 }],
  });
  assertLedger(income);
  battle.apply({ op: 'tap_slot', slotIdx: 1 });
  const release = events(battle, 'onCast').at(-1);
  assert.deepEqual(battle.lastLedger.embers, {
    openingMilli: 36_000, closingMilli: 0,
    lines: [{ kind: 'detonation', castKind: 'player_manual', slotIdx: 1,
      originCausalId: release.originCausalId, chainDepth: release.chainDepth, spentMilli: 36_000 }],
  });
  assertLedger(battle.lastLedger);
});

test('post-zhuji microflow reclaims all 100 would-be voided milli from asymmetric 3500 overflow', () => {
  const wheel = new Wheel({ bodyId: 'sanxiu', realm: 'zhuji', idealOverflow: true,
    slots: [slot(null, 36_000), slot(null, 34_350), {}, {}, {}] });
  const ledger = wheel.pulse();
  assert.deepEqual(charges(wheel), [36_000, 36_000, 0, 0, 1750]);
  assert.equal(wheel.dantianMilli, 700 + 100);
  assert.deepEqual(ledger.overflowHops.map(({ to, receivedMilli, voidedMilli }) => [to, receivedMilli, voidedMilli]),
    [[1, 1650, 0], [4, 1750, 0], ['dantian', 100, 0]]);
  close(ledger, [4200, 4200, 0, 0, 0]);
});

test('swift and breaker preserve full area, breaker adds one armor break and 35% damage', () => {
  for (const mod of ['swift', 'breaker', null]) {
    const charge = mod === 'swift' ? 24_000 : 36_000;
    const battle = openField({ slots: [slot('pearl', charge, mod)] });
    const foes = [[1, 0.6], [1, 0.5], [0, 0.4]].map(([lane, z]) => battle.spawn('golem', lane, z, 1000));
    foes[1].armor = 3;
    battle.apply({ op: 'tap_slot', slotIdx: 0 });
    const hits = events(battle, 'hit');
    assert.deepEqual(hits.map(hit => hit.uid), foes.map(foe => foe.uid), mod);
    assert.deepEqual(foes.map(foe => foe.armor), mod === 'breaker' ? [0, 3, 0] : [2, 3, 2]);
    const tier = mod === 'swift' ? 3 : 3;
    assert.equal(hits[0].damage, 45 * sealScale('pearl', tier) * (mod === 'breaker' ? 1.35 : ARMOR_CHIP));
    assertLedger(battle.lastLedger);
  }
});

test('prism does not rebound a straight centre shot at a centre target', () => {
  const battle = openField({ slots: [slot('sword', 0)], relics: { prism: 1 } });
  const centre = battle.spawn('fox', 1, 0.7, 10_000);
  battle.spawn('fox', 0, 0.5, 10_000);
  battle.step(0.5);
  assert.equal(battle.projectiles.length, 1);
  assert.equal(battle.projectiles[0].targetUid, centre.uid);
  assert.equal(battle.projectiles[0].bounces, 1);
  battle.step(0.18);
  assert.deepEqual(events(battle, 'hit').map(e => e.uid), [centre.uid]);
  assert.equal(battle.projectiles.length, 0);
});

test('Battle.step gives the same hash for 60×1/60 and 20×0.05 seconds', () => {
  const a = openField({ slots: [slot('sword', 0)] });
  const b = openField({ slots: [slot('sword', 0)] });
  for (const battle of [a, b]) battle.spawn('fox', 1, 0.3, 10_000);
  for (let i = 0; i < 60; i++) a.step(1 / 60);
  for (let i = 0; i < 20; i++) b.step(0.05);
  assert.equal(a.elapsedMs, 1000);
  assert.equal(stateHash(a.snapshot()), stateHash(b.snapshot()));
});

test('drainLedgers preserves every stepped pulse and terminal zero-receipt overflow hops', () => {
  const battle = openField({ idealOverflow: true, slots: Array.from({ length: 5 }, () => slot(null, 36_000)) });
  battle.step(0.75);
  const ledgers = battle.drainLedgers();
  assert.deepEqual(ledgers.map(ledger => ledger.tick), [1, 2, 3]);
  for (const ledger of ledgers) {
    assert.deepEqual(ledger.overflowHops, [1, 4].map(to => ({
      tick: ledger.tick, from: 0, to, receivedMilli: 0, voidedMilli: 1500, hop: 0, relay: false,
    })));
    close(ledger, [3600, 600, 3000, 0, 0]);
  }
  assert.equal(battle.lastLedger, ledgers[2]);
  assert.deepEqual(battle.drainLedgers(), []);
});

test('pulse orders native Auto and due replicas by slot index while ward keeps manual seals', () => {
  const battle = new Battle({ groups: [], minMs: 60_000 }, {
    top: 4, bodyId: 'yaotong', relics: { arcRing: 1 },
    slots: [slot('thunder', 33_000, 'ward'), {}, {}, {}, slot('fire', 36_000)],
  }, createStreams(900));
  const crow = battle.spawn('crow', 0, 0.8, 1);
  battle.wheel.scheduleReplica({ slotIdx: 0, art: 'thunder', tier: 3 });
  battle.wheel.scheduleReplica({ slotIdx: 2, art: 'fire', tier: 3 });
  battle.step(0.5);
  assert.deepEqual(battle.lastLedger.casts.map(({ slotIdx, castKind }) => [slotIdx, castKind]),
    [[0, 'free_cast'], [2, 'free_cast'], [4, 'auto_base']]);
  assert.deepEqual(battle.drainEvents().filter(event => event.type === 'kill').map(event => [event.uid, event.src]),
    [[crow.uid, 'thunder']]);
  assert.equal(battle.wheel.emberPoolMilli, 4000);

  const expiry = new Battle({ groups: [], minMs: 60_000 }, {
    slots: [slot('fire', 36_000), {}, {}, {}, slot('thunder', 36_000, 'ward')],
  }, createStreams(900));
  expiry.spawn('heartDemon', 1, 0, 20_000).breakUntil = 500;
  expiry.step(0.5);
  assert.deepEqual(expiry.drainEvents().filter(event => event.type === 'onCast').map(event => event.slotIdx), [0]);
  assert.ok(expiry.wheel.canRelease(4));
});

test('bridge keeps its bound 30 percent share after top rotation', () => {
  const wheel = new Wheel({ realm: 'zhuji', bodyId: 'yaotong', bridgeTarget: 2, relics: { bridge: 1 }, idealOverflow: true,
    slots: [{}, { chargeMilli: 36_000 }] });
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  const ledger = wheel.pulse();
  assert.deepEqual(ledger.transfers[0].receipts, [
    { slotIdx: 0, amountMilli: 1225 }, { slotIdx: 2, amountMilli: 1225 }, { slotIdx: 2, amountMilli: 1050 },
  ]);
  assert.deepEqual(charges(wheel), [1225, 36_000, 2275, 0, 0]);
  assertLedger(ledger);
});

test('full ladles stay sealed at break expiry and a manual transfer does not recurse', () => {
  const battle = openField({ bodyId: 'yaotong', realm: 'zhuji', relics: { chainClasp: 1 },
    slots: [slot('ladle', 36_000, 'ward'), slot('ladle', 36_000, 'ward'),
      slot(null, 36_000), slot(null, 36_000), slot(null, 36_000)] });
  battle.spawn('heartDemon', 1, .3, 20_000).breakUntil = 300;
  battle.step(.3);
  assert.equal(battle.breakWindow, false);
  assert.deepEqual(battle.lastLedger.casts, []);
  battle.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.equal(battle.lastLedger.casts.length, 1);
  assert.equal(battle.lastLedger.voided, 36_000);
  assert.ok(battle.wheel.canRelease(0));
  battle.drainLedgers().forEach(assertLedger);
});

test('swift sword follow-ups stay in the first target lane or fizzle', () => {
  for (const secondInLane of [false, true]) {
    const battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [slot('sword', 24_000, 'swift')] },
      createStreams(900));
    const first = battle.spawn('crow', 1, 0.7, 1);
    const otherLanes = [battle.spawn('crow', 0, 0.5, 1), battle.spawn('crow', 2, 0.3, 1)];
    const second = secondInLane ? battle.spawn('crow', 1, 0.4, 1) : null;
    battle.step(0.69);
    const events = battle.drainEvents();
    assert.deepEqual(events.filter(event => event.type === 'shot').map(event => event.targetUid), Array(3).fill(first.uid));
    assert.deepEqual(events.filter(event => event.type === 'hit').map(event => event.uid),
      second ? [first.uid, second.uid] : [first.uid]);
    assert.deepEqual(battle.enemies, otherLanes);
  }
});

test('prism rebounds only when the extended line meets the side wall before the top', () => {
  for (const lane of [0, 2]) for (const depth of [0, 0.65]) {
    const battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [slot('sword', 0)], relics: { prism: 1 } },
      createStreams(900));
    const target = battle.spawn('fox', lane, depth, 10_000);
    const second = battle.spawn('golem', 1, 0, 10_000);
    assert.ok(battle.apply({ op: 'tap_enemy', enemyUid: target.uid }));
    battle.step(0.68);
    const wallLane = lane === 0 ? -0.35 : 2.35;
    const intersection = target.z + (wallLane - lane) * (target.z - 1) / (lane - 1);
    if (depth === 0) {
      assert.ok(intersection < 0);
      assert.equal(battle.projectiles.length, 0);
    } else {
      assert.equal(battle.projectiles[0].viaLane, wallLane);
      assert.equal(battle.projectiles[0].viaZ, intersection);
    }
    battle.step(0.23);
    assert.deepEqual(battle.drainEvents().filter(event => event.type === 'hit').map(event => event.uid),
      depth === 0 ? [target.uid] : [target.uid, second.uid]);
  }
});

test('each tier sustains 30 pulses off top, or 60 with retain, with no extra cast debit', () => {
  for (const [mod, loss, pulses] of [[null, 400, 30], ['retain', 200, 60]]) {
    for (const tier of [1, 2, 3]) {
      const wheel = new Wheel({ slots: [slot('sword', 0, mod), {}, slot('fire', 0)] });
      for (let i = 0; i < tier * 4; i++) assertLedger(wheel.pulse());
      assert.equal(wheel.slots[0].chargeMilli, 12_000 * tier);
      const arrival = wheel.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 2 });
      assertLedger(arrival);
      assert.deepEqual(arrival.casts.map(cast => cast.slotIdx), [2], 'the new top fires on arrival');
      for (let i = 1; i <= pulses * tier + 2; i++) {
        const ledger = wheel.pulse();
        assertLedger(ledger);
        assert.equal(ledger.spent, 0);
        assert.equal(ledger.decayed, i <= pulses * tier ? loss : 0);
        assert.equal(wheel.slots[0].chargeMilli, Math.max(0, 12_000 * tier - i * loss));
        // 离火落位时预支了第 2 拍的出手，之后回到两拍一发。
        const firing = [...(i < pulses * tier ? [0] : []), ...(i === 2 ? [] : [2])];
        assert.deepEqual(ledger.casts.map(cast => cast.slotIdx), i % 2 ? [] : firing);
        assert.ok(ledger.casts.every(cast => cast.castKind === 'auto_base' && !cast.spentMilli));
      }
    }
  }
});

test('overflow cannot start an untouched Auto and partial final decay never overdraws', () => {
  const wheel = new Wheel({ slots: [slot('sword', 36_000), slot('fire', 0), slot('bell', 201, 'retain')] });
  for (let i = 0; i < 24; i++) {
    const ledger = wheel.pulse();
    assertLedger(ledger);
    // 飞剑满后每拍溢 3000，效率 50%，离火（唯一有法宝的邻位）全收 1500，再衰减 400；远位的玉钟只衰减。
    assert.equal(ledger.decayed, 400 + (i === 0 ? 200 : i === 1 ? 1 : 0));
    assert.ok(ledger.casts.every(cast => cast.slotIdx === 0));
  }
  assert.equal(wheel.slots[1].chargeMilli, 24 * 1100);
  assert.equal(wheel.slots[2].chargeMilli, 0);
});
