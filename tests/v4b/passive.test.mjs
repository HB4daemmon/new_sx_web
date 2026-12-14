// 被动蓄势法宝（docs/shanhai/v4/11_PASSIVE_ARTIFACT_DESIGN.md §七.8）。只跑无头内核，不开浏览器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle, BOSS_KINDS } from '../../build/v4b/core/battle.js';
import { assertLedger, Wheel } from '../../build/v4b/core/bus.js';
import { ART, PASSIVE_FORBIDDEN_MODS } from '../../build/v4b/core/content.js';
import { ART_IDS, BODY_IDS, MOD_IDS, REALM_IDS, RELIC_IDS } from '../../build/v4b/core/ids.js';
import { createProfile, migrate, settleProfile } from '../../build/v4b/core/profile.js';
import { createStreams, random, stateHash } from '../../build/v4b/core/rng.js';
import { passiveCarryTier, Run } from '../../build/v4b/core/run.js';
import {
  chargeCap, effectiveLayersPermille, passiveColorTier, passiveCum, passiveDecay, passiveGain, passiveHardCap,
  passiveIntakeCap, passiveTierOf, PASSIVE_PHYSICS, slotCap, tierOf, wrapSlot,
} from '../../build/v4b/core/slots.js';

const PASSIVES = ART_IDS.filter(id => ART[id].kind === 'passive');
const slot = (art, chargeMilli = 0, mod = null, other = {}) => ({ art, chargeMilli, mod, ...other });
const effects = (wheel, id) => wheel.events.filter(event => event.type === 'onProjectileFire' && event.effect === id);
const tierEvents = wheel => wheel.events.filter(event => event.type === 'onPassiveTier');
const natural = ledger => ledger.transfers.find(entry => entry.source === 'natural');
const received = (record, index) => record.receipts.filter(r => r.slotIdx === index).reduce((sum, r) => sum + r.amountMilli, 0);

test('passive catalogue: five passive artifacts, power 0, three milestones each', () => {
  assert.deepEqual(PASSIVES, ['swordStele', 'thunderBanner', 'riverVase', 'sealStele', 'turtleShell']);
  for (const id of PASSIVES) {
    assert.equal(ART[id].power, 0);
    assert.equal(ART[id].passive.milestones.length, 3);
  }
  assert.deepEqual(PASSIVE_FORBIDDEN_MODS, ['lock', 'burst', 'hover']);
});

test('① tier cost curve: 36k / 70k / 136k / 196k; shallow stops at 6, abyss costs ×1.5', () => {
  assert.deepEqual([3, 5, 8, 10].map(n => passiveCum(n, null)), [36_000, 70_000, 136_000, 196_000]);
  assert.deepEqual([1, 2, 9, 12, 15].map(n => passiveCum(n, null)), [10_000, 22_000, 164_000, 272_000, 416_000]);
  assert.equal(passiveCum(3, 'shallow'), 18_000);
  assert.equal(passiveCum(3, 'abyss'), 54_000);
  assert.equal(passiveTierOf({ chargeMilli: 1_000_000, mod: 'shallow' }), 6);
  assert.equal(passiveHardCap({ mod: 'shallow' }), passiveCum(6, 'shallow'));
  assert.equal(passiveTierOf({ chargeMilli: passiveCum(30, null) + 5_000, mod: null }), 30);
  assert.equal(passiveTierOf({ chargeMilli: 69_999, mod: null }), 4);
  assert.equal(passiveTierOf({ chargeMilli: 70_000, mod: null }), 5);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8, 12].map(passiveColorTier), [0, 1, 1, 2, 2, 3, 3, 3]);
  assert.deepEqual([4, 5, 7, 8, 9, 10, 20].map(passiveIntakeCap), [Infinity, 2_500, 2_500, 1_800, 1_800, 1_000, 1_000]);
  assert.deepEqual([3, 5, 6, 8, 10, 15, 20].map(n => passiveDecay(n, null)), [500, 500, 650, 950, 1_250, 2_000, 2_000]);
  assert.equal(passiveDecay(8, 'gourd'), 475);
  assert.deepEqual([5, 8, 10, 14, 20].map(effectiveLayersPermille), [5_000, 6_800, 8_000, 9_000, 9_000]);
  // An unlimited passive in tierOf still reads as a 0–3 colour tier for 三色共鸣铃 and 连环玉扣.
  assert.equal(tierOf(slot('swordStele', 136_000)), 3);
});

test('① a passive at the top keeps climbing with no tier ceiling', () => {
  const wheel = new Wheel({ realm: 'jindan', slots: [slot('swordStele')] });
  for (let i = 0; i < 160; i++) assertLedger(wheel.pulse());
  assert.ok(wheel.passiveTier(0) >= 11, `tier ${wheel.passiveTier(0)}`);
  assert.ok(wheel.slots[0].chargeMilli > 3 * 12_000 * 6);
});

test('② intake cap: a tier-5 passive at the top under jindan spills 2 000 a pulse, 50 / 50, and fires twinChannel', () => {
  const wheel = new Wheel({
    realm: 'jindan', relics: { twinChannel: 1 },
    slots: [slot('swordStele', 70_000), slot('greatsword'), {}, {}, slot('thunder')],
  });
  const ledger = wheel.pulse();
  assertLedger(ledger);
  const record = natural(ledger);
  assert.equal(received(record, 0), 2_500);
  assert.equal(received(record, 1), 1_000);
  assert.equal(received(record, 4), 1_000);
  assert.equal(wheel.events.filter(event => event.type === 'onOverflowPulse')[0].amountMilli, 2_000);
  assert.equal(effects(wheel, 'twinChannel').length, 1);
  // Below tier 5 the top swallows everything; at tier 10+ only 1 000 a pulse.
  const low = new Wheel({ realm: 'jindan', slots: [slot('swordStele', 52_000), slot('greatsword'), {}, {}, {}] });
  assert.equal(received(natural(low.pulse()), 0), 4_500);
  const high = new Wheel({ realm: 'jindan', slots: [slot('swordStele', 196_000), slot('greatsword'), {}, {}, {}] });
  assert.equal(received(natural(high.pulse()), 0), 1_000);
});

test('② 双溢窍 on a passive top splits 30 % to both neighbours first; that split is not an overflow event', () => {
  const wheel = new Wheel({ realm: 'lianqi', relics: { twinChannel: 1 },
    slots: [slot('thunderBanner', 0, 'twin'), slot('greatsword'), {}, {}, slot('thunder')] });
  const record = natural(wheel.pulse());
  assert.deepEqual([received(record, 0), received(record, 1), received(record, 4)], [2_100, 450, 450]);
  assert.equal(effects(wheel, 'twinChannel').length, 0);
  assert.equal(wheel.events.filter(event => event.type === 'onOverflowPulse').length, 0);
});

test('③ outside spirit only holds a passive up to tier 3; 玉壶 from tier 3 accepts up to tier 5', () => {
  const run = art => {
    const wheel = new Wheel({ slots: [slot('sword', 36_000), slot(art, 40_000), {}, {}, slot('greatsword', 36_000)] });
    const ledger = wheel.pulse();
    assertLedger(ledger);
    return { wheel, record: natural(ledger), ledger };
  };
  const stele = run('swordStele');
  assert.equal(received(stele.record, 1), 0);
  assert.equal(stele.ledger.voided, 3_000);
  assert.equal(slotCap(stele.wheel.slots[1]), 36_000);
  const vase = run('riverVase');
  assert.equal(received(vase.record, 1), 1_620); // its own tier-3 inflow bonus (+240) reaches the full top first
  assert.equal(slotCap(vase.wheel.slots[1]), 70_000);
  assert.equal(chargeCap(vase.wheel.slots[1]), passiveCum(30, null));
  // A tier-0 passive next to a full top fills from overflow, but never past cum(3).
  const wheel = new Wheel({ slots: [slot('sword', 36_000), slot('sealStele', 35_000), {}, {}, slot('greatsword', 36_000)] });
  wheel.pulse();
  assert.ok(wheel.slots[1].chargeMilli <= 36_000);
});

test('④ slow decay, threshold clamp and 2 s 守境息, re-armed by returning to the top', () => {
  const wheel = new Wheel({ slots: [{}, {}, slot('swordStele', 70_300), {}, {}] });
  let ledger = wheel.pulse();
  assertLedger(ledger);
  assert.equal(wheel.slots[2].chargeMilli, 70_000);
  assert.equal(ledger.decayed, 300);
  assert.equal(wheel.slots[2].passiveGraceTicks, 8);
  assert.equal(wheel.events.filter(event => event.type === 'onPassiveGrace')[0].milestone, 5);
  assert.ok(wheel.passiveWarning(2));
  for (let i = 0; i < 8; i++) {
    ledger = wheel.pulse();
    assert.equal(ledger.decayed, 0, `grace pulse ${i}`);
    assert.equal(wheel.slots[2].chargeMilli, 70_000);
  }
  ledger = wheel.pulse();
  assert.equal(ledger.decayed, 500);
  assert.equal(wheel.passiveTier(2), 4);
  assert.deepEqual(tierEvents(wheel).map(e => [e.from, e.to, e.milestone, e.lost]), [[5, 4, 5, true]]);
  assert.equal(wheel.slots[2].passiveGraceArmed & 0b010, 0);
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 2 });
  assert.equal(wheel.slots[2].passiveGraceArmed, 0b111);
  // 倒扣葫口：衰减减半，守境息 4 秒。
  const gourd = new Wheel({ slots: [{}, {}, slot('swordStele', 70_100, 'gourd'), {}, {}] });
  gourd.pulse();
  assert.equal(gourd.slots[2].passiveGraceTicks, 16);
  assert.equal(passiveDecay(5, 'gourd'), 250);
});

test('④ 回流底 sends a third of every passive decay to the dantian, conserved', () => {
  const wheel = new Wheel({ slots: [{}, {}, slot('thunderBanner', 60_000, 'backflow'), {}, {}] });
  const ledger = wheel.pulse();
  assertLedger(ledger);
  // 归元体自然入流聚 20%（600）+ 回流底返还被动衰减的 1/3（166）。
  assert.equal(wheel.dantianMilli, 766);
  assert.equal(ledger.decayed, 334);
  const backflow = ledger.transfers.find(entry => entry.source === 2);
  assert.equal(backflow.received, 166);
  assert.equal(backflow.receipts[0].slotIdx, 'dantian');
});

test('⑤ milestone beads pay once per battle per threshold and respect the red line', () => {
  const wheel = new Wheel({ slots: [slot('riverVase', 35_000)] });
  let ledger = wheel.pulse();
  assertLedger(ledger);
  assert.equal(wheel.passiveTier(0), 3);
  // 自然入流 3000 + 归元入窍聚珠 600 + 里程碑溅珠 2000 = 5600。
  assert.equal(wheel.dantianMilli, 2_600);
  assert.equal(ledger.transfers.find(entry => entry.source === 'milestone').received, 2_000);
  assert.equal(ledger.issued, 5_600);
  // Drop below 3 and climb back: no second bead (only 4 × 600 inflow gathers).
  wheel.slots[0].chargeMilli = 35_000;
  wheel.rotateSystem(1);
  wheel.pulse();
  wheel.rotateSystem(0);
  const ledgers = [];
  for (let i = 0; i < 3; i++) ledgers.push(wheel.pulse());
  assert.equal(wheel.passiveTier(0), 3);
  // 1 拍离顶时玉壶 2 阶给邻槽 +160 入流（聚珠 632），回顶 3 拍各聚 600，共 +2432，无二次溅珠。
  assert.equal(wheel.dantianMilli, 5_032);
  assert.ok(!ledgers.some(item => item.transfers.some(entry => entry.source === 'milestone')));
  // Red line: 18k a second in 练气. A 14k natural request + 2.8k inflow gather leaves 1.2k for the 2k bead.
  const capped = new Wheel({ slots: [slot('swordStele', 35_000)] });
  ledger = capped.pulse(11_000);
  assertLedger(ledger);
  assert.equal(ledger.requested, 18_800);
  assert.equal(ledger.issued, 18_000);
  assert.equal(ledger.redLineTruncated, 800);
  assert.equal(ledger.transfers.find(entry => entry.source === 'milestone').received, 1_200);
  assert.equal(capped.dantianMilli, 4_000);
  // 雷骨：溅珠改为雷势。
  const leigu = new Wheel({ bodyId: 'leigu', slots: [slot('swordStele', 69_000)] });
  leigu.pulse();
  assert.equal(leigu.leiguMomentum, 2);
  assert.equal(leigu.dantianMilli, 0);
});

test('⑥ 剑碑 milestones: gleam every third sword auto, shards on any cast (4 per second), sword rain at 8', () => {
  const wheel = new Wheel({ slots: [slot('sword', 24_000), {}, slot('swordStele', 50_000), {}, {}] });
  let gleams = 0;
  for (let i = 0; i < 12; i++) { wheel.pulse(); gleams += effects(wheel, 'swordGleam').length; }
  assert.equal(gleams, 2); // six auto casts
  const shard = new Wheel({ slots: [slot('greatsword', 36_000), slot('stamp', 36_000), slot('swordStele', 70_000),
    slot('thunder', 36_000), slot('pearl', 36_000)] });
  let shards = 0;
  for (let i = 0; i < 6; i++) {
    const index = [0, 1, 3, 4, 0, 1][i];
    shard.slots[index].chargeMilli = 36_000;
    shard.apply({ op: 'tap_slot', slotIdx: index });
    shards += effects(shard, 'swordShard').length;
  }
  assert.equal(shards, 4);
  const rain = new Wheel({ slots: [{}, {}, slot('swordStele', 300_000), {}, {}] });
  const counts = [];
  for (let i = 0; i < 48; i++) { rain.pulse(); counts.push(...effects(rain, 'swordRain').map(e => e.count)); }
  assert.deepEqual(counts, [8, 8]);
});

test('⑥ 雷旗: drag bolt on settle, heaven bolt at most every 2 pulses, thunder pool every sixth', () => {
  const wheel = new Wheel({ slots: [slot('greatsword', 36_000), slot('stamp', 36_000), slot('thunderBanner', 40_000), {}, {}] });
  wheel.pulse();
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  assert.deepEqual(effects(wheel, 'dragBolt').map(e => e.slotIdx), [0]);
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 2 });
  assert.equal(effects(wheel, 'dragBolt').length, 0, 'one per pulse');
  wheel.pulse();
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 3, reversed: true });
  assert.equal(effects(wheel, 'dragBolt').length, 0, 'reversed drags do not count');

  const banner = new Wheel({ slots: [slot('greatsword', 36_000), slot('stamp', 36_000), slot('thunderBanner', 136_000), {}, {}] });
  banner.pulse();
  banner.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.equal(effects(banner, 'heavenBolt').length, 1);
  banner.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.equal(effects(banner, 'heavenBolt').length, 0);
  let bolts = 1, pools = 0;
  for (let i = 0; i < 24; i++) {
    banner.slots[2].chargeMilli = 160_000;
    banner.pulse();
    banner.slots[0].chargeMilli = 36_000;
    banner.apply({ op: 'tap_slot', slotIdx: 0 });
    bolts += effects(banner, 'heavenBolt').length;
    pools += effects(banner, 'thunderPool').length;
  }
  assert.equal(bolts, 13);
  assert.equal(pools, 2);
});

test('⑥ 玉壶: inflow bonus for other tops, Auto decay −40 % at 5, conserved 500 to the dantian at 8', () => {
  const wheel = new Wheel({ slots: [slot('sword', 0), slot('fire', 24_000), slot('riverVase', 70_000), {}, {}] });
  const ledger = wheel.pulse();
  assert.equal(wheel.events.find(event => event.type === 'onNaturalPulse').requestedMilli, 3_400);
  assert.equal(ledger.requested, 4_080);
  assert.equal(wheel.slots[1].chargeMilli, 24_000 - 720);
  const self = new Wheel({ slots: [slot('riverVase', 70_000)] });
  self.pulse();
  assert.equal(self.events.find(event => event.type === 'onNaturalPulse').requestedMilli, 3_000, 'no self-feeding');
  const honed = new Wheel({ slots: [slot('sword'), slot('fire', 24_000), slot('riverVase', 70_000, null, { honed: true }), {}, {}] });
  honed.pulse();
  assert.equal(honed.slots[1].chargeMilli, 24_000 - 480);
  const sea = new Wheel({ slots: [{}, {}, slot('riverVase', 140_000), {}, {}] });
  const before = sea.slots[2].chargeMilli;
  const sip = sea.pulse();
  assertLedger(sip);
  assert.equal(sip.transfers.find(entry => entry.source === 2).received, 500);
  // 8 阶玉壶给非顶位主槽 +540 入流（3540 × 20% = 708 聚珠）+ 500 百川归海转入 = 1208。
  assert.equal(sea.dantianMilli, 1_208);
  assert.equal(sea.slots[2].chargeMilli, before - 950 - 500);
});

test('⑥ 镇碑: refill the emptied seal once per 8 pulses, quake at 5, crush at 8', () => {
  const wheel = new Wheel({ slots: [slot('greatsword', 36_000), slot('thunder', 36_000), slot('sealStele', 136_000), {}, {}] });
  wheel.pulse();
  let ledger = wheel.apply({ op: 'tap_slot', slotIdx: 0 });
  assertLedger(ledger);
  assert.equal(wheel.slots[0].chargeMilli, 6_000);
  assert.deepEqual(effects(wheel, 'sealRefill').map(e => e.amountMilli), [6_000]);
  assert.equal(effects(wheel, 'sealQuake').length, 1);
  assert.equal(effects(wheel, 'sealCrush').length, 1);
  ledger = wheel.apply({ op: 'tap_slot', slotIdx: 1 });
  assert.equal(effects(wheel, 'sealRefill').length, 0, 'once per 8 pulses');
  assert.equal(wheel.slots[1].chargeMilli, 0);
  const battle = new Battle({ groups: [], minMs: 999_000 }, {
    slots: [slot('greatsword', 36_000), {}, slot('sealStele', 136_000), {}, {}],
  }, createStreams(5));
  const boss = battle.spawn('boss', 1, 0.6);
  const crow = battle.spawn('crow', 0, 0.6, 9_999);
  battle.pulse();
  battle.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.equal(crow.controlledUntil - battle.elapsedMs, 600);
  assert.equal(boss.controlledUntil - battle.elapsedMs, 300);
});

test('⑥ 龟甲: gate damage −3 % × E(n), shield every 40 pulses (max 2), recoil at 5, mend at 8', () => {
  const battle = new Battle({ groups: [], minMs: 999_000 }, {
    slots: [{}, {}, slot('turtleShell', 136_000), {}, {}], gateHp: 50,
  }, createStreams(9));
  assert.equal(battle.wheel.passiveBuffs().gateReductionBp, 2_040);
  let shields = 0;
  for (let i = 0; i < 120; i++) {
    battle.wheel.slots[2].chargeMilli = 140_000;
    battle.pulse();
    shields = Math.max(shields, battle.shield);
  }
  assert.equal(shields, 2);
  assert.ok(battle.gateHp > 50, 'mended');
  const crow = battle.spawn('crow', 1, 0.9, 9_999);
  const z = crow.z;
  battle.spawn('golem', 1, 1, 9_999);
  for (let i = 0; i < 120 && battle.shield; i++) battle.advanceFrame();
  const events = battle.drainEvents();
  assert.ok(events.some(event => event.type === 'onProjectileFire' && event.effect === 'turtleRecoil'));
  assert.ok(crow.z < z + 0.1);
  const raw = new Battle({ groups: [], minMs: 999_000 }, { slots: [{}, {}, slot('turtleShell', 136_000), {}, {}] },
    createStreams(9));
  raw.spawn('golem', 1, 1, 9_999);
  for (let i = 0; i < 101; i++) raw.advanceFrame();
  const wall = raw.drainEvents().find(event => event.type === 'wall');
  assert.equal(wall.damage, Math.floor(8 * (10_000 - 2_040) / 100) / 100);
});

test('⑦ assembly: forbidden mods and a third passive are refused', () => {
  const run = new Run(77, { profile: migrate({}) });
  assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
  assert.equal(run.state.phase, 'map');
  run.state.bagArtifacts = ['swordStele', 'thunderBanner', 'riverVase'];
  run.state.bagMods = ['lock', 'burst', 'hover', 'gourd'];
  assert.ok(run.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 3 }));
  for (const index of [0, 0, 0]) assert.equal(run.apply({ op: 'equip', kind: 'mod', index, slotIdx: 3 }), false);
  assert.ok(run.apply({ op: 'equip', kind: 'mod', index: 3, slotIdx: 3 }));
  assert.equal(run.state.slots[3].mod, 'gourd');
  assert.ok(run.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 4 }));
  assert.equal(run.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 0 }), false, 'third passive');
  assert.equal(run.state.bagArtifacts.length, 1);
  // A passive cannot go into a slot that already carries 锁灵封.
  run.state.slots[0].mod = 'lock';
  run.state.bagArtifacts = ['sealStele'];
  run.state.slots[4].art = null;
  assert.equal(run.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 0 }), false);
});

test('⑦ 战间保留底势: peak 8 / 5 / 3 restarts the next battle at tier 5 / 3 / 1, below 3 resets to 0', () => {
  assert.deepEqual([0, 2, 3, 4, 5, 7, 8, 14].map(passiveCarryTier), [0, 0, 1, 1, 3, 3, 5, 5]);
  for (const [peakCharge, carried] of [[140_000, 5], [72_000, 3], [37_000, 1], [30_000, 0]]) {
    const run = new Run(77, { profile: migrate({}) });
    assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
    run.state.slots[3].art = 'swordStele';
    run.state.slots[3].chargeMilli = 0;
    assert.ok(run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
    run.battle.wheel.slots[3].chargeMilli = peakCharge;
    run.battle.pulse();
    run.apply({ op: 'retreat' });
    const slot = run.state.slots[3];
    assert.equal(passiveTierOf(slot), carried, `peak ${peakCharge}`);
    assert.equal(slot.passiveMilestonesHit, 0);
    assert.equal(slot.passiveGraceArmed, 0b111);
    assert.equal(run.state.carryOver.manualSealedChargeMilli[3], slot.chargeMilli);
    if (carried) assert.equal(slot.chargeMilli, (passiveCum(carried, null) + passiveCum(carried + 1, null)) / 2);
  }
  // The next battle starts above the base tier, marks crossed milestones as paid (no free beads) and keeps the ledger whole.
  const run = new Run(78, { profile: migrate({}) });
  assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
  run.state.slots[3].art = 'thunderBanner';
  run.state.slots[3].chargeMilli = (passiveCum(5, null) + passiveCum(6, null)) / 2;
  assert.ok(run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
  const wheel = run.battle.wheel;
  assert.equal(wheel.passiveTier(3), 5);
  assert.equal(wheel.slots[3].passiveMilestonesHit, 0b011, '3 and 5 already crossed');
  run.battle.pulse();
  assert.equal(wheel.events.filter(event => event.type === 'onPassiveTier' && event.milestone).length, 0);
  assertLedger(run.battle.lastLedger);
  // The carried base survives a save/resume boundary.
  const storage = new Map();
  const saved = new Run(79, { storage, profile: migrate({}) });
  assert.ok(saved.apply({ op: 'choose_starter', art: 'sword' }));
  saved.state.slots[4].art = 'turtleShell';
  saved.state.artTiers.turtleShell = 3;
  saved.state.slots[4].chargeMilli = 0;
  assert.ok(saved.apply({ op: 'choose_node', targetNodeId: 'n1_batRaid' }));
  saved.battle.wheel.slots[4].chargeMilli = 140_000;
  saved.battle.pulse();
  saved.battle.spawns.length = saved.battle.enemies.length = 0;
  saved.step(1);
  assert.equal(saved.state.phase, 'offer');
  assert.equal(passiveTierOf(saved.state.slots[4]), 5);
  const resumed = Run.resume(storage);
  assert.equal(resumed.hash(), saved.hash());
  assert.equal(passiveTierOf(resumed.state.slots[4]), 5);
});

test('⑦ passives move up front: three on a new profile, the other two after the first settlement', () => {
  const fresh = migrate({});
  assert.deepEqual(PASSIVES.filter(id => fresh.unlockedArtifacts.includes(id)), ['swordStele', 'thunderBanner', 'turtleShell']);
  const profile = migrate({});
  assert.deepEqual(settleProfile(profile, false).arts, ['riverVase', 'sealStele']);
  assert.equal(settleProfile(profile, false).arts, undefined);
  assert.ok(PASSIVES.every(id => profile.unlockedArtifacts.includes(id)));
  // Older saves past their first run gain every passive on migration.
  assert.ok(PASSIVES.every(id => migrate({ runs: 2, unlockedArtifacts: ['sword'] }).unlockedArtifacts.includes(id)));
  // The first two drafts of a first run already show a passive and a new-slot artifact.
  for (const id of ['n1_firstFight', 'n1_batRaid']) {
    const run = new Run(5, { profile: createProfile() });
    assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
    assert.ok(run.apply({ op: 'choose_node', targetNodeId: id }));
    run.battle.spawns.length = run.battle.enemies.length = 0;
    run.step(1);
    const offers = run.state.offers;
    assert.ok(offers.some(o => o.kind === 'art' && ART[o.id].kind === 'passive'), id);
    assert.ok(offers.some(o => o.kind === 'art' && ART[o.id].kind !== 'passive'), id);
    const passive = offers.findIndex(o => o.kind === 'art' && ART[o.id].kind === 'passive');
    assert.ok(run.apply({ op: 'choose_offer', index: passive, slotIdx: 3 }));
    const next = run.availableNodes.find(node => node.kind === 'battle' || node.kind === 'elite');
    assert.ok(run.apply({ op: 'choose_node', targetNodeId: next.id }));
    run.battle.spawns.length = run.battle.enemies.length = 0;
    run.step(1);
    assert.ok(run.state.offers.some(o => o.kind === 'art'), 'step 2 still offers an artifact');
  }
});

test('⑧ passive effects never count as casts: no 分影剑匣 copies, no 破封余震鼓 echoes', () => {
  const battle = new Battle({ groups: [], minMs: 999_000 }, {
    relics: { splitSword: 3, quakeDrum: 1, swordManual: 1 },
    slots: [slot('greatsword', 36_000), {}, slot('swordStele', 136_000), slot('thunderBanner', 136_000), {}],
  }, createStreams(11));
  battle.spawn('golem', 1, 0.6, 99_999);
  battle.pulse();
  battle.drainEvents();
  battle.apply({ op: 'tap_slot', slotIdx: 0 });
  const events = battle.drainEvents();
  const fired = events.filter(event => event.type === 'onProjectileFire' && event.effect).map(event => event.effect);
  assert.deepEqual(fired.filter(id => id === 'quakeDrum'), ['quakeDrum']);
  assert.ok(fired.includes('swordShard') && fired.includes('heavenBolt'));
  assert.equal(events.filter(event => event.type === 'onCast').length, 1);
  assert.equal(events.filter(event => event.type === 'shot' && event.src === 'splitSword').length, 0);
  assert.ok(events.filter(event => event.type === 'onProjectileFire' && event.effect && event.effect !== 'quakeDrum')
    .every(event => event.chainDepth === 1));
});

test('⑨ 势区: one capped additive zone, halved against bosses; 雷印 + 镇碑 stays under 75 % of 山君', () => {
  const release = (slots, kind, hp) => {
    const battle = new Battle({ groups: [], minMs: 999_000 }, { slots }, createStreams(3));
    const enemy = battle.spawn(kind, 1, 0.6, hp);
    battle.pulse();
    battle.drainEvents();
    battle.apply({ op: 'tap_slot', slotIdx: 0 });
    return battle.drainEvents().filter(event => event.type === 'hit' && event.uid === enemy.uid && event.src === 'thunder')
      .reduce((sum, event) => sum + event.damage, 0);
  };
  const base = release([slot('thunder', 36_000), {}, {}, {}, {}], 'boss');
  const sealed = release([slot('thunder', 36_000), {}, slot('sealStele', 70_000), {}, {}], 'boss');
  assert.ok(BOSS_KINDS.includes('boss'));
  assert.ok(Math.abs(base - 1080.72) < 0.01, `base ${base}`);
  assert.ok(Math.abs(sealed / base - 1.125) < 1e-9);
  assert.ok(sealed <= 0.75 * 1700, `${sealed}`);
  // Banner 10 tiers (+40 %) and seal 10 tiers (+25 %) on a thunder seal: the zone stops at +60 %, halved to +30 % on a boss.
  const both = [slot('thunder', 36_000), {}, slot('sealStele', 196_000), slot('thunderBanner', 196_000), {}];
  const mob = release(both, 'golem', 99_999) / release([slot('thunder', 36_000), {}, {}, {}, {}], 'golem', 99_999);
  assert.ok(Math.abs(mob - 1.6) < 1e-9, `mob ${mob}`);
  assert.ok(Math.abs(release(both, 'boss') / base - 1.3) < 1e-9);
  const wheel = new Wheel({ slots: [{}, {}, slot('swordStele', 999_999, 'abyss'), {}, {}] });
  assert.equal(passiveGain(wheel.slots[2]), 6_000, 'abyss lifts the own cap ×1.5');
  assert.equal(wheel.passiveBuffs().swordBp, 6_000);
});

test('⑩ deterministic replay and a balanced ledger across 2 000 random passive pulses', () => {
  const play = seed => {
    const rng = createStreams(seed);
    const bounded = n => Math.floor(random(rng, 'combatStream') * n);
    const relics = Object.fromEntries(RELIC_IDS.map(id => [id, 1]));
    const pick = () => {
      const art = [...PASSIVES, 'sword', 'fire', 'greatsword', 'thunder', 'ladle', null][bounded(11)];
      const mods = [null, ...MOD_IDS].filter(mod => !PASSIVE_FORBIDDEN_MODS.includes(mod) || ART[art]?.kind !== 'passive');
      return { art, mod: mods[bounded(mods.length)], chargeMilli: bounded(36_001) };
    };
    const battle = new Battle({ groups: [{ atMs: 0, kind: 'crow', count: 60, gapMs: 400 }, { atMs: 2000, kind: 'golem', count: 4, gapMs: 3000 }],
      minMs: 999_000 }, { bodyId: BODY_IDS[seed % 3], realm: REALM_IDS[seed % 3], relics,
      slots: [slot('swordStele', 0), pick(), slot('thunderBanner', 0), pick(), slot('turtleShell', 0)] }, createStreams(seed));
    let maxTier = 0;
    for (let i = 0; i < 2000 && !battle.outcome; i++) {
      for (let f = 0; f < 25 && !battle.outcome; f++) battle.advanceFrame();
      const ledger = battle.lastLedger;
      assertLedger(ledger);
      for (const item of battle.wheel.slots) {
        assert.ok(item.chargeMilli >= 0 && item.chargeMilli <= chargeCap(item));
      }
      maxTier = Math.max(maxTier, ...[0, 2, 4].map(index => battle.wheel.passiveTier(index)));
      const roll = bounded(6);
      const dir = bounded(2) ? 1 : -1;
      const teeth = bounded(3) + 1;
      if (roll < 2) battle.apply({ op: 'drag', dir, teethPassed: teeth, targetSlotIdx: wrapSlot(battle.wheel.top + dir * teeth) });
      else if (roll === 2) battle.apply({ op: 'tap_slot', slotIdx: bounded(5) });
      else if (roll === 3) battle.apply({ op: 'tap_dantian' });
    }
    return { hash: stateHash(battle.snapshot()), maxTier };
  };
  const a = play(41);
  assert.deepEqual(play(41), a);
  assert.ok(a.maxTier >= 3);
  for (const seed of [42, 43]) play(seed);
});

test('balance smoke: normal rotation holds a passive around 4–7 while full focus reaches 9+', () => {
  const sample = (on, off) => {
    const wheel = new Wheel({ slots: [slot('swordStele'), slot('sword'), slot('fire'), slot('greatsword'), {}] });
    let peak = 0;
    for (let pulse = 0; pulse < 180; pulse++) {
      const phase = pulse % ((on + off) * 4);
      const target = phase < on * 4 ? 0 : 1;
      if (wheel.top !== target) wheel.apply({ op: 'drag', dir: target ? 1 : -1, teethPassed: 1, targetSlotIdx: target });
      assertLedger(wheel.pulse());
      peak = Math.max(peak, wheel.passiveTier(0));
    }
    return peak;
  };
  const normal = sample(3, 7);
  const focus = sample(5, 3);
  assert.ok(normal >= 4 && normal <= 7, `normal ${normal}`);
  assert.ok(focus >= 8 && focus <= 11, `focus ${focus}`);
  const always = sample(45, 0);
  assert.ok(always >= 10 && always <= 14, `always ${always}`);
});
