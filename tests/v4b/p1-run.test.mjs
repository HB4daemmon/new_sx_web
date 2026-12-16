import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../build/v4b/core/battle.js';
import { assertLedger, resolveWheelGesture, Wheel } from '../../build/v4b/core/bus.js';
import { ART_IDS, BODY_IDS, MOD_IDS, REALM_IDS, RELIC_IDS } from '../../build/v4b/core/ids.js';
import { ART, RELIC } from '../../build/v4b/core/content.js';
import { diagnose } from '../../build/v4b/core/diagnostics.js';
import { battleSpec, createMap } from '../../build/v4b/core/map.js';
import { drawLot, HIGH_RELICS, relicOffers } from '../../build/v4b/core/offers.js';
import {
  ALL_UNLOCKS, createProfile, migrate, nextUnlocks, settleProfile, UNLOCK_QUEUE, unlocksThrough,
} from '../../build/v4b/core/profile.js';
import { createStreams, random, stateHash } from '../../build/v4b/core/rng.js';
import { BATTLE_HEAL, RUN_SAVE_KEY, Run } from '../../build/v4b/core/run.js';
import { chargeCap, redLine, slotCap, wrapSlot } from '../../build/v4b/core/slots.js';
import { playFirstRun } from './bot-p1.mjs';

const memory = () => {
  const data = new Map();
  return {
    writes: 0,
    get(key) { return data.get(key) ?? null; },
    set(key, value) { this.writes++; data.set(key, value); },
    remove(key) { data.delete(key); },
  };
};
const start = run => assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
const choose = (run, targetNodeId) => {
  if (run.state.phase === 'starter') start(run);
  return run.apply({ op: 'choose_node', targetNodeId });
};
const charges = wheel => wheel.slots.map(slot => slot.chargeMilli);

for (const [realm, cap, base] of [['lianqi', 18_000, 3000], ['zhuji', 21_000, 3500], ['jindan', 27_000, 4500]]) {
  test(`red line · ${realm} truncates new issue by simulated second, even after a spend`, () => {
    assert.equal(redLine(realm), cap);
    const wheel = new Wheel({ realm, slots: [{ art: 'greatsword', chargeMilli: 34_000 }] });
    const first = wheel.pulse(cap);
    assert.equal(first.issued, cap);
    assert.equal(first.redLineTruncated, base + cap / 5);
    assert.equal(wheel.slots[0].chargeMilli, 36_000);
    const spend = wheel.apply({ op: 'tap_slot', slotIdx: 0 });
    assert.equal(spend.spent, 36_000);
    for (let i = 0; i < 3; i++) {
      const blocked = wheel.pulse();
      assert.equal(blocked.issued, 0);
      assert.equal(blocked.redLineTruncated, base);
      assertLedger(blocked);
    }
    const next = wheel.pulse();
    assert.equal(next.issued, base + base / 5);
    assert.equal(next.redLineTruncated, 0);
    assert.equal(wheel.slots[0].chargeMilli, base);
  });
}

test('five-slot arithmetic · ratios, lower-index remainder, relay, and real rises', () => {
  const setup = {
    bodyId: 'yaotong', top: 0, relics: { bridge: 1, chainClasp: 1 }, idealOverflow: true,
    slots: [{ chargeMilli: 36_000 }, { chargeMilli: 36_000 }, { chargeMilli: 7999, mod: 'swift' }, {}, {}],
  };
  const wheel = new Wheel({ ...setup, realm: 'zhuji', bridgeTarget: 3 });
  const ledger = wheel.pulse(1);
  assert.deepEqual(charges(wheel), [36_000, 36_000, 9225, 1050, 1225]);
  assert.equal(wheel.events.filter(e => e.type === 'onOverflowPulse').length, 1);
  assert.deepEqual(wheel.events.filter(e => e.type === 'onTierUp').map(e => [e.slotIdx, e.tier]), [[2, 1]]);
  assert.equal(ledger.voided, 0);

  const locked = new Wheel({ ...setup, realm: 'lianqi', bridgeTarget: 3 });
  const early = locked.pulse(501);
  assert.deepEqual(charges(locked), [36_000, 36_000, 7999, 1050, 1225]);
  assert.equal(early.voided, 1226);

  const ladle = new Wheel({ top: 0, slots: [{}, {}, { art: 'ladle', mod: 'breaker', chargeMilli: 36_000 }] });
  assert.equal(ladle.apply({ op: 'tap_slot', slotIdx: 2 }).sourceDecrease, 36_000);
  assert.deepEqual(charges(ladle), [0, 18_000, 0, 18_000, 0]);
});

test('siphon is a red-line debit with a separate pump meter and early close-off at target cap', () => {
  const wheel = new Wheel({
    realm: 'zhuji', slots: [{ art: 'pipe', honed: true, boundTargetSlotIdx: 3 }, {}, {}, { mod: 'swift' }, {}],
  });
  const first = wheel.pulse(1);
  assert.deepEqual(charges(wheel), [0, 526, 0, 2450, 525]);
  assert.equal(first.received, 3501 + 700);
  assert.equal(wheel.slots[0].siphonPulseCount, 1);
  for (let i = 0; i < 10; i++) assertLedger(wheel.pulse());
  assert.equal(wheel.slots[3].chargeMilli, 24_000);
  assert.equal(wheel.slots[0].chargeMilli, 0);
  assert.equal(wheel.slots[0].siphonPulseCount, 10);
  assert.equal(wheel.events.some(event => event.type === 'onTierUp' && event.slotIdx === 0), false);
});

test('full seals wait across break windows, a manual volley never spends a replica', () => {
  const wheel = new Wheel({ slots: [
    { art: 'stamp', mod: 'ward', chargeMilli: 36_000 },
    { art: 'thunder', mod: 'ward', chargeMilli: 36_000 },
    { art: 'greatsword', mod: 'retain', chargeMilli: 36_000 },
    { art: 'pearl', mod: 'ward', chargeMilli: 36_000 }, {},
  ], relics: { volley: 1 }, emberPoolMilli: 9000 });
  wheel.breakWindow = true;
  assert.deepEqual(wheel.pulse().casts, []);
  wheel.breakWindow = false;
  assert.deepEqual(wheel.pulse().casts, []);
  assert.equal(wheel.emberPoolMilli, 9000);
  const volley = wheel.apply({ op: 'tap_slot', slotIdx: 0 });
  assertLedger(volley);
  assert.deepEqual(volley.casts.map(c => [c.slotIdx, c.castKind, c.spentMilli]),
    [[0, 'player_manual', 36_000], [1, 'free_cast', 36_000], [2, 'free_cast', 36_000], [3, 'free_cast', 36_000]]);
  assert.equal(wheel.slots[2].chargeMilli, 0);
  assert.equal(wheel.emberPoolMilli, 0);
  wheel.scheduleReplica({ slotIdx: 0, art: 'sword', tier: 3 });
  assert.equal(wheel.pulse().casts.length, 0);
  const replica = wheel.pulse();
  assert.equal(replica.casts[0].castKind, 'free_cast');
  assert.equal(replica.casts[0].spentMilli, 0);
  assert.equal(wheel.slots[0].chargeMilli, 6000);
});

test('wu pill requires a later three-tier rise; opening the furnace distributes only actual stored points', () => {
  const wheel = new Wheel({ realm: 'zhuji', bodyId: 'yaotong', lastPlayerDir: -1, dantianMilli: 36_000, idealOverflow: true,
    slots: [{ chargeMilli: 36_000 }, { art: 'stamp', chargeMilli: 34_250, pillProgressMilli: 4_250 }, {}, {}, {}] });
  wheel.pulse();
  assert.equal(wheel.slots[1].wuPills, 1);
  assert.equal(wheel.events.some(event => event.effect === 'wuPill'), false);
  wheel.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.equal(wheel.slots[1].wuPills, 1);
  const furnace = wheel.apply({ op: 'tap_dantian' });
  assert.equal(wheel.slots[1].wuPills, 0);
  assert.equal(wheel.events.some(event => event.effect === 'wuPill'), true);
  assert.equal(furnace.transfers[0].sourceDecrease, 36_000);
  assert.deepEqual(charges(wheel), [36_000, 9000, 9000, 9000, 10_750]);
});

test('B3 momentum: a long arc lands its own bolts, short turns store 雷劲, passive growth feeds zixiao at five', () => {
  const wheel = new Wheel({ bodyId: 'leigu' });
  const bolts = () => wheel.events.filter(event => event.effect === 'lightning').length;
  const wind = { op: 'drag', dir: 1, teethPassed: 3, targetSlotIdx: 3, settled: false };
  wheel.apply(wind);
  wheel.apply(wind);
  assert.equal(wheel.leiguMomentum, 3, 'the same crossed teeth never count twice');
  assert.equal(wheel.top, 0);
  assert.equal(wheel.canUseUltimate, false, '不足五层');
  wheel.apply({ ...wind, settled: true });
  assert.equal(wheel.top, 3);
  assert.equal(bolts(), 3, '长弧每齿一道落雷');
  assert.equal(wheel.leiguMomentum, 0, '这一拨的劲当场劈掉');
  // 三秒内再拨不添劲，也不落雷。
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 0 });
  assert.equal(wheel.leiguMomentum, 0);
  assert.equal(bolts(), 0);
  for (let i = 0; i < 12; i++) wheel.pulse();
  assert.equal(wheel.leiguMomentum, 3, '每秒自生一层');
  const short = wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  assert.equal(wheel.leiguMomentum, 4, '短拨的劲留在身上');
  assert.equal(short.issued, 1000);
  assert.equal(wheel.slots[1].chargeMilli, 1000);
  wheel.apply({ op: 'tap_dantian' });
  assert.equal(wheel.leiguMomentum, 4);
  for (let i = 0; i < 4; i++) wheel.pulse();
  assert.equal(wheel.guardReady, true);
  wheel.apply({ op: 'tap_dantian' });
  assert.equal(wheel.events.find(event => event.effect === 'zixiao').count, 5);
  assert.equal(wheel.leiguMomentum, 0);
  // 攒满后长弧照样落雷，不动攒着的劲。
  for (let i = 0; i < 80; i++) wheel.pulse();
  assert.equal(wheel.leiguMomentum, 15);
  wheel.apply({ op: 'drag', dir: -1, teethPassed: 2, targetSlotIdx: 4 });
  assert.equal(bolts(), 2);
  assert.equal(wheel.leiguMomentum, 15);
});

test('gesture arbitration · cancellation and drag takeover prevent tap fallthrough', () => {
  const gesture = { target: 3, maxDistancePx: 9, netTeeth: 1 };
  assert.deepEqual(resolveWheelGesture(gesture, 4),
    { op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 0, reversed: undefined });
  assert.equal(resolveWheelGesture({ ...gesture, cancelled: true }, 4), null);
  assert.equal(resolveWheelGesture({ ...gesture, netTeeth: 0 }, 4), null);
  assert.deepEqual(resolveWheelGesture({ ...gesture, maxDistancePx: 8 }, 4), { op: 'tap_slot', slotIdx: 3 });
});

test('conservation fuzz · 12,000 pulses plus randomized wheel commands across all Id pools', () => {
  const rng = createStreams(352501);
  const bounded = n => Math.floor(random(rng, 'combatStream') * n);
  const relics = Object.fromEntries(RELIC_IDS.map(id => [id, Math.min(RELIC[id].max ?? 2, 2)]));
  for (let n = 0; n < 24; n++) {
    const slots = Array.from({ length: 5 }, () => {
      const art = ART_IDS[bounded(ART_IDS.length + 1)] ?? null;
      const mod = MOD_IDS[bounded(MOD_IDS.length + 1)] ?? null;
      return { art, mod, chargeMilli: bounded(slotCap({ mod }) + 1) };
    });
    const wheel = new Wheel({ bodyId: BODY_IDS[n % 3], realm: REALM_IDS[bounded(3)], slots,
      relics, abacusMilli: 12_000, dantianMilli: bounded(36_001), emberPoolMilli: bounded(36_001) });
    for (let i = 0; i < 500; i++) {
      wheel.breakWindow = bounded(5) === 0;
      const dir = bounded(2) ? 1 : -1;
      const count = bounded(7) + 1;
      const command = [
        { op: 'tap_dantian' }, { op: 'tap_slot', slotIdx: bounded(5) },
        { op: 'drag', dir, teethPassed: count, targetSlotIdx: wrapSlot(wheel.top + count * dir) },
      ][bounded(3)];
      for (const action of [() => wheel.apply(command), () => wheel.pulse(bounded(14_000))]) {
        assertLedger(action());
        assert.ok(wheel.slots.every(slot => !slot.art || wheel.kindOf(slot.index) === ART[slot.art].kind));
      }
      for (const slot of wheel.slots) {
        assert.ok(Number.isSafeInteger(slot.chargeMilli) && slot.chargeMilli >= 0 && slot.chargeMilli <= chargeCap(slot));
        assert.ok(slot.wenPills + slot.wuPills <= 3);
        assert.ok(slot.bonusEchoQueue.length <= 3);
      }
      assert.ok(wheel.dantianTotalMilli <= 36_000 && wheel.dantianTotalMilli >= 0);
    }
  }
});

test('RNG isolation, offer exhaustion and renormalized lot groups', () => {
  const a = createStreams(31);
  const b = createStreams(31);
  for (let i = 0; i < 700; i++) random(a, 'combatStream');
  assert.deepEqual(createMap(false, a), createMap(false, b));
  assert.deepEqual(a.lootStream, b.lootStream);
  const wheel = new Wheel({ slots: [{ art: 'sword' }] });
  const context = { slots: wheel.slots, body: 'sanxiu', relics: { stoneLion: 3, volley: 1 } };
  assert.deepEqual(relicOffers(['stoneLion', 'volley'], context, a), []);
  const offers = relicOffers(['stoneLion', 'volley', 'splitSword'], context, a);
  assert.deepEqual(offers, [{ kind: 'relic', id: 'splitSword', resonance: [{ id: 'withArt', art: 'sword' }] }]);
  for (let i = 0; i < 25; i++) assert.equal(drawLot(['xiangchi'], a), 'xiangchi');
  const plain = new Set(['qingshi', 'qingzhuang', 'shunfeng', 'shouzhuo']);
  const fraction = Array.from({ length: 6000 }, () => drawLot(ALL_UNLOCKS.lots, a)).filter(lot => plain.has(lot)).length / 6000;
  assert.ok(fraction > 0.57 && fraction < 0.63, fraction);
});

test('hard CC respects its cap and immunity without pausing heart demon telegraphs', () => {
  const battle = new Battle({ groups: [], minMs: 60_000, puzzle: 'heartDemon' }, {
    slots: [{ art: 'sword' }, { art: 'fire' }, { art: 'pearl', chargeMilli: 36_000 }], lastBattleUsedArtifacts: ['fire', 'sword'],
  }, createStreams(5));
  assert.equal(battle.wheel.slots[2].chargeMilli, 0);
  const enemy = battle.spawn('heartDemon', 1, 0, 5000);
  battle.step(3.95);
  assert.equal(battle.hardControl(enemy, 4000), true);
  assert.equal(enemy.controlledUntil, 5450);
  assert.equal(enemy.immuneUntil, 6450);
  battle.step(0.05);
  assert.equal(battle.breakWindow, true);
  assert.ok(battle.events.some(event => event.type === 'telegraph' && event.art === 'fire'));
  assert.equal(battle.hardControl(enemy, 100), false);
  battle.step(2.45);
  assert.equal(battle.hardControl(enemy, 100), true);
});

test('mechanism locks and pre-stakes clear for every battle exit, with a natural zero-spirit unlock', () => {
  for (const [outcome, puzzle] of [
    ['won', 'treasure'], ['stop', 'stone'], ['lost', 'heartDemon'], ['timeout', 'heartDemon'], ['retreat', 'heartDemon'],
  ]) {
    const battle = new Battle({ groups: [], puzzle, minMs: outcome === 'won' ? 10 : 65_000, maxMs: 4000 },
      { gateHp: outcome === 'lost' ? 1 : 100, preStakedStones: 25, slots: [{ art: 'greatsword', chargeMilli: 36_000 }],
        pipeMilli: 36_000, abacusMilli: 12_000, relics: { abacus: 1 } }, createStreams(6));
    assert.equal(battle.wheel.puzzleLockActive, true);
    assert.equal(battle.wheel.slots[0].chargeMilli, 0);
    battle.apply({ op: 'tap_dantian' });
    assert.equal(battle.wheel.pipeMilli, 36_000);
    if (outcome === 'lost') battle.spawn('fox', 0, 1);
    if (outcome === 'retreat') battle.apply({ op: 'retreat' });
    else if (outcome === 'stop') {
      assert.equal(battle.apply({ op: 'puzzle_stop' }), false);
      battle.step(3);
      assert.equal(battle.apply({ op: 'puzzle_stop' }), true);
    } else battle.step(4);
    assert.equal(battle.outcome, outcome);
    assert.equal(battle.wheel.puzzleLockActive, false);
    assert.equal(battle.refundedStones, 25);
  }
  for (const art of ['sword', 'greatsword']) {
    const battle = new Battle({ groups: [], minMs: 45_000, puzzle: 'heartDemon' },
      { slots: [{ art }] }, createStreams(7));
    battle.spawn('heartDemon', 1, 0, 4000);
    for (let i = 0; i < 48; i++) {
      battle.step(0.25);
      if (battle.wheel.canRelease(0)) battle.apply({ op: 'tap_slot', slotIdx: 0 });
    }
    assert.equal(battle.wheel.puzzleLockActive, false);
  }
});

test('node checkpoints reload atomically and profile migration reveals first-settlement unlocks on defeat', () => {
  const storage = memory();
  const run = new Run(47, { storage });
  assert.equal(storage.writes, 1);
  assert.ok(choose(run, 'n1_firstFight'));
  assert.equal(storage.writes, 3);
  const boundaryHash = run.hash();
  run.step(2);
  assert.equal(storage.writes, 3);
  const resumed = Run.resume(storage);
  assert.equal(resumed.hash(), boundaryHash);
  assert.equal(storage.writes, 3);
  resumed.apply({ op: 'retreat' });
  assert.equal(storage.writes, 4);
  assert.deepEqual(resumed.state.settlement.unlocks, { ...UNLOCK_QUEUE[0], shortShare: true });
  assert.equal(resumed.profile.totalRuns, 1);
  const saved = Run.resume(storage);
  assert.equal(saved.hash(), resumed.hash());
  assert.equal(saved.profile.totalRuns, 1);
  assert.equal(saved.state.carryOver.puzzleLockActive, false);
  // A save from before the unlock queue (no stagedUnlocks mark) keeps the whole first-settlement grant.
  assert.deepEqual(migrate({ schemaVersion: 0, runs: 1 }).unlockedOmens, ALL_UNLOCKS.lots);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(saved.profile))), saved.profile);
  assert.throws(() => migrate({ schemaVersion: 99 }), /Unsupported/);
  const run2 = new Run(47, { storage });
  assert.equal(run2.state.isFirstRunCurated, false);
  assert.equal(run2.state.phase, 'lot');
  assert.equal(choose(run2, 'n1_firstFight'), false);
  assert.equal(run2.apply({ op: 'draw_lot' }), true);
  assert.ok(UNLOCK_QUEUE[0].lots.includes(run2.state.omenId));
  assert.notDeepEqual(run2.state.actGraph, run.state.actGraph);
  assert.ok(choose(run2, 'n1_firstFight'));
  storage.remove(RUN_SAVE_KEY);
  assert.equal(Run.resume(storage), null);
});

test('run 1 bot · eight seeds clear with fixed start, varied route choices, inks and no ads', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 17, 42]) {
    const { run, milestones } = playFirstRun(seed);
    assert.equal(run.state.settlement.won, true, `seed ${seed}`);
    assert.equal(run.state.visitedNodeIds.length, 21);
    assert.deepEqual([6, 13, 20].map(i => run.state.visitedNodeIds[i]),
      ['n4_mountainLord', 'n8_caveKing', 'n12_tribulation']);
    assert.deepEqual(milestones.filter(event => event.type === 'realm').map(event => event.id), ['zhuji', 'jindan']);
    assert.ok(milestones.some(event => event.type === 'break'));
    assert.ok(milestones.some(event => event.type === 'break' && event.slotIdx === undefined));
    // 第十八步两张精英牌按种子轮着走：走到心魔的那几趟必须解开封印。
    assert.equal(milestones.some(event => event.type === 'puzzleUnlocked' && event.puzzle === 'heartDemon'),
      run.state.visitedNodeIds.includes('n10_heartDemon'), `seed ${seed}`);
    // 开场的三朵劫云各结算一次；妖王二阶段再聚的云另算。
    assert.equal(milestones.filter(event => event.type === 'cloud' && event.index < 3).length, run.state.worldState.tribulationClouds);
    assert.equal(run.state.worldState.tribulationClouds, 3);
    // 二十一步、十五场战斗：整局战斗合计十到十四分钟。
    assert.ok(run.state.frame * 10 >= 560_000 && run.state.frame * 10 <= 860_000, `seed ${seed}: ${run.state.frame / 100}s`);
    assert.equal(run.profile.clearedAct3Count, 1);
  }
  const run = new Run(3, { profile: createProfile() });
  assert.equal(run.state.bodyId, 'sanxiu');
  start(run);
  assert.deepEqual(run.state.slots.map(slot => slot.art), ['sword', 'greatsword', null, null, null]);
});

test('same replay has the same hash; same elapsed time with different frame cadence also agrees', () => {
  const { run } = playFirstRun(19);
  const replay = Run.replay(JSON.parse(JSON.stringify(run.replayRecord())));
  assert.equal(run.hash(), replay.hash());
  assert.deepEqual(run.state.settlement, replay.state.settlement);

  const a = new Run(123), b = new Run(123);
  choose(a, 'n1_firstFight');
  choose(b, 'n1_firstFight');
  for (let i = 0; i < 360; i++) a.step(1 / 60);
  for (let i = 0; i < 120; i++) b.step(0.05);
  assert.equal(a.hash(), b.hash());
  assert.equal(a.hash(), Run.replay(a.replayRecord()).hash());
  assert.equal(stateHash({ b: 2, a: 1 }), stateHash({ a: 1, b: 2 }));
});

test('the first encounter also offers a three-way draft and skipping pays exactly once', () => {
  const log = playFirstRun(9).run.replayRecord();
  const reward = log.commands.find(entry => entry.command.op === 'choose_offer');
  const skipping = Run.replay({ ...log, finalFrame: reward.frame, commands: log.commands.slice(0, reward.seq) });
  assert.equal(skipping.state.phase, 'offer');
  assert.equal(skipping.state.offers.length, 3);
  const stones = skipping.state.spiritStones;
  assert.ok(skipping.apply({ op: 'skip' }));
  assert.equal(skipping.state.spiritStones, stones + 15);
  assert.equal(skipping.apply({ op: 'skip' }), false);
});

test('inflow splits before pipe redirection, and seal bias preserves the overflow total', () => {
  const wheel = new Wheel({ bodyId: 'yaotong', realm: 'zhuji', dantianMilli: 36_000,
    slots: [{ art: 'pipe', inflowSplitSlotIdx: 2, boundTargetSlotIdx: 3, honed: true }, {}, {}, {}, {}] });
  const ledger = wheel.pulse();
  assert.deepEqual(charges(wheel), [0, 368, 1050, 1715, 367]);
  assert.equal(ledger.received, 3500);
  const bias = new Wheel({ bodyId: 'yaotong', realm: 'zhuji', redSealOverflowBias: true, idealOverflow: true,
    slots: [{ chargeMilli: 36_000 }, { art: 'greatsword' }] });
  assert.deepEqual(bias.pulse().transfers[0].receipts,
    [{ slotIdx: 1, amountMilli: 2100 }, { slotIdx: 4, amountMilli: 1400 }]);
  // 实际规则：溢渡只有一半到得了邻位，空槽不收，份额让给有法宝的那一侧，余量记作废灵。
  const real = new Wheel({ bodyId: 'yaotong', realm: 'zhuji', redSealOverflowBias: true,
    slots: [{ art: 'sword', chargeMilli: 36_000 }, { art: 'greatsword' }] });
  const spill = real.pulse();
  assert.deepEqual(spill.transfers[0].receipts, [{ slotIdx: 1, amountMilli: 1750 }]);
  assert.equal(spill.voided, 1750);
  assert.equal(real.slots[4].chargeMilli, 0);
  assert.deepEqual(spill.overflowHops.map(({ to, receivedMilli, voidedMilli }) => [to, receivedMilli, voidedMilli]), [[1, 1750, 1750]]);
  assertLedger(spill);
});

test('storage retry writes the preserved boundary after live combat has advanced', () => {
  const storage = memory();
  const set = storage.set;
  let failed = false;
  storage.set = function (key, value) {
    if (this.writes === 2 && !failed) {
      failed = true;
      throw new Error('storage temporarily full');
    }
    set.call(this, key, value);
  };
  const run = new Run(19, { storage });
  assert.ok(choose(run, 'n1_firstFight'), 'a failed boundary write never interrupts play');
  assert.equal(run.savePending, true);
  assert.equal(Run.resume(storage).state.phase, 'map');
  const entryHash = run.hash();
  run.step(4);
  run.persistBoundary();
  const recovered = Run.resume(storage);
  assert.equal(recovered.hash(), entryHash);
  assert.equal(recovered.battle.elapsedMs, 0);
  assert.equal(recovered.hash(), Run.replay(recovered.replayRecord()).hash());
});

test('meta unlocks are spread over five settlements, and no earlier player loses anything', () => {
  const profile = createProfile();
  const sizes = [];
  for (let run = 1; run <= UNLOCK_QUEUE.length + 1; run++) {
    const upcoming = nextUnlocks(profile);
    const got = settleProfile(profile, false);
    const count = got.lots.length + got.mods.length + got.relics.length + (got.arts?.length ?? 0);
    sizes.push(count);
    // The settlement screen announces exactly what the next settlement hands out.
    assert.deepEqual({ ...upcoming, arts: upcoming?.arts.length ? upcoming.arts : undefined },
      run <= UNLOCK_QUEUE.length ? { ...got, arts: got.arts } : { arts: undefined });
    assert.equal(got.shortShare, run === 1);
  }
  assert.deepEqual(sizes, [5, 5, 5, 4, 4, 0]);
  // 每件奇珍都排进了解锁队列或精英/坊市的高阶池，没有拿不到的。
  for (const id of RELIC_IDS) assert.ok(ALL_UNLOCKS.relics.includes(id) || HIGH_RELICS.includes(id), id);
  assert.equal(nextUnlocks(profile), null);
  for (const key of ['lots', 'mods', 'relics']) {
    assert.deepEqual(new Set(profile[{ lots: 'unlockedOmens', mods: 'unlockedMods', relics: 'unlockedRelics' }[key]]),
      new Set(ALL_UNLOCKS[key]));
  }
  assert.ok(ALL_UNLOCKS.arts.every(id => profile.unlockedArtifacts.includes(id)));
  // Run two draws from these lists: the first batch must fill a three-card relic shelf, a mod and a lot.
  const first = unlocksThrough(1);
  assert.ok(first.lots.length >= 1 && first.mods.length >= 1 && first.relics.length >= 3);

  // A queue-era profile after one run holds the first batch only, and migrating it again changes nothing.
  const staged = createProfile();
  settleProfile(staged, false);
  assert.deepEqual(staged.unlockedRelics, UNLOCK_QUEUE[0].relics);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(staged))), staged);
  // Saves from before the queue unlocked everything at the first settlement: migration keeps all of it, whether
  // or not the lists were ever written out, and keeps anything extra the save already held.
  const legacy = JSON.parse(JSON.stringify(staged));
  delete legacy.stagedUnlocks;
  for (const old of [legacy, { runs: 1 }, { totalRuns: 3, unlockedRelics: ['arcRing'], unlockedOmens: [] }]) {
    const moved = migrate(old);
    assert.equal(moved.stagedUnlocks, true);
    assert.ok(ALL_UNLOCKS.lots.every(id => moved.unlockedOmens.includes(id)));
    assert.ok(ALL_UNLOCKS.mods.every(id => moved.unlockedMods.includes(id)));
    assert.ok(ALL_UNLOCKS.relics.every(id => moved.unlockedRelics.includes(id)));
    assert.ok(ALL_UNLOCKS.arts.every(id => moved.unlockedArtifacts.includes(id)));
    assert.deepEqual(migrate(JSON.parse(JSON.stringify(moved))), moved, 'the migrated legacy save is stable');
  }
  assert.ok(migrate({ totalRuns: 3, unlockedRelics: ['arcRing'] }).unlockedRelics.includes('arcRing'));
  // A queue-era save never drops what it holds, even if it is ahead of its run count.
  const ahead = migrate({ ...JSON.parse(JSON.stringify(staged)), unlockedMods: ['ward', 'swift'] });
  assert.deepEqual(new Set(ahead.unlockedMods), new Set(['swift', 'ward']));
  assert.equal(migrate({}).unlockedOmens.length, 0);
});

test('death settlement emits numeric diagnoses and the concrete next-run items', () => {
  const run = new Run(4);
  assert.ok(choose(run, 'n1_firstFight'));
  assert.ok(run.apply({ op: 'drag', dir: -1, teethPassed: 1, targetSlotIdx: 4 }));
  run.step(70);
  // 首局首场保底：山门留 1 点，不判负，战报记下保底生效。
  assert.equal(run.state.settlement, null);
  assert.equal(run.state.phase, 'offer');
  assert.equal(run.state.battleReports[0].gateFloorHit, true);
  assert.equal(run.state.gateHp, 1 + BATTLE_HEAL.fight);
  assert.ok(run.apply({ op: 'skip' }));
  assert.ok(choose(run, 'n2a_crowTide'));
  run.step(90);
  assert.equal(run.state.settlement.outcome, 'lost');
  assert.deepEqual(run.state.settlement.unlocks, { ...UNLOCK_QUEUE[0], shortShare: true });
  assert.equal(run.state.gateHp, 0);
  assert.equal(run.state.battleReports[1].gateFloorHit, undefined);
  assert.deepEqual(run.state.settlement.diagnoses.find(item => item.id === 'gateLeak')?.params,
    { node: 'n1_firstFight', hp: 99 });
  assert.ok(run.state.settlement.diagnoses.length >= 2);
  assert.equal(run.hash(), Run.replay(run.replayRecord()).hash());
});

test('B3 drag issue shares the current simulated second with natural inflow', () => {
  const wheel = new Wheel({ bodyId: 'leigu' });
  assert.equal(wheel.pulse(15_000).issued, 18_000);
  const clipped = wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  assert.equal(clipped.issued, 0);
  assert.equal(clipped.redLineTruncated, 1000);
  for (let i = 0; i < 3; i++) assert.equal(wheel.pulse().issued, 0);
  for (let i = 0; i < 12; i++) wheel.pulse(); // 拨盘攒劲三秒内只算一次
  const nextSecond = wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 2 });
  assert.equal(nextSecond.issued, 1000);
  assert.equal(wheel.pulse(15_000).issued, 17_000);
});

test('heart demon stays puzzle-locked after ordinary hits and naturally breaks inside its window', () => {
  const battle = new Battle({ groups: [], puzzle: 'heartDemon', minMs: 60_000 },
    { slots: [{ art: 'sword' }], pipeMilli: 36_000 }, createStreams(53));
  const demon = battle.spawn('heartDemon', 1, 0, 5000);
  battle.step(3.9);
  const warmup = battle.drainEvents();
  assert.ok(warmup.filter(event => event.type === 'hit' && event.uid === demon.uid).length >= 3);
  assert.equal(battle.breakWindow, false);
  assert.equal(battle.wheel.puzzleLockActive, true);
  assert.equal(battle.wheel.canUseUltimate, false);
  battle.step(0.1);
  assert.equal(battle.breakWindow, true);
  assert.equal(battle.wheel.puzzleLockActive, true);
  const windowEnd = demon.breakUntil;
  while (battle.elapsedMs < windowEnd && battle.wheel.puzzleLockActive) battle.step(0.01);
  assert.ok(battle.elapsedMs < windowEnd);
  assert.equal(battle.wheel.puzzleLockActive, false);
  const events = battle.drainEvents();
  const breakIndex = events.findIndex(event => event.type === 'break' && event.uid === demon.uid);
  assert.ok(breakIndex > events.findIndex(event => event.type === 'telegraph' && event.uid === demon.uid));
  assert.ok(events.findIndex(event => event.type === 'puzzleUnlocked') > breakIndex);
  assert.equal(battle.wheel.canUseUltimate, false);
  assert.ok(events.findIndex(event => event.effect === 'guiyuan') > events.findIndex(event => event.type === 'puzzleUnlocked'));
});

test('treasure and stone track the latch or crack of the designated target only', () => {
  for (const puzzle of ['treasure', 'stone']) {
    const battle = new Battle({ groups: [], puzzle, puzzleTargetKind: 'golem', minMs: 60_000 },
      { slots: [{ art: 'sword' }] }, createStreams(54));
    const decoy = battle.spawn('fox', 1, 0, 5000);
    const target = battle.spawn('golem', 0, 0, 5000);
    battle.apply({ op: 'tap_enemy', enemyUid: decoy.uid });
    battle.step(2);
    assert.equal(battle.wheel.puzzleLockActive, true);
    battle.apply({ op: 'tap_enemy', enemyUid: target.uid });
    battle.step(1.5);
    assert.equal(battle.wheel.puzzleLockActive, false);
    assert.deepEqual(battle.drainEvents().filter(event => event.type === 'puzzleUnlocked'), [{ type: 'puzzleUnlocked', puzzle }]);
  }
});

test('malformed and incompatible run saves are dropped while the profile survives', () => {
  const storage = memory();
  storage.set(RUN_SAVE_KEY, '{"run":{"schemaVersion":1,"contentVersion":"v4b-p1","phase":"battle"}}');
  assert.equal(Run.resume(storage), null);
  assert.equal(Object.hasOwn(JSON.parse(storage.get(RUN_SAVE_KEY)), 'run'), false);

  const profile = migrate({ schemaVersion: 0, runs: 7, unlockedRelics: ['arcRing'], settings: { sfxEnabled: false } });
  const run = new Run(101, { profile, storage });
  assert.ok(run.apply({ op: 'draw_lot' }));
  assert.ok(choose(run, 'n1_firstFight'));
  const good = storage.get(RUN_SAVE_KEY);
  for (const corrupt of [
    state => { state.contentVersion = 'previous-content'; },
    state => { state.phase = 'unknown'; },
    state => { state.actGraph[0].next = ['n12_tribulation']; },
    state => { state.currentNodeId = 'missing'; },
    state => { state.slots.pop(); },
    state => { state.slots[0].chargeMilli = -1; },
    state => { state.slots[0].chargeMilli = 1e308; },
    state => { state.carryOver.pipeMilli = 36_001; },
    state => { state.emberPoolMilli = 36_001; },
  ]) {
    const data = JSON.parse(good);
    corrupt(data.run);
    storage.set(RUN_SAVE_KEY, JSON.stringify(data));
    assert.equal(Run.resume(storage), null);
    const { rev, ...kept } = JSON.parse(storage.get(RUN_SAVE_KEY));
    assert.deepEqual(kept, { profile }); // the run is dropped; only the profile (and its write revision) remain
  }
  const incompatible = JSON.parse(good);
  incompatible.run.contentVersion = 'previous-content';
  storage.set(RUN_SAVE_KEY, JSON.stringify(incompatible));
  const restart = new Run(102, { storage });
  assert.deepEqual(restart.profile, profile);
  assert.equal(restart.state.phase, 'lot');
  assert.deepEqual(JSON.parse(storage.get(RUN_SAVE_KEY)).profile, profile);

  const old = JSON.parse(good);
  delete old.run.emberPoolMilli;
  storage.set(RUN_SAVE_KEY, JSON.stringify(old));
  assert.equal(Run.resume(storage).state.emberPoolMilli, 0);
});

test('normal node exit and next entry carry a full seal and earned embers, clearing partial seals', () => {
  const storage = memory();
  const run = new Run(19, { storage });
  start(run);
  run.state.relics.arcRing = 1;
  Object.assign(run.state.artTiers, { greatsword: 3, stamp: 3, thunder: 3 });
  run.state.slots[1].maxTier = 3;
  run.state.slots[1].chargeMilli = 36_000;
  run.state.slots[3].art = 'stamp';
  run.state.slots[3].mod = 'ward';
  run.state.slots[3].chargeMilli = 24_000;
  run.state.slots[4].art = 'thunder';
  run.state.slots[4].chargeMilli = 36_000;
  assert.ok(choose(run, 'n1_firstFight'));
  assert.equal(run.battle.wheel.slots[1].chargeMilli, 36_000);
  assert.equal(run.battle.wheel.slots[3].chargeMilli, 24_000);
  run.battle.spawn('crow', 1, 0, 1);
  assert.equal(run.apply({ op: 'tap_slot', slotIdx: 4 }), true);
  assert.equal(run.battle.wheel.emberPoolMilli, 4000);
  const [kill] = run.drainLedgers().flatMap(ledger => ledger.embers.lines);
  assert.equal(kill.kind, 'kill_income');
  // The opening fight is no longer survivable idle: dismiss the remaining waves, then let the field clear.
  run.step(1);
  run.battle.spawns.length = 0;
  run.battle.enemies.length = 0;
  run.step(50);
  assert.equal(run.state.phase, 'offer');
  assert.ok(run.apply({ op: 'skip' }));
  assert.equal(run.state.phase, 'map');
  // 雷印已出手且战斗清场即结束，来不及蓄满：只有未动的满封（槽 1）带入下一战。
  assert.deepEqual(run.state.carryOver.manualSealedChargeMilli, [0, 36_000, 0, 0, 0]);
  assert.equal(run.state.emberPoolMilli, 4000);
  assert.equal(run.drainLedgers().at(-1).tick, Math.floor(run.state.battleReports[0].elapsedMs / 250));
  const resumed = Run.resume(storage);
  assert.equal(resumed.hash(), run.hash());
  assert.ok(choose(resumed, 'n2a_crowTide'));
  assert.equal(resumed.battle.wheel.slots[1].chargeMilli, 36_000);
  assert.equal(resumed.battle.wheel.slots[3].chargeMilli, 0);
  assert.equal(resumed.battle.wheel.emberPoolMilli, 4000);
  assert.equal(Run.resume(storage).hash(), resumed.hash());
});

test('diagnoses exclude zero damage and unreachable sets, with a factual settlement fallback', () => {
  const noDamage = { node: 'n1_firstFight', elapsedMs: 1000, wallLost: 0, voidedMilli: 0,
    timeFullDantianMs: 0, redCount: 0, redTotalMs: 0, missedLockMs: 0, clouds: 0 };
  // 主套路只有一件或已满三件都不提；恰好两件时提示再添一件。
  assert.deepEqual(diagnose([noDamage], ['sword'], ['stoneLion']), []);
  assert.deepEqual(diagnose([noDamage], ['sword'], ['splitSword', 'pierceFeather']), []);
  assert.deepEqual(diagnose([noDamage], ['sword'], ['splitSword']),
    [{ id: 'nearSet', params: { have: 2, need: 1 } }]);

  const storage = memory();
  const run = new Run(4, { storage });
  assert.ok(choose(run, 'n1_firstFight'));
  assert.ok(run.apply({ op: 'retreat' }));
  assert.deepEqual(run.state.settlement.diagnoses, []);
  assert.deepEqual(run.state.settlement.hint, { battleCount: 1, hpLost: 0 });
  assert.deepEqual(Run.resume(storage).state.settlement, run.state.settlement);
});

test('siphon and twin-channel bindings retain fixed indices after swapping and rotating', () => {
  const run = new Run(900);
  start(run);
  const slot = run.state.slots[0];
  slot.art = 'pipe';
  slot.honed = true;
  slot.inflowSplitSlotIdx = 2;
  slot.siphonPulseCount = 11;
  assert.ok(run.apply({ op: 'bind', slotIdx: 0, targetSlotIdx: 2 }));
  assert.ok(run.apply({ op: 'swap_slots', left: 0, right: 1 }));
  assert.ok(run.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 }));
  assert.ok(choose(run, 'n1_firstFight'));
  const { wheel } = run.battle;
  const ledger = run.battle.pulse();
  assert.deepEqual(ledger.transfers[0].receipts, [
    { slotIdx: 2, amountMilli: 900 }, { slotIdx: 0, amountMilli: 315 },
    { slotIdx: 2, amountMilli: 1470 }, { slotIdx: 2, amountMilli: 315 },
  ]);
  assert.equal(wheel.slots[1].siphonPulseCount, 12);
  assert.deepEqual(ledger.casts.map(cast => cast.slotIdx), [1]);
  assertLedger(ledger);
});

const heartSpec = battleSpec(createMap(true, createStreams(2)).find(node => node.id === 'n10_heartDemon'), 3);
const tapEnemy = (battle, enemy) => battle.apply({ op: 'tap_enemy', enemyUid: enemy.uid });

test('a pipe bound to an empty slot can tap through the real heart demon first window', () => {
  const setup = { bodyId: 'yaotong', realm: 'jindan', slots: [{ art: 'pipe', boundTargetSlotIdx: 2 }] };
  const battle = new Battle(heartSpec, setup, createStreams(2));
  battle.step(4.09); // the demon now appears at 0.1 s and telegraphs 4 s later
  const demon = battle.enemies.find(enemy => enemy.kind === 'heartDemon');
  assert.ok(tapEnemy(battle, demon));
  assert.equal(battle.wheel.puzzleLockActive, true);
  assert.equal(battle.wheel.slots[2].art, null);
  assert.equal(battle.drainEvents().some(event => event.type === 'shot'), false);
  battle.step(0.01);
  assert.ok(demon.breakUntil > battle.elapsedMs);
  const hp = demon.hp;
  assert.ok(tapEnemy(battle, demon));
  const events = battle.drainEvents();
  assert.deepEqual(events.filter(event => ['break', 'puzzleUnlocked'].includes(event.type)),
    [{ type: 'break', uid: demon.uid }, { type: 'puzzleUnlocked', puzzle: 'heartDemon' }]);
  assert.equal(demon.hp, hp - 55);
  assert.equal(battle.wheel.puzzleLockActive, false);
  assert.ok(tapEnemy(battle, demon));
  assert.equal(demon.hp, hp - 55);
  battle.step(1.25);
  assert.equal(battle.gateHp, 100);
  assert.equal(battle.outcome, null);

  const untapped = new Battle(heartSpec, setup, createStreams(2));
  untapped.step(7.4);
  assert.equal(untapped.wheel.puzzleLockActive, true);
  assert.ok(untapped.gateHp < battle.gateHp);
  untapped.step(90);
  assert.equal(untapped.outcome, 'lost');
});

function* placeArts(arts, slots = Array(5).fill(null)) {
  if (!arts.length) {
    yield slots;
    return;
  }
  for (let index = 0; index < slots.length; index++) {
    if (slots[index]) continue;
    const next = slots.slice();
    next[index] = arts[0];
    yield* placeArts(arts.slice(1), next);
  }
}

test('all 900 first-run loadout and top-slot permutations have a legal puzzle tap', () => {
  let tested = 0;
  for (const arts of [['sword', 'fire', 'greatsword'], ['sword', 'fire', 'greatsword', 'bell']]) {
    for (const layout of placeArts(arts)) for (let top = 0; top < layout.length; top++) {
      const setup = { realm: 'jindan', top, slots: layout.map(art => ({ art })) };
      const demonBattle = new Battle(heartSpec, setup, createStreams(2));
      demonBattle.step(4.5);
      const demon = demonBattle.enemies.find(enemy => enemy.kind === 'heartDemon');
      assert.equal(demonBattle.wheel.puzzleLockActive, true);
      assert.ok(tapEnemy(demonBattle, demon));
      assert.equal(demonBattle.wheel.puzzleLockActive, false);

      for (const puzzle of ['treasure', 'stone']) {
        const battle = new Battle({ puzzle, puzzleTargetKind: 'golem', groups: [] }, setup, createStreams(2));
        const decoy = battle.spawn('fox', 1);
        const target = battle.spawn('golem', 0);
        assert.ok(tapEnemy(battle, decoy));
        assert.equal(battle.wheel.puzzleLockActive, true);
        assert.ok(tapEnemy(battle, target));
        assert.equal(battle.wheel.puzzleLockActive, false);
        assert.deepEqual(battle.drainEvents().filter(event => event.type === 'puzzleUnlocked'), [{ type: 'puzzleUnlocked', puzzle }]);
      }
      tested++;
    }
  }
  assert.equal(tested, 900);
});

test('resume rejects empty, skipping, and disconnected routes while preserving the profile', () => {
  const storage = memory();
  const run = new Run(127, { storage });
  const root = storage.get(RUN_SAVE_KEY);
  assert.ok(choose(run, 'n1_firstFight'));
  const active = storage.get(RUN_SAVE_KEY);
  for (const [raw, mutate] of [
    [root, state => { state.visibleNodeIds = []; }],
    [root, state => { state.visibleNodeIds = ['n12_tribulation']; }],
    [active, state => { state.visibleNodeIds = ['n12_tribulation']; }],
    [active, state => { state.visitedNodeIds = ['a1_market', 'n1_firstFight']; }],
    [active, state => { state.commandLog[0].command.op = 'wrong'; }],
    [active, state => { state.phase = 'map'; state.visibleNodeIds = state.actGraph[0].next; }],
  ]) {
    const saved = JSON.parse(raw);
    mutate(saved.run);
    storage.set(RUN_SAVE_KEY, JSON.stringify(saved));
    assert.equal(Run.resume(storage), null);
    const { rev, ...kept } = JSON.parse(storage.get(RUN_SAVE_KEY));
    assert.deepEqual(kept, { profile: saved.profile });
  }
});

test('a future profile remains byte-for-byte intact during resume and fresh play', () => {
  const storage = memory();
  new Run(127, { storage });
  const compatible = storage.get(RUN_SAVE_KEY);
  assert.equal(Run.isProfileReadOnly(storage), false);
  for (const key of ['profile', 'initialProfile']) {
    const envelope = JSON.parse(compatible);
    envelope[key].schemaVersion = 27;
    const future = JSON.stringify(envelope, null, 2);
    storage.set(RUN_SAVE_KEY, future);
    const writes = storage.writes;
    assert.equal(Run.resume(storage), null);
    assert.equal(Run.isProfileReadOnly(storage), true);
    const transient = new Run(211, { storage, profile: createProfile() });
    assert.equal(transient.profileReadOnly, true);
    assert.ok(choose(transient, 'n1_firstFight'));
    assert.ok(transient.apply({ op: 'retreat' }));
    assert.equal(storage.get(RUN_SAVE_KEY), future);
    assert.equal(storage.writes, writes);
  }
});

test('with a read-only future profile, in-session progress still carries into the next run', () => {
  const storage = memory();
  new Run(127, { storage });
  const envelope = JSON.parse(storage.get(RUN_SAVE_KEY));
  envelope.profile.schemaVersion = 27;
  const future = JSON.stringify(envelope);
  storage.set(RUN_SAVE_KEY, future);
  const progressed = { ...createProfile(), totalRuns: 1 };
  const next = new Run(211, { storage, profile: progressed });
  assert.equal(next.profileReadOnly, true);
  assert.equal(next.profile.totalRuns, 1, 'the in-memory profile is kept, not reset to a fresh one');
  assert.equal(next.state.phase, 'lot', 'run two of the session draws a lot instead of replaying the curated first map');
  assert.equal(storage.get(RUN_SAVE_KEY), future);
});

test('a full artifact bag never drops an artifact: occupied-slot and bank offers are refused, empty slots still work', () => {
  const fresh = () => {
    const run = new Run(5);
    start(run);
    run.state.phase = 'offer';
    run.state.offers = [{ kind: 'art', id: 'pearl' }];
    run.state.bagArtifacts = ['thunder', 'stamp', 'pipe', 'ladle', 'bell', 'censer'];
    return run;
  };
  const occupied = fresh();
  const taken = occupied.state.slots.findIndex(slot => slot.art);
  assert.equal(occupied.apply({ op: 'choose_offer', index: 0, slotIdx: taken }), false);
  // With a full bag, an unpinned offer still auto-equips when an empty legal wheel slot exists.
  const autoOpen = fresh();
  // 默认落位优先主自动法宝的空邻位（吃得到溢渡），而不是第一个空槽。
  const empty = autoOpen.defaultSlotFor(autoOpen.state.offers[0]);
  const mainSlot = autoOpen.state.slots.find(slot => slot.art === 'sword').index;
  assert.ok(empty !== undefined && !autoOpen.state.slots[empty].art);
  assert.ok([1, 4].includes((empty - mainSlot + 5) % 5), 'lands next to the main automatic artifact');
  assert.equal(autoOpen.apply({ op: 'choose_offer', index: 0 }), true);
  assert.equal(autoOpen.state.slots[empty].art, 'pearl');
  assert.deepEqual(autoOpen.state.bagArtifacts, ['thunder', 'stamp', 'pipe', 'ladle', 'bell', 'censer']);
  // When both the wheel and the bag are full, banking is refused and no artifact is dropped.
  const fullWheel = fresh();
  fullWheel.state.slots[2].art = 'fire';
  fullWheel.state.slots[3].art = 'swordStele';
  fullWheel.state.slots[4].art = 'turtleShell';
  assert.equal(fullWheel.apply({ op: 'choose_offer', index: 0 }), false);
  assert.deepEqual(fullWheel.state.bagArtifacts, ['thunder', 'stamp', 'pipe', 'ladle', 'bell', 'censer']);
  const open = fresh();
  assert.equal(open.apply({ op: 'choose_offer', index: 0, slotIdx: empty }), true);
  assert.equal(open.state.slots[empty].art, 'pearl');
  assert.deepEqual(open.state.bagArtifacts, ['thunder', 'stamp', 'pipe', 'ladle', 'bell', 'censer']);
  const before = [...open.state.slots.map(slot => slot.art), ...open.state.bagArtifacts].filter(Boolean).sort();
  open.state.phase = 'map';
  assert.equal(open.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: taken }), true);
  const after = [...open.state.slots.map(slot => slot.art), ...open.state.bagArtifacts].filter(Boolean).sort();
  assert.deepEqual(after, before, 'equipping from a full bag swaps the displaced artifact back into the bag');
});

test('random save mutations cannot throw or resume an unreachable frontier', () => {
  const storage = memory();
  const originals = new Map();
  const set = storage.set.bind(storage);
  const recording = { ...storage, set(key, raw) {
    const { run } = JSON.parse(raw);
    if (run && !originals.has(run.phase)) originals.set(run.phase, raw);
    set(key, raw);
  } };
  playFirstRun(19, { storage: recording });
  assert.deepEqual([...originals.keys()].sort(), ['battle', 'event', 'map', 'offer', 'settlement', 'starter']);

  const skippedEvent = JSON.parse(originals.get('event'));
  skippedEvent.run.phase = 'map';
  skippedEvent.run.visibleNodeIds = skippedEvent.run.actGraph.find(node => node.id === skippedEvent.run.currentNodeId).next;
  storage.set(RUN_SAVE_KEY, JSON.stringify(skippedEvent));
  assert.equal(Run.resume(storage), null);

  const rng = createStreams(33);
  const bounded = n => Math.floor(random(rng, 'combatStream') * n);
  const replacements = [null, false, 27, '', 1e308, [], {}, ['n12_tribulation'], '__proto__'];
  for (const raw of originals.values()) {
    storage.set(RUN_SAVE_KEY, raw);
    assert.ok(Run.resume(storage), 'valid boundary must resume');
    for (let index = 0; index < 120; index++) {
      const mutated = JSON.parse(raw);
      let object = mutated;
      let key;
      for (let level = 0; level < 6; level++) {
        const keys = Object.keys(object);
        key = keys[bounded(keys.length)];
        const child = object[key];
        if (level === 5 || bounded(5) === 0 || !child || typeof child !== 'object' || !Object.keys(child).length) break;
        object = child;
      }
      if (bounded(4) === 0) delete object[key];
      else object[key] = replacements[bounded(replacements.length)];
      storage.set(RUN_SAVE_KEY, JSON.stringify(mutated));
      const resumed = Run.resume(storage);
      if (!resumed) continue;
      const { state } = resumed;
      const graph = createMap(state.isFirstRunCurated, createStreams(state.seed));
      assert.deepEqual(state.actGraph, graph);
      let frontier = ['n1_firstFight', 'n1_batRaid'];
      let entry = frontier;
      for (const id of state.visitedNodeIds) {
        assert.ok(frontier.includes(id));
        entry = frontier;
        frontier = graph.find(node => node.id === id).next;
      }
      assert.equal(state.currentNodeId, state.visitedNodeIds.at(-1) ?? null);
      assert.deepEqual(state.visibleNodeIds, state.phase === 'map' ? frontier : state.phase === 'settlement' ? [] : entry);
      if (state.phase === 'map') assert.ok(resumed.availableNodes.length);
    }
  }
});

test('battle and run clocks keep reviewer edge deltas and random partitions in sync', () => {
  const rng = createStreams(211);
  const result = (parts, mode) => {
    const run = mode === 'run' ? new Run(3) : null;
    if (run) assert.ok(choose(run, 'n1_firstFight'));
    const battle = run?.battle ?? new Battle({ minMs: 90_000, groups: [] }, { slots: [{ art: 'sword' }] }, createStreams(3));
    for (const dt of parts) (run ?? battle).step(dt);
    return [run?.state.frame ?? battle.elapsedMs / 10, battle.wheel.tick, run?.hash() ?? stateHash(battle.snapshot())];
  };
  for (const mode of ['battle', 'run']) {
    const dt = 0.00999999995;
    const edge = result([100 * dt], mode);
    assert.equal(edge[0], 100);
    assert.deepEqual(result(Array(100).fill(dt), mode), edge);
    for (const totalNs of [999_999_400, 1_000_000_000, 1_000_000_400]) {
      const expected = result([totalNs / 1e9], mode);
      assert.equal(expected[0], totalNs < 1e9 ? 99 : 100);
      for (let attempt = 0; attempt < 40; attempt++) {
        const parts = [];
        let remaining = totalNs;
        while (remaining > 0) {
          const chunk = Math.min(remaining, 1 + Math.floor(random(rng, 'combatStream') * 50_000_000));
          parts.push(chunk / 1e9);
          remaining -= chunk;
        }
        assert.deepEqual(result(parts, mode), expected);
      }
    }
  }
});

test('slowRed counts carried seals and diagnoses omit values that round to zero', () => {
  const battle = new Battle({ groups: [], minMs: 60_000 }, {
    slots: [{ art: 'greatsword', chargeMilli: 36_000 }, { art: 'stamp', mod: 'ward' }],
  }, createStreams(900));
  for (let i = 0; i < 5; i++) {
    battle.apply({ op: 'tap_slot', slotIdx: 0 });
    battle.step(3);
  }
  assert.equal(battle.stats.redCount, 5);
  const report = { ...battle.stats, node: 'n1_firstFight', elapsedMs: battle.elapsedMs, clouds: 0 };
  assert.deepEqual(diagnose([report], ['greatsword', 'stamp'], []),
    [{ id: 'slowRed', params: { count: 2, avgSec: 3 } }, { id: 'nearSet', params: { have: 2, need: 1 } }]);
  const tiny = { ...report, wallLost: 0.04, redCount: 1, redTotalMs: 10,
    voidedMilli: 1, timeFullDantianMs: 20, missedLockMs: 10 };
  assert.deepEqual(diagnose([tiny], ['greatsword'], [], [], 2), []);
});

test('the opening checkpoint tolerates a failing storage write and retries it later', () => {
  const storage = memory();
  let full = true;
  const flaky = { get: key => storage.get(key), remove: key => storage.remove(key),
    set(key, value) { if (full) throw new Error('QuotaExceededError'); storage.set(key, value); } };
  const run = new Run(31, { storage: flaky });
  assert.equal(storage.get(RUN_SAVE_KEY), null);
  assert.equal(run.state.phase, 'starter');
  full = false;
  run.persistBoundary();
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.runId, run.state.runId);
});

test('offer resonance tags are validated on resume: a tag missing its referenced id drops the run, not the profile', () => {
  const { run } = playFirstRun(9);
  const log = run.replayRecord();
  const reward = log.commands.find(entry => entry.command.op === 'choose_offer');
  const offer = Run.replay({ ...log, finalFrame: reward.frame, commands: log.commands.slice(0, reward.seq) });
  assert.equal(offer.state.phase, 'offer');
  const storage = memory();
  offer.storage = storage;
  offer.checkpoint();
  assert.equal(Run.resume(storage)?.state.phase, 'offer', 'the untouched offer save resumes');
  const envelope = JSON.parse(storage.get(RUN_SAVE_KEY));
  const tagged = envelope.run.offers.find(item => item.resonance.length) ?? envelope.run.offers[0];
  tagged.resonance = [{ id: 'withArt' }];
  storage.set(RUN_SAVE_KEY, JSON.stringify(envelope));
  assert.equal(Run.resume(storage), null);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY))?.profile?.totalRuns ?? 0, envelope.profile.totalRuns);
});

test('a corrupt save whose cleanup write fails still starts a fresh in-memory run', () => {
  const storage = memory();
  new Run(41, { storage });
  const envelope = JSON.parse(storage.get(RUN_SAVE_KEY));
  envelope.run.actGraph = 'broken';
  storage.set(RUN_SAVE_KEY, JSON.stringify(envelope));
  const corrupt = storage.get(RUN_SAVE_KEY);
  const full = { get: key => storage.get(key), remove: key => storage.remove(key), set() { throw new Error('QuotaExceededError'); } };
  const run = new Run(42, { storage: full });
  assert.equal(run.state.phase, 'starter');
  assert.equal(run.savePending, true);
  assert.equal(storage.get(RUN_SAVE_KEY), corrupt);
});

test('a failed write on the battle-ending frame still settles the battle and keeps the snapshot', () => {
  const storage = memory();
  const run = new Run(19, { storage });
  assert.ok(choose(run, 'n1_firstFight'));
  storage.set = () => { throw new Error('QuotaExceededError'); };
  for (let i = 0; i < 20_000 && run.battle; i++) run.advanceFrames(1);
  assert.equal(run.battle, null);
  assert.notEqual(run.state.phase, 'battle');
  assert.equal(run.savePending, true);
});

test('a new run never regresses the profile: the disk copy with more completed runs wins over a stale session copy', () => {
  const storage = memory();
  new Run(51, { storage });
  const envelope = JSON.parse(storage.get(RUN_SAVE_KEY));
  envelope.profile.totalRuns = 7;
  delete envelope.run;
  storage.set(RUN_SAVE_KEY, JSON.stringify(envelope));
  const run = new Run(52, { storage, profile: { ...createProfile(), totalRuns: 1 } });
  assert.equal(run.profile.totalRuns, 7);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).profile.totalRuns, 7);
});

test('a pending snapshot is never written over a newer build or more progress saved meanwhile', () => {
  for (const mutate of [e => { e.profile.schemaVersion = 999; }, e => { e.profile.totalRuns = 9; }]) {
    const storage = memory();
    const set = storage.set;
    let full = true;
    storage.set = function (key, value) { if (full) throw new Error('QuotaExceededError'); set.call(this, key, value); };
    const run = new Run(53, { storage });
    assert.equal(run.savePending, true);
    full = false;
    const other = JSON.parse(JSON.stringify({ profile: { ...createProfile(), totalRuns: 3 } }));
    mutate(other);
    storage.set(RUN_SAVE_KEY, JSON.stringify(other));
    const before = storage.get(RUN_SAVE_KEY);
    run.persistBoundary();
    assert.equal(storage.get(RUN_SAVE_KEY), before);
    assert.equal(run.savePending, false);
    assert.equal(run.saveDetached, true);
  }
});

test('an unreadable storage at start still begins a run, and presentation data is frozen with its boundary', () => {
  const storage = memory();
  let readable = false;
  const flaky = { get: key => { if (!readable) throw new Error('SecurityError'); return storage.get(key); },
    set: (key, value) => storage.set(key, value), remove: key => storage.remove(key) };
  const run = new Run(54, { storage: flaky });
  assert.equal(run.state.phase, 'starter');
  readable = true;
  const stats = { kills: 0 };
  run.presentation = stats;
  const failing = storage.set;
  storage.set = () => { throw new Error('QuotaExceededError'); };
  assert.ok(choose(run, 'n1_firstFight'));
  assert.equal(run.savePending, true);
  stats.kills = 5; // live stats keep moving after the boundary
  storage.set = failing;
  run.persistBoundary();
  const resumed = Run.resume(flaky);
  assert.equal(resumed.state.phase, 'battle');
  assert.deepEqual(resumed.presentation, { kills: 0 }, 'the retried snapshot carries the stats of its own boundary');
});

test('a failed disk check keeps the snapshot pending; a same-progress change on disk is never rolled back', () => {
  // Verification read fails once: nothing is written, the snapshot stays pending.
  const storage = memory();
  const run = new Run(61, { storage });
  start(run);
  const get = storage.get;
  storage.get = () => { throw new Error('SecurityError'); };
  assert.ok(choose(run, 'n1_firstFight'));
  assert.equal(run.savePending, true);
  storage.get = get;
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.phase, 'map');
  run.persistBoundary();
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.phase, 'battle');

  // Two sessions from the same save: B moves on, A's late write of an older boundary must not roll B back.
  const shared = memory();
  new Run(62, { storage: shared });
  const a = Run.resume(shared);
  const b = Run.resume(shared);
  const set = shared.set;
  shared.set = () => { throw new Error('QuotaExceededError'); };
  assert.ok(choose(a, 'n1_firstFight'));
  assert.equal(a.savePending, true);
  shared.set = set;
  assert.ok(choose(b, 'n1_firstFight'));
  b.advanceFrames(300);
  b.persistBoundary();
  const bSaved = shared.get(RUN_SAVE_KEY);
  a.persistBoundary();
  assert.equal(shared.get(RUN_SAVE_KEY), bSaved);
  assert.equal(a.saveDetached, true);
  // The session that owns the latest revision keeps writing normally.
  assert.equal(b.saveDetached, false);
});

test('normal single-session play never trips the revision check: full run, resume, title, second run, cleanup', () => {
  const storage = memory();
  const { run } = playFirstRun(7, { storage });
  assert.equal(run.state.phase, 'settlement');
  assert.equal(run.saveDetached, false);
  assert.equal(run.savePending, false);
  const settled = JSON.parse(storage.get(RUN_SAVE_KEY));
  assert.equal(settled.run.phase, 'settlement');
  assert.equal(typeof settled.rev, 'string');

  // Back at the title: the save is resumed read-only, then a second run replaces it.
  const atTitle = Run.resume(storage);
  assert.equal(atTitle.state.phase, 'settlement');
  const second = new Run(8, { storage, profile: atTitle.profile });
  assert.ok(second.apply({ op: 'draw_lot' }));
  const first = second.state.visibleNodeIds[0];
  assert.ok(choose(second, first));
  assert.equal(second.saveDetached, false);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.runId, second.state.runId);

  // Reload mid-run (resume from disk) and keep saving through the next boundary.
  const reloaded = Run.resume(storage);
  for (let i = 0; i < 40_000 && reloaded.battle; i++) reloaded.advanceFrames(1);
  assert.notEqual(reloaded.state.phase, 'battle');
  assert.equal(reloaded.saveDetached, false);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.battleReports.length, reloaded.state.battleReports.length);

  // A corrupt run is cleaned up on read; the run started right after still saves normally.
  const corrupt = JSON.parse(storage.get(RUN_SAVE_KEY));
  corrupt.run.actGraph = 'broken';
  storage.set(RUN_SAVE_KEY, JSON.stringify(corrupt));
  const fresh = new Run(9, { storage });
  assert.equal(fresh.saveDetached, false);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.runId, fresh.state.runId);

  // A pre-revision save (no rev field) resumes and keeps saving.
  const legacy = JSON.parse(storage.get(RUN_SAVE_KEY));
  delete legacy.rev;
  storage.set(RUN_SAVE_KEY, JSON.stringify(legacy));
  const old = Run.resume(storage);
  if (old.state.phase === 'lot') assert.ok(old.apply({ op: 'draw_lot' }));
  assert.ok(choose(old, old.state.visibleNodeIds[0]));
  assert.equal(old.saveDetached, false);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.visitedNodeIds.length, 1);
});

test('full dantian or pending pipe never blocks casting a ready manual skill', () => {
  const wheel = new Wheel({
    bodyId: 'sanxiu',
    dantianMilli: 30_000,
    pipeMilli: 6_000,
    slots: [
      { art: 'sword', chargeMilli: 12_000 },
      { art: 'greatsword', chargeMilli: 36_000 },
    ],
  });
  assert.equal(wheel.canUseUltimate, true);
  assert.equal(wheel.pipePending, true);
  wheel.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.ok(wheel.events.some(e => e.type === 'onCast' && e.slotIdx === 1 && e.castKind === 'player_manual'),
    'tapping a ready manual skill must cast even when dantian is full and pipePending is active');
  assert.equal(wheel.slots[1].chargeMilli, 0);

  // Even when dantian is not yet full, tapping a full manual slot must cast instead of a 0-transfer pipe delivery.
  const partial = new Wheel({
    bodyId: 'sanxiu',
    dantianMilli: 12_000,
    pipeMilli: 6_000,
    slots: [{ art: 'greatsword', chargeMilli: 36_000 }],
  });
  assert.equal(partial.canUseUltimate, false);
  assert.equal(partial.pipePending, true);
  partial.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.ok(partial.events.some(e => e.type === 'onCast' && e.slotIdx === 0 && e.castKind === 'player_manual'));
  assert.equal(partial.slots[0].chargeMilli, 0);
});
