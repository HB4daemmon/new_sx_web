import assert from 'node:assert/strict';
import test from 'node:test';
import { Battle, BOSS_SHOT, ENEMIES, isAloft, isDiving } from '../../build/v4b/core/battle.js';
import { assertLedger } from '../../build/v4b/core/bus.js';
import {
  AFFIX, BOSS_CAST, BOSS_PHASE, BROOD_COCOON, BURROW, FATE_CLOUD_MS, LANTERN, SIPHON, TIGER_POUNCE, TRIBULATION_CAST,
  TRIBULATION_SEVER_MS,
} from '../../build/v4b/core/content.js';
import { AFFIX_IDS, BOSS_SKILL_IDS, ENEMY_IDS } from '../../build/v4b/core/ids.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { tierStep } from '../../build/v4b/core/slots.js';
import { COPY } from '../../build/v4b/game/copy.js';
import { SPAWNS, TrialRun, trialSlot } from '../../build/v4b/game/trial.js';

const field = (slots = [], setup = {}, spec = {}) => new Battle({ groups: [], minMs: 600_000, maxMs: 600_000, ...spec },
  { slots, gateHp: 500, gateMaxHp: 500, ...setup }, createStreams(57));
const full = (art, maxTier = 3, mod = null) => ({ art, maxTier, mod, chargeMilli: maxTier * tierStep({ mod }) });
const tap = (b, slotIdx = 0) => b.apply({ op: 'tap_slot', slotIdx });
const of = (b, type) => b.events.filter(e => e.type === type);
/** 直接结算一击：只用来隔离单个规则，不经法盘。 */
const strike = (b, enemy, attack) => b.hit(enemy, { ...b.wheel.cause(), power: 10, ...attack });
const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} != ${expected}`);
function audit(b) {
  for (const ledger of b.drainLedgers()) assertLedger(ledger);
}

test('the three new monsters and five affixes are declared with copy and a trial spawn', () => {
  for (const id of ['spiritboy', 'lanternGhost', 'burrower']) {
    assert.ok(ENEMY_IDS.includes(id) && SPAWNS.includes(id) && ENEMIES[id].hp > 0, id);
    assert.ok(COPY.enemies[id].name && COPY.enemies[id].line.length <= 34, id);
  }
  assert.deepEqual(AFFIX_IDS, ['thick', 'swift', 'split', 'guard', 'mend']);
  for (const id of AFFIX_IDS) assert.ok(COPY.affixes[id].name.length === 2 && COPY.affixes[id].line, id);
  for (const id of BOSS_SKILL_IDS) assert.ok(COPY.bossSkills[id].name.length <= 5, id);
  for (const group of [...Object.values(BOSS_CAST), TRIBULATION_CAST]) {
    assert.ok(group.skills.length >= 3 && group.rage.length >= 3);
    for (const skill of [...group.skills, ...group.rage]) assert.ok(BOSS_SKILL_IDS.includes(skill));
  }
});

test('spirit boy hovers mid-field and taxes inflow per boy up to the cap; freezing pauses it, killing it pays spirit back', () => {
  const b = field([full('pearl', 1)]);
  const boy = b.spawn('spiritboy', 1);
  assert.equal(b.siphoning, 0);
  b.step(5);
  near(boy.z, SIPHON.stopZ);
  assert.equal(b.siphoning, 1);
  assert.equal(b.wheel.inflowBp, -SIPHON.drainBp);
  assert.equal(b.gateHp, 500, 'it never attacks the gate');
  b.spawn('spiritboy', 0, .9);
  const third = b.spawn('spiritboy', 2, .9);
  assert.equal(third.z, SIPHON.stopZ, 'spawns are clamped to the hover line');
  b.advanceFrame();
  assert.equal(b.siphoning, 3);
  assert.equal(b.wheel.inflowBp, -SIPHON.capBp);
  // 击退把它推离吸灵位：飘回来之前不吸。
  strike(b, third, { src: 'bell', power: 0, knock: .1 });
  assert.equal(b.siphoning, 2);
  tap(b);
  assert.equal(b.siphoning, 0, 'frozen boys do not siphon');
  b.step(3);
  assert.equal(b.siphoning, 3);
  b.events.length = 0;
  strike(b, boy, { src: 'sword', power: 9999 });
  assert.ok(!b.enemies.includes(boy));
  assert.equal(b.spiritReturnUntil, b.elapsedMs + SIPHON.refundMs);
  assert.deepEqual(of(b, 'status').map(e => [e.kind, e.untilMs]), [['spiritReturn', b.spiritReturnUntil]]);
  assert.equal(b.wheel.inflowBp, SIPHON.refundBp - 2 * SIPHON.drainBp);
  b.step(SIPHON.refundMs / 1000 + .01);
  assert.equal(b.spiritReturnUntil, 0);
  assert.equal(b.wheel.inflowBp, -2 * SIPHON.drainBp);
  audit(b);
});

test('lantern ghost flies over ground attacks, swells for a beat, dives at the gate and bursts there', () => {
  const b = field();
  const ghost = b.spawn('lanternGhost', 1);
  b.step(2);
  assert.ok(isAloft(ghost) && !isDiving(ghost));
  for (const src of ['fire', 'stamp', 'sealQuake', 'quakeDrum', 'furnace']) strike(b, ghost, { src });
  assert.equal(ghost.hp, ghost.maxHp, 'ground attacks pass underneath');
  assert.equal(ghost.burnUntil, 0);
  for (const src of ['sword', 'thunder', 'greatsword', 'splitSword']) strike(b, ghost, { src });
  near(ghost.hp, ghost.maxHp - 40);
  b.step((LANTERN.diveZ - ghost.z) / ENEMIES.lanternGhost.speed + .02);
  assert.ok(!isAloft(ghost) && !isDiving(ghost), 'swelling the lantern');
  const held = ghost.z;
  strike(b, ghost, { src: 'fire' });
  near(ghost.hp, ghost.maxHp - 50, 1e-6);
  assert.ok(ghost.burnUntil > b.elapsedMs, 'once it comes down, fire reaches it');
  ghost.burnUntil = 0;
  b.step(LANTERN.windupMs / 1000 - .05);
  assert.equal(ghost.z, held, 'it holds still through the windup');
  b.step(.1);
  assert.ok(isDiving(ghost));
  const from = ghost.z;
  b.step(.2);
  near(ghost.z - from, ENEMIES.lanternGhost.speed * LANTERN.diveSpeed * .2, 1e-6);
  b.events.length = 0;
  b.step(2);
  assert.equal(b.gateHp, 500 - ENEMIES.lanternGhost.dmg);
  assert.deepEqual(of(b, 'lanternBurst').map(e => [e.gate, e.z]), [[true, 1]]);
  assert.equal(b.enemies.length, 0);
});

test('a lantern shot down drops its fire on the pack right below, and nowhere else', () => {
  const b = field();
  const ghost = b.spawn('lanternGhost', 1, .3);
  const under = b.spawn('crow', 1, .3 + LANTERN.blastZ - .001, 500);
  const ahead = b.spawn('crow', 1, .3 + LANTERN.blastZ + .01, 500);
  const side = b.spawn('crow', 0, .3, 500);
  strike(b, ghost, { src: 'sword', power: 9999 });
  assert.deepEqual(of(b, 'lanternBurst').map(e => e.gate), [false]);
  near(under.hp, 500 - LANTERN.blast);
  assert.ok(under.burnUntil > 0);
  assert.deepEqual([ahead.hp, side.hp], [500, 500]);
});

test('burrower cannot be hit, marked or auto-locked underground; it surfaces at close range and pounds the gate', () => {
  const b = field([{ art: 'sword', chargeMilli: 12_000 }]);
  const mole = b.spawn('burrower', 1);
  assert.equal(mole.hidden, true);
  assert.equal(b.apply({ op: 'tap_enemy', enemyUid: mole.uid }), false, 'it cannot be marked');
  b.step(2);
  assert.equal(mole.hp, mole.maxHp, 'the top sword finds no target');
  assert.equal(b.lockId, null);
  assert.equal(of(b, 'shot').length, 0);
  for (const src of ['sword', 'thunder', 'fire', 'pearl']) strike(b, mole, { src, ccMs: src === 'pearl' ? 800 : 0 });
  assert.equal(mole.hp, mole.maxHp);
  assert.equal(mole.controlledUntil, 0);
  b.step((BURROW.surfaceZ - mole.z) / ENEMIES.burrower.speed + .02);
  assert.equal(mole.hidden, false);
  assert.deepEqual(of(b, 'surface').map(e => [e.uid, e.forced]), [[mole.uid, false]]);
  near(mole.z, BURROW.surfaceZ, .003);
  assert.ok(b.apply({ op: 'tap_enemy', enemyUid: mole.uid }));
  mole.hp = mole.maxHp = 1e6;
  b.step(1.5);
  assert.ok(mole.hp < mole.maxHp, 'out of the ground it is fair game');
  b.step(8);
  assert.equal(mole.z, 1);
  assert.ok(b.gateHp < 500 && (500 - b.gateHp) % ENEMIES.burrower.dmg === 0);
});

test('a knockback sweep digs the burrower out early and leaves it dazed for longer', () => {
  const b = field([full('stamp', 1)]);
  const mole = b.spawn('burrower', 1, .45);
  const early = b.spawn('burrower', 0, .3);
  tap(b);
  assert.equal(mole.hidden, false, 'the stamp reaches it at z ≥ .4');
  assert.equal(early.hidden, true, 'and misses the one still far away');
  assert.deepEqual(of(b, 'surface').map(e => [e.uid, e.forced]), [[mole.uid, true]]);
  assert.ok(mole.hp < mole.maxHp);
  assert.equal(mole.nextActionMs, b.elapsedMs + BURROW.forcedPauseMs);
  const z = mole.z;
  b.step(BURROW.forcedPauseMs / 1000 - .02);
  assert.equal(mole.z, z);
  b.step(.5);
  assert.ok(mole.z > z);
  near((mole.z - z) / (.5 - .02), ENEMIES.burrower.speed * BURROW.walk, .01);
});

test('affixes ride on a spawn group: thick, swift and guard change the fight while the elite lives', () => {
  const b = field([], {}, { groups: [
    { atMs: 0, kind: 'fox', count: 1, gapMs: 0, lane: 0, hp: 400, affix: 'thick' },
    { atMs: 0, kind: 'crow', count: 1, gapMs: 0, lane: 1, affix: 'swift' },
    { atMs: 0, kind: 'crow', count: 1, gapMs: 0, lane: 2 },
    { atMs: 0, kind: 'boss', count: 1, gapMs: 0, lane: 1, hp: 5000, affix: 'thick' },
  ] });
  b.step(1);
  const [thick, swift, plain, boss] = b.enemies;
  assert.deepEqual(of(b, 'spawn').map(e => e.affix), ['thick', 'swift', undefined, undefined]);
  assert.deepEqual([thick.affix, thick.maxHp, thick.armor], ['thick', 400 * AFFIX.thick.hp, AFFIX.thick.armor]);
  assert.deepEqual([boss.affix, boss.maxHp], [null, 5000], 'bosses ignore affixes');
  near(swift.z / plain.z, AFFIX.swift.speed, 1e-6);

  const g = field();
  const guard = g.spawn('golem', 1, .5, 1000, undefined, 0, undefined, 'guard');
  const ward = g.spawn('crow', 0, .5 + AFFIX.guard.rangeZ, 1000);
  const far = g.spawn('crow', 1, .5 + AFFIX.guard.rangeZ + .01, 1000);
  guard.armor = 0;
  assert.deepEqual([g.guarded(ward), g.guarded(far), g.guarded(guard)], [true, false, false]);
  for (const enemy of [guard, ward, far]) strike(g, enemy, { src: 'sword', power: 100 });
  near(ward.hp, 1000 - 100 * (1 - AFFIX.guard.reduce));
  assert.deepEqual([guard.hp, far.hp], [900, 900]);
  strike(g, guard, { src: 'sword', power: 9999 });
  strike(g, ward, { src: 'sword', power: 100 });
  near(ward.hp, 1000 - 100 * (1 - AFFIX.guard.reduce) - 100, 1e-6);
});

test('split leaves two small plain copies without stones; mend heals the wounded pack once on death', () => {
  const b = field();
  const parent = b.spawn('fox', 1, .5, 300, undefined, 0, undefined, 'split');
  b.events.length = 0;
  strike(b, parent, { src: 'sword', power: 9999 });
  assert.deepEqual(b.enemies.map(e => [e.kind, e.lane, e.maxHp, e.affix, e.carry.stones]),
    [['fox', 2, Math.round(300 * AFFIX.split.hp), null, 0], ['fox', 0, Math.round(300 * AFFIX.split.hp), null, 0]]);
  assert.deepEqual(of(b, 'spawn').map(e => [e.source, e.summonerUid]), [['split', parent.uid], ['split', parent.uid]]);
  for (const child of [...b.enemies]) strike(b, child, { src: 'sword', power: 9999 });
  assert.equal(b.enemies.length, 0, 'the copies do not split again');

  const m = field();
  const healer = m.spawn('crow', 1, .5, 100, undefined, 0, undefined, 'mend');
  const hurt = m.spawn('golem', 0, .5, 1000);
  const fresh = m.spawn('crow', 2, .5, 100);
  const boss = m.spawn('boss', 1, .2, 4000);
  hurt.hp = 300;
  boss.hp = 3000;
  strike(m, healer, { src: 'sword', power: 9999 });
  near(hurt.hp, 300 + 1000 * AFFIX.mend.heal);
  assert.deepEqual([fresh.hp, boss.hp], [100, 3000]);
  assert.deepEqual(of(m, 'affixMend').map(e => e.healed), [[hurt.uid]]);
});

for (const kind of ['boss', 'caveKing', 'heartDemon']) {
  test(kind + ' turns at half HP whatever its HP pool: one invulnerable beat, fresh wards, then the faster rage rotation', () => {
    for (const hp of [2000, 20_000]) {
      const b = field([], {}, {});
      const boss = b.spawn(kind, 1, .3, hp);
      boss.armor = 0;
      b.step(4.5);
      assert.ok(boss.breakUntil > b.elapsedMs, 'mid-cast');
      strike(b, boss, { src: 'sword', power: hp * .45 });
      assert.equal(boss.phase, 1);
      assert.equal(of(b, 'bossPhase').length, 0);
      strike(b, boss, { src: 'sword', power: hp * .1 });
      assert.equal(boss.phase, 2);
      assert.deepEqual(of(b, 'bossPhase').map(e => [e.uid, e.kind, e.tribulation]), [[boss.uid, kind, false]]);
      assert.deepEqual([boss.breakUntil, boss.castSkill], [0, null], 'the cast in progress is dropped');
      assert.equal(boss.shiftUntil, b.elapsedMs + BOSS_PHASE.shiftMs);
      assert.deepEqual([boss.armor, boss.hitShield], [ENEMIES[kind].armor, BOSS_PHASE.shield]);
      const left = boss.hp;
      strike(b, boss, { src: 'sword', power: 500, knock: .2, ccMs: 500 });
      assert.deepEqual([boss.hp, boss.hitShield, boss.controlledUntil <= b.elapsedMs], [left, BOSS_PHASE.shield, true],
        'nothing lands during the turn');
      strike(b, boss, { src: 'sword', power: hp });
      assert.equal(of(b, 'bossPhase').length, 1, 'it only turns once');
      const rage = BOSS_CAST[kind].rage;
      const turned = b.elapsedMs;
      b.step(BOSS_PHASE.restMs / 1000 + .01);
      assert.equal(boss.castSkill, rage[0]);
      b.step(BOSS_PHASE.intervalMs[1] / 1000);
      assert.equal(boss.castSkill, rage[1]);
      assert.deepEqual(of(b, 'bossSkill').slice(-2).map(e => e.skill), [rage[0], rage[1]]);
      assert.equal(boss.nextActionMs, turned + BOSS_PHASE.restMs + 2 * BOSS_PHASE.intervalMs[1]);
      audit(b);
    }
  });
}

test('mountain lord pounces to the gate after the windup; knockback or a freeze makes it miss and it walks back', () => {
  const pounce = prepare => {
    const b = field([full('pearl', 1)]);
    const boss = b.spawn('boss', 1, .43, 50_000);
    boss.silhouetteIndex = 2;
    b.step(4);
    assert.equal(boss.castSkill, 'tigerPounce');
    b.step(2);
    assert.equal(boss.lungeUntil, b.elapsedMs + TIGER_POUNCE.windowMs);
    prepare?.(b, boss);
    b.step(TIGER_POUNCE.windowMs / 1000 + .05);
    return [b, boss];
  };
  const [b, boss] = pounce();
  assert.deepEqual(of(b, 'bossLunge').map(e => [e.hit, e.blocked]), [[true, false]]);
  assert.equal(b.gateHp, 500 - BOSS_SHOT.tigerPounce[0]);
  assert.ok(boss.z < TIGER_POUNCE.reachZ && boss.z > .43 && boss.lungeUntil < 0, 'walking back');
  b.step(2);
  assert.deepEqual([boss.z, boss.lungeUntil], [.43, 0]);
  assert.equal(b.gateHp, 500 - BOSS_SHOT.tigerPounce[0], 'it never stays to pound the gate');

  const [k, kb] = pounce((battle, lord) => {
    battle.step(.3);
    strike(battle, lord, { src: 'bell', power: 0, knock: .19 });
    strike(battle, lord, { src: 'bell', power: 0, knock: .19 });
  });
  assert.deepEqual(of(k, 'bossLunge').map(e => e.hit), [false]);
  assert.equal(k.gateHp, 500);
  assert.ok(kb.lungeUntil <= 0);

  const [f] = pounce(battle => tap(battle));
  assert.deepEqual(of(f, 'bossLunge').map(e => e.hit), [false], 'frozen through the window');
  assert.equal(f.gateHp, 500);

  const [s] = pounce(battle => { battle.shield = 1; });
  assert.deepEqual(of(s, 'bossLunge').map(e => [e.hit, e.blocked]), [[true, true]]);
  assert.deepEqual([s.gateHp, s.shield], [500, 0]);
});

test('rage mountain wave trails a second pair of shots, and the rage pounce hits harder', () => {
  const b = field();
  const boss = b.spawn('boss', 1, .43, 50_000);
  boss.phase = 2;
  boss.silhouetteIndex = 1;
  b.step(4 + 2.2);
  assert.deepEqual(b.enemyProjectiles.map(p => [p.lane, p.arriveMs - p.bornMs]),
    [[0, 1100], [1, 1100], [2, 1100], [0, 1700], [2, 1700]]);
  b.step(2);
  assert.equal(b.gateHp, 500 - 5 * BOSS_SHOT.mountainWave);
  boss.silhouetteIndex = 0;
  b.step(10);
  assert.equal(b.gateHp, 500 - 5 * BOSS_SHOT.mountainWave - BOSS_SHOT.tigerPounce[1]);
});

test('cave king cocoon heals on a clock until its layers are broken or the time runs out', () => {
  const cast = () => {
    const b = field();
    const king = b.spawn('caveKing', 1, .4, 10_000);
    king.hp = 8000;
    king.silhouetteIndex = 2;
    b.step(4);
    assert.equal(king.castSkill, 'broodCocoon');
    b.step(2.2);
    assert.equal(king.hitShield, BROOD_COCOON.layers[0]);
    assert.equal(king.regenUntil, b.elapsedMs + BROOD_COCOON.durationMs);
    return [b, king];
  };
  const [b, king] = cast();
  b.step(BROOD_COCOON.durationMs / 1000 + .5);
  const ticks = BROOD_COCOON.durationMs / BROOD_COCOON.tickMs;
  near(king.hp, 8000 + ticks * 10_000 * BROOD_COCOON.healBp / 10_000);
  assert.equal(king.regenUntil, 0);

  const [c, wrapped] = cast();
  c.step(1.01);
  near(wrapped.hp, 8000 + 2 * 10_000 * BROOD_COCOON.healBp / 10_000);
  for (let i = 0; i < BROOD_COCOON.layers[0]; i++) strike(c, wrapped, { src: 'sword', power: 1 });
  assert.equal(wrapped.hitShield, 0);
  const after = wrapped.hp;
  c.step(3);
  assert.equal(wrapped.hp, after, 'breaking the cocoon stops the healing');
  assert.equal(wrapped.regenUntil, 0);
});

test('heart demon conjures a tribulation cloud that the wheel can sever; at the cloud cap it hastens one instead', () => {
  const b = field([{ art: 'sword', chargeMilli: 36_000 }]);
  const demon = b.spawn('heartDemon', 1, .36, 1e7);
  demon.silhouetteIndex = 2;
  b.step(4);
  assert.equal(demon.castSkill, 'fateCloud');
  assert.equal(b.clouds.length, 0);
  b.step(2);
  assert.deepEqual(b.clouds.map(c => [c.index, c.status, c.strikeMs]), [[0, 'gathering', b.elapsedMs + FATE_CLOUD_MS]]);
  assert.deepEqual(of(b, 'cloudGather').map(e => e.index), [0]);
  b.step(FATE_CLOUD_MS / 1000);
  assert.equal(b.clouds[0].status, 'severed', 'the top sword intercepts it in the last second');
  assert.equal(b.gateHp, 500);

  const idle = field();
  const lone = idle.spawn('heartDemon', 1, .36, 1e7);
  lone.silhouetteIndex = 2;
  idle.step(6 + FATE_CLOUD_MS / 1000 + .02);
  assert.equal(idle.clouds[0].status, 'struck');
  assert.equal(idle.gateHp, 500 - 11);

  const capped = field([], {}, { clouds: 9 });
  const third = capped.spawn('heartDemon', 1, .36, 1e7);
  third.silhouetteIndex = 2;
  const first = capped.clouds[0].strikeMs;
  capped.step(6);
  assert.equal(capped.clouds.length, 9);
  assert.equal(capped.clouds[0].strikeMs, first - 2500);
});

test('the tribulation lord gathers a new cloud when it turns, and every severed cloud opens it up', () => {
  const spec = { boss: 'caveKing', tribulation: true, clouds: 2 };
  const b = field([full('greatsword')], {}, spec);
  const lord = b.spawn('caveKing', 1, .4, 10_000);
  lord.armor = 0;
  assert.equal(lord.vulnerableUntil, 0);
  b.apply({ op: 'tap_cloud', cloud: 0 });
  tap(b);
  assert.equal(b.clouds[0].status, 'severed');
  assert.equal(lord.vulnerableUntil, b.elapsedMs + TRIBULATION_SEVER_MS);
  strike(b, lord, { src: 'sword', power: 4000 });
  assert.equal(lord.phase, 2);
  assert.deepEqual(of(b, 'bossPhase').map(e => e.tribulation), [true]);
  assert.equal(b.clouds.length, 2 + BOSS_PHASE.clouds);
  assert.deepEqual([b.clouds[2].status, b.clouds[2].strikeMs], ['gathering', b.elapsedMs + BOSS_PHASE.cloudMs]);
  // 二阶段换成心魔附体的出招表。
  b.step(BOSS_PHASE.restMs / 1000 + .01);
  assert.equal(lord.castSkill, TRIBULATION_CAST.rage[0]);
  // 妖王伏诛，新聚的云也一并散去。
  lord.shiftUntil = 0;
  lord.hitShield = 0;
  strike(b, lord, { src: 'sword', power: 1e6 });
  b.advanceFrame();
  assert.equal(b.outcome, 'won');
  assert.equal(b.cloudsRemaining, 0);
  audit(b);
});

test('the trial bench summons each new monster from the far end and tags any spawn with the chosen affix', () => {
  const run = new TrialRun({ bodyId: 'sanxiu', realm: 'jindan', relics: {},
    slots: [null, null, null, null, null].map(art => trialSlot(art)) }, 'sandbox');
  const { battle } = run;
  for (const kind of ['spiritboy', 'lanternGhost', 'burrower']) battle.summon(kind, 'guard');
  assert.deepEqual(battle.enemies.map(e => [e.kind, e.lane, e.z, e.affix]),
    [['spiritboy', 1, .12, 'guard'], ['lanternGhost', 2, .12, 'guard'], ['burrower', 0, .12, 'guard']]);
  assert.equal(battle.triggerCast(), 2);
  battle.advanceFrame();
  const [, ghost, mole] = battle.enemies;
  assert.ok(!isAloft(ghost) && ghost.z >= LANTERN.diveZ);
  assert.equal(mole.hidden, false);
  battle.soloSummon('golem', 'thick');
  assert.deepEqual(battle.enemies.map(e => [e.kind, e.affix, e.armor]), [['golem', 'thick', 2]]);
  battle.soloSummon('boss', 'split');
  assert.equal(battle.enemies[0].affix, null);
  battle.halfHpTarget();
  run.step(.5);
  assert.equal(battle.enemies[0].phase, 1, 'half HP alone does nothing until the next hit lands');
});

test('headless view draws every new monster state, affix token, boss turn and conjured cloud without touching the simulation', async t => {
  const { DOMAdapter, Texture } = await import('pixi.js');
  const { Run } = await import('../../build/v4b/core/run.js');
  const { BattleView } = await import('../../build/v4b/game/battle-view.js');
  const { makeStage } = await import('../../build/v4b/game/layout.js');
  const { clayTextureId } = await import('../../build/v4b/game/clay-motion.js');
  const adapter = DOMAdapter.get();
  t.after(() => DOMAdapter.set(adapter));
  class TextContext {
    measureText(value) {
      const width = value.length * 12;
      return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2 };
    }
  }
  DOMAdapter.set({ ...adapter, getCanvasRenderingContext2D: () => TextContext,
    createCanvas: () => ({ getContext: type => type === '2d' ? new TextContext() : null }) });
  const stage = makeStage({ width: 393, height: 790, safeArea: { left: 0, right: 393, top: 0, bottom: 790 } });
  const run = new Run(11);
  run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
  const battle = run.battle = field([full('stamp', 1), full('pearl', 1)], {}, { boss: 'caveKing', tribulation: true, clouds: 1 });
  const requested = new Set();
  const view = new BattleView({ get: id => { requested.add(id); return Texture.WHITE; } }, run, () => {});
  t.after(() => view.destroy());
  const draw = () => {
    const before = run.hash();
    view.events(battle.drainEvents());
    for (const simple of [false, true]) {
      view.setEffects(simple);
      view.draw(stage, .016, 0, null, true);
    }
    assert.equal(run.hash(), before);
  };
  draw();
  const boy = battle.spawn('spiritboy', 0, .45, 5000, undefined, 0, undefined, 'mend');
  const ghost = battle.spawn('lanternGhost', 2, .3, 5000, undefined, 0, undefined, 'swift');
  const mole = battle.spawn('burrower', 1, 0, 5000, undefined, 0, undefined, 'split');
  battle.spawn('golem', 1, .5, 5000, undefined, 0, undefined, 'guard');
  battle.spawn('crow', 1, .55, 5000, undefined, 0, undefined, 'thick');
  const lord = battle.spawn('caveKing', 1, .4, 50_000);
  for (let i = 0; i < 12; i++) { battle.step(.25); draw(); }
  assert.equal(battle.siphoning, 1);
  // 潜行的土包点不到，破土后才有点击区。
  assert.ok(mole.hidden && !view.enemies.some(box => box.uid === mole.uid));
  assert.ok(view.enemies.some(box => box.uid === boy.uid));
  assert.ok(requested.has(clayTextureId('burrower', 'walk')) && !requested.has(clayTextureId('burrower', 'smash')));
  tap(battle);
  draw();
  assert.equal(mole.hidden, false);
  battle.step(.1);
  draw();
  assert.ok(requested.has(clayTextureId('burrower', 'smash')) && view.enemies.some(box => box.uid === mole.uid));
  lord.armor = 0;
  strike(battle, lord, { src: 'sword', power: 30_000 });
  assert.equal(battle.clouds.length, 2);
  draw();
  assert.equal(view.clouds.length, 2, 'the cloud row grows with the conjured cloud');
  strike(battle, boy, { src: 'sword', power: 1e5 });
  strike(battle, ghost, { src: 'sword', power: 1e5 });
  strike(battle, mole, { src: 'sword', power: 1e5 });
  for (let i = 0; i < 40; i++) { battle.step(.25); draw(); }
  for (const kind of ['spiritboy', 'lanternGhost']) assert.ok(requested.has(clayTextureId(kind, 'walk')), kind);
});
