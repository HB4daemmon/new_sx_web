import assert from 'node:assert/strict';
import test from 'node:test';
import { ART, BODY, isPassiveArt } from '../../build/v4b/core/content.js';
import { DaoRun } from '../../build/v4b/core/dao-run.js';
import { BODY_IDS, STARTER_ARTS, ULT_IDS } from '../../build/v4b/core/ids.js';
import { PRICES, marketShelf, upgradeableArts } from '../../build/v4b/core/offers.js';
import { createProfile, migrate } from '../../build/v4b/core/profile.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { TuneDraft } from '../../build/v4b/game/tune.js';
import { BAG_ART_MAX, Run, RUN_SAVE_KEY } from '../../build/v4b/core/run.js';
import { WHEEL_PHYSICS as P } from '../../build/v4b/core/slots.js';
import { PRESETS, TrialRun, trialSlot } from '../../build/v4b/game/trial.js';
import { fight, playFirstRun } from './bot-p1.mjs';

const act = (run, op, args = {}) => assert.ok(run.apply({ op, ...args }), JSON.stringify({ op, ...args }));
const enter = (run, targetNodeId) => act(run, 'choose_node', { targetNodeId });
const event = (run, optionId, slotIdx) => act(run, 'choose_event', { optionId, slotIdx });
const take = (run, index, slotIdx) => act(run, 'choose_offer', { index, slotIdx });
const replay = run => assert.equal(Run.replay(run.replayRecord()).hash(), run.hash());
const resume = (run, storage) => {
  const restored = Run.resume(storage);
  assert.equal(restored?.hash(), run.hash(), run.state.phase);
  replay(restored);
  return restored;
};
function win(run, node) {
  enter(run, node);
  for (let i = 0; i < 900 && run.battle; i++) fight(run);
  assert.equal(run.state.phase, 'offer', node);
  assert.equal(run.state.offers.length, 3);
}
/**
 * 沿第一张牌走到能选 `target` 为止（不进入它）：路上的战斗打赢后拿升阶，否则拿第一件新法宝，都没有就跳过；
 * 路过的场所不动东西直接离开。
 */
function travel(run, target) {
  while (!run.availableNodes.some(node => node.id === target)) {
    const node = run.availableNodes[0];
    if (node.trait) {
      win(run, node.id);
      const offers = run.state.offers;
      const index = [offers.findIndex(o => o.upgrade), offers.findIndex(o => o.kind === 'art')].find(i => i >= 0) ?? -1;
      if (index < 0 || !run.apply({ op: 'choose_offer', index })) act(run, 'skip');
    } else {
      enter(run, node.id);
      event(run, { ruins: 'withdraw', market: 'leave', spring: 'restFill' }[node.kind]);
    }
  }
  return run;
}
function opening(seed = 2, storage) {
  const run = new Run(seed, { storage });
  act(run, 'choose_starter', { art: 'sword' });
  win(run, 'n1_firstFight');
  return run;
}
function maxSword(seed, storage) {
  const run = opening(seed, storage);
  for (const tier of [2, 3]) {
    const index = run.state.offers.findIndex(o => o.upgrade && o.id === 'sword');
    assert.equal(run.state.offers[index].nextTier, tier);
    take(run, index);
    assert.equal(run.state.slots[0].maxTier, tier);
    assert.equal(run.state.artTiers.sword, tier);
    assert.deepEqual(run.state.bagArtifacts, []);
    if (tier === 2) win(run, 'n2a_crowTide');
  }
  return run;
}

test('first and repeat journeys require a single legal starter, including after reloading a favorable lot', () => {
  const profile = migrate({ runs: 1 });
  const seen = new Set();
  for (let seed = 0; seed < 32; seed++) {
    const storage = new Map();
    const art = STARTER_ARTS[seed % 3];
    const repeat = seed >= 3;
    let run = new Run(seed, { storage, profile: repeat ? profile : undefined });
    assert.deepEqual(run.starterOptions, ['sword', 'fire', 'bell']);
    if (repeat) {
      assert.equal(run.state.phase, 'lot');
      assert.equal(run.apply({ op: 'choose_starter', art }), false);
      run = resume(run, storage);
      act(run, 'draw_lot');
      seen.add(run.state.omenId);
    }
    assert.equal(run.state.phase, 'starter');
    assert.ok(run.state.slots.every(s => !s.art));
    run = resume(run, storage);
    assert.equal(run.apply({ op: 'draw_lot' }), false);
    assert.equal(run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }), false);
    assert.equal(run.apply({ op: 'choose_starter', art: 'greatsword' }), false);
    act(run, 'choose_starter', { art });
    assert.deepEqual(run.drainEvents(), [{ type: 'starter', art }]);
    assert.equal(run.state.phase, 'map');
    assert.deepEqual(run.state.slots.map(s => s.art), [art, 'greatsword', null, null, null]);
    assert.deepEqual(run.state.artTiers, { [art]: 1, greatsword: 1 });
    const charge = run.state.omenId === 'shunfeng' ? P.DEFAULT_TIER_STEP : 0;
    assert.deepEqual(run.state.slots.map(s => s.chargeMilli), [charge, charge, 0, 0, 0]);
    assert.equal(run.apply({ op: 'choose_starter', art }), false);
    run = resume(run, storage);
    enter(run, 'n1_firstFight');
    const battle = resume(run, storage).battle;
    assert.deepEqual(battle.wheel.slots.slice(0, 2).map(s => [s.art, s.maxTier]), [[art, 1], ['greatsword', 1]]);
  }
  assert.ok(seen.has('shunfeng'));
});

test('duplicates raise the equipped tier twice without a target and a full artifact then takes honing', () => {
  const storage = new Map();
  const run = maxSword(2, storage);
  assert.deepEqual(upgradeableArts(run.state).map(s => s.art), ['greatsword']);
  enter(run, 'a1_forge');
  const honed = resume(run, storage);
  event(honed, 'hone', 0);
  assert.equal(honed.state.slots[0].honed, true);
  assert.equal(honed.state.slots[0].maxTier, 3);
  resume(honed, storage);
  honed.state.bagArtifacts.push('bell');
  act(honed, 'equip', { kind: 'art', index: 0, slotIdx: 0 });
  assert.equal(honed.state.slots[0].honed, false);
  act(honed, 'equip', { kind: 'art', index: 0, slotIdx: 0 });
  assert.equal(honed.state.slots[0].honed, true);
  assert.equal(honed.state.slots[0].maxTier, 3);
  run.state.slots[0].honed = true;
  assert.equal(run.apply({ op: 'choose_event', optionId: 'hone', slotIdx: 0 }), false);
});

test('banking and swapping keep the tier of the artifact, including a passive', () => {
  const storage = new Map();
  const run = opening(4, storage);
  // Picking a new artifact without a slot auto-equips into the empty slot next to the main automatic artifact.
  take(run, 1);
  assert.equal(run.state.slots[4].art, 'fire');
  assert.equal(run.state.slots[4].maxTier, 1);
  assert.equal(run.state.artTiers.fire, 1);
  assert.deepEqual(run.state.bagArtifacts, []);
  win(run, 'n2a_crowTide');
  const passive = run.state.offers.findIndex(o => o.kind === 'art' && isPassiveArt(o.id));
  const passiveId = run.state.offers[passive].id;
  take(run, passive);
  assert.equal(run.state.slots[2].art, passiveId);
  assert.equal(run.state.slots[2].maxTier, 3);
  enter(run, 'a1_forge');
  event(run, 'hone', 4);
  assert.equal(run.state.slots[4].maxTier, 2);
  assert.equal(run.state.slots[4].honed, false);
  act(run, 'unequip', { kind: 'art', slotIdx: 2 });
  assert.deepEqual(run.state.bagArtifacts, [passiveId]);
  act(run, 'equip', { kind: 'art', index: 0, slotIdx: 4 });
  assert.equal(run.state.slots[4].art, passiveId);
  assert.equal(run.state.slots[4].maxTier, 3);
  assert.equal(run.state.artTiers.fire, 2);
  assert.deepEqual(run.state.bagArtifacts, ['fire']);
  const restored = resume(run, storage);
  act(restored, 'equip', { kind: 'art', index: 0, slotIdx: 0 });
  assert.equal(restored.state.slots[0].art, 'fire');
  assert.equal(restored.state.slots[0].maxTier, 2);
  resume(restored, storage);
});

test('unpinned market purchases auto-equip onto empty legal slots and cleanly bank into the bag when full', () => {
  const storage = new Map();
  const run = maxSword(2, storage);
  enter(run, 'a1_market');
  // First verify a real unmutated market buy without slotIdx resumes and replays identically.
  const artIdx = run.state.offers.findIndex(o => o.kind === 'art' && !o.upgrade);
  if (artIdx >= 0) {
    const artId = run.state.offers[artIdx].id;
    act(run, 'buy', { index: artIdx });
    assert.equal(run.state.slots[4].art, artId);
    assert.deepEqual(run.state.bagArtifacts, []);
    resume(run, storage);
  }
  // Verify full matrix of auto-equip vs bag fallback on synthetic shelves.
  const sim = maxSword(2);
  sim.state.spiritStones = 600;
  enter(sim, 'a1_market');
  sim.state.offers = [
    { kind: 'art', id: 'fire', resonance: [] },
    { kind: 'mod', id: 'swift', resonance: [] },
    { kind: 'mod', id: 'breaker', resonance: [] },
  ];
  act(sim, 'buy', { index: 0 });
  assert.equal(sim.state.slots[4].art, 'fire');
  assert.deepEqual(sim.state.bagArtifacts, []);
  // Mods mount onto equipped weapons without mods first, never empty weaponless slots.
  act(sim, 'buy', { index: 0 });
  assert.equal(sim.state.slots[0].mod, 'swift');
  assert.deepEqual(sim.state.bagMods, []);
  sim.state.slots[1].mod = 'retain';
  sim.state.slots[4].mod = 'ward';
  act(sim, 'buy', { index: 0 });
  assert.equal(sim.state.slots[3].mod, null);
  assert.deepEqual(sim.state.bagMods, ['breaker']);
  // When all 5 wheel slots are full, buying a new art goes cleanly into bagArtifacts without displacing slot 0.
  sim.state.slots[2].art = 'bell';
  sim.state.slots[3].art = 'pearl';
  sim.state.artTiers.bell = 1;
  sim.state.artTiers.pearl = 1;
  sim.state.offers = [{ kind: 'art', id: 'stamp', resonance: [] }];
  act(sim, 'buy', { index: 0 });
  assert.equal(sim.state.slots[0].art, 'sword');
  assert.deepEqual(sim.state.bagArtifacts, ['stamp']);
});

test('both breakthroughs raise exactly one lowest-tier art, preferring the first slot then automatic weapons', () => {
  let raised = 0;
  for (const seed of [4, 9, 12]) {
    const log = playFirstRun(seed, { offers: 'skip' }).run.replayRecord();
    for (const [id, realm] of [['n4_mountainLord', 'zhuji'], ['n8_caveKing', 'jindan']]) {
      const entry = log.commands.find(c => c.command.targetNodeId === id);
      const reward = log.commands.find(c => c.nodeId === id && ['skip', 'choose_offer'].includes(c.command.op));
      if (!entry || !reward) continue; // 全跳过奖励的那一趟未必走得到第二位首领
      const run = Run.replay({ ...log, finalFrame: entry.frame, commands: log.commands.slice(0, entry.seq) });
      const expected = { ...run.state.artTiers };
      // 最低阶优先；同阶先第一槽，再自动法宝，最后其余。
      const rank = slot => slot.index === 0 ? 0 : ART[slot.art].kind === 'auto' ? 1 : 2;
      const [lowest] = upgradeableArts(run.state).sort((a, b) => a.maxTier - b.maxTier || rank(a) - rank(b));
      assert.ok(lowest, `seed ${seed}: ${id} still has something to raise`);
      expected[lowest.art] = lowest.maxTier + 1;
      const after = Run.replay({ ...log, finalFrame: reward.frame, commands: log.commands.slice(0, reward.seq) });
      assert.equal(after.state.realm, realm);
      assert.deepEqual(after.state.artTiers, expected);
      assert.equal(after.state.slots.find(s => s.art === lowest.art).maxTier, expected[lowest.art]);
      raised++;
    }
  }
  assert.ok(raised >= 3);
});

test('spring rolls once, restores the full charge and forwards the selected ultimate to the boss and Dao trial', () => {
  const storage = new Map();
  const run = travel(maxSword(2, storage), 'a1_spring');
  enter(run, 'a1_spring');
  assert.deepEqual(run.eventChoices, ['heal', 'restFill', 'swapUlt', 'restTune']);
  const id = run.state.springUlt;
  assert.ok(['wanfa', 'qinglian', 'zixiao'].includes(id));
  let restored = resume(run, storage);
  event(restored, 'swapUlt');
  assert.equal(restored.state.springUlt, null);
  assert.equal(restored.state.ultId, id);
  assert.equal(restored.state.carryOver.dantianChargeMilli, P.DANTIAN_CAP);
  assert.equal(restored.state.carryOver.pipeMilli, 0);
  assert.equal(restored.apply({ op: 'choose_event', optionId: 'restTune' }), false);
  restored = resume(restored, storage);
  const dao = new DaoRun(restored.state);
  assert.equal(dao.battle.wheel.ultId, id);
  enter(restored, 'n4_mountainLord');
  assert.equal(restored.battle.wheel.ultId, id);
  assert.equal(restored.battle.wheel.dantianTotalMilli, P.DANTIAN_CAP);
  resume(restored, storage);
});

test('the market can sell a spell and an upgrade together and both purchases resume and replay', () => {
  // 货架随种子变：取第一趟第二幕坊市同时摆出绝技和升阶的远征。
  let storage, run;
  for (let seed = 1; seed <= 12; seed++) {
    storage = new Map();
    run = travel(maxSword(seed, storage), 'a2_market');
    enter(run, 'a2_market');
    if (run.state.offers.some(o => o.kind === 'ult') && run.state.offers.some(o => o.upgrade) &&
      run.state.spiritStones >= PRICES.ult + PRICES.art) break;
  }
  const { state: s } = run;
  const spell = s.offers.find(o => o.kind === 'ult');
  assert.ok(spell && spell.id !== s.ultId);
  assert.equal(run.price(spell), 100);
  const before = s.spiritStones;
  const charge = s.carryOver.dantianChargeMilli;
  act(run, 'buy', { index: s.offers.indexOf(spell) });
  assert.equal(s.carryOver.dantianChargeMilli, Math.max(charge, P.DANTIAN_CAP / 2));
  assert.equal(s.ultId, spell.id);
  const raise = s.offers.find(o => o.upgrade);
  const tier = s.artTiers[raise.id] ?? 1;
  act(run, 'buy', { index: s.offers.indexOf(raise) });
  assert.equal(s.artTiers[raise.id], tier + 1);
  assert.equal(s.spiritStones, before - PRICES.ult - PRICES.art);
  const restored = resume(run, storage);
  event(restored, 'leave');
  enter(restored, 'n7_eliteBreak');
  assert.equal(restored.battle.wheel.ultId, spell.id);
  resume(restored, storage);
});

test('a purchase displacing the marketed upgrade target leaves a resumable shelf', () => {
  const storage = new Map();
  const run = maxSword(3, storage);
  enter(run, 'a1_market');
  assert.ok(run.state.offers.some(o => o.upgrade && o.id === 'greatsword'));
  act(run, 'buy', { index: run.state.offers.findIndex(o => o.kind === 'art' && !o.upgrade), slotIdx: 1 });
  assert.deepEqual(run.state.bagArtifacts, ['greatsword']);
  assert.equal(run.state.slots[1].maxTier, 1);
  assert.ok(!run.state.offers.some(o => o.upgrade));
  resume(run, storage);
});

test('act one boss always drafts a different ultimate and keeps any charge above half', () => {
  const storage = new Map();
  const run = maxSword(1, storage);
  enter(run, 'a1_market');
  event(run, 'leave');
  travel(run, 'n4_mountainLord');
  win(run, 'n4_mountainLord');
  const restored = resume(run, storage);
  const { state: s } = restored;
  const spell = s.offers.find(o => o.kind === 'ult');
  assert.ok(spell && spell.id !== s.ultId);
  const before = s.carryOver.dantianChargeMilli;
  take(restored, s.offers.indexOf(spell));
  assert.equal(s.ultId, spell.id);
  assert.equal(s.carryOver.dantianChargeMilli, Math.max(before, P.DANTIAN_CAP / 2));
  enter(restored, 'a2_pass');
  assert.equal(restored.battle.wheel.ultId, spell.id);
  resume(restored, storage);
});

test('market rolls exclude current ultimate, passive and capped upgrades across all starting bodies', () => {
  const pool = ['guiyuan', 'qinglian', 'wanfa', 'zixiao'];
  assert.deepEqual(createProfile().unlockedDantians, pool);
  assert.deepEqual(migrate({ unlockedDantians: ['guiyuan'] }).unlockedDantians, pool);
  for (const bodyId of BODY_IDS) {
    const run = new Run(7, { bodyId });
    assert.equal(run.state.ultId, BODY[bodyId]);
    act(run, 'choose_starter', { art: 'bell' });
    const ctx = { ...run.state, body: bodyId, unlockedArtifacts: run.profile.unlockedArtifacts };
    ctx.slots[1].maxTier = 3;
    ctx.slots[2].art = 'swordStele';
    let spells = 0, upgrades = 0;
    for (let seed = 0; seed < 300; seed++) {
      const offers = marketShelf(ctx, createStreams(seed));
      assert.equal(new Set(offers.map(o => o.id)).size, 3);
      for (const o of offers) {
        if (o.kind === 'ult') {
          assert.ok(pool.includes(o.id) && o.id !== ctx.ultId);
          spells++;
        }
        if (o.upgrade) {
          assert.equal(o.id, 'bell');
          assert.equal(o.nextTier, 2);
          upgrades++;
        }
      }
    }
    assert.ok(spells > 105 && spells < 165);
    assert.ok(upgrades > 180);
  }
});

test('invalid starter, tier, carry, upgrade and ultimate saves drop only the journey', () => {
  const storage = new Map();
  const run = opening(2, storage);
  assert.equal(run.state.schemaVersion, 3);
  const raw = storage.get(RUN_SAVE_KEY);
  for (const corrupt of [
    s => { s.commandLog[0].command.art = 'stamp'; },
    s => { s.commandLog[0].command.op = 'draw_lot'; },
    s => { s.slots[0].maxTier = 0; },
    s => { s.slots[0].maxTier = 4; },
    s => { s.slots[0].chargeMilli = 12_001; },
    s => { s.carryOver.manualSealedChargeMilli[1] = 12_001; },
    s => { s.artTiers.sword = 2; },
    s => { s.artTiers.stamp = 3; },
    s => { s.offers[0].nextTier = 3; },
    s => { s.offers[1].upgrade = true; },
    s => { s.ultId = 'unknown'; },
    s => { s.springUlt = 'wanfa'; },
    s => { s.offers[2] = { kind: 'ult', id: 'guiyuan', resonance: [] }; },
    s => { s.offers[2] = { kind: 'ult', id: 'unknown', resonance: [] }; },
  ]) {
    const save = JSON.parse(raw);
    corrupt(save.run);
    storage.set(RUN_SAVE_KEY, JSON.stringify(save));
    assert.equal(Run.resume(storage), null, String(corrupt));
    assert.deepEqual(Run.readProfile(storage), save.profile);
  }
});

test('trial loadouts use all five ultimates and independent cap settings, with uncapped passive growth', () => {
  for (const ultId of ULT_IDS) {
    const slots = [trialSlot('sword', null, false, 1), trialSlot('stamp', 'breaker', true, 2),
      trialSlot('fire'), trialSlot('swordStele', 'retain', false, 1)];
    const run = new TrialRun({ slots, ultId, bodyId: 'sanxiu', realm: 'zhuji', relics: {} }, 'training', true);
    assert.equal(run.state.phase, 'battle');
    assert.equal(run.state.commandLog[0].command.op, 'choose_node');
    const { wheel } = run.battle;
    assert.equal(wheel.ultId, ultId);
    assert.deepEqual(wheel.slots.map(s => s.maxTier), [1, 2, 3, 3, 3]);
    assert.equal(wheel.slots[1].chargeMilli, 24_000);
    assert.equal(wheel.passiveTier(3), 8);
    run.battle.inject('dantian');
    assert.ok(wheel.canUseUltimate);
  }
  for (const id of ['qinglian', 'wanfa']) {
    const preset = PRESETS.find(p => p.ultId === id);
    assert.equal(new TrialRun(preset, 'dao').battle.wheel.ultId, id);
  }
});

test('draft unequip preserves honed tier 3, rejects removing the last attack, and round-trips through storage and replay', () => {
  const storage = new Map();
  let run = maxSword(2, storage);
  enter(run, 'a1_forge');
  event(run, 'hone', 0);
  const initial = run.hash();
  const draft = new TuneDraft(run);
  assert.equal(draft.canUnequip('art', 0), true);
  assert.equal(draft.unequip('art', 0), true);
  assert.equal(draft.canUnequip('art', 1), false);
  assert.equal(draft.unequip('art', 1), false);
  assert.equal(draft.unequip('mod', 0), false);
  assert.equal(draft.edits.length, 1);
  assert.equal(draft.slots[0].art, null);
  assert.equal(draft.slots[0].honed, false);
  assert.equal(draft.slots[0].chargeMilli, 0);
  draft.selectedBag = draft.bag[0];
  draft.equip(1);
  assert.equal(draft.slots[1].maxTier, 3);
  assert.ok(draft.slots[1].honed);
  draft.selectedBag = draft.bag[0];
  draft.equip(0);
  assert.equal(draft.slots[0].maxTier, 1);
  assert.equal(run.hash(), initial);
  for (const edit of draft.edits) {
    assert.ok(run.apply(edit));
    if (edit.op === 'unequip') {
      assert.deepEqual(run.state.honedBag, ['sword']);
      assert.equal(run.state.artTiers.sword, 3);
      assert.equal(run.unequip('art', 1), false);
    }
    run = resume(run, storage);
  }
  assert.deepEqual(run.state.slots, draft.slots);
  assert.deepEqual(run.state.bagArtifacts, []);
  assert.deepEqual(run.state.honedBag, []);
});

test('unequipping an artifact keeps the rune in its socket, rune removal and draft re-equipping replay identically', () => {
  const storage = new Map();
  let run = maxSword(2, storage);
  enter(run, 'a1_forge');
  event(run, 'reforge', 0);
  const rune = run.state.slots[0].mod;
  assert.ok(rune);
  assert.ok(run.unequip('art', 0));
  run = resume(run, storage);
  assert.equal(run.state.slots[0].mod, rune);
  assert.equal(run.state.carryOver.manualSealedChargeMilli[0], 0);
  const draft = new TuneDraft(run);
  assert.ok(draft.unequip('mod', 0));
  assert.deepEqual(draft.bag.map(item => item.id), ['sword', rune]);
  assert.equal(draft.slots[0].mod, null);
  for (const kind of ['mod', 'art']) {
    draft.selectedBag = draft.bag.find(item => item.kind === kind);
    draft.equip(4);
  }
  for (const edit of draft.edits) {
    assert.ok(run.apply(edit));
    run = resume(run, storage);
  }
  assert.deepEqual(run.state.slots, draft.slots);
  assert.equal(run.state.slots[4].maxTier, 3);
  assert.equal(run.state.slots[4].mod, rune);
  assert.ok(run.unequip('mod', 4));
  assert.deepEqual(run.state.bagMods, [rune]);
  resume(run, storage);
});

test('a six-artifact bag blocks removal in both run and draft, rune removal still works', () => {
  const run = new Run(12);
  act(run, 'choose_starter', { art: 'sword' });
  run.state.bagArtifacts = ['bell', 'fire', 'stamp', 'pipe', 'pearl', 'thunder'];
  assert.equal(run.state.bagArtifacts.length, BAG_ART_MAX);
  Object.assign(run.state.slots[0], { mod: 'swift', chargeMilli: 8000 });
  const draft = new TuneDraft(run);
  assert.equal(draft.canUnequip('art', 0), false);
  assert.equal(run.unequip('art', 0), false);
  assert.ok(draft.unequip('mod', 0));
  assert.ok(run.unequip('mod', 0));
  assert.equal(run.state.slots[0].chargeMilli, 8000);
  assert.deepEqual(run.state.slots, draft.slots);
});
