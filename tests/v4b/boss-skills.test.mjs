import assert from 'node:assert/strict';
import test from 'node:test';
import { Battle, BOSS_SHOT, SEAL_PULSE_MS, STAMP_MEND, sealScale } from '../../build/v4b/core/battle.js';
import { assertLedger, Wheel } from '../../build/v4b/core/bus.js';
import { MOD_IDS } from '../../build/v4b/core/ids.js';
import { battleSpec, createMap } from '../../build/v4b/core/map.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { passiveCum, redLine, slotCap, tierOf, tierStep } from '../../build/v4b/core/slots.js';

const field = (slots = [], setup = {}, spec = {}) => new Battle({ groups: [], minMs: 60_000, ...spec },
  { slots, ...setup }, createStreams(57));
const full = (art, maxTier = 3, mod = null) => ({ art, maxTier, mod, chargeMilli: maxTier * tierStep({ mod }) });
const passive = (art, n) => ({ art, chargeMilli: passiveCum(n, null) });
const tap = (b, slotIdx = 0) => b.apply({ op: 'tap_slot', slotIdx });
const ult = b => b.apply({ op: 'tap_dantian' });
const hits = (b, src) => b.events.filter(e => e.type === 'hit' && e.src === src);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' != ' + expected);
const shot = (kind, lane, z, arriveMs = 1100) =>
  ({ kind, lane, uid: lane, casterUid: 0, fromZ: z, z, bornMs: 0, arriveMs, damage: 8 });
function audit(b) {
  const ledgers = b.drainLedgers();
  ledgers.forEach((ledger, i) => {
    assertLedger(ledger);
    if (i) assert.equal(ledger.opening, ledgers[i - 1].closing);
  });
  return ledgers;
}

for (const [kind, stop, first, windup, projectile, count, damage, next, windup2, summons, third] of [
  ['boss', .43, 'mountainWave', 2200, 'bossWave', 3, BOSS_SHOT.mountainWave, 'rockFortify', 2000, ['crow', 'crow', 'crow', 'crow'], 'tigerPounce'],
  ['caveKing', .40, 'venomVolley', 2100, 'venom', 3, BOSS_SHOT.venomVolley, 'demonBanner', 2200, ['banner', 'fox', 'fox'], 'broodCocoon'],
  ['heartDemon', .36, 'soulRend', 2000, 'soulOrb', 2, BOSS_SHOT.soulRend, 'tribulationOrb', 2200, ['fox', 'fox', 'bat', 'bat', 'bat'], 'fateCloud'],
]) {
  test(kind + ' stops, fires after the windup, returns after knockback and cycles its three skills', () => {
    const b = field([{}, full('greatsword')], { gateHp: 500, gateMaxHp: 500 });
    const boss = b.spawn(kind, 1);
    b.step(4);
    assert.equal(boss.z, stop);
    assert.equal(boss.castSkill, first);
    assert.equal(boss.castStartMs, 4000);
    assert.equal(boss.breakUntil, 4000 + windup);
    assert.ok(b.breakWindow && b.wheel.breakWindow);
    b.step((windup - 10) / 1000);
    assert.equal(b.enemyProjectiles.length, 0);
    b.advanceFrame();
    assert.equal(boss.castSkill, null);
    assert.equal(b.breakWindow, false);
    assert.equal(new Set(b.enemyProjectiles.map(p => p.lane)).size, count);
    assert.ok(b.enemyProjectiles.every(p => p.kind === projectile && p.damage === damage && p.fromZ === stop));
    b.step(1.09);
    assert.equal(b.gateHp, 500);
    b.advanceFrame();
    assert.equal(b.gateHp, 500 - damage * count);
    assert.equal(b.enemyProjectiles.length, 0);
    if (kind === 'caveKing') {
      assert.equal(b.debuffs.erodeUntil, b.elapsedMs + 4000);
      b.step(.05);
      assert.equal(b.wheel.events.find(e => e.type === 'onNaturalPulse').amountMilli, 1950);
    }
    if (kind === 'heartDemon') {
      assert.equal(b.debuffs.sealedSlot, 1);
      assert.equal(b.debuffs.sealedUntil, b.elapsedMs + 3500);
      assert.equal(b.wheel.canRelease(1), false);
      tap(b, 1);
      assert.equal(b.wheel.slots[1].chargeMilli, 36_000);
    }
    boss.z -= .1;
    boss.armor = 0;
    b.step((11000 - b.elapsedMs) / 1000);
    assert.equal(boss.z, stop);
    assert.equal(b.debuffs.sealedSlot, null);
    assert.ok(b.wheel.canRelease(1));
    assert.equal(boss.castSkill, next);
    assert.equal(boss.breakUntil, 11000 + windup2);
    b.step(windup2 / 1000);
    const adds = b.enemies.slice(1);
    assert.deepEqual(adds.map(e => e.kind), summons);
    assert.ok(adds.every(e => !e.carry.stones));
    if (kind === 'boss') assert.deepEqual([boss.armor, boss.hitShield], [2, 3]);
    if (kind === 'heartDemon') assert.equal(boss.hitShield, 4);
    if (kind === 'caveKing') {
      assert.equal(b.debuffs.erodeUntil, 0);
      assert.ok(adds.every(e => e.frenzyUntil === b.elapsedMs + 4000));
      const fox = adds[1], start = fox.z;
      b.step(.1);
      near(fox.z - start, .14 * 1.35 * .1);
    }
    b.step((18000 - b.elapsedMs) / 1000);
    assert.deepEqual(b.events.filter(e => e.type === 'bossSkill').map(e => e.skill), [first, next, third]);
    assert.equal(boss.z, stop);
    assert.equal(boss.nextGateAttackMs, 0);
    audit(b);
  });
}

test('the tribulation lord has its own kit: storm bolts hasten every cloud, the orb hastens only the nearest', () => {
  const node = createMap(true, createStreams(1)).find(n => n.id === 'n12_tribulation');
  const b = field([], { gateHp: 1000, gateMaxHp: 1000 }, battleSpec(node, 3));
  const strikes = b.clouds.map(c => c.strikeMs);
  b.step(7.3);
  assert.deepEqual(b.events.filter(e => e.type === 'bossSkill').map(e => e.skill), ['stormBrand']);
  assert.deepEqual(b.enemyProjectiles.map(p => [p.kind, p.lane, p.damage]), [0, 1, 2].map(lane => ['bossWave', lane, BOSS_SHOT.stormBrand]));
  assert.deepEqual(b.clouds.map(c => c.strikeMs), strikes.map(ms => ms - 1000));
  b.step(13.9);
  assert.deepEqual(b.events.filter(e => e.type === 'bossSkill').map(e => e.skill), ['stormBrand', 'venomVolley', 'tribulationOrb']);
  // 前两朵已经落雷，万煞聚灵只催还在聚的那一朵。
  assert.deepEqual(b.clouds.map(c => c.status), ['struck', 'struck', 'gathering']);
  assert.deepEqual(b.clouds.map(c => c.strikeMs), [strikes[0] - 1000, strikes[1] - 1000, strikes[2] - 3500]);
  audit(b);
});

test('blocked orbs inflict no debuff, sealed slots refuse overflow until the exact expiry frame', () => {
  for (const kind of ['caveKing', 'heartDemon']) {
    const b = field([{}, full('stamp')], { shield: 3 });
    b.spawn(kind, 0);
    b.step(7.2);
    assert.equal(b.gateHp, 100);
    assert.deepEqual(b.debuffs, { erodeUntil: 0, sealedUntil: 0, sealedSlot: null });
  }
  // 封脉封的是当前顶位：顶位红封点不动，拨开后它作为邻位也不接溢渡，直到解封那一帧。
  const b = field([{ art: 'greatsword', mod: 'breaker' }, full('stamp')]);
  b.spawn('heartDemon', 0);
  b.step(6);
  tap(b);
  b.step(1.1);
  assert.equal(b.debuffs.sealedSlot, 0, 'the seal lands on the slot at the top');
  assert.equal(b.debuffs.sealedUntil, 7100 + SEAL_PULSE_MS);
  const initial = b.wheel.slots[0].chargeMilli;
  assert.ok(initial >= 12_000 && initial < 36_000);
  assert.equal(b.wheel.canRelease(0), false);
  tap(b);
  assert.equal(b.wheel.slots[0].chargeMilli, initial, 'a sealed seal cannot be released');
  b.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  b.step(3.49);
  assert.equal(b.wheel.slots[0].chargeMilli, initial);
  b.advanceFrame();
  assert.equal(b.wheel.sealedSlot, null);
  b.step(.15);
  // 满铜印每拍溢 3000，效率 50%，唯一有法宝的邻位全收。
  assert.equal(b.wheel.slots[0].chargeMilli, initial + 1500);
  audit(b);
});

test('every rune respects the unlocked cap, only retain keeps a tier after a manual cast', () => {
  for (const n of [1, 2, 3]) for (const mod of [null, ...MOD_IDS]) {
    const slot = full('greatsword', n, mod);
    const w = new Wheel({ slots: [{ ...slot, chargeMilli: slot.chargeMilli - 1 }] });
    w.breakWindow = true;
    assert.equal(slotCap(slot), slot.chargeMilli);
    assert.equal(w.isFullSeal(0), false);
    // 任意阶可放：差一点满的二、三阶红封已经放得出，但还不算蓄满。
    assert.equal(w.canRelease(0), n > 1);
    assertLedger(w.pulse());
    assert.equal(w.slots[0].chargeMilli, slot.chargeMilli);
    assert.equal(tierOf(w.slots[0]), n);
    assert.ok(w.canRelease(0) && w.isFullSeal(0));
    w.breakWindow = false;
    const ledger = w.apply({ op: 'tap_slot', slotIdx: 0 });
    assertLedger(ledger);
    assert.equal(w.events.find(e => e.type === 'onCast').tier, n);
    const retained = mod === 'retain' ? (n > 1 ? tierStep(slot) : Math.floor(slot.chargeMilli / 2)) : 0;
    assert.equal(ledger.spent, slot.chargeMilli - retained);
    assert.equal(w.canRelease(0), mod === 'retain' && n > 1, 'only a retained tier is releasable again');
    assert.equal(w.isFullSeal(0), false);
  }
  assert.equal(slotCap({ mod: null }), 36_000);
  assert.equal(slotCap({ ...passive('riverVase', 8), maxTier: 1 }), passiveCum(7, null));
});

function casting(b, kind = 'boss') {
  const enemy = b.spawn(kind, 1, .4, 50_000);
  enemy.nextActionMs = b.elapsedMs + 10;
  b.advanceFrame();
  assert.ok(enemy.breakUntil > b.elapsedMs);
  return enemy;
}
function broken(b, boss, amount = 10_000) {
  assert.equal(boss.castSkill, null);
  assert.equal(boss.breakUntil, 0);
  assert.ok(boss.controlledUntil >= b.elapsedMs + 1200);
  assert.equal(boss.vulnerableUntil, b.elapsedMs + 4000);
  assert.deepEqual(b.events.filter(e => e.type === 'interruptReward'),
    [{ type: 'interruptReward', uid: boss.uid, dantianMilli: amount }]);
  assert.equal(b.wheel.dantianTotalMilli, amount);
  audit(b);
}

test('manual breaks at each cap, retain at three, reward caps at room and leigu receives momentum', () => {
  for (const art of ['greatsword', 'thunder', 'pearl', 'stamp']) for (const tier of [1, 2, 3]) {
    const b = field([full(art, tier)]);
    const boss = casting(b);
    tap(b);
    broken(b, boss);
    assert.equal(b.lastLedger.issued, 10_000);
    assert.equal(b.lastLedger.received, 10_000);
    b.step(2.4);
    assert.equal(b.enemyProjectiles.length, 0);
  }
  for (const art of ['greatsword', 'pearl']) {
    const b = field([full(art, 3, 'retain')]);
    const boss = casting(b);
    tap(b);
    broken(b, boss);
    assert.equal(b.wheel.slots[0].chargeMilli, 12_000);
  }
  const leigu = field([full('stamp')], { bodyId: 'leigu' });
  const boss = casting(leigu);
  tap(leigu);
  broken(leigu, boss, 0);
  assert.equal(leigu.wheel.leiguMomentum, 3);
  const capped = field([full('stamp')], { dantianMilli: 34_000 });
  casting(capped);
  tap(capped);
  assert.equal(capped.wheel.dantianTotalMilli, 36_000);
  assert.equal(capped.lastLedger.issued, 2000);
  audit(capped);
});

test('projected control and tier-eight stele break all casts even under CC immunity', () => {
  for (const stele of [false, true]) {
    const b = field(stele ? [full('greatsword'), passive('sealStele', 8)] : [{ art: 'pearl' }]);
    const elite = casting(b, 'banner');
    const boss = casting(b);
    boss.immuneUntil = 10_000;
    if (stele) tap(b);
    else {
      b.wheel.scheduleReplica({ slotIdx: 0, art: 'pearl', tier: 1 });
      b.pulse();
      b.pulse();
    }
    assert.equal(elite.breakUntil, 0);
    assert.equal(b.stats.interrupts, 2);
    assert.equal(boss.castSkill, null);
    assert.equal(boss.vulnerableUntil, b.elapsedMs + 4000);
    assert.equal(b.events.filter(e => e.type === 'interruptReward').length, 1);
    audit(b);
  }
});

test('top sword volleys every 250 ms after startup, scaling projectile count by tier', () => {
  for (const n of [1, 2, 3]) {
    const b = field([full('sword', n)]);
    const target = b.spawn('banner', 1, 0, 5000, undefined, 10);
    b.step(.5);
    for (let i = 1; i <= 3; i++) {
      assert.equal(b.projectiles.length, n);
      assert.ok(b.projectiles.every(p => p.targetUid === target.uid && p.bornMs === b.elapsedMs));
      b.step(.25);
      assert.equal(target.hitShield, 10 - i * n);
    }
    audit(b);
  }
});

test('fire spreads by tier and ticks five times without taking additional runes', () => {
  for (const n of [1, 2, 3]) {
    const b = field([full('fire', n)]);
    const foes = [0, 1, 2].map(lane => b.spawn('crow', lane, .4, 5000, undefined, lane === 0 ? 3 : 0));
    b.pulse();
    b.pulse();
    b.wheel.rotateSystem(1);
    b.wheel.sealedSlot = b.debuffs.sealedSlot = 0;
    b.debuffs.sealedUntil = 4000;
    assert.equal(hits(b, 'fire').length, n);
    assert.equal(foes[0].slowUntil, 900);
    assert.equal(foes[0].burnUntil, 2500);
    b.step(3);
    assert.equal(hits(b, 'fire').length, n * 6);
    assert.equal(foes[0].hitShield, 2);
    if (n > 1) assert.equal(foes[1].hp, 5000 - 22 - 5 * 15);
    audit(b);
  }
});

test('bell slows, amplifies, shatters only close ordinary shots and grants at most two shields', () => {
  const b = field([full('bell'), full('greatsword')]);
  const fox = b.spawn('fox', 0, .7, 5000);
  b.enemyProjectiles.push(shot('normal', 0, .55), shot('normal', 1, .54), shot('bossWave', 2, .9));
  b.pulse();
  b.pulse();
  assert.deepEqual(b.enemyProjectiles.map(p => p.lane), [1, 2]);
  assert.equal(fox.weakenUntil, 2200);
  near(fox.z, .51);
  b.step(.1);
  near(fox.z, .51 + .14 * .55 * .1);
  tap(b, 1);
  near(hits(b, 'greatsword')[0].damage, 145 * sealScale('greatsword', 3) * 1.15);
  assert.equal(b.shield, 0);
  for (let i = 0; i < 10; i++) b.pulse();
  assert.equal(b.shield, 2);
  audit(b);
});

test('manual scaling: single heavy strike, cross-lane bolts, pearl freeze and dispel', () => {
  for (const tier of [1, 2, 3]) {
    const b = field([full('greatsword', tier), full('thunder', tier), full('pearl', tier)]);
    const target = b.spawn('golem', 0, .6, 5000);
    const banner = b.spawn('banner', 1, 0, 5000);
    // Exercise both arts' unlocked targeting even though the banner now attracts a lock on spawn.
    b.apply({ op: 'tap_enemy', enemyUid: null });
    tap(b);
    assert.equal(hits(b, 'greatsword').length, 1);
    near(5000 - target.hp, 145 * sealScale('greatsword', tier));
    near(target.z, .44);
    assert.equal(target.armor, 0);
    b.apply({ op: 'tap_enemy', enemyUid: null });
    tap(b, 1);
    assert.equal(hits(b, 'thunder').length, tier * 3);
    assert.ok(hits(b, 'thunder').every(hit => hit.uid === banner.uid));
    b.enemyProjectiles.push(shot('venom', 0, .39), shot('soulOrb', 1, .4), shot('bossWave', 2, .7));
    tap(b, 2);
    assert.equal(b.enemyProjectiles.length, tier === 1 ? 1 : 0);
    assert.ok(b.enemies.every(e => e.controlledUntil === [800, 1200, 1500][tier - 1] && e.vulnerableUntil === 3000));
    audit(b);
  }
});

test('stamp buffs damage and inflow, heals and pushes nearby enemies, ladle splits and shields', () => {
  for (const n of [1, 2, 3]) {
    const b = field([full('stamp', n), full('greatsword')], { gateHp: 20, noSets: true });
    const fox = b.spawn('fox', 1, .65, 5000);
    tap(b);
    const heal = STAMP_MEND.heal[n - 1], dmgBp = [2000, 2800, 3500][n - 1];
    near(fox.z, .51);
    assert.equal(b.gateHp, 20 + heal);
    assert.equal(b.shield, STAMP_MEND.shield[n - 1]);
    assert.deepEqual([STAMP_MEND.heal, STAMP_MEND.shield], [[2, 4, 6], [0, 1, 2]]);
    assert.ok(b.events.some(e => e.type === 'onEconomyOrHp' && e.resource === 'gateHp' && e.amount === heal));
    assert.ok(b.events.some(e => e.type === 'status' && e.kind === 'fury'));
    assert.deepEqual(b.buffs, { furyUntil: 2000 + 1000 * n, dmgBp, autoSpeedMult: 1, inflowBp: 2000 });
    tap(b, 1);
    near(hits(b, 'greatsword')[0].damage, 145 * sealScale('greatsword', 3) * (1 + dmgBp / 10_000));
    b.pulse();
    assert.equal(b.wheel.slots[0].chargeMilli, 3600);
    b.step(n + 2);
    assert.equal(b.buffs.dmgBp, 0);
    assert.equal(b.wheel.inflowBp, 0);
    audit(b);
  }
  const b = field([full('ladle', 2)], { shield: 4 });
  tap(b);
  assert.equal(b.shield, 5);
  assert.deepEqual(b.wheel.slots.map(s => s.chargeMilli), [0, 12_000, 0, 0, 12_000]);
  audit(b);
});

test('guiyuan breaks all casters, zixiao focuses seven times or spends leigu momentum', () => {
  for (const ultId of ['guiyuan', 'zixiao']) {
    const b = field([], { ultId, dantianMilli: 30_000, pipeMilli: 6000 });
    const boss = casting(b);
    const banner = casting(b, 'banner');
    ult(b);
    broken(b, boss);
    assert.equal(b.lastLedger.spent, 36_000);
    assert.equal(b.wheel.pipeMilli, 0);
    if (ultId === 'guiyuan') {
      assert.equal(banner.breakUntil, 0);
      assert.equal(hits(b, ultId).length, 2);
    } else {
      assert.equal(hits(b, ultId).length, 7);
      assert.ok(hits(b, ultId).every(e => e.uid === boss.uid));
      assert.equal(boss.armor, 0);
      near(boss.maxHp - boss.hp, 95 * (1 + 6 * 1.4));
    }
  }
  const b = field([], { bodyId: 'leigu' });
  const boss = casting(b);
  b.wheel.leiguMomentum = 4;
  ult(b);
  assert.equal(hits(b, 'zixiao').length, 0, '雷劲不足五层劈不出去');
  b.wheel.leiguMomentum = 5;
  ult(b);
  broken(b, boss, 0);
  assert.equal(hits(b, 'zixiao').length, 5);
  assert.ok(hits(b, 'zixiao').every(e => e.uid === boss.uid));
  assert.equal(b.timeStopUntil, b.elapsedMs + 400, '每层定身 0.08 秒');
  assert.equal(b.wheel.leiguMomentum, 3);
  assert.equal(b.lastLedger.spent, 0);
});

test('qinglian protects manually and automatically against an incoming shot', () => {
  for (const manual of [true, false]) {
    const b = field([], { ultId: 'qinglian', dantianMilli: 36_000, gateHp: 70, shield: 3 });
    const foe = b.spawn('crow', 1, .5);
    b.enemyProjectiles.push(shot('bossWave', 0, .3), shot('venom', 1, .9, 10));
    if (manual) ult(b);
    else b.advanceFrame();
    assert.equal(b.shield, 3);
    assert.equal(b.gateHp, 82);
    assert.equal(b.invincibleUntil, b.elapsedMs + 4000);
    assert.equal(b.projectiles.length, 2);
    assert.ok(b.projectiles.every(p => p.src === 'qinglian' && p.power === 95 && p.armorBreak === 2 && p.targetUid === foe.uid));
    assert.equal(b.enemyProjectiles.length, 0);
    near(foe.z, .35 + (manual ? 0 : .0011));
    assert.equal(b.lastLedger.spent, 36_000);
    audit(b);
  }
});

test('wanfa charges all five slots for five seconds, doubles auto cadence and audits natural and bonus income separately', () => {
  const b = field([{ art: 'fire' }, { art: 'thunder' }, { art: 'stamp' }, { art: 'swordStele' }, { art: 'bell' }],
    { ultId: 'wanfa', dantianMilli: 36_000 });
  ult(b);
  assert.equal(b.omniChargeUntil, 5000);
  assert.deepEqual(b.wheel.slots.map(s => s.chargeMilli), [0, 0, 0, 0, 0]);
  assert.deepEqual(b.buffs, { furyUntil: 5000, dmgBp: 4000, inflowBp: 0, autoSpeedMult: 2 });
  const [ledger] = audit(b);
  assert.deepEqual([ledger.spent, ledger.issued], [36_000, 0]);
  b.step(1);
  assert.deepEqual(b.wheel.slots.map(s => s.chargeMilli), Array(5).fill(12_000));
  const pulses = audit(b);
  let natural = 0;
  for (const pulse of pulses) {
    const extra = pulse.transfers.filter(t => t.source === 'wanfa');
    assert.equal(extra.length, 4);
    assert.ok(extra.every(t => t.received === 3000));
    natural += pulse.issued - 12_000;
  }
  assert.ok(natural <= redLine('lianqi'));
  for (const art of ['fire', 'bell']) assert.equal(b.events.filter(e => e.type === 'onCast' && e.art === art).length, 4);
  b.step(4);
  assert.equal(b.wheel.omniChargeActive, false);
  assert.equal(b.wheel.autoSpeedMult, 1);
  assert.equal(b.wheel.inflowBp, 0);
  assert.ok(!b.lastLedger.transfers.some(t => t.source === 'wanfa'));
  audit(b);
});

test('jiuzhuan distributes even with pipe funds and keeps the yaotong pill effects', () => {
  for (const bodyId of ['yaotong', 'sanxiu']) {
    const b = field([{ ...full('fire'), wenPills: 1 }, full('stamp'), full('pearl'), {}, {}],
      { bodyId, ultId: 'jiuzhuan', dantianMilli: 10_000, pipeMilli: 26_000 });
    b.spawn('fox', 0, .8, 5000);
    ult(b);
    assert.equal(b.wheel.dantianTotalMilli, bodyId === 'yaotong' ? 450 : 500, '药童斩妖回灵九成');
    assert.equal(b.wheel.pipeMilli, 0);
    assert.deepEqual(b.wheel.slots.slice(3).map(s => s.chargeMilli), [18_000, 18_000]);
    assert.equal(hits(b, 'jiuzhuan').length, 1);
    assert.equal(b.shield, 1);
    assert.equal(hits(b, 'wenPill').length, 1);
    audit(b);
  }
});

test('passives add shock, eight-second healing, and lane or field-wide shield recoil', () => {
  const b = field([full('greatsword'), passive('thunderBanner', 5), full('greatsword')]);
  const foe = b.spawn('fox', 1, .6, 5000);
  tap(b);
  assert.equal(foe.shockUntil, 2000);
  tap(b, 2);
  near(hits(b, 'greatsword')[1].damage, 145 * sealScale('greatsword', 3) * 1.2 * 1.6);
  audit(b);
  const vase = field([passive('riverVase', 8)], { gateHp: 80 });
  vase.step(7.99);
  assert.equal(vase.gateHp, 80);
  vase.advanceFrame();
  assert.equal(vase.gateHp, 82);
  audit(vase);
  for (const tier of [5, 8]) {
    const turtle = field([passive('turtleShell', tier)], { shield: 1 });
    turtle.spawn('fox', 0, .3);
    turtle.spawn('fox', 1, .3);
    turtle.enemyProjectiles.push(shot('venom', 0, .9, 10), shot('normal', 0, .6, 10), shot('bossWave', 1, .4));
    turtle.advanceFrame();
    assert.equal(turtle.gateHp, 100);
    assert.equal(turtle.enemyProjectiles.length, tier === 5 ? 1 : 0);
    assert.equal(hits(turtle, 'turtleRecoil').length, tier === 5 ? 1 : 2);
    audit(turtle);
  }
});

test('stamp continues after overlapping wanfa expires without extending its double cadence', () => {
  const b = field([full('stamp')], { ultId: 'wanfa', dantianMilli: 36_000 });
  ult(b);
  b.step(4);
  tap(b);
  assert.equal(b.buffs.dmgBp, 4000);
  b.step(2);
  assert.deepEqual(b.buffs, { furyUntil: 9000, dmgBp: 3500, autoSpeedMult: 1, inflowBp: 2000 });
  b.step(3);
  assert.equal(b.buffs.dmgBp, 0);
  audit(b);
});

test('heart demon puzzle tap prevents the first volley, which otherwise lands at 7.2 seconds', () => {
  const node = createMap(true, createStreams(2)).find(n => n.id === 'n10_heartDemon');
  for (const tapped of [true, false]) {
    const b = field([{ art: 'pipe', boundTargetSlotIdx: 2 }], { bodyId: 'yaotong', realm: 'jindan' }, battleSpec(node, 3));
    b.step(4.1);
    const boss = b.enemies.find(e => e.kind === 'heartDemon');
    if (tapped) b.apply({ op: 'tap_enemy', enemyUid: boss.uid });
    assert.equal(b.wheel.puzzleLockActive, !tapped);
    b.step(2);
    assert.equal(b.enemyProjectiles.length, tapped ? 0 : 2);
    b.step(1.09);
    assert.equal(b.gateHp, 100);
    b.advanceFrame();
    assert.equal(b.gateHp, tapped ? 100 : 100 - 2 * BOSS_SHOT.soulRend);
    audit(b);
  }
});

test('qinglian returns each projectile to its caster or a boss and blocks gate damage, shield loss and both debuffs for 4s', () => {
  for (const shield of [0, 2]) {
    const b = field([{ art: 'stamp' }, { art: 'pearl' }], { ultId: 'qinglian', gateHp: 60, shield, dantianMilli: 36_000 }, { clouds: 1 });
    const boss = b.spawn('boss', 0, .3, 10_000);
    const caster = b.spawn('banner', 1, .2, 10_000, undefined, 0);
    b.apply({ op: 'tap_cloud', cloud: 0 });
    b.enemyProjectiles.push({ ...shot('venom', 2, .8), casterUid: caster.uid }, shot('soulOrb', 0, .7));
    ult(b);
    assert.deepEqual(b.events.find(e => e.type === 'dantianDomain'), { type: 'dantianDomain', ult: 'qinglian', untilMs: 4000 });
    assert.deepEqual(b.projectiles.map(p => [p.targetUid, p.fromLane, p.fromZ]), [[caster.uid, 2, .8], [boss.uid, 0, .7]]);
    b.clouds[0].strikeMs = 100;
    b.spawn('crow', 2, .999);
    b.enemyProjectiles.push({ ...shot('venom', 0, .6, 200), debuff: 'erode' },
      { ...shot('soulOrb', 1, .6, 3990), debuff: 'sealPulse' });
    b.step(3.99);
    assert.deepEqual(hits(b, 'qinglian').map(e => e.damage), [95, 95]);
    assert.deepEqual(b.debuffs, { erodeUntil: 0, sealedSlot: null, sealedUntil: 0 });
    assert.equal(b.gateHp, 72);
    assert.equal(b.shield, shield);
    b.enemyProjectiles.push({ ...shot('venom', 0, .99, 4000), debuff: 'erode' });
    b.advanceFrame();
    assert.equal(b.shield, Math.max(0, shield - 1));
    assert.equal(b.gateHp, shield ? 72 : 64);
    assert.equal(b.debuffs.erodeUntil, shield ? 0 : 8000);
    audit(b);
  }
});

test('zixiao freezes movement, cast progress, shots, clouds and boss summons, while burn and player pulses continue', () => {
  const b = field([{ art: 'stamp' }], { ultId: 'zixiao', dantianMilli: 36_000 },
    { boss: 'boss', bossCall: ['bat'], bossCallMs: 500, clouds: 1 });
  const boss = b.spawn('boss', 0, .3, 20_000);
  const banner = b.spawn('banner', 1, .2, 2000);
  Object.assign(banner, { breakUntil: 800, nextActionMs: 1200 });
  const crow = b.spawn('crow', 2, .4, 1000);
  Object.assign(crow, { burnUntil: 2500, burnNextMs: 500 });
  b.enemyProjectiles.push(shot('normal', 2, .6, 600));
  b.clouds[0].strikeMs = 700;
  ult(b);
  assert.deepEqual(b.events.find(e => e.type === 'dantianDomain'), { type: 'dantianDomain', ult: 'zixiao', untilMs: 2500 });
  assert.equal(boss.vulnerableUntil, 4000);
  b.step(2.5);
  assert.equal(b.wheel.tick, 10);
  assert.equal(b.enemies.length, 3);
  assert.equal(crow.z, .4);
  assert.equal(crow.hp, 925);
  assert.equal(banner.breakUntil, 3300);
  assert.equal(banner.castStartMs, 2500);
  assert.equal(banner.nextActionMs, 3700);
  assert.equal(b.enemyProjectiles[0].z, .6);
  assert.equal(b.enemyProjectiles[0].arriveMs, 3100);
  assert.equal(b.clouds[0].strikeMs, 3200);
  b.step(.5);
  assert.ok(crow.z > .4 && b.enemyProjectiles[0].z > .6);
  assert.equal(b.enemies.filter(e => e.kind === 'bat').length, 1);
  b.step(.3);
  assert.equal(b.gateHp, 81);
  assert.equal(banner.breakUntil, 0);
  assert.equal(b.clouds[0].status, 'struck');
  audit(b);
});

test('ward triggers independently on full auto, passive milestones and manual taps, then waits 16 pulses per slot', () => {
  const b = field([{ art: 'fire', mod: 'ward', chargeMilli: 33_000 }, full('greatsword', 3, 'ward'),
    { art: 'swordStele', mod: 'ward', chargeMilli: 35_000 }]);
  const far = b.spawn('crow', 0, .44, 10_000);
  const nearGate = b.spawn('golem', 1, .9, 10_000);
  b.pulse();
  near(nearGate.z, .76);
  near(far.z, .44);
  tap(b, 1);
  assert.equal(b.shield, 2);
  b.wheel.rotateSystem(2);
  b.pulse();
  assert.equal(b.shield, 3);
  b.wheel.rotateSystem(1);
  for (let i = 0; i < 12; i++) b.pulse();
  assert.ok(b.wheel.canRelease(1));
  assert.equal(b.shield, 3);
  for (let i = 0; i < 3; i++) b.pulse();
  tap(b, 1);
  assert.equal(b.shield, 4);
  while (b.wheel.tick < 40) b.pulse();
  assert.equal(b.shield, 5);
  assert.equal(b.events.filter(e => e.effect === 'ward').length, 5);
  audit(b);
});

test('a full wheel still pays for jiuzhuan once, even with no empty tier to receive spirit', () => {
  for (const bodyId of ['yaotong', 'sanxiu']) {
    const b = field(['fire', 'bell', 'pearl', 'stamp', 'sword'].map(art => full(art)),
      { bodyId, ultId: 'jiuzhuan', dantianMilli: 36_000 });
    for (let i = 0; i < 6; i++) b.spawn('crow', i % 3);
    ult(b);
    assert.equal(b.enemies.length, 3);
    assert.equal(b.lastLedger.spent, 36_000);
    assert.equal(b.wheel.canUseUltimate, false);
    ult(b);
    assert.equal(b.enemies.length, 3);
    audit(b);
  }
});

test('wanfa skips empty sockets and tracks overflow when extra charges reach a socket cap', () => {
  const b = field([{ art: 'fire' }, full('stamp', 1, 'swift'), {}, { art: 'bell' }],
    { ultId: 'wanfa', dantianMilli: 36_000 });
  ult(b);
  assert.deepEqual(b.events.find(e => e.type === 'dantianDomain'), { type: 'dantianDomain', ult: 'wanfa', untilMs: 5000 });
  b.pulse(15_000);
  const extra = b.lastLedger.transfers.filter(t => t.source === 'wanfa');
  assert.deepEqual(extra.map(t => [t.sourceDecrease, t.received, t.voided]), [[3000, 0, 3000], [3000, 3000, 0]]);
  assert.equal(b.lastLedger.issued, redLine('lianqi') + 6000);
  assert.equal(b.wheel.slots[2].chargeMilli, 0);
  assert.equal(b.wheel.slots[4].chargeMilli, 0);
  audit(b);
});
