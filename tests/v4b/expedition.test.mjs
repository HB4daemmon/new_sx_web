import test from 'node:test';
import assert from 'node:assert/strict';
import { Run, RUN_SAVE_KEY, RUINS_STONES, SALVAGE_STONES } from '../../build/v4b/core/run.js';
import { createMap, isFight } from '../../build/v4b/core/map.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { NODE_IDS, FACTION_IDS } from '../../build/v4b/core/ids.js';
import { ART, RELIC } from '../../build/v4b/core/content.js';
import { Battle } from '../../build/v4b/core/battle.js';
import { Wheel } from '../../build/v4b/core/bus.js';
import { HIGH_RELICS, PRICES, SCHOOLS } from '../../build/v4b/core/offers.js';
import { slotCap } from '../../build/v4b/core/slots.js';
import { fight, playFirstRun } from './bot-p1.mjs';

const enter = (run, node) => assert.ok(run.apply({ op: 'choose_node', targetNodeId: node.id }), node.id);
const choose = (run, optionId, slotIdx) => assert.ok(run.apply({ op: 'choose_event', optionId, slotIdx }), optionId);
const skip = run => assert.ok(run.apply({ op: 'skip' }));
const snapshot = run => assert.equal(Run.replay(run.replayRecord()).hash(), run.hash());
const win = run => {
  for (let i = 0; i < 400 && run.battle; i++) fight(run);
  assert.equal(run.state.phase, 'offer', 'active strategy must reach a reward at ' + run.currentNode.id);
  assert.equal(run.state.offers.length, 3);
};

// Reach an actual first-act venue through its seeded edges, including all combats and drafts.
function venue(kind, seed = 1, storage) {
  const run = new Run(seed, { storage });
  const graph = run.state.actGraph;
  const target = graph.find(n => n.kind === kind);
  const route = new Set([target.id]);
  for (const node of [...graph].reverse()) if (node.next.some(id => route.has(id))) route.add(node.id);
  while (run.currentNode !== target) {
    const next = run.availableNodes.find(n => route.has(n.id));
    enter(run, next);
    if (next === target) break;
    if (run.battle) {
      win(run);
      if (next.step === 1) assert.ok(run.apply({ op: 'choose_offer', index: 0 }));
      else skip(run);
    } else choose(run, { dojo: 'sword', market: 'leave', ruins: 'withdraw' }[next.kind]);
  }
  return run;
}

test('each seeded act has distinct reachable routes, all eight kinds, one boss and no preview-only steps', () => {
  const shapes = new Set();
  for (let i = 0; i < 64; i++) {
    const graph = createMap(i % 2 === 0, createStreams(i));
    assert.deepEqual(graph, createMap(i % 2 === 0, createStreams(i)));
    assert.deepEqual(graph.map(n => n.id).sort(), [...NODE_IDS].sort());
    shapes.add(JSON.stringify(graph.map(n => [n.id, n.next])));
    const reachable = new Set([graph[0].id]);
    for (const node of graph) {
      assert.ok(reachable.has(node.id));
      assert.ok(FACTION_IDS.includes(node.faction));
      for (const id of node.next) {
        assert.equal(graph.find(n => n.id === id).step, node.step + 1);
        reachable.add(id);
      }
      if (node.kind !== 'boss' && node.step % 5 !== 4) assert.ok(node.next.length >= 2 && node.next.length <= 3);
      if (node.step % 5 === 4) assert.equal(graph.find(n => n.id === node.next[0]).kind, 'boss');
    }
    for (const act of [1, 2, 3]) {
      const nodes = graph.filter(n => n.act === act);
      assert.equal(new Set(nodes.map(n => n.step)).size, 5);
      assert.equal(new Set(nodes.map(n => n.kind)).size, 8);
      assert.equal(nodes.filter(n => n.kind === 'boss').length, 1);
      for (const layer of [2, 3]) {
        const row = nodes.filter(n => n.step % 5 === layer);
        assert.equal(new Set(row.map(n => [...n.next].sort().join())).size, row.length);
      }
    }
  }
  assert.ok(shapes.size > 50);
});

test('elite always pays the extra bounty and drafts only superior relics or rare socket mods', () => {
  const run = venue('elite');
  const before = run.state.spiritStones;
  win(run);
  assert.ok(run.state.spiritStones >= before + 80);
  assert.ok(run.state.offers.every(o => o.kind === 'mod' ? ['abyss', 'gourd', 'hover'].includes(o.id) :
    o.kind === 'relic' && HIGH_RELICS.includes(o.id)));
  snapshot(run);
});

test('a real market visit supports purchases, reroll, cloud cleansing, one signed debt and automatic repayment', () => {
  const store = new Map();
  const run = venue('market', 1, store);
  const s = run.state;
  const initial = s.spiritStones, original = s.offers.map(o => o.id);
  assert.deepEqual(s.offers.map(o => o.kind), ['relic', 'art', 'mod']);
  choose(run, 'refresh');
  assert.ok(s.offers.every((o, i) => o.id !== original[i]));
  choose(run, 'dispel');
  assert.equal(s.worldState.tribulationClouds, 2);
  assert.equal(s.spiritStones, initial - PRICES.dispel - PRICES.refresh);
  const mod = s.offers[2].id;
  assert.ok(run.apply({ op: 'buy', index: 2, slotIdx: 1 }));
  assert.equal(s.slots[1].mod, mod);
  const available = s.spiritStones;
  const art = s.offers[1].id;
  assert.equal(run.apply({ op: 'buy', index: 1, slotIdx: 3 }), false);
  assert.ok(run.apply({ op: 'buy', index: 1, slotIdx: 3, credit: true }));
  assert.equal(s.slots[3].art, art);
  assert.equal(s.spiritStones, available);
  assert.equal(run.apply({ op: 'buy', index: 0, credit: true }), false);
  assert.equal(s.worldState.unfinishedAffairs[0].amount, PRICES.art + PRICES.creditFee);
  assert.equal(Run.resume(store).hash(), run.hash());
  snapshot(run);
  choose(run, 'leave');
  enter(run, run.availableNodes.find(n => !isFight(n)));
  choose(run, run.currentNode.kind === 'spring' ? 'restFill' : 'hone', 0);
  assert.equal(s.worldState.unfinishedAffairs[0].visitsRemaining, 2);
  enter(run, run.availableNodes[0]);
  win(run);
  assert.equal(s.worldState.unfinishedAffairs[0].visitsRemaining, 1);
  assert.ok(s.worldState.echoes.includes('collected'));
  skip(run);
  enter(run, run.availableNodes[0]);
  win(run);
  assert.equal(s.worldState.factions.market, 'ally');
  assert.equal(s.worldState.unfinishedAffairs.length, 0);
  assert.ok(s.worldState.echoes.includes('paid'));
  assert.equal(Run.resume(store).hash(), run.hash());
  snapshot(run);
});

test('an unpaid relic contract expires after two wins and raises the storm exactly once', () => {
  const run = venue('market', 2);
  const s = run.state, world = s.worldState;
  while (s.spiritStones >= PRICES.refresh) choose(run, 'refresh');
  assert.equal(run.apply({ op: 'buy', index: 2, credit: true }), false);
  assert.ok(run.apply({ op: 'buy', index: 0, credit: true }));
  assert.equal(run.apply({ op: 'choose_event', optionId: 'refresh' }), false);
  choose(run, 'leave');
  enter(run, run.availableNodes.find(n => !isFight(n)));
  choose(run, run.currentNode.kind === 'spring' ? 'restFill' : 'hone', 0);
  for (let i = 0; i < 2; i++) {
    enter(run, run.availableNodes[0]);
    win(run);
    assert.ok(run.apply({ op: 'choose_offer', index: 0 }));
  }
  assert.equal(world.tribulationClouds, 4);
  assert.equal(world.factions.market, 'hostile');
  assert.equal(world.unfinishedAffairs.length, 0);
  assert.ok(world.echoes.includes('defaulted'));
  assert.equal(run.price({ kind: 'art' }), PRICES.art + 20);
  snapshot(run);
});

test('forge operations use the selected slot, preserve displaced mods and never transfer honing to a replacement', () => {
  const hone = venue('forge');
  assert.equal(hone.apply({ op: 'choose_event', optionId: 'hone', slotIdx: 4 }), false);
  choose(hone, 'hone', 2);
  assert.ok(hone.state.slots[2].honed);
  snapshot(hone);
  hone.state.bagArtifacts.push('stamp');
  const equip = () => assert.ok(hone.apply({ op: 'equip', kind: 'art', index: 0, slotIdx: 2 }));
  equip();
  assert.equal(hone.state.slots[2].honed, false);
  equip();
  assert.equal(hone.state.slots[2].honed, true);
  const reforge = venue('forge');
  const next = reforge.state.offers[0].id;
  const old = next === 'abyss' ? 'shallow' : 'abyss';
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

test('all four school gifts match their engine and the escort oath supplies a guest sword and a bounty', () => {
  for (const school of SCHOOLS) {
    const run = venue('dojo', 4);
    const gift = run.state.offers[SCHOOLS.indexOf(school)];
    assert.equal((gift.kind === 'art' ? ART : RELIC)[gift.id].engine, school);
    choose(run, school, 3);
    assert.equal(run.state.worldState.factions.righteous, 'ally');
    assert.equal(run.state.worldState.unfinishedAffairs[0].kind, 'escort_vow');
    if (gift.kind === 'art') assert.equal(run.state.slots[3].art, gift.id);
    else assert.ok(run.state.relics[gift.id]);
    enter(run, run.availableNodes[0]);
    if (!run.battle) {
      choose(run, run.currentNode.kind === 'spring' ? 'restFill' : 'hone', 0);
      enter(run, run.availableNodes[0]);
    }
    assert.ok(run.battle.guestSword);
    win(run);
    assert.equal(run.state.worldState.righteousGuestSwordNextFight, false);
    assert.ok(run.state.worldState.echoes.includes('escorted'));
    snapshot(run);
  }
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

test('ruins pay one guaranteed floor, then two escalating rolls, with reload, ambush and withdrawal paths', () => {
  const first = venue('ruins');
  assert.ok(first.state.spiritStones >= RUINS_STONES);
  assert.equal(first.state.bagMods.at(-1), first.state.ruins.mod);
  choose(first, 'withdraw');
  assert.equal(first.state.worldState.unfinishedAffairs[0].kind, 'wild_gift');
  assert.equal(first.state.worldState.factions.wild, 'ally');
  const seen = new Set();
  let recovered = false, pact = false;
  for (let seed = 1; seed <= 40 && (!pact || !recovered || seen.size < 4); seed++) {
    const storage = new Map();
    const run = venue('ruins', seed, storage);
    const s = run.state;
    const chance = run.riskPercent;
    for (const depth of [2, 3]) {
      const hp = s.gateHp, clouds = s.worldState.tribulationClouds;
      choose(run, 'explore', 2);
      assert.equal(s.ruins.depth, depth);
      assert.ok(HIGH_RELICS.includes(s.ruins.relic));
      if (depth === 2) assert.ok(run.riskPercent > chance);
      seen.add(s.ruins.risk);
      if (s.ruins.risk === 'wound') assert.ok(s.gateHp < hp);
      if (s.ruins.risk === 'cloud') assert.equal(s.worldState.tribulationClouds, clouds + 1);
      const resumed = Run.resume(storage);
      assert.equal(resumed?.hash(), run.hash());
      assert.equal(resumed.state.ruins.depth, depth);
    }
    assert.ok(s.slots[2].honed);
    assert.equal(run.apply({ op: 'choose_event', optionId: 'explore' }), false);
    const sign = run.eventChoices.includes('pact');
    choose(run, sign ? 'pact' : 'withdraw');
    pact ||= sign;
    assert.equal(s.worldState.unfinishedAffairs[0].kind, 'ambush');
    snapshot(run);
    if (!recovered) {
      enter(run, run.availableNodes[0]);
      if (!run.battle) {
        choose(run, run.currentNode.kind === 'spring' ? 'restFill' : 'hone', 0);
        enter(run, run.availableNodes[0]);
      }
      assert.ok(run.battle.spec.groups.some(group => group.hp === 460));
      assert.equal(Run.resume(storage).hash(), run.hash());
      win(run);
      assert.ok(s.worldState.echoes.includes('ambushed'));
      assert.equal(s.worldState.unfinishedAffairs.length, 0);
      recovered = true;
    }
  }
  assert.ok(pact && recovered);
  assert.deepEqual(seen, new Set(['safe', 'wound', 'cloud', 'ambush']));
});

test('spring choices are exclusive and either restore 35%, precharge a real seal, or clear a cloud while tuning', () => {
  const heal = venue('spring');
  heal.state.gateHp = 42;
  choose(heal, 'heal');
  assert.equal(heal.state.gateHp, 77);
  assert.equal(heal.apply({ op: 'choose_event', optionId: 'restFill' }), false);
  const fill = venue('spring');
  fill.state.slots[2].mod = 'abyss';
  choose(fill, 'restFill', 2);
  enter(fill, fill.availableNodes[0]);
  assert.equal(fill.battle.wheel.dantianTotalMilli, 36_000);
  assert.equal(fill.battle.wheel.slots[2].chargeMilli, slotCap({ mod: 'abyss' }));
  const clear = venue('spring');
  assert.ok(clear.apply({ op: 'swap_slots', left: 0, right: 1 }));
  choose(clear, 'restTune');
  assert.equal(clear.state.slots[0].art, 'fire');
  assert.equal(clear.state.worldState.tribulationClouds, 2);
  snapshot(clear);
});

test('the last gate schedules every cloud and unresolved threat before the end of tribulation', () => {
  const log = playFirstRun(4).run.replayRecord();
  const last = log.commands.find(entry => entry.command.targetNodeId === 'n12_tribulation');
  for (const [clouds, threats, strikes] of [[0, 0, 0], [3, 1, 4], [3, 2, 5], [8, 2, 9]]) {
    const run = Run.replay({ ...log, finalFrame: last.frame, commands: log.commands.slice(0, last.seq) });
    run.state.worldState.tribulationClouds = clouds;
    run.state.worldState.unfinishedAffairs = [
      { affairId: 'a3_market', kind: 'debt', faction: 'market', amount: 135, visitsRemaining: 2 },
      { affairId: 'a3_ruins', kind: 'ambush', faction: 'wild', visitsRemaining: 1 },
    ].slice(0, threats);
    assert.equal(run.tribulationPressure, strikes);
    enter(run, run.availableNodes[0]);
    assert.equal(run.battle.clouds.length, strikes);
    assert.ok(run.battle.clouds.every(cloud => cloud.strikeMs < run.battle.spec.minMs));
  }
});

test('checkpoint validation rejects fabricated routes, debt and exploration depth without losing profile data', () => {
  const store = new Map();
  venue('ruins', 6, store);
  const raw = store.get(RUN_SAVE_KEY);
  for (const mutate of [
    s => { s.ruins.depth = 3; },
    s => { s.actGraph[0].faction = 'unknown'; },
    s => { s.worldState.unfinishedAffairs.push({ kind: 'debt', faction: 'market', visitsRemaining: 2, amount: -1 }); },
    s => { s.worldState.unfinishedAffairs.push({ affairId: 'a1_market', kind: 'debt', faction: 'market', visitsRemaining: 2, amount: 135 }); },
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
  const { routeMap, eventScreen } = await import('../../build/v4b/game/screens.js');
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
    const venues = ['market', 'dojo', 'ruins', 'forge', 'spring'].map(kind => venue(kind));
    for (const height of [620, 659, 852]) {
      const stage = makeStage({ width: 393, height, safeArea: { left: 0, right: 393, top: 0, bottom: height },
        capsule: { bottom: 42 } });
      const root = new Container();
      const { nodes, area } = routeMap(root, atlas, stage, new Run(7), () => {}, () => {});
      assert.equal(nodes.length, 10);
      for (const n of nodes) {
        assert.ok(n.visible && n.y > area.y && n.y < area.y + area.h);
        assert.ok(nodes.every(m => n === m || Math.hypot(n.x - m.x, n.y - m.y) > n.radius + m.radius));
      }
      root.destroy({ children: true });
      for (const run of venues) {
        const layer = new Container(), buttons = [];
        const add = (id, title, box, press) => buttons.push({ id, ...box, press });
        let chosen;
        eventScreen(layer, atlas, stage, run, 2, add, command => { chosen = command; }, null);
        assert.equal(buttons.length, run.eventChoices.length + (run.currentNode.kind === 'market' ? 3 : 0));
        for (const b of buttons) {
          assert.ok(b.x >= stage.safe.x && b.x + b.w <= stage.safe.x + stage.safe.w);
          assert.ok(b.y >= stage.safe.y + 48 && b.y + b.h < stage.bottom - 252);
          assert.ok(buttons.every(a => a === b || a.x >= b.x + b.w || a.y >= b.y + b.h ||
            b.x >= a.x + a.w || b.y >= a.y + a.h), b.id);
          b.press();
          assert.equal(chosen.slotIdx, 2);
        }
        layer.destroy({ children: true });
      }
    }
  } finally {
    DOMAdapter.set(adapter);
  }
});
