import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMAdapter, Texture } from 'pixi.js';
import { Battle, isFurnaceOverheat, KILL_STONES } from '../../build/v4b/core/battle.js';
import { assertLedger } from '../../build/v4b/core/bus.js';
import { createStreams, stateHash } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { BattleView } from '../../build/v4b/game/battle-view.js';
import { clayTextureId } from '../../build/v4b/game/clay-motion.js';
import { makeStage } from '../../build/v4b/game/layout.js';

const full = art => ({ art, chargeMilli: 36_000 });
const field = (slots = [], setup = {}, groups = []) =>
  new Battle({ groups, minMs: 60_000 }, { slots, ...setup }, createStreams(31));
const cast = (battle, slotIdx = 0) => {
  assert.ok(battle.wheel.canRelease(slotIdx));
  battle.apply({ op: 'tap_slot', slotIdx });
  assertLedger(battle.lastLedger);
};
const lock = (battle, enemy) => battle.apply({ op: 'tap_enemy', enemyUid: enemy.uid });
const hits = (battle, src) => battle.events.filter(e => e.type === 'hit' && e.src === src);
const auto = battle => { battle.pulse(); battle.pulse(); };
const blasts = battle => battle.events.filter(e => e.type === 'furnaceBlast');

test('furnace blast includes the depth and lane boundaries, breaks one armor and burns for six ticks', () => {
  const battle = field([full('greatsword')]);
  const furnace = battle.spawn('furnace', 0, .66); // 重剑击退至 .50 后引爆
  const edge = battle.spawn('golem', 1, .74);
  edge.armor = 1;
  const behind = battle.spawn('fox', 0, .26);
  const far = battle.spawn('fox', 0, .741);
  const otherSide = battle.spawn('fox', 2, .5);
  lock(battle, furnace);
  cast(battle);
  assert.deepEqual(blasts(battle), [
    { type: 'furnaceBlast', uid: furnace.uid, lane: 0, z: .5, friendlyFire: true, fizzled: false },
  ]);
  assert.deepEqual(hits(battle, 'furnace').map(e => [e.uid, e.damage, e.armorBroken]),
    [[edge.uid, 140, true], [behind.uid, 140, false]]);
  assert.equal(edge.armor, 0);
  assert.equal(edge.burnUntil, 3000);
  for (const enemy of [far, otherSide]) {
    assert.equal(enemy.hp, enemy.maxHp);
    assert.equal(enemy.burnUntil, 0);
  }
  battle.step(3.5);
  assert.equal(edge.hp, edge.maxHp - 140 - 6 * 15);
  assert.deepEqual(battle.usedArtifacts, ['greatsword']);
  battle.drainLedgers().forEach(assertLedger);
});

test('chained furnaces each explode once and hit live targets beyond the first blast', () => {
  const battle = field([full('greatsword')]);
  const first = battle.spawn('furnace', 0, .66);
  const second = battle.spawn('furnace', 1, .5, 140);
  const overlap = battle.spawn('fox', 1, .4, 500);
  const last = battle.spawn('crow', 2, .5);
  cast(battle);
  assert.deepEqual(blasts(battle).map(e => e.uid), [first.uid, second.uid]);
  assert.deepEqual(battle.enemies, [overlap]);
  assert.equal(overlap.hp, 500 - 280);
  assert.deepEqual(battle.events.filter(e => e.type === 'kill').map(e => e.uid), [first.uid, second.uid, last.uid]);
  assert.deepEqual(battle.usedArtifacts, ['greatsword']);
  battle.drainLedgers().forEach(assertLedger);
});

test('a flying sword detonates the furnace locally even if the player has since locked a cloud', () => {
  const battle = new Battle({ groups: [], clouds: 1 }, { slots: [full('sword')] }, createStreams(31));
  battle.spawn('furnace', 1, .3, 1);
  const neighbor = battle.spawn('fox', 0, .25);
  auto(battle);
  battle.apply({ op: 'tap_cloud', cloud: 0 });
  battle.step(.18);
  assert.equal(neighbor.hp, neighbor.maxHp - 140);
  assert.equal(battle.clouds[0].hp, 95);
  assert.equal(battle.cloudLock, 0);
  battle.drainLedgers().forEach(assertLedger);
});

test('pearl freezes the furnace before a lethal hit and leaves its neighbors unharmed by the dud', () => {
  const battle = field([full('pearl'), full('greatsword')]);
  const furnace = battle.spawn('furnace', 1, .66);
  const neighbor = battle.spawn('fox', 1, .5);
  cast(battle);
  const hp = neighbor.hp;
  assert.ok(furnace.controlledUntil > battle.elapsedMs);
  cast(battle, 1);
  assert.deepEqual(blasts(battle), [
    { type: 'furnaceBlast', uid: furnace.uid, lane: 1, z: .5, friendlyFire: false, fizzled: true },
  ]);
  assert.equal(neighbor.hp, hp);
  assert.equal(neighbor.burnUntil, 0);
  assert.equal(hits(battle, 'furnace').length, 0);
});

test('furnace gate impact takes up to two shields or 14 HP, and respects Qinglian immunity', () => {
  for (const shield of [0, 1, 2, 3]) {
    for (const protectedGate of [false, true]) {
      const battle = field([], { shield, ultId: 'qinglian', dantianMilli: protectedGate ? 36_000 : 0 });
      if (protectedGate) battle.apply({ op: 'tap_dantian' });
      const furnace = battle.spawn('furnace', 2, .999);
      battle.advanceFrame();
      assert.equal(battle.enemies.length, 0);
      assert.equal(battle.shield, protectedGate ? shield : Math.max(0, shield - 2));
      assert.equal(battle.gateHp, shield || protectedGate ? 100 : 86);
      assert.deepEqual(blasts(battle), protectedGate ? [] : [
        { type: 'furnaceBlast', uid: furnace.uid, lane: 2, z: 1, friendlyFire: false, fizzled: false },
      ]);
    }
  }
  const turtle = field([{ art: 'turtleShell', chargeMilli: 136_000 }], { shield: 2 });
  turtle.spawn('furnace', 1, 1, 1);
  turtle.spawn('fox', 1, .4);
  turtle.advanceFrame();
  assert.equal(hits(turtle, 'turtleRecoil').length, 2);
  assert.deepEqual(blasts(turtle).map(e => e.friendlyFire), [false]);
});

test('overheat starts at 58% depth or 55% life without taking the automatic lock', () => {
  const battle = field();
  const enemy = battle.spawn('furnace', 1, .579);
  assert.equal(isFurnaceOverheat(enemy), false);
  assert.equal(isFurnaceOverheat({ ...enemy, z: .58 }), true);
  assert.equal(isFurnaceOverheat({ ...enemy, kind: 'fox', z: 1 }), false);
  enemy.hp = enemy.maxHp * .55;
  assert.equal(isFurnaceOverheat(enemy), true);
  battle.advanceFrame();
  assert.equal(battle.lockId, null);
  const boss = battle.spawn('boss', 1);
  assert.equal(battle.lockId, boss.uid);
});

test('a lock focuses all three blades on a new caster, leaving the entire front line untouched', () => {
  const battle = field([full('sword')]);
  const front = [0, 1, 2].map(lane => battle.spawn('fox', lane, .45));
  const caster = battle.spawn('banner', 1, 0, 260);
  lock(battle, caster);
  auto(battle);
  assert.equal(caster.z, 0);
  assert.deepEqual(battle.projectiles.map(p => p.targetUid), Array(3).fill(caster.uid));
  battle.step(.18);
  assert.deepEqual(hits(battle, 'sword').map(e => e.shieldRemaining), [2, 1, 0]);
  // 手动点名增伤让幡主倒得更快：打到它倒下的那一帧为止，前排一根毛都没掉。
  let untouched = true;
  for (let i = 0; i < 75 && battle.enemies.includes(caster); i++) {
    untouched = front.every(enemy => enemy.hp === enemy.maxHp);
    battle.advanceFrame();
  }
  assert.ok(!battle.enemies.includes(caster));
  const onCaster = hits(battle, 'sword').filter(hit => hit.uid === caster.uid);
  assert.ok(onCaster.length >= 8 && onCaster.every(hit => hit.marked));
  assert.ok(untouched, 'no blade strays to the front line while the caster stands');
  assert.equal(battle.enemyProjectiles.length, 0);
});

test('heavy armor shrugs off the whole volley, a red sword interrupts and shatters it', () => {
  for (const kind of ['golem', 'boss']) {
    const battle = field([full('sword'), full('greatsword')]);
    const armored = battle.spawn(kind, 1, .55);
    battle.step(.68);
    assert.equal(armored.armor, 2);
    assert.ok(armored.maxHp - armored.hp < 7);
    const z = armored.z;
    armored.breakUntil = battle.elapsedMs + 100;
    cast(battle, 1);
    assert.equal(armored.breakUntil, 0);
    assert.equal(armored.armor, 0);
    assert.ok(armored.z <= z - .15);
    assert.ok(armored.controlledUntil >= battle.elapsedMs + 1000);
    assert.equal(battle.stats.interrupts, 1);
  }
  const breaker = field([{ art: 'sword', mod: 'breaker', chargeMilli: 36_000 }]);
  const enemy = breaker.spawn('golem', 2);
  breaker.step(.68);
  assert.equal(enemy.armor, 0);
});

test('fox pauses, bursts and repeats, while fire slows a rush and cancels an ongoing dash', () => {
  const free = field();
  const fox = free.spawn('fox', 1);
  free.step(2);
  const windupZ = fox.z;
  free.step(.39);
  assert.equal(fox.z, windupZ);
  free.step(.2);
  assert.ok(fox.z - windupZ > .15 && fox.dashUntil > free.elapsedMs);
  free.step(2.25);
  assert.ok(fox.dashUntil > free.elapsedMs);

  const fire = field([full('fire')]);
  const rushing = fire.spawn('fox', 1, .34, 5000);
  fire.step(.5);
  assert.equal(rushing.slowUntil, 1400);
  const slowedZ = rushing.z;
  fire.step(2.1);
  assert.ok(rushing.z - slowedZ < .12);
  assert.equal(rushing.dashUntil, 0);

  const rescue = field([full('fire')], { top: 1 });
  const charging = rescue.spawn('fox', 1, .2, 1000);
  rescue.step(2.45);
  assert.ok(charging.dashUntil > rescue.elapsedMs);
  rescue.apply({ op: 'drag', dir: -1, teethPassed: 1, targetSlotIdx: 0 });
  auto(rescue);
  assert.equal(charging.dashUntil, 0);
  assert.ok(charging.slowUntil > rescue.elapsedMs);
});

test('fire clears dense flocks on three lanes, but neither its embers nor a bell can hit the back line', () => {
  const battle = field([{ ...full('fire'), honed: true }]);
  const banner = battle.spawn('banner', 1, .2);
  lock(battle, banner);
  for (const lane of [1, 0, 2]) for (const kind of ['crow', 'bat', 'crow']) battle.spawn(kind, lane, .6);
  auto(battle);
  assert.deepEqual(battle.events.find(e => e.type === 'fireField').lanes, [0, 1, 2]);
  assert.ok(battle.enemies.slice(1).every(enemy => enemy.burnUntil === 2500));
  battle.step(.5);
  assert.deepEqual(battle.enemies, [banner]);
  assert.equal(banner.hp, banner.maxHp);
  assert.equal(banner.slowUntil, 0);

  for (const [chargeMilli, edge] of [[18_000, .42], [36_000, .25]]) {
    const bell = field([{ art: 'bell', chargeMilli }]);
    const far = bell.spawn('bat', 1, edge - .001);
    const near = bell.spawn('fox', 2, edge);
    lock(bell, far);
    auto(bell);
    assert.equal(far.hp, far.maxHp);
    assert.ok(near.z <= edge - .1 && near.hp < near.maxHp);
    assert.equal(bell.shield, 0);
    auto(bell);
    assert.equal(bell.shield, 1);
  }
});

test('a stationary banner telegraphs each shot, which only damages the gate at the end of its flight', () => {
  const battle = field();
  const banner = battle.spawn('banner', 2);
  battle.step(3.4);
  assert.equal(banner.z, .2);
  assert.ok(battle.breakWindow);
  assert.equal(battle.events.find(e => e.type === 'telegraph').untilMs, banner.breakUntil);
  battle.step(1.24);
  assert.equal(battle.enemyProjectiles.length, 0);
  battle.step(.01);
  const [shot] = battle.enemyProjectiles;
  assert.equal(shot.z, banner.z);
  assert.equal(shot.lane, banner.lane);
  assert.equal(shot.casterUid, banner.uid);
  battle.step(.55);
  assert.ok(shot.z > banner.z && shot.z < 1);
  assert.equal(battle.gateHp, 100);
  battle.step(.55);
  assert.equal(battle.gateHp, 100 - shot.damage);
  assert.equal(battle.enemyProjectiles.length, 0);
  assert.ok(battle.events.some(e => e.type === 'enemyImpact' && !e.blocked));
  battle.step(3.8);
  assert.equal(battle.enemyProjectiles.length, 1);
  assert.equal(banner.z, .2);
});

test('red seals interrupt the caster before launch, or absorb the released orb with a full pearl', () => {
  const stop = field([full('greatsword')]);
  const caster = stop.spawn('banner', 0);
  stop.step(4.64);
  cast(stop);
  assert.equal(caster.breakUntil, 0);
  assert.equal(caster.hitShield, 2, 'one heavy strike costs exactly one shield even when interrupting');
  assert.equal(stop.stats.interrupts, 1);
  stop.step(2);
  assert.equal(stop.gateHp, 100);
  assert.equal(caster.summons, 0);
  assert.equal(stop.enemyProjectiles.length, 0);

  const clear = field([full('pearl')]);
  clear.spawn('banner', 0);
  clear.step(5);
  assert.equal(clear.enemyProjectiles.length, 1);
  cast(clear);
  assert.equal(clear.enemyProjectiles.length, 0);
  clear.step(1);
  assert.equal(clear.gateHp, 100);
});

test('enemy orbs use the gate shield, turtle recoil and the same unshielded damage reduction', () => {
  const turtle = { art: 'turtleShell', chargeMilli: 136_000 };
  for (const shield of [0, 1]) {
    const battle = field([{}, {}, turtle], { shield });
    const caster = battle.spawn('banner', 1);
    battle.step(5.75);
    assert.equal(battle.shield, 0);
    if (shield) {
      assert.equal(battle.gateHp, 100);
      assert.deepEqual(hits(battle, 'turtleRecoil').map(e => e.uid), [caster.uid]);
      assert.ok(battle.events.some(e => e.type === 'enemyImpact' && e.blocked));
    } else {
      assert.ok(battle.gateHp > 94 && battle.gateHp < 100);
      assert.equal(hits(battle, 'turtleRecoil').length, 0);
    }
    battle.drainLedgers().forEach(assertLedger);
  }
});

test('an orb survives its caster and can still cause a loss before an otherwise empty wave ends', () => {
  const battle = new Battle({ groups: [] }, { gateHp: 1, slots: [full('thunder')] }, createStreams(33));
  battle.spawn('banner', 0);
  battle.step(5);
  cast(battle);
  assert.equal(battle.enemies.length, 0);
  assert.equal(battle.outcome, null);
  battle.step(.75);
  assert.equal(battle.outcome, 'lost');
});

test('thunder crosses lanes instantly and prioritizes casters ahead of higher-HP armor', () => {
  const battle = field([full('thunder')]);
  const armored = battle.spawn('golem', 0, .7, 3000);
  const casters = [0, 0, 1, 2].map(lane => battle.spawn('banner', lane, .2));
  cast(battle);
  const bolts = hits(battle, 'thunder');
  assert.equal(bolts.length, 9);
  assert.deepEqual(bolts.slice(0, 3).map(e => e.lane), [0, 1, 2]);
  assert.deepEqual(new Set(bolts.slice(0, 4).map(e => e.uid)), new Set(casters.map(e => e.uid)));
  assert.ok(casters.some(e => !battle.enemies.includes(e)));
  assert.equal(armored.hp, armored.maxHp);
  assert.equal(battle.elapsedMs, 0);
  assert.equal(battle.projectiles.length, 0);
});

test('every hit consumes one rune before armor can break, including split blades and chain lightning', () => {
  const group = { atMs: 0, gapMs: 0, count: 1, kind: 'golem', lane: 0, hitShield: 4 };
  const single = field([full('greatsword')], {}, [group]);
  single.advanceFrame();
  const [heavy] = single.enemies;
  cast(single);
  assert.equal(heavy.hitShield, 3);
  assert.ok(heavy.maxHp - heavy.hp < 2);
  assert.equal(heavy.armor, 2);

  const multi = field([full('sword'), full('greatsword')], { relics: { splitSword: 1 } }, [group]);
  multi.step(.68);
  const [target] = multi.enemies;
  assert.equal(target.hitShield, 0);
  assert.equal(target.armor, 2);
  assert.deepEqual(multi.events.filter(e => e.type === 'hit').map(e => e.shieldRemaining), [3, 2, 1, 0]);
  cast(multi, 1);
  assert.equal(target.armor, 0);
  assert.ok(target.maxHp - target.hp > 200);
  const bolts = field([full('thunder')], {}, [group]);
  bolts.advanceFrame();
  cast(bolts);
  assert.deepEqual(hits(bolts, 'thunder').slice(0, 5).map(e => e.armorBroken), [false, false, false, false, true]);
  assert.equal(bolts.stonesEarned, KILL_STONES.elite);
});

test('veteran golems carry runes in live waves and an explicit group setting overrides innate shields', () => {
  const group = { atMs: 0, gapMs: 0, count: 1, kind: 'golem', lane: 0 };
  const battle = field([], {}, [group, { ...group, hp: 900 }, { ...group, hp: 900, hitShield: 0 },
    { ...group, kind: 'banner', hitShield: 1 }]);
  battle.advanceFrame();
  assert.deepEqual(battle.enemies.map(e => e.hitShield), [0, 3, 0, 1]);
});

test('pearl freezes all lanes and amplifies follow-up damage by 35% for three seconds from impact', () => {
  const battle = field([full('pearl'), full('greatsword'), full('greatsword'), full('greatsword')], { noSets: true });
  const foes = [0, 1, 2].map(lane => battle.spawn('crow', lane, .05 + lane * .15, 5000));
  const focus = foes[0];
  lock(battle, focus);
  cast(battle);
  const depths = foes.map(e => e.z);
  assert.ok(foes.every(e => e.controlledUntil === 1500 && e.vulnerableUntil === 3000));
  battle.step(1.49);
  assert.deepEqual(foes.map(e => e.z), depths);
  cast(battle, 1);
  battle.step(1.5);
  assert.ok(foes[2].z > depths[2]);
  cast(battle, 2);
  battle.step(.01);
  cast(battle, 3);
  const powers = hits(battle, 'greatsword').filter(e => e.uid === focus.uid).map(e => e.damage);
  assert.equal(powers.length, 3);
  assert.equal(powers[0], powers[2] * 1.35);
  assert.equal(powers[1], powers[0]);
});

test('frame partition and event draining do not change active dashes, shots, shields, marks or ledgers', () => {
  const simulate = split => {
    const battle = field([full('pearl')], { shield: 1 });
    battle.spawn('banner', 2);
    battle.spawn('fox', 0, 0, 1000);
    const hashes = [];
    const advance = frames => {
      if (split) for (let i = 0; i < frames; i++) {
        battle.advanceFrame();
        battle.drainEvents();
      } else battle.step(frames / 100);
      hashes.push(stateHash(battle.snapshot()));
    };
    advance(245);
    advance(245);
    assert.equal(battle.enemyProjectiles.length, 1);
    cast(battle);
    advance(120);
    advance(500);
    const ledgers = battle.drainLedgers();
    ledgers.forEach(assertLedger);
    return { hashes, ledgerHash: stateHash(ledgers) };
  };
  assert.deepEqual(simulate(true), simulate(false));
});

function headlessStage(t) {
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
  return makeStage({ width: 393, height: 790, safeArea: { left: 0, right: 393, top: 0, bottom: 790 } });
}

test('the mountain lord and furnace read only clay frames; the retired Blender loops are never requested', t => {
  const stage = headlessStage(t);
  const run = new Run(11);
  const battle = run.battle = field();
  const boss = battle.spawn('boss', 1, .3);
  const furnace = battle.spawn('furnace', 0, .2);
  const requested = new Set();
  const view = new BattleView({ get: id => { requested.add(id); return Texture.WHITE; } }, run, () => {});
  t.after(() => view.destroy());
  for (let i = 0; i < 30; i++) {
    if (i === 10) furnace.z = .6;
    if (i === 20) Object.assign(boss, { castSkill: 'mountainWave', castStartMs: battle.elapsedMs, breakUntil: battle.elapsedMs + 2200 });
    view.draw(stage, .05, 0, null, true);
  }
  const monsters = [...requested].filter(id => id.startsWith('en-'));
  assert.ok(monsters.includes(clayTextureId('boss', 'charge')) && monsters.includes(clayTextureId('furnace', 'walk')));
  assert.deepEqual(monsters.filter(id => !/-pose-/.test(id)), []);
});

test('the single-frame furnace boils faster when overheated, glows warm, freezes still and still blasts on the greatsword beat', t => {
  const stage = headlessStage(t);
  const run = new Run(11);
  run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
  const battle = run.battle = field([full('greatsword')]);
  const enemy = battle.spawn('furnace', 1, .12);
  const walk = new Texture({ source: Texture.WHITE.source });
  const sounds = [];
  const view = new BattleView({ get: id => id === clayTextureId('furnace', 'walk') ? walk : Texture.WHITE }, run,
    sound => sounds.push(sound));
  t.after(() => view.destroy());
  const draw = dt => {
    const hash = run.hash();
    view.draw(stage, dt, 0, null, true);
    assert.equal(run.hash(), hash);
    return view.foes.get(enemy.uid).sprite;
  };
  // One painted frame, yet the body keeps hopping and swaying every frame.
  const sample = () => Array.from({ length: 40 }, () => { const s = draw(1 / 60); return [s.y, s.rotation, s.texture]; });
  const cool = sample();
  assert.ok(cool.every(([, , texture]) => texture === walk));
  const spread = rows => Math.max(...rows.map(r => r[0])) - Math.min(...rows.map(r => r[0]));
  assert.ok(spread(cool) > 2, 'the cool furnace hops');
  const flips = rows => rows.slice(1).filter((r, i) => Math.sign(r[1]) !== Math.sign(rows[i][1])).length;
  enemy.z = .58;
  assert.ok(isFurnaceOverheat(enemy));
  const hot = sample();
  assert.ok(flips(hot) >= flips(cool), 'overheat waddles at least as often');
  assert.notEqual(draw(1 / 60).tint, 0xffffff);
  battle.hardControl(enemy, 1000);
  const { x, y, rotation } = draw(0);
  for (const simple of [true, false]) {
    view.setEffects(simple);
    const sprite = draw(.2);
    assert.equal(sprite.texture, walk);
    assert.deepEqual([sprite.x, sprite.y, sprite.rotation], [x, y, rotation]);
  }
  enemy.controlledUntil = 0;
  battle.spawn('furnace', 2, .4, 130);
  cast(battle);
  view.events(battle.drainEvents());
  assert.equal(view.effects.newestAge('fire'), null);
  view.advanceFeedback(260_000);
  assert.equal(view.effects.newestAge('fire'), 0);
  assert.equal(view.held.size, 0);
  assert.equal(sounds.filter(sound => sound === 'fire').length, 2);
  assert.equal(view.diagnostics.stamp, '炸炉反击');
  assert.ok(view.trauma > 0);
  view.draw(stage, .016, 0, null, true);
  assert.equal(view.foes.size, 0);
});

test('headless furnace distinguishes a quiet frozen dud from a gate blast with only white mock textures', t => {
  const stage = headlessStage(t);
  for (const frozen of [true, false]) {
    const run = new Run(11);
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    const battle = run.battle = field([full('greatsword')]);
    const enemy = battle.spawn('furnace', 1, .999);
    const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
    t.after(() => view.destroy());
    view.draw(stage, .016, 0, null, true);
    if (frozen) {
      battle.hardControl(enemy, 1000);
      cast(battle);
    } else battle.advanceFrame();
    view.events(battle.drainEvents());
    view.advanceFeedback(260_000);
    assert.equal(view.effects.newestAge('fire'), frozen ? null : 0);
    if (frozen) assert.equal(view.effects.newestAge('ring'), 0);
    else assert.equal(view.diagnostics.stamp, '炸炉撞门');
    view.draw(stage, .016, 0, null, true);
  }
});

test('headless battle feedback draws both detail levels without changing simulation state', t => {
  const stage = headlessStage(t);
  const run = new Run(11);
  run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
  const battle = field([full('fire'), full('pearl')]);
  run.battle = battle;
  const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
  const draw = () => {
    const before = run.hash();
    view.events(battle.drainEvents());
    for (const simple of [false, true]) {
      view.setEffects(simple);
      view.draw(stage, .016, 0, null, true);
    }
    assert.equal(run.hash(), before);
  };
  try {
    draw();
    battle.spawn('banner', 0);
    battle.spawn('fox', 2, 0, 5000);
    battle.step(2.1);
    draw();
    assert.ok(view.fireAge.every(age => age < .5));
    battle.step(.35);
    draw();
    assert.ok(view.trails.children.some(sprite => sprite.visible));
    battle.step(1.2);
    draw();
    assert.ok(battle.breakWindow);
    assert.ok(view.trails.children.every(sprite => !sprite.visible));
    battle.step(1.2);
    assert.equal(battle.enemyProjectiles.length, 1);
    draw();
    cast(battle, 1);
    draw();
    assert.ok(battle.enemies.every(e => e.vulnerableUntil > battle.elapsedMs));
  } finally {
    view.destroy();
  }
});

function expectLock(battle, enemy, source = enemy ? 'auto' : null) {
  assert.equal(battle.lockId, enemy?.uid ?? null);
  assert.equal(battle.lockSource, source);
}

test('auto lock follows wounded banners through kills, then bosses, then releases for nearby melee', () => {
  const b = field([full('greatsword'), full('greatsword'), full('greatsword')]);
  const front = b.spawn('fox', 0, .7);
  const boss = b.spawn('boss', 1, .4, 60);
  expectLock(b, boss);
  const near = b.spawn('banner', 0, .3, 75, undefined, 0);
  const far = b.spawn('banner', 2, 0, 90, undefined, 0);
  near.breakUntil = 1500;
  far.hp = 30;
  b.advanceFrame();
  expectLock(b, near);
  assert.equal(b.stats.missedLockMs, 0);
  near.breakUntil = 0;
  b.advanceFrame();
  expectLock(b, far);
  for (const [i, victim, next] of [[0, far, near], [1, near, boss], [2, boss, null]]) {
    cast(b, i);
    assert.ok(!b.enemies.includes(victim));
    expectLock(b, next);
  }
  assert.equal(b.primary(), front);
});

test('threat ties use banner windup, depth and uid, and boss deadline, hp and uid in order', () => {
  const b = field();
  const first = b.spawn('boss', 0, 0, 200);
  const second = b.spawn('caveKing', 1, 0, 100);
  expectLock(b, second);
  first.hp = 100;
  b.advanceFrame();
  expectLock(b, first);
  const far = b.spawn('banner', 1, 0, 300);
  const near = b.spawn('banner', 2, .25, 300);
  expectLock(b, near);
  far.breakUntil = 1500;
  b.advanceFrame();
  expectLock(b, far);
  near.breakUntil = 1300;
  far.z = near.z;
  b.advanceFrame();
  expectLock(b, near);
  first.breakUntil = second.breakUntil = 1800;
  b.advanceFrame();
  expectLock(b, first);
  second.hp = 90;
  b.advanceFrame();
  expectLock(b, second);
  first.breakUntil = 1700;
  b.advanceFrame();
  expectLock(b, first);
  assert.equal(b.stats.missedLockMs, 0);
});

test('only the start of a boss cast takes ordinary melee focus, and a new tap owns the window', () => {
  for (const prior of [null, 'crow', 'banner', 'boss', 'golem']) {
    const b = field();
    const boss = b.spawn('caveKing', 1);
    const crow = b.spawn('crow', 0);
    const banner = b.spawn('banner', 2);
    const target = prior === 'crow' ? crow : prior === 'banner' ? banner : prior && b.spawn(prior, 1);
    if (prior === 'golem') target.breakUntil = 1000;
    if (target) lock(b, target);
    else b.apply({ op: 'tap_enemy', enemyUid: null });
    boss.nextActionMs = 10;
    b.advanceFrame();
    assert.ok(boss.castSkill);
    if (target && target !== crow) expectLock(b, target, 'manual');
    else expectLock(b, boss);
    lock(b, crow);
    lock(b, crow);
    b.step(.3);
    expectLock(b, crow, 'manual');
    assert.ok(b.stats.missedLockMs >= 300);
    crow.z = 1;
    b.advanceFrame();
    expectLock(b, boss);
    b.step(2);
    expectLock(b, banner);
  }
});

test('puzzle taps solve the puzzle without overriding automatic boss interrupts', () => {
  const b = new Battle({ groups: [], puzzle: 'heartDemon' }, { slots: [] }, createStreams(9));
  const demon = b.spawn('heartDemon', 1);
  b.step(4.1);
  expectLock(b, demon);
  assert.ok(demon.castSkill && b.wheel.puzzleLockActive);
  assert.equal(hits(b, 'puzzleTap').length, 0);
  lock(b, demon);
  expectLock(b, demon);
  assert.equal(b.wheel.puzzleLockActive, false);
  assert.equal(hits(b, 'puzzleTap').length, 1);
  for (const puzzle of ['stone', 'treasure']) {
    const trial = new Battle({ groups: [], puzzle }, { slots: [] }, createStreams(9));
    const target = trial.spawn('golem', 0);
    const boss = trial.spawn('boss', 1);
    assert.ok(trial.wheel.puzzleLockActive);
    lock(trial, target);
    boss.nextActionMs = 10;
    trial.advanceFrame();
    expectLock(trial, boss);
  }
});

test('cloud focus survives spawns and casts, release waits a frame and snapshots distinguish manual focus', () => {
  function replay() {
    const b = new Battle({ groups: [], clouds: 1 }, { slots: [] }, createStreams(11));
    const boss = b.spawn('boss', 0);
    lock(b, boss);
    b.apply({ op: 'tap_cloud', cloud: 0 });
    b.spawn('banner', 2);
    boss.nextActionMs = 10;
    b.advanceFrame();
    expectLock(b, null);
    assert.equal(b.cloudLock, 0);
    b.apply({ op: 'tap_cloud', cloud: null });
    b.advanceFrame();
    expectLock(b, boss);
    const auto = b.snapshot();
    assert.equal(auto.lockId, boss.uid);
    assert.equal(auto.lockSource, 'auto');
    lock(b, boss);
    const manual = b.snapshot();
    assert.equal(manual.lockId, boss.uid);
    assert.equal(manual.lockSource, 'manual');
    assert.notEqual(stateHash(auto), stateHash(manual));
    assert.equal(b.apply({ op: 'tap_enemy', enemyUid: -1 }), false);
    expectLock(b, boss, 'manual');
    b.apply({ op: 'tap_enemy', enemyUid: null });
    expectLock(b, boss);
    b.advanceFrame();
    expectLock(b, boss);
    return [auto, manual, b.snapshot()].map(s => stateHash(s));
  }
  assert.deepEqual(replay(), replay());
});

test('the gate emergency beats an idle elite but a boss windup still comes first', () => {
  const b = field();
  const boss = b.spawn('boss', 1, .3);
  const banner = b.spawn('banner', 2, .2);
  const furnace = b.spawn('furnace', 0, .86);
  expectLock(b, furnace);
  boss.nextActionMs = 10;
  b.advanceFrame();
  expectLock(b, boss);
  boss.breakUntil = 0;
  furnace.controlledUntil = 500;
  b.advanceFrame();
  expectLock(b, banner);
});

test('cloud interception follows the earliest strike without stealing a boss interrupt or spending guard', () => {
  const b = new Battle({ groups: [], minMs: 60_000, clouds: 2 },
    { slots: [full('greatsword'), full('greatsword')] }, createStreams(31));
  const boss = b.spawn('boss', 1, .4, 5000);
  b.clouds[1].strikeMs = 1100;
  boss.nextActionMs = 10;
  b.advanceFrame();
  cast(b);
  assert.equal(b.stats.interrupts, 1);
  assert.ok(hits(b, 'greatsword').some(e => e.uid === boss.uid));
  assert.equal(b.clouds[1].hp, 95);
  cast(b, 1);
  assert.equal(b.clouds[1].status, 'severed');
  assert.equal(b.clouds[0].hp, 95);
  assert.equal(b.cloudLock, null);
  expectLock(b, boss);
});

test('automatic sword volleys can sever a cloud but never chase one too late to reach it', () => {
  const field = ms => {
    const b = new Battle({ groups: [], minMs: 60_000, clouds: 1 },
      { slots: [full('sword')] }, createStreams(12));
    b.spawn('golem', 1, .3, 5000);
    b.clouds[0].strikeMs = ms;
    auto(b);
    return b;
  };
  const storm = field(1200);
  assert.ok(storm.projectiles.some(shot => shot.cloudIndex === 0));
  storm.step(.2);
  assert.ok(storm.clouds[0].hp < 95);
  storm.step(.3);
  assert.equal(storm.clouds[0].status, 'severed');
  for (const ms of [180, 1300]) {
    const b = field(ms);
    assert.ok(b.projectiles.length);
    assert.ok(b.projectiles.every(shot => shot.targetUid === b.enemies[0].uid));
  }
});
