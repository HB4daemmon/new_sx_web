import test from 'node:test';
import assert from 'node:assert/strict';
import { playFirstRun, summarize, veteranProfile } from './bot-p1.mjs';
import {
  ALIVE_CAP, Battle, BOSS_KINDS, COMBAT_RULES, FIRST_FIGHT_GATE_FLOOR, FIRST_FIGHT_MAX_MS, MANUAL_MARK_BONUS, sealScale,
} from '../../build/v4b/core/battle.js';
import { assertLedger, Wheel } from '../../build/v4b/core/bus.js';
import { battleSpec, createMap, FORMATION, isFight, VETERAN_HP } from '../../build/v4b/core/map.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { WHEEL_PHYSICS, wrapSlot } from '../../build/v4b/core/slots.js';

const SEEDS = 24;
const play = options => Array.from({ length: SEEDS }, (_, i) => playFirstRun(i + 1, options).run.state);

test('first run is friendly: idle is spared once then falls, casual styles mostly clear, parking cannot carry twenty-one steps', () => {
  const idle = play({ style: 'idle' });
  assert.ok(idle.filter(state => state.battleReports[0].gateFloorHit).length >= SEEDS / 2, 'the floor is what carries idle through');
  for (const state of idle) {
    assert.equal(state.settlement?.outcome, 'lost', `${state.seed}: idle must lose to gate damage`);
    assert.equal(state.gateHp, 0);
    // 首局首场保底：完全不操作也过得了第一场，第二场才倒。
    assert.equal(state.visitedNodeIds.length, 2, `${state.seed}: idle falls in the second fight`);
    assert.equal(state.battleReports[1].gateFloorHit, undefined);
  }
  const rotation = summarize(play({ style: 'rotation' }));
  const park = summarize(play({ style: 'park' }));
  const light = summarize(play({ style: 'light' }));
  const random = summarize(play({ style: 'random' }));
  assert.ok(rotation.wins >= 23, `rotation ${rotation.wins}/24 (≥ 95%)`);
  assert.ok(light.wins >= 16, `light ${light.wins}/24 (≥ 65%)`);
  assert.ok(random.wins >= 15, `random ${random.wins}/24 (≥ 60%)`);
  // 停盘点放撑不住二十一步：一局拉长到十几分钟后，不拨盘只能偶尔通关，掉血远多于轮转。
  assert.ok(park.wins <= rotation.wins - 12, `park ${park.wins}/24 vs rotation ${rotation.wins}/24`);
  assert.ok(park.wallLost > rotation.wallLost + 40 && park.gateHp < rotation.gateHp - 25);
  // 肯拨盘的打法第一幕基本不倒（乱拨的偶有一趟倒在山君面前）；停盘的过得了头两场。
  for (const [name, result] of Object.entries({ light, rotation })) {
    assert.equal(result.fallen[0], 0, `${name}: nobody who turns the wheel dies in act 1`);
  }
  assert.ok(random.fallen[0] <= 2, `random: ${random.fallen[0]} fall in act 1`);
  assert.ok(park.nodes >= 6, `park reaches step ${park.nodes}`);
  assert.ok(rotation.gateHp >= 80, `rotation mean gate HP ${rotation.gateHp}`);
  // 节奏：普通战中位 30–45 秒，首领战 60–90 秒，整局战斗 10–13 分钟（加上选路与奖励约 12–16 分钟）。
  assert.ok(rotation.normalSeconds >= 30 && rotation.normalSeconds <= 45, `normal ${rotation.normalSeconds}s`);
  assert.ok(rotation.bossSeconds >= 60 && rotation.bossSeconds <= 90, `boss ${rotation.bossSeconds}s`);
  assert.ok(rotation.bossSeconds >= rotation.normalSeconds * 1.4, 'a boss outlasts a normal fight');
  assert.ok(rotation.battleSeconds >= 600 && rotation.battleSeconds <= 800, `battle time ${rotation.battleSeconds}s`);
  assert.ok(rotation.idle < .12, `normal-fight idle ${rotation.idle}`);
  // 经济：逛坊市买得起就买的 bot 通关时手里剩四五百灵石；全程不花则攒到一千三上下。
  assert.ok(rotation.stones < 650, `stones ${rotation.stones}`);
  const hoard = summarize(play({ style: 'rotation', route: 'dodge' }));
  assert.ok(hoard.stones >= 1000 && hoard.stones <= 1500, `unspent stones ${hoard.stones}`);
});

test('later runs carry the depth: rotation still clears, parking and skipping every reward fall well behind', () => {
  const profile = veteranProfile();
  const rotation = summarize(play({ style: 'rotation', profile }));
  const park = summarize(play({ style: 'park', profile }));
  const skipping = summarize(play({ style: 'rotation', offers: 'skip', profile }));
  const unmarked = summarize(play({ style: 'rotation', mark: false, profile }));
  assert.ok(rotation.wins >= 20, `rotation ${rotation.wins}/24 (≥ 83%)`);
  assert.ok(park.wins <= 15 && park.wins <= rotation.wins - 8, `park ${park.wins}/24`);
  assert.ok(skipping.wins <= rotation.wins - 8, `skipping every reward ${skipping.wins}/24`);
  assert.ok(skipping.gateHp < rotation.gateHp - 40);
  // 首领战里自动选敌盯着首领：会手动点名（先点突脸的杂兵与贴门石傀，再点首领）的玩家掉血更少、斩首更快（终局血量会被回血顶满，所以比掉血）。
  assert.ok(unmarked.wins <= rotation.wins && unmarked.wallLost > rotation.wallLost && unmarked.bossSeconds > rotation.bossSeconds,
    `unmarked ${unmarked.wins}/24, damage ${unmarked.wallLost} vs ${rotation.wallLost}, boss ${unmarked.bossSeconds}s vs ${rotation.bossSeconds}s`);
  assert.equal(rotation.fallen[0], 0);
});

test('turning the wheel fires the new top at once, and flicking back and forth never beats staying put', () => {
  const setup = () => new Wheel({ slots: [{ art: 'sword' }, {}, { art: 'fire' }] });
  const drag = (wheel, target) => {
    const steps = wrapSlot(target - wheel.top);
    return wheel.apply({ op: 'drag', dir: steps <= 2 ? 1 : -1, teethPassed: steps <= 2 ? steps : 5 - steps, targetSlotIdx: target });
  };
  const autoCasts = ledger => ledger.casts.filter(cast => cast.castKind === 'auto_base').length;
  const wheel = setup();
  wheel.pulse();
  const arrival = drag(wheel, 2);
  assertLedger(arrival);
  assert.deepEqual(arrival.casts.map(cast => [cast.slotIdx, cast.castKind]), [[2, 'auto_base']]);
  assert.ok(wheel.events.some(event => event.type === 'onCast' && event.slotIdx === 2 && event.art === 'fire'),
    'the cast is published in the same command, not a pulse later');
  assert.equal(autoCasts(drag(wheel, 0)) + autoCasts(drag(wheel, 2)), 0, 'no second advance while one is owed');
  // 基线：停在飞剑上 40 拍。离火放在远位、吃不到溢渡，转不起来，所以多出来的出手只可能来自拨盘。
  const PULSES = 40;
  const parked = setup();
  let baseline = 0;
  for (let i = 0; i < PULSES; i++) baseline += autoCasts(parked.pulse());
  assert.equal(baseline, PULSES / 2);
  // 「拨过去马上拨回来」类的手法（新顶位没在顶上吃过一拍灵气）不许多打；
  // 在顶上停满两拍以上的轮转会把两件都转起来，那是设计内的收益，只要求每件自己的节拍不被突破。
  for (const [name, strict, pattern] of [
    ['flick there and back inside every 250 ms', true, (w, i) => autoCasts(drag(w, 2)) + autoCasts(drag(w, 0))],
    ['flick twice inside every 250 ms', true, (w, i) => [2, 0, 2, 0].reduce((n, to) => n + autoCasts(drag(w, to)), 0)],
    ['alternate every pulse', true, (w, i) => autoCasts(drag(w, i % 2 ? 0 : 2))],
    ['alternate every two pulses', false, (w, i) => i % 2 ? 0 : autoCasts(drag(w, i % 4 ? 0 : 2))],
    ['alternate every three pulses', false, (w, i) => i % 3 ? 0 : autoCasts(drag(w, i % 6 ? 0 : 2))],
  ]) {
    const flicked = setup();
    let casts = 0;
    const last = [-10, -10, -10, -10, -10];
    const note = ledger => {
      for (const cast of ledger.casts.filter(item => item.castKind === 'auto_base')) {
        assert.ok(flicked.tick - last[cast.slotIdx] >= WHEEL_PHYSICS.AUTO_FIRE_INTERVAL_PULSES,
          `${name}: slot ${cast.slotIdx} fired at pulses ${last[cast.slotIdx]} and ${flicked.tick}`);
        last[cast.slotIdx] = flicked.tick;
      }
    };
    const record = flicked.apply.bind(flicked);
    flicked.apply = command => { const ledger = record(command); note(ledger); return ledger; };
    for (let i = 0; i < PULSES; i++) {
      casts += pattern(flicked, i);
      const ledger = flicked.pulse();
      assertLedger(ledger);
      note(ledger);
      casts += autoCasts(ledger);
    }
    if (strict) assert.ok(casts <= baseline + 1, `${name}: ${casts} casts against a parked ${baseline}`);
    else assert.ok(casts <= 2 * (baseline + 1), `${name}: ${casts} casts from two artifacts`);
  }
});

test('overflow only half arrives, empty sockets take none, a spun-up artifact keeps turning while the next is fed', () => {
  assert.equal(WHEEL_PHYSICS.OVERFLOW_EFFICIENCY_PERCENT, 50);
  assert.equal(WHEEL_PHYSICS.AUTO_DECAY_PER_PULSE, 400);
  const wheel = new Wheel({ slots: [{ art: 'sword', chargeMilli: 36_000 }, { art: 'greatsword', maxTier: 1 }, {}, {}, { art: 'fire' }] });
  const spill = wheel.pulse();
  assertLedger(spill);
  // 3000 溢出只有 1500 到得了两邻，各 750；没转起来的离火当拍又衰减 400。空槽一点不收。
  assert.deepEqual(wheel.slots.map(slot => slot.chargeMilli), [36_000, 750, 0, 0, 350]);
  assert.equal(spill.voided, 1500);
  // 拨到红封上直接喂：一拍 3000，是停盘溢渡的四倍；飞剑离顶后继续出手并每拍追剑。
  wheel.pulse();
  assert.equal(wheel.slots[1].chargeMilli, 1500);
  wheel.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 1 });
  const fed = wheel.pulse();
  assert.equal(wheel.slots[1].chargeMilli, 4500);
  assert.equal(fed.decayed, 400 + 400);
  wheel.pulse();
  const volleys = [0, 1].map(() => { wheel.pulse(); return wheel.events.filter(event => event.type === 'onSwordVolley' && event.slotIdx === 0).length; });
  assert.ok(wheel.slots[0].autoPulses > 0 && wheel.slots[0].chargeMilli > 0, 'the sword is still spinning off the top');
  assert.ok(volleys.includes(1), 'and keeps its between-beat follow-up blades there');
  for (const relic of ['twinChannel', 'chainClasp', 'bridge']) {
    assert.equal(new Wheel({ realm: 'zhuji', relics: { [relic]: 1 } }).overflowEfficiency, 65, relic);
  }
  assert.equal(new Wheel({ relics: { twinChannel: 5 } }).overflowEfficiency, 100);
});

test('expedition spawns come in rows of at most six, lanes take turns, and the field never exceeds its cap', () => {
  const lanes = new Battle({ groups: [{ atMs: 0, kind: 'crow', count: 6, gapMs: 450 }] }, { gateHp: 1e6, gateMaxHp: 1e6 }, createStreams(9));
  const seen = [];
  for (let i = 0; i < 300; i++) {
    lanes.advanceFrame();
    seen.push(...lanes.drainEvents().filter(event => event.type === 'spawn').map(event => event.lane));
  }
  assert.equal(seen.length, 6);
  for (let i = 0; i + 2 < seen.length; i++) assert.equal(new Set(seen.slice(i, i + 3)).size, 3, `row ${seen}`);
  let furnaces = 0;
  for (const first of [true, false]) {
    const map = createMap(first, createStreams(5));
    for (const node of map.filter(isFight)) {
      const spec = battleSpec(node, 3, first);
      for (const group of spec.groups) {
        assert.ok(group.count <= FORMATION.maxCount, `${node.id}: ${group.kind} ×${group.count}`);
        if (group.count > 1) assert.ok(group.gapMs >= FORMATION.minGapMs, `${node.id}: ${group.kind} gap ${group.gapMs}`);
      }
      const furnace = spec.groups.some(group => group.kind === 'furnace');
      assert.ok(!furnace || node.act > 1, `${node.id}: furnaces wait for act 2`);
      furnaces += Number(first && furnace);
      assert.equal(spec.aliveCap, node.kind === 'boss' ? ALIVE_CAP.boss : ALIVE_CAP.battle);
      // 不操作、山门打不穿：怪只会越堆越多，正是上限最吃紧的情形。
      const battle = new Battle({ ...spec, puzzle: undefined, maxMs: 60_000 }, { gateHp: 1e6, gateMaxHp: 1e6, slots: [{ art: 'sword' }] }, createStreams(7));
      let peak = 0;
      while (!battle.outcome) {
        battle.advanceFrame();
        peak = Math.max(peak, battle.enemies.filter(enemy => !BOSS_KINDS.includes(enemy.kind)).length);
      }
      assert.ok(peak <= spec.aliveCap, `${node.id}: ${peak} alive against a cap of ${spec.aliveCap}`);
      assert.ok(peak >= 3, node.id);
    }
  }
  assert.ok(furnaces >= 8, `${furnaces} act 2–3 fights field furnaces`);
  const veteran = battleSpec(createMap(false, createStreams(5)).find(node => node.id === 'n8_caveKing'), 3, false);
  const novice = battleSpec(createMap(true, createStreams(5)).find(node => node.id === 'n8_caveKing'), 3, true);
  const bossHp = spec => spec.groups.find(group => group.kind === 'caveKing').hp;
  assert.equal(bossHp(veteran), Math.round(bossHp(novice) * VETERAN_HP[2]));
  assert.ok(Math.abs(veteran.hpScale - novice.hpScale * VETERAN_HP[2]) < 1e-9);
});

test('a seal releases at any tier, pays more than linearly for patience, and interrupts by the published rule', () => {
  const ratio = art => sealScale(art, 3) * (art === 'thunder' ? 3 : 1) / (3 * sealScale(art, 1) * (art === 'thunder' ? 1 : 1));
  for (const art of ['greatsword', 'thunder', 'pearl', 'stamp']) {
    assert.ok(ratio(art) >= 1.2 && ratio(art) <= 1.4, `${art}: one tier-3 release is worth ${ratio(art)} × three tier-1 releases`);
    assert.ok(sealScale(art, 2) * (art === 'thunder' ? 2 : 1) > 2 * sealScale(art, 1));
  }
  const strike = (maxTier, chargeMilli, kind, bossBreakTier = COMBAT_RULES.bossBreakTier) => {
    const before = COMBAT_RULES.bossBreakTier;
    COMBAT_RULES.bossBreakTier = bossBreakTier;
    try {
      const battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [{ art: 'greatsword', maxTier, chargeMilli }] }, createStreams(2));
      const enemy = battle.spawn(kind, 1, .3, 50_000);
      enemy.breakUntil = 1500;
      enemy.castSkill = kind === 'boss' ? 'mountainWave' : null;
      assert.equal(battle.wheel.canRelease(0), chargeMilli >= 12_000);
      battle.apply({ op: 'tap_slot', slotIdx: 0 });
      return { broke: enemy.breakUntil === 0, left: battle.wheel.slots[0].chargeMilli, dealt: 50_000 - enemy.hp, full: chargeMilli >= maxTier * 12_000 };
    } finally { COMBAT_RULES.bossBreakTier = before; }
  };
  assert.deepEqual(strike(3, 11_999, 'banner'), { broke: false, left: 11_999, dealt: 0, full: false });
  // 上限三阶的红封只蓄了一阶半：照样放得出、放空，按一阶结算，精英读条任意阶可断。
  const early = strike(3, 18_000, 'banner');
  assert.deepEqual([early.broke, early.left], [true, 0]);
  const patient = strike(3, 36_000, 'banner');
  assert.ok(patient.dealt > early.dealt * 2.5);
  // 首领读条的门槛是具名规则：出厂为 1 阶即可（见 COMBAT_RULES 注释与模拟结论），设为 2 时一阶放不断、上限一阶的红封除外。
  assert.equal(COMBAT_RULES.bossBreakTier, 1);
  assert.equal(strike(3, 12_000, 'boss').broke, true);
  assert.equal(strike(3, 12_000, 'boss', 2).broke, false);
  assert.equal(strike(3, 24_000, 'boss', 2).broke, true);
  assert.equal(strike(1, 12_000, 'boss', 2).broke, true);
  assert.equal(strike(3, 12_000, 'banner', 2).broke, true);
});

test('a target the player taps takes 20% more; the automatic lock earns nothing; the mark ends with the lock', () => {
  assert.equal(MANUAL_MARK_BONUS, 1.2);
  const hitFor = tapFirst => {
    const battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [{ art: 'greatsword', maxTier: 1, chargeMilli: 12_000 }] }, createStreams(2));
    const banner = battle.spawn('banner', 1, .2, 50_000);
    banner.hitShield = 0;
    assert.equal(battle.lockSource, 'auto');
    assert.equal(battle.markedUid, null);
    if (tapFirst) battle.apply({ op: 'tap_enemy', enemyUid: banner.uid });
    assert.equal(battle.markedUid, tapFirst ? banner.uid : null);
    battle.apply({ op: 'tap_slot', slotIdx: 0 });
    return { battle, banner, hit: battle.drainEvents().find(event => event.type === 'hit' && event.src === 'greatsword') };
  };
  const plain = hitFor(false), marked = hitFor(true);
  assert.equal(plain.hit.marked, undefined);
  assert.equal(marked.hit.marked, true);
  assert.ok(Math.abs(marked.hit.damage / plain.hit.damage - MANUAL_MARK_BONUS) < 1e-9);
  // 取消点选即失效；点名的目标死了，标记不会转给自动选中的下一个。
  marked.battle.apply({ op: 'tap_enemy', enemyUid: null });
  assert.equal(marked.battle.markedUid, null);
  assert.equal(marked.battle.lockSource, 'auto');
  const next = marked.battle.spawn('banner', 0, .2, 100);
  marked.battle.apply({ op: 'tap_enemy', enemyUid: next.uid });
  next.hp = 0;
  marked.battle.enemies.splice(marked.battle.enemies.indexOf(next), 1);
  marked.battle.advanceFrame();
  assert.equal(marked.battle.markedUid, null);
  assert.equal(marked.battle.lockId, marked.banner.uid);
});

test('the first fight of a first run cannot be lost; the floor is recorded and is gone afterwards', () => {
  const spec = { groups: [{ atMs: 0, kind: 'golem', count: 3, gapMs: 500, lane: 1 }] };
  const guarded = new Battle(spec, { gateHp: 20, gateFloor: FIRST_FIGHT_GATE_FLOOR }, createStreams(1));
  const events = [];
  while (!guarded.outcome) {
    guarded.advanceFrame();
    events.push(...guarded.drainEvents());
    assert.ok(guarded.gateHp >= FIRST_FIGHT_GATE_FLOOR);
  }
  assert.equal(guarded.outcome, 'won');
  assert.equal(guarded.elapsedMs, FIRST_FIGHT_MAX_MS);
  assert.equal(guarded.gateHp, FIRST_FIGHT_GATE_FLOOR);
  assert.equal(guarded.stats.gateFloorHit, true);
  assert.equal(events.filter(event => event.type === 'gateFloor').length, 1);
  assert.ok(Math.abs(guarded.stats.wallLost - 19) < 1e-9);
  const open = new Battle(spec, { gateHp: 20 }, createStreams(1));
  while (!open.outcome) open.advanceFrame();
  assert.equal(open.outcome, 'lost');
  assert.equal(open.stats.gateFloorHit, undefined);
  // 只有档案里一趟都没走过的第一场战斗有保底：同一个种子，老玩家照常会输。
  const firstFight = profile => {
    const run = new Run(3, { profile });
    if (run.state.phase === 'lot') run.apply({ op: 'draw_lot' });
    run.apply({ op: 'choose_starter', art: 'sword' });
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    run.step(95);
    return run.state;
  };
  const novice = firstFight();
  assert.equal(novice.settlement, null);
  assert.equal(novice.battleReports[0].gateFloorHit, true);
  assert.equal(firstFight(veteranProfile()).settlement?.outcome, 'lost');
  const replayed = playFirstRun(3, { style: 'idle' }).run;
  assert.equal(Run.replay(replayed.replayRecord()).hash(), replayed.hash(), 'the floor replays deterministically');
});

test('one full seal interrupts and cracks the locked golem without erasing the elite wave', () => {
  const battle = new Battle({ groups: [] }, {
    slots: [{ art: 'greatsword', chargeMilli: 36_000 }, { art: 'sword' }],
  }, createStreams(33));
  const front = battle.spawn('golem', 0, .6);
  const target = battle.spawn('golem', 1, .4, 760);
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
