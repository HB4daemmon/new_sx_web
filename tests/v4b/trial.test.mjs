import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { Battle } from '../../build/v4b/core/battle.js';
import { assertLedger } from '../../build/v4b/core/bus.js';
import { isPassiveArt, PASSIVE_FORBIDDEN_MODS, RELIC } from '../../build/v4b/core/content.js';
import { ART_IDS, BODY_IDS, MOD_IDS, RELIC_IDS } from '../../build/v4b/core/ids.js';
import { battleSpec, isFight } from '../../build/v4b/core/map.js';
import { Run, RUN_SAVE_KEY } from '../../build/v4b/core/run.js';
import { passiveCum, slotCap, WHEEL_PHYSICS as P } from '../../build/v4b/core/slots.js';
import { FIGHTS, PRESETS, SPAWNS, TRIAL_TIERS, TrialRun, trialSlot as slot } from '../../build/v4b/game/trial.js';

const loadout = (slots, bodyId = 'sanxiu', relics = {}) => ({ slots, bodyId, realm: 'jindan', relics });
const audit = run => {
  const ledgers = run.drainLedgers();
  assert.ok(ledgers.length);
  for (const ledger of ledgers) assertLedger(ledger);
};

test('the WeChat entry graph excludes both the DOM drawer and the trial simulator extensions', async () => {
  const { metafile } = await build({
    entryPoints: ['src/v4b/game/wx-entry.ts'], bundle: true, packages: 'external', metafile: true, write: false,
  });
  const modules = Object.keys(metafile.inputs);
  assert.ok(modules.includes('src/v4b/game/game.ts'));
  for (const path of ['game/workbench', 'game/trial', 'platform/web-mock']) {
    assert.ok(!modules.includes(`src/v4b/${path}.ts`), path);
  }
});

test('the furnace is summonable from the far end of all three lanes; the expedition keeps it out of act 1', () => {
  assert.deepEqual(SPAWNS, ['crow', 'bat', 'fox', 'golem', 'banner', 'furnace', 'spiritboy', 'lanternGhost', 'burrower',
    'boss', 'caveKing', 'heartDemon']);
  const { battle } = new TrialRun(loadout([]), 'training');
  for (let i = 0; i < 4; i++) battle.summon('furnace');
  assert.deepEqual(battle.enemies.map(e => [e.lane, e.z, e.hp]), [1, 2, 0, 1].map(lane => [lane, .12, 210]));
  // 爆傀是第二幕才登场的新考验：第一幕一只不放，二、三幕各有好几场。
  const fielded = FIGHTS.filter(node => battleSpec(node, 0).groups.some(group => group.kind === 'furnace'));
  assert.ok(fielded.every(node => node.act > 1), fielded.map(node => node.id).join());
  for (const act of [2, 3]) assert.ok(fielded.filter(node => node.act === act).length >= 4, `act ${act}`);
  for (const id of ['a2_kiln', 'a3_storm']) assert.ok(fielded.some(node => node.id === id), id);
});

test('all trial presets use real map fights and leave the expedition and profile untouched', () => {
  const store = new Map();
  const normal = new Run(7, { storage: store });
  assert.deepEqual(new Set(FIGHTS.map(n => n.id)), new Set(normal.state.actGraph.filter(isFight).map(n => n.id)));
  assert.ok(normal.apply({ op: 'choose_starter', art: 'sword' }));
  assert.ok(normal.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
  normal.advanceFrames(150);
  const save = store.get(RUN_SAVE_KEY), hash = normal.hash();
  assert.ok(save);
  assert.ok(PRESETS.length >= 7);
  for (const node of FIGHTS) {
    const preset = PRESETS[node.step % PRESETS.length];
    const run = new TrialRun(preset, node.id, true);
    assert.ok(run instanceof Run && run.battle instanceof Battle);
    assert.equal(run.state.currentNodeId, node.id);
    assert.equal(run.state.actIndex, node.act);
    assert.deepEqual(run.battle.spec, battleSpec(run.currentNode, run.tribulationPressure));
    assert.equal(run.battle.wheel.bodyId, preset.bodyId);
    assert.equal(run.battle.wheel.realm, preset.realm);
    assert.deepEqual(run.battle.wheel.relics, preset.relics);
    assert.deepEqual(run.battle.wheel.slots.map(s => slot(s.art, s.mod, s.honed, s.maxTier)), preset.slots);
    run.advanceFrames(100);
    // A precharged build can already have killed the first spawn.
    assert.ok(run.drainEvents().some(e => e.type === 'spawn'), node.id);
    run.apply({ op: 'retreat' });
    assert.equal(run.state.phase, 'settlement');
    assert.equal(run.profile.totalRuns, 1);
    assert.equal(run.savePending, false);
    audit(run);
  }
  assert.throws(() => new TrialRun(PRESETS[0], 'a1_market'), RangeError);
  assert.equal(store.get(RUN_SAVE_KEY), save);
  assert.equal(normal.hash(), hash);
  assert.equal(normal.profile.totalRuns, 0);
});

test('all artifacts and empty slots accept compatible mods, relic stacks obey content caps', () => {
  const relics = Object.fromEntries(RELIC_IDS.map(id => [id, 4]));
  for (const art of [...ART_IDS, null]) {
    for (const mod of MOD_IDS) {
      const { battle } = new TrialRun(loadout([{ art, mod, honed: true }], 'sanxiu', relics), 'training');
      const [s] = battle.wheel.slots;
      assert.equal(s.art, art);
      assert.equal(s.honed, !!art);
      assert.equal(s.mod, isPassiveArt(art) && PASSIVE_FORBIDDEN_MODS.includes(mod) ? null : mod);
      for (const id of RELIC_IDS) assert.equal(battle.wheel.stacks(id), RELIC[id].max ?? 4);
      battle.inject('seals');
      battle.inject(10);
      for (const ledger of battle.drainLedgers()) assertLedger(ledger);
    }
  }
});

test('passive jumps sync tier history and grace without replaying milestones or rewriting an earlier ledger', () => {
  const run = new TrialRun(loadout([slot('swordStele', 'breaker'), slot('riverVase', 'swift'),
    slot('turtleShell'), slot('sealStele'), slot('thunderBanner')]), 'training');
  run.advanceFrames(25);
  const { battle } = run, { wheel } = battle;
  const prior = run.drainLedgers()[0], before = structuredClone(prior);
  for (const tier of [...TRIAL_TIERS, 3, 8]) {
    battle.inject(tier);
    for (const s of wheel.slots) {
      assert.equal(wheel.passiveTier(s.index), tier);
      assert.ok(s.chargeMilli >= passiveCum(tier, s.mod));
      assert.ok(s.chargeMilli < passiveCum(tier + 1, s.mod));
      assert.equal(s.passiveGraceTicks, 0);
    }
    run.apply({ op: 'tap_slot', slotIdx: 0 });
    assert.ok(!wheel.events.some(e => e.type === 'onPassiveTier'));
    assert.ok(!wheel.ledger.transfers.some(t => t.source === 'milestone'));
    run.advanceFrames(25);
    assert.equal(wheel.passiveTier(2), tier, 'off-top tiers survive the next pulse');
    audit(run);
  }
  assert.deepEqual(prior, before);
  assert.equal(wheel.slots[0].passiveMilestonesHit, 7);
});

test('full pearl respects pending pipe volume, thunder momentum and all three ultimate costs', () => {
  for (const body of BODY_IDS) {
    const run = new TrialRun(loadout([slot('sword')], body), 'n1_firstFight');
    const { battle } = run, { wheel } = battle;
    run.advanceFrames(100);
    if (body === 'sanxiu') {
      run.apply({ op: 'tap_dantian' });
      assert.ok(wheel.pipePending);
    }
    const pipe = wheel.pipeMilli;
    battle.inject('dantian');
    assert.equal(wheel.pipeMilli, pipe);
    assert.ok(wheel.canUseUltimate);
    if (body === 'leigu') assert.equal(wheel.leiguMomentum, P.LEIGU_MOMENTUM_CAP);
    else assert.equal(wheel.dantianTotalMilli, P.DANTIAN_CAP);
    if (body === 'sanxiu') assert.equal(battle.guardRemainingMs, P.DANTIAN_GUARD_MS);
    run.apply({ op: 'tap_dantian' });
    assert.equal(wheel.canUseUltimate, false);
    run.advanceFrames(25);
    audit(run);
  }
});

test('only manual seals fill to their own caps, a real volley spends them', () => {
  const run = new TrialRun(loadout([slot('sword', 'ward'), slot('stamp', 'swift'), slot('greatsword', 'breaker'),
    slot('thunder', 'ward'), slot('fire')], 'sanxiu', { volley: 1, arcRing: 2 }), 'training');
  const { battle } = run, { wheel } = battle;
  battle.summon('crow');
  battle.inject('seals');
  assert.deepEqual(wheel.slots.map(s => s.chargeMilli), wheel.slots.map(s => wheel.kindOf(s.index) === 'manual' ? slotCap(s) : 0));
  assert.ok(!battle.events.some(e => e.type === 'onCast'));
  run.apply({ op: 'tap_slot', slotIdx: 2 });
  assert.ok(run.drainEvents().some(e => e.type === 'onCast' && e.art === 'thunder' && e.castKind === 'free_cast'));
  assert.ok(wheel.slots.every(s => s.chargeMilli === 0));
  run.advanceFrames(50);
  audit(run);
});

test('repeated injections between casts, kills and natural pulses conserve spirit and embers', () => {
  for (const preset of PRESETS) {
    const run = new TrialRun(preset, 'training', true);
    const { battle } = run, { wheel } = battle;
    for (let i = 0; i < 24; i++) {
      run.advanceFrames(17);
      if (i % 4 === 0) battle.summon('crow');
      battle.inject(TRIAL_TIERS[i % TRIAL_TIERS.length]);
      battle.inject('dantian');
      battle.inject('seals');
      const ready = wheel.slots.find(s => wheel.canRelease(s.index));
      if (ready) run.apply({ op: 'tap_slot', slotIdx: ready.index });
      run.apply({ op: 'tap_dantian' });
      run.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: (wheel.top + 1) % 5 });
      audit(run);
      if (i % 8 === 7) battle.clearField();
    }
  }
});

test('training respawns beyond the normal timeout, lock blocks lethal damage and clear releases targets', () => {
  const run = new TrialRun(loadout([]), 'training');
  const { battle } = run;
  run.advanceFrames(9500);
  assert.equal(run.battle, battle);
  assert.equal(battle.gateHp, battle.gateMaxHp);
  assert.ok(battle.enemies.some(e => e.kind === 'golem' && e.z === .48));
  battle.clearField();
  for (const kind of SPAWNS) battle.summon(kind);
  assert.equal(battle.enemies.filter(e => e.kind === 'crow').length, 6);
  assert.deepEqual([...new Set(battle.enemies.map(e => e.kind))], SPAWNS);
  run.apply({ op: 'tap_enemy', enemyUid: battle.enemies[0].uid });
  battle.clearField();
  assert.equal(battle.enemies.length, 0);
  assert.equal(battle.enemyProjectiles.length, 0);
  assert.equal(battle.lockId, null);
  assert.equal(battle.lockSource, null);
  battle.gateLocked = false;
  battle.spawn('crow', 1, 1, 500);
  run.advanceFrames(1);
  assert.ok(battle.gateHp < battle.gateMaxHp);
  battle.healGate();
  assert.equal(battle.gateHp, battle.gateMaxHp);
  run.advanceFrames(300);
  assert.ok(battle.enemies.length > 0);
  audit(run);
});

test('heart demon retains the opening lock until the target is cleared, closing a break preserves full seals', () => {
  const run = new TrialRun(loadout([slot('stamp', 'ward')]), 'n10_heartDemon', true);
  const { battle } = run, { wheel } = battle;
  assert.equal(wheel.slots[0].chargeMilli, 0);
  run.advanceFrames(460);
  assert.ok(wheel.puzzleLockActive && battle.breakWindow);
  battle.inject('dantian');
  assert.equal(wheel.canUseUltimate, false);
  battle.inject('seals');
  assert.equal(wheel.slots[0].chargeMilli, slotCap(wheel.slots[0]));
  battle.clearField();
  assert.equal(wheel.puzzleLockActive, false);
  assert.equal(wheel.breakWindow, false);
  assert.equal(wheel.slots[0].chargeMilli, slotCap(wheel.slots[0]));
  run.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.equal(wheel.slots[0].chargeMilli, 0);
  run.advanceFrames(25);
  audit(run);
});

test('solo summon, half-hp and cast triggers inspect every monster one at a time', () => {
  const { battle } = new TrialRun(loadout([]), 'sandbox');
  battle.summon('bat');
  assert.equal(battle.enemies.filter(e => e.kind === 'bat').length, 4);
  for (const kind of SPAWNS) {
    battle.soloSummon(kind);
    assert.equal(battle.enemies.length, 1, kind);
    assert.equal(battle.enemies[0].kind, kind);
    assert.equal(battle.enemies[0].lane, 1);
  }
  for (const kind of ['caveKing', 'heartDemon', 'boss']) {
    battle.soloSummon(kind);
    assert.equal(battle.halfHpTarget(), 1);
    const [e] = battle.enemies;
    assert.equal(e.hp, Math.floor(e.maxHp * .5));
    e.hp = 3;
    battle.halfHpTarget();
    assert.equal(e.hp, 3);
    assert.equal(battle.triggerCast(), 1);
    assert.equal(e.nextActionMs, battle.elapsedMs + 50);
  }
  battle.soloSummon('furnace');
  assert.equal(battle.triggerCast(), 1);
  assert.ok(battle.enemies[0].z >= .58);
  battle.soloSummon('golem');
  assert.equal(battle.triggerCast(), 0);
});

test('clay-effect presets are valid sandbox loadouts that leave the profile untouched', () => {
  const clay = PRESETS.filter(p => p.name.startsWith('黏土特效'));
  assert.equal(clay.length, 2);
  for (const preset of clay) {
    const run = new TrialRun(preset, preset.scenario, true);
    assert.equal(preset.scenario, 'sandbox');
    assert.equal(run.battle.enemies.length, 0);
    assert.ok(preset.slots.every(s => s.art && s.honed && s.maxTier === 3));
    run.advanceFrames(30);
  }
});
