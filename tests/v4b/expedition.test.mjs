import test from 'node:test';
import assert from 'node:assert/strict';
import { Run, RUN_SAVE_KEY, RUINS_STONES, SALVAGE_STONES } from '../../build/v4b/core/run.js';
import { battleSpec, createMap, isFight, STEPS_PER_ACT } from '../../build/v4b/core/map.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { NODE_IDS, ART_IDS, MOD_IDS } from '../../build/v4b/core/ids.js';
import { isPassiveArt } from '../../build/v4b/core/content.js';
import { Battle } from '../../build/v4b/core/battle.js';
import { Wheel } from '../../build/v4b/core/bus.js';
import { HIGH_RELICS, PRICES, marketShelf } from '../../build/v4b/core/offers.js';
import { migrate } from '../../build/v4b/core/profile.js';
import { fight, playFirstRun } from './bot-p1.mjs';

const start = run => assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
const enter = (run, node) => assert.ok(run.apply({ op: 'choose_node', targetNodeId: node.id }), node.id);
const choose = (run, optionId, slotIdx) => assert.ok(run.apply({ op: 'choose_event', optionId, slotIdx }), optionId);
const skip = run => assert.ok(run.apply({ op: 'skip' }));
const snapshot = run => assert.equal(Run.replay(run.replayRecord()).hash(), run.hash());
const win = run => {
  for (let i = 0; i < 400 && run.battle; i++) fight(run);
  assert.equal(run.state.phase, 'offer', 'active strategy must reach a reward at ' + run.currentNode.id);
  assert.equal(run.state.offers.length, 3);
};

// Use the same path as a player: win the fights on the way and pass through the other venue hand untouched.
function venue(kind, seed = 1, storage) {
  const run = new Run(seed, { storage });
  start(run);
  return reach(run, kind);
}

function reach(run, kind) {
  for (;;) {
    const target = run.availableNodes.find(node => node.kind === kind);
    if (target) {
      enter(run, target);
      return run;
    }
    enter(run, run.availableNodes[0]);
    if (run.state.phase === 'event') {
      choose(run, { ruins: 'withdraw', market: 'leave', spring: 'restFill' }[run.currentNode.kind]);
      continue;
    }
    win(run);
    if (run.currentNode.step === 1) assert.ok(run.apply({ op: 'choose_offer', index: 1, slotIdx: 2 }));
    else skip(run);
  }
}

test('three seven-step acts show only the next hand and always end in a single boss', () => {
  const bosses = ['n4_mountainLord', 'n8_caveKing', 'n12_tribulation'];
  for (let i = 0; i < 32; i++) {
    const graph = createMap(i % 2 === 0, createStreams(i));
    assert.deepEqual(graph, createMap(i % 2 === 0, createStreams(i)));
    assert.deepEqual(graph.map(n => n.id).sort(), [...NODE_IDS].sort());
    assert.equal(STEPS_PER_ACT, 7);
    for (let step = 1; step <= 21; step++) {
      const row = graph.filter(n => n.step === step);
      const next = graph.filter(n => n.step === step + 1).map(n => n.id);
      const act = Math.ceil(step / 7);
      if (step % 7) {
        assert.ok(row.length === 2 || row.length === 3);
        assert.equal(new Set(row.map(n => n.trait ?? n.kind)).size, row.length);
      } else assert.deepEqual(row.map(n => n.id), [bosses[act - 1]]);
      for (const node of row) {
        assert.equal(node.act, act);
        assert.equal(node.kind === 'boss', step % 7 === 0);
        assert.deepEqual(node.next, next);
        assert.equal('faction' in node, false);
        const spec = battleSpec(node, 3);
        assert.equal(!!spec, isFight(node));
        assert.equal(!!node.trait, ['battle', 'elite', 'boss'].includes(node.kind));
        const enemy = { 重甲压阵: ['golem', 'boss', 'caveKing'], 后排施法: ['banner'], 心魔封印: ['heartDemon'],
          妖潮群聚: ['crow'], 疾影突进: ['bat'], 首领渡劫: ['caveKing'] }[node.trait];
        if (spec) assert.ok(spec.groups.some(g => enemy.includes(g.kind)), node.id);
      }
    }
  }
});

test('both opening fights draft a starter upgrade, a new auto artifact and a route passive', () => {
  // 被动首局前移：首战大卡即给一件新槽法宝与一件路线被动。
  for (const [id, passive] of [['n1_firstFight', 'swordStele'], ['n1_batRaid', 'thunderBanner']]) {
    const run = new Run(42);
    start(run);
    assert.equal(run.apply({ op: 'choose_node', targetNodeId: 'n4_mountainLord' }), false);
    enter(run, run.availableNodes.find(n => n.id === id));
    assert.equal(run.state.phase, 'battle');
    assert.equal(run.state.commandLog.length, 2);
    win(run);
    assert.deepEqual(run.state.offers.map(o => o.id), ['sword', 'fire', passive]);
    snapshot(run);
  }
});

test('elite pays its bounty and offers high relics, universal runes, upgrades or an ultimate', () => {
  const run = venue('elite');
  const before = run.state.spiritStones;
  win(run);
  assert.ok(run.state.spiritStones >= before + 80);
  // 前两步的精英战利品另给一件法宝（被动优先），让五槽尽早填满。
  const early = run.currentNode.step <= 2;
  assert.ok(run.state.offers.every((o, i) => o.kind === 'mod' ? MOD_IDS.includes(o.id) :
    o.kind === 'art' ? o.upgrade || (early && i === 2) :
    o.kind === 'ult' ? o.id !== run.state.ultId : o.kind === 'relic' && HIGH_RELICS.includes(o.id)));
  snapshot(run);
});

test('market charges upfront, rerolls all three goods and never accepts credit', () => {
  const store = new Map();
  const run = venue('market', 1, store);
  const s = run.state;
  assert.deepEqual(run.eventChoices, ['refresh', 'leave']);
  const initial = s.spiritStones, original = s.offers.map(o => o.id);
  assert.deepEqual(s.offers.slice(0, 2).map(o => o.kind), ['relic', 'art']);
  assert.ok(['mod', 'ult', 'art'].includes(s.offers[2].kind));
  choose(run, 'refresh');
  assert.ok(s.offers.every((o, i) => o.id !== original[i]));
  assert.equal(s.spiritStones, initial - PRICES.refresh);
  const art = s.offers[1].id;
  assert.equal(run.apply({ op: 'buy', index: 1, slotIdx: 3, credit: true }), false);
  assert.ok(run.apply({ op: 'buy', index: 1, slotIdx: 3 }));
  assert.equal(s.slots[3].art, art);
  assert.equal(s.spiritStones, initial - PRICES.refresh - PRICES.art);
  assert.equal(s.offers.length, 2);
  const hash = run.hash();
  assert.equal(run.apply({ op: 'buy', index: 0 }), false);
  assert.equal(run.hash(), hash);
  assert.equal(Run.resume(store).hash(), hash);
  choose(run, 'leave');
  assert.equal(s.worldState.tribulationClouds, 3);
  assert.equal('factions' in s.worldState, false);
  assert.equal(Run.resume(store).hash(), run.hash());
  snapshot(run);
  for (const index of [0, 2]) {
    const other = venue('market');
    other.state.spiritStones = Math.max(other.state.spiritStones, 200); // 收紧后的经济：前两战的灵石未必买得起奇珍
    const [offer, stones] = [other.state.offers[index], other.state.spiritStones];
    assert.ok(other.apply({ op: 'buy', index, slotIdx: 0 }));
    assert.equal(other.state.spiritStones, stones - PRICES[offer.kind]);
    if (offer.kind === 'mod') assert.equal(other.state.slots[0].mod, offer.id);
    else if (offer.kind === 'ult') assert.equal(other.state.ultId, offer.id);
    else if (offer.kind === 'art') assert.equal(other.state.artTiers[offer.id], offer.nextTier);
    else assert.equal(other.state.relics[offer.id], 1);
  }
});

test('forge operations use the selected slot, preserve displaced mods and preserve artifact tiers across replacements', () => {
  const hone = venue('forge');
  assert.equal(hone.apply({ op: 'choose_event', optionId: 'hone', slotIdx: 4 }), false);
  choose(hone, 'hone', 2);
  assert.equal(hone.state.slots[2].maxTier, 2);
  assert.equal(hone.state.slots[2].honed, false);
  snapshot(hone);
  hone.state.bagArtifacts.push('stamp');
  const equip = () => assert.ok(hone.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 2 }));
  equip();
  assert.equal(hone.state.slots[2].honed, false);
  equip();
  assert.equal(hone.state.slots[2].maxTier, 2);
  const reforge = venue('forge');
  const next = reforge.state.offers[0].id;
  const old = next === 'breaker' ? 'swift' : 'breaker';
  reforge.state.slots[2].mod = old;
  choose(reforge, 'reforge', 2);
  assert.equal(reforge.state.slots[2].mod, next);
  assert.ok(reforge.state.bagMods.includes(old));
  const melt = venue('forge');
  const stones = melt.state.spiritStones;
  choose(melt, 'salvage', 1);
  assert.equal(melt.state.slots[1].art, null);
  assert.equal(melt.state.spiritStones, stones + SALVAGE_STONES);
  snapshot(melt);
});

test('passives are offered after unlock and count toward the limit both equipped and banked', () => {
  const storage = new Map();
  const profile = migrate({ runs: 4, unlockedArtifacts: ['swordStele', 'thunderBanner'] });
  const run = new Run(13, { profile, storage });
  assert.ok(run.apply({ op: 'draw_lot' }));
  start(run);
  enter(run, run.availableNodes[1]);
  win(run);
  const passive = run.state.offers.find(o => o.kind === 'art' && isPassiveArt(o.id));
  assert.ok(profile.unlockedArtifacts.includes(passive.id));
  const index = run.state.offers.indexOf(passive);
  for (const slotIdx of [3, undefined]) {
    const copy = Run.replay(run.replayRecord());
    assert.ok(copy.apply({ op: 'choose_offer', index, slotIdx }));
    enter(copy, copy.availableNodes[0]);
    win(copy);
    assert.ok(copy.state.offers.every(o => o.kind !== 'art' || !isPassiveArt(o.id)));
    skip(copy);
    enter(copy, copy.availableNodes.find(n => n.kind === 'market'));
    while (copy.state.spiritStones >= PRICES.refresh) {
      assert.ok(copy.state.offers.every(o => o.kind !== 'art' || !isPassiveArt(o.id)));
      choose(copy, 'refresh');
    }
    snapshot(copy);
  }
  assert.ok(run.apply({ op: 'choose_offer', index, slotIdx: 3 }));
  reach(run, 'ruins');
  choose(run, 'withdraw');
  reach(run, 'forge');
  choose(run, 'hone', 3);
  assert.equal(run.state.slots[3].honed, true);
  assert.equal(Run.resume(storage).hash(), run.hash());
  snapshot(run);

  const ctx = { slots: [], body: 'sanxiu', ultId: 'guiyuan', relics: {}, bagArtifacts: [], unlockedArtifacts: [] };
  const seen = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const art = unlockedArtifacts => marketShelf({ ...ctx, unlockedArtifacts }, createStreams(seed))[1].id;
    assert.ok(!isPassiveArt(art([])));
    seen.add(art(['swordStele']));
  }
  assert.deepEqual([...seen].filter(isPassiveArt), ['swordStele']);
});

test('forge and market accept all five passive runes, springs charge the opener when there is no seal', () => {
  for (const id of MOD_IDS) {
    for (const kind of ['forge', 'market']) {
      const run = venue(kind);
      run.state.slots[3].art = 'swordStele';
      run.state.offers[0] = { kind: 'mod', id, resonance: [] };
      const command = kind === 'forge' ? { op: 'choose_event', optionId: 'reforge' } : { op: 'buy', index: 0 };
      assert.ok(run.apply({ ...command, slotIdx: 3 }));
      assert.equal(run.state.slots[3].mod, id);
    }
  }
  const spring = venue('spring');
  spring.state.bagArtifacts.push('swordStele');
  assert.ok(spring.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 1 }));
  choose(spring, 'restFill', 1);
  assert.equal(spring.state.slots[1].mod, null);
  assert.equal(spring.state.slots[1].chargeMilli, 0);
  const opener = spring.state.slots[spring.state.activeSlotIndex];
  assert.equal(opener.chargeMilli, 12_000);
  assert.equal(opener.mod, null);
  assert.equal(spring.state.carryOver.dantianChargeMilli, 36_000);
});

test('a honed censer banks two echoes per tier and a manual-only build can summon its promised guest', () => {
  const wheel = new Wheel({ slots: [{ art: 'censer', honed: true, chargeMilli: 9000 }] });
  wheel.pulse();
  assert.equal(wheel.slots[0].incense, 2);
  for (let i = 0; i < 4; i++) wheel.pulse();
  assert.equal(wheel.slots[0].incense, 3);
  const battle = new Battle({ groups: [], minMs: 30_000 },
    { guestSword: true, slots: [{ art: 'greatsword', chargeMilli: 36_000 }] }, createStreams(1));
  battle.spawn('golem', 0, .5, 2000);
  battle.apply({ op: 'tap_slot', slotIdx: 0 });
  assert.equal(battle.guestSword, false);
  assert.ok(battle.projectiles.some(p => p.src === 'sword' && p.power === 80));
});

test('ruins allow withdrawal at each floor and only the optional last treasure adds lightning', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 8; seed++) {
    const storage = new Map();
    const run = venue('ruins', seed, storage);
    const s = run.state;
    assert.ok(s.spiritStones >= RUINS_STONES);
    assert.equal(s.bagMods.at(-1), s.ruins.mod);
    assert.equal(run.apply({ op: 'choose_event', optionId: 'pact' }), false);
    for (let depth = 1; depth <= 3; depth++) {
      const resumed = Run.resume(storage);
      assert.equal(resumed?.hash(), run.hash());
      const exit = Run.replay(resumed.replayRecord());
      choose(exit, 'withdraw');
      assert.equal(exit.state.phase, 'map');
      assert.equal(exit.tribulationPressure, 3);
      assert.equal(exit.state.ruins, null);
      snapshot(exit);
      if (depth === 3) break;
      assert.equal(run.riskPercent, 40 * depth);
      const hp = s.gateHp;
      choose(run, 'explore', 2);
      assert.equal(s.ruins.depth, depth + 1);
      assert.ok(HIGH_RELICS.includes(s.ruins.relic));
      seen.add(s.ruins.risk);
      assert.equal(s.gateHp, s.ruins.risk === 'wound' ? hp - 6 * (depth + 1) : hp);
      assert.equal(run.tribulationPressure, 3);
    }
    assert.ok(s.slots[2].honed);
    assert.equal(run.apply({ op: 'choose_event', optionId: 'explore' }), false);
    const bonus = s.ruins.bonus;
    assert.ok(HIGH_RELICS.includes(bonus));
    const before = s.relics[bonus] ?? 0;
    const restored = Run.resume(storage);
    assert.equal(restored.state.ruins.bonus, bonus);
    choose(restored, 'pact');
    assert.equal(restored.state.relics[bonus], before + 1);
    assert.equal(restored.tribulationPressure, 4);
    assert.equal(Run.resume(storage).hash(), restored.hash());
    snapshot(restored);
  }
  assert.deepEqual(seen, new Set(['safe', 'wound']));
});

test('spring choices are exclusive and either restore 35%, precharge a real seal, or clear a cloud while tuning', () => {
  const heal = venue('spring');
  heal.state.gateHp = 42;
  choose(heal, 'heal');
  assert.equal(heal.state.gateHp, 77);
  assert.equal(heal.apply({ op: 'choose_event', optionId: 'restFill' }), false);
  const fill = venue('spring');
  fill.state.slots[1].mod = 'breaker';
  choose(fill, 'restFill', 1);
  enter(fill, fill.availableNodes[0]);
  assert.equal(fill.battle.wheel.dantianTotalMilli, 36_000);
  assert.equal(fill.battle.wheel.slots[1].chargeMilli, 12_000);
  const clear = venue('spring');
  assert.ok(clear.apply({ op: 'swap_slots', left: 0, right: 1 }));
  choose(clear, 'restTune');
  assert.equal(clear.state.slots[0].art, 'greatsword');
  assert.equal(clear.state.worldState.tribulationClouds, 2);
  snapshot(clear);
});

test('the last gate schedules exactly the displayed number of strikes', () => {
  const log = playFirstRun(4).run.replayRecord();
  const last = log.commands.find(entry => entry.command.targetNodeId === 'n12_tribulation');
  for (const clouds of [0, 3, 4, 9]) {
    const run = Run.replay({ ...log, finalFrame: last.frame, commands: log.commands.slice(0, last.seq) });
    run.state.worldState.tribulationClouds = clouds;
    assert.equal(run.tribulationPressure, clouds);
    enter(run, run.availableNodes[0]);
    assert.equal(run.battle.clouds.length, clouds);
    // 不再有 minMs 罚站：劫云都在 45 秒内落下，首领倒地则随之消散。
    assert.equal(run.battle.spec.minMs, undefined);
    assert.ok(run.battle.clouds.every(cloud => cloud.strikeMs <= 45_000));
  }
});

test('expedition 5 checkpoints expire without losing permanent unlocks or settings', () => {
  const storage = new Map();
  const profile = migrate({ runs: 7, unlockedArtifacts: ART_IDS, settings: { sfxEnabled: false } });
  const run = new Run(27, { storage, profile });
  assert.equal(run.state.contentVersion, 'v4b-expedition-8');
  const old = JSON.parse(storage.get(RUN_SAVE_KEY));
  old.run.contentVersion = 'v4b-expedition-5';
  storage.set(RUN_SAVE_KEY, JSON.stringify(old));
  assert.equal(Run.resume(storage), null);
  assert.equal('run' in JSON.parse(storage.get(RUN_SAVE_KEY)), false);
  assert.deepEqual(new Run(28, { storage }).profile, profile);
});

test('resuming at every boundary preserves the next hand, battle setup, rewards and replay hash', () => {
  const { run } = playFirstRun(10);
  const log = run.replayRecord();
  const disk = new Map();
  let resumed = new Run(log.seed, { storage: disk });
  let raw = disk.get(RUN_SAVE_KEY);
  const check = () => {
    const next = disk.get(RUN_SAVE_KEY);
    if (raw === next) return;
    raw = next;
    const restored = Run.resume(disk);
    assert.equal(restored?.hash(), resumed.hash(), resumed.state.currentNodeId);
    resumed = restored;
  };
  for (const entry of log.commands) {
    resumed.advanceFrames(entry.frame - resumed.state.frame);
    check();
    assert.ok(resumed.apply(entry.command));
    check();
  }
  resumed.advanceFrames(log.finalFrame - resumed.state.frame);
  check();
  assert.equal(resumed.hash(), run.hash());
  snapshot(resumed);
});

test('checkpoint validation rejects fabricated previews, clouds and exploration depth, preserving unlocks', () => {
  const store = new Map();
  venue('ruins', 6, store);
  const raw = store.get(RUN_SAVE_KEY);
  for (const mutate of [
    s => { s.ruins.depth = 3; },
    s => { s.actGraph[0].trait = 'unknown'; },
    s => { s.worldState.tribulationClouds = 4; },
    s => { s.worldState.tribulationClouds = 10; },
    s => { s.worldState.unfinishedAffairs.push({ kind: 'debt' }); },
    s => { s.honedBag.push('censer'); },
  ]) {
    const data = JSON.parse(raw);
    mutate(data.run);
    store.set(RUN_SAVE_KEY, JSON.stringify(data));
    assert.equal(Run.resume(store), null);
    assert.deepEqual(JSON.parse(store.get(RUN_SAVE_KEY)).profile, data.profile);
  }
});

test('the clay map and decision cards fit above the live wheel on a short portrait stage', async () => {
  const { readFile } = await import('node:fs/promises');
  const { Container, DOMAdapter, Texture } = await import('pixi.js');
  const { useMaterials } = await import('../../build/v4b/game/components/index.js');
  const { COPY } = await import('../../build/v4b/content/copy.js');
  const { routeMap, routeWheel, eventScreen } = await import('../../build/v4b/game/screens.js');
  const { makeStage } = await import('../../build/v4b/game/layout.js');
  const { pages } = JSON.parse(await readFile('dist-v4b/atlas/index.json', 'utf8'));
  const atlas = new Map();
  for (const page of pages) {
    const { frames } = JSON.parse(await readFile('dist-v4b/atlas/' + page, 'utf8'));
    for (const id of Object.keys(frames)) atlas.set(id, Texture.WHITE);
  }
  // Only lay out the scene graph. Text measurement needs no browser or GPU.
  const adapter = DOMAdapter.get();
  const context = { measureText(text) {
    const size = parseFloat(this.font.match(/[\d.]+px/)[0]);
    const width = text.length * size;
    return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
      actualBoundingBoxAscent: size * .8, actualBoundingBoxDescent: size * .2 };
  } };
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => context }),
    getCanvasRenderingContext2D: () => Object });
  try {
    useMaterials(atlas);
    const venues = ['market', 'ruins', 'forge', 'spring'].map(kind => venue(kind));
    for (const height of [568, 620, 659, 852]) {
      const stage = makeStage({ width: 393, height, safeArea: { left: 0, right: 393, top: 0, bottom: height },
        capsule: { bottom: 42 } });
      const run = new Run(7);
      start(run);
      for (let step = 1; step <= 21; step++) {
        const root = new Container();
        run.state.visibleNodeIds = run.state.actGraph.filter(n => n.step === step).map(n => n.id);
        const controls = [];
        const { nodes, area } = routeMap(root, atlas, stage, run, (id, _, box) => controls.push({ id, ...box }), () => {});
        const wheel = routeWheel(stage, true);
        assert.deepEqual(nodes.map(n => n.id), run.state.visibleNodeIds);
        assert.deepEqual(controls.map(b => b.id), ['tune']);
        assert.ok(controls[0].y > wheel.center + wheel.scale * 112);
        const progress = `第${['一', '二', '三'][Math.floor((step - 1) / 7)]}幕 · ${(step - 1) % 7 + 1}/7 步`;
        assert.ok(root.children.some(child => child.text === progress));
        assert.ok(area.y >= stage.safe.y + 90 && area.y + area.h < wheel.top);
        for (const { id, rect, face, trait } of nodes) {
          for (const copy of [COPY.nodes[id].title, COPY.nodes[id].intro]) {
            assert.ok(face.children.some(child => child.text === copy), copy);
          }
          assert.ok(rect.w >= 100 && rect.h >= 150);
          assert.ok(rect.x >= stage.safe.x && rect.x + rect.w <= stage.safe.x + stage.safe.w);
          assert.ok(nodes.every(({ rect: b }) => rect === b || rect.x + rect.w <= b.x || b.x + b.w <= rect.x));
          if (trait) assert.equal(face.children.filter(child => child.text === trait).length, 1);
        }
        root.destroy({ children: true });
      }
      for (const run of venues) {
        const layer = new Container(), buttons = [];
        const add = (id, title, box, press) => buttons.push({ id, ...box, press });
        let chosen;
        eventScreen(layer, atlas, stage, run, 2, add, command => { chosen = command; }, null);
        assert.equal(buttons.length, run.eventChoices.length + (run.currentNode.kind === 'market' ? 3 : 0));
        for (const b of buttons) {
          assert.ok(b.x >= stage.safe.x && b.x + b.w <= stage.safe.x + stage.safe.w);
          assert.ok(b.y >= stage.safe.y + 48 && b.y + b.h < routeWheel(stage, false).top - 26);
          assert.ok(buttons.every(a => a === b || a.x >= b.x + b.w || a.y >= b.y + b.h ||
            b.x >= a.x + a.w || b.y >= a.y + a.h), b.id);
          b.press();
          assert.equal(chosen.slotIdx, chosen.op === 'buy' ? undefined : 2);
        }
        if (run.currentNode.kind === 'market') {
          const pinnedLayer = new Container(), pinnedButtons = [];
          eventScreen(pinnedLayer, atlas, stage, run, 2, (id, title, box, press) => pinnedButtons.push({ id, press }),
            command => { chosen = command; }, null, undefined, true);
          pinnedButtons.find(b => b.id === 'buy-0').press();
          assert.equal(chosen.slotIdx, 2);
          pinnedLayer.destroy({ children: true });
        }
        layer.destroy({ children: true });
      }
    }
  } finally {
    useMaterials(undefined);
    DOMAdapter.set(adapter);
  }
});
