import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, DOMAdapter, Graphics, Texture } from 'pixi.js';
import { ART_IDS, MOD_IDS } from '../../build/v4b/core/ids.js';
import { Battle } from '../../build/v4b/core/battle.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { createSlots, slotCap, tierStep, WHEEL_PHYSICS } from '../../build/v4b/core/slots.js';
import { ALL_UNLOCKS, createProfile, settleProfile } from '../../build/v4b/core/profile.js';
import { battleHelp, hasRotated, isOpeningLesson, swipeDemo } from '../../build/v4b/game/onboarding.js';
import { cloudsMatter, settlementScreen, starterScreen } from '../../build/v4b/game/screens.js';
import { WheelGesture, turnTo } from '../../build/v4b/game/gesture.js';
import { bossCastBar, card, cardDetailRect, tierRing, tierTrack, useMaterials } from '../../build/v4b/game/components/index.js';
import { artBook, artEntry, bagEntry, bagTray, offerEntry, tuneLayout, tuneRows, ultEntry } from '../../build/v4b/game/loadout.js';
import { WheelView } from '../../build/v4b/game/wheel.js';
import { COPY, honeEffect, offerFace, resonance, slotEffect, starterFace, ultFace } from '../../build/v4b/game/copy.js';
import { BattleView } from '../../build/v4b/game/battle-view.js';
import { CLAY_PHASE_BOSSES, clayMotion, clayPoseFrame, clayPreviewState, clayStepDust, clayTextureId } from '../../build/v4b/game/clay-motion.js';
import { stateHash } from '../../build/v4b/core/rng.js';
import { CLAY_IMPACTS, clayImpactPose } from '../../build/v4b/render/clay-impact.js';
import { makeStage } from '../../build/v4b/game/layout.js';
import { makeLayout, project, unprojectZ } from '../../build/v4b/ui/layout.js';
import { enemyOrb, runeShield, ImpactField, ParticleBudget } from '../../build/v4b/render/effects.js';

const portrait = makeStage({ width: 393, height: 659, capsule: null,
  safeArea: { left: 0, top: 0, right: 393, bottom: 659 } });

function mockTextMetrics() {
  const adapter = DOMAdapter.get();
  const context = { measureText(text) {
    const size = parseFloat(this.font.match(/[\d.]+px/)[0]);
    const width = text.length * size;
    return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
      actualBoundingBoxAscent: size * .8, actualBoundingBoxDescent: size * .2 };
  } };
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => context }), getCanvasRenderingContext2D: () => Object });
  return adapter;
}

test('393px portrait cards and tune rows reserve a 32px detail target clear of the title', () => {
  const adapter = mockTextMetrics();
  const root = new Container(), atlas = { get: () => Texture.WHITE };
  const check = (box, hit, face, offsetY = 0) => {
    assert.equal(hit.w, 32);
    assert.equal(hit.h, 32);
    assert.ok(hit.x >= box.x && hit.x + hit.w <= box.x + box.w && hit.x + hit.w <= portrait.width);
    assert.ok(hit.y >= box.y && hit.y + hit.h <= box.y + box.h);
    const button = face.children.find(child => child.text === COPY.ui.detailBtn);
    assert.equal(button.x, hit.x + 16);
    assert.ok(Math.abs(button.y + offsetY - hit.y - 16) < 1);
  };
  try {
    const choices = [starterFace('sword'), offerFace({ kind: 'art', id: 'swordStele', resonance: [] }), ultFace('qinglian')];
    choices.forEach(({ copy, form, icon }, i) => {
      const r = { x: portrait.safe.x + i * 122, y: 390, w: 115, h: 222 };
      const face = card(root, atlas, r, copy, form, icon);
      const hit = cardDetailRect(r);
      check(r, hit, face);
      const title = face.children.find(child => child.text === copy.name);
      assert.ok(title.x + title.width / 2 <= hit.x + .01);
      const badge = face.children.find(child => child.text === copy.role);
      assert.ok(badge.y - badge.height / 2 >= hit.y + hit.h);
      const body = face.children.find(child => child.text === copy.desc);
      assert.ok(body.y + body.height <= r.y + r.h - (copy.tag ? 34 : 0));
      const small = card(root, atlas, { ...r, h: 138 }, { ...copy, tag: '共鸣' }, form, icon);
      const summary = small.children.find(child => child.text === copy.desc);
      assert.ok(summary.style.fontSize * summary.scale.y >= 12);
      assert.ok(summary.y + summary.height <= r.y + 138 - 26);
      const plain = card(root, atlas, r, { ...copy, showDetailBtn: false }, form, icon);
      assert.ok(!plain.children.some(child => child.text === COPY.ui.detailBtn));
    });
    const slots = createSlots([{ art: 'swordStele', honed: true, mod: MOD_IDS[0] }, { art: 'pearl' }]);
    for (const row of tuneRows(root, atlas, portrait, slots, 1, null)) {
      check(row, row.detailRect, row.face, row.y);
      for (const text of row.face.children.filter(item => item.text && item.text !== COPY.ui.detailBtn)) {
        assert.ok(text.x + text.width * (1 - text.anchor.x) <= row.detailRect.x + .01, text.text);
      }
    }
    const run = new Run(9);
    run.state.ultId = 'qinglian';
    const book = artBook(root, atlas, portrait, run);
    assert.ok(book.scroll.children.some(face => face.children.some(child => child.text === COPY.ults.qinglian.detail)));
  } finally {
    root.destroy({ children: true });
    DOMAdapter.set(adapter);
  }
});

test('short offer faces keep the mechanics, milestones, stacks and resonance in the detail view', () => {
  const run = new Run(1);
  for (const [id, art] of Object.entries(COPY.arts)) {
    const { copy } = offerFace({ kind: 'art', id, resonance: [] });
    assert.equal(copy.role, art.role);
    assert.equal(copy.desc, art.flavor);
    assert.doesNotMatch(copy.desc, /[★\n]/);
    const entry = artEntry(createSlots([{ art: id, maxTier: 1 }])[0], run);
    assert.equal(entry.flavor, art.detail);
    assert.ok(entry.subtitle.includes(art.role));
    if (art.passive) {
      for (const milestone of art.passive.milestones) assert.ok(entry.lines.some(line => line.text.includes(milestone)));
      assert.equal(honeEffect(id, 1), art.passive.honed);
    } else {
      assert.match(entry.subtitle, /品阶上限 1 阶/);
      assert.equal(entry.lines.filter(line => line.text.endsWith('（未解锁）')).length, 2);
    }
  }
  for (const [id, ult] of Object.entries(COPY.ults)) {
    assert.deepEqual(offerFace({ kind: 'ult', id }), ultFace(id));
    assert.equal(ultFace(id).copy.desc, ult.desc);
    const entry = ultEntry(id);
    assert.equal(entry.name, ult.name);
    assert.equal(entry.subtitle, ult.role);
    assert.equal(entry.flavor, ult.detail);
  }
  const tag = { id: 'withArt', art: 'sword' };
  for (const [kind, id, item] of [['relic', 'splitSword', COPY.relics.splitSword], ['mod', MOD_IDS[0], COPY.mods[MOD_IDS[0]]]]) {
    const entry = offerEntry({ kind, id, resonance: [tag] }, run);
    assert.equal(entry.flavor, item.detail ?? item.desc);
    assert.ok(entry.lines.some(line => line.text === resonance(tag)));
    if (item.stack) assert.equal(entry.lines[0].text, item.stack);
  }
  assert.equal(offerFace({ kind: 'art', id: 'sword', upgrade: 2 }).copy.tag, '升至 2 阶');
  assert.equal(honeEffect('sword', 1), '升至 2 阶：' + COPY.arts.sword.tiers[1]);
  assert.equal(honeEffect('sword', 2), '升至 3 阶：' + COPY.arts.sword.tiers[2]);
  assert.equal(honeEffect('sword', 3), honeEffect('sword'));
  assert.match(honeEffect('sword', 3), /开锋/);
});

test('wheel caps clamp the arc, refresh the badge and stop showing progress at the unlocked tier', () => {
  const g = new Graphics(), atlas = { get: () => Texture.WHITE };
  const view = new WheelView(atlas), run = new Run(1);
  const slots = createSlots([{ art: 'sword' }]);
  const step = tierStep(slots[0]);
  for (const max of [1, 2, 3]) {
    tierTrack(g.clear(), 35, max);
    assert.ok(g.context.instructions.length > 0);
    assert.equal(tierRing(g.clear(), 35, 0, max), undefined);
    const full = tierRing(g.clear(), 35, max, max);
    assert.deepEqual(tierRing(g.clear(), 35, 4, max), full);
    assert.notDeepEqual(tierRing(g.clear(), 35, max - .25, max), full);
    slots[0].maxTier = max;
    slots[0].chargeMilli = step;
    view.draw(portrait, run, 1, .016, 0, null, { preview: slots });
    assert.equal(view.items[0].level.text, max < 3 ? '1/' + max : '1');
    assert.equal(view.items[0].enamel.visible, max === 1);
    slots[0].chargeMilli = step * max;
    assert.doesNotMatch(slotEffect(slots[0]), /进阶/);
  }
  for (const ultId of Object.keys(COPY.ults)) {
    run.state.ultId = ultId;
    view.draw(portrait, run, 1, .016, 0, null, { preview: slots });
    assert.ok(view.charge.context.instructions.length);
  }
  view.root.destroy({ children: true });
  g.destroy();
});

test('boss telegraphs and new impact shapes draw headlessly in both effects modes', () => {
  const g = new Graphics(), glow = new Graphics();
  for (const kind of ['normal', 'bossWave', 'venom', 'soulOrb']) {
    enemyOrb(g.clear(), 120, 240, 12, kind, .42);
    assert.ok(g.width >= 24 && g.height >= 24);
  }
  for (const t of [-1, 0, .5, 1, 2]) {
    bossCastBar(g.clear(), 16, 42, 180, t, false);
    const normal = g.context.instructions.length;
    bossCastBar(g.clear(), 16, 42, 180, t, true);
    assert.ok(g.context.instructions.length > normal && g.width < 190);
  }
  for (const kind of ['qinglian', 'wanfa', 'stamp', 'venom']) for (const simple of [true, false]) {
    const field = new ImpactField();
    field.burst({ x: 200, y: 360 }, 85, kind, '#fff', true, simple);
    field.draw(g.clear(), glow.clear(), .08, 120, simple);
    assert.ok(g.width > 0 && g.height > 0);
    assert.equal(field.activeParticles > 0, !simple);
    const budget = new ParticleBudget();
    budget.reset(field.activeParticles);
    assert.equal(budget.take(300) + field.activeParticles, ParticleBudget.limit);
  }
  g.destroy();
  glow.destroy();
});

test('held slot detail shows completed tier and progress within the next tier, including capacity mods', () => {
  for (const mod of [null, ...MOD_IDS]) {
    const [slot] = createSlots([{ art: 'sword', mod }]);
    const step = tierStep(slot);
    for (const [charge, expected] of [[step - 1, /蓄灵 · 进阶99%/], [step, /青瓷 · 进阶0%/],
      [2.5 * step, /哑金 · 进阶50%/], [3 * step, /朱砂：/]]) {
      slot.chargeMilli = charge;
      assert.match(slotEffect(slot), expected);
    }
    assert.doesNotMatch(slotEffect(slot), /进阶/);
  }
});

test('dense casts recycle effects, settle completely and omit debris in reduced mode', () => {
  const kinds = ['ring', 'slash', 'greatsword', 'lightning', 'bell', 'fire', 'frost', 'qinglian', 'wanfa', 'stamp', 'venom'];
  for (const simple of [false, true]) {
    const field = new ImpactField();
    const ink = new Graphics(), glow = new Graphics();
    for (let i = 0; i < 70; i++) field.burst({ x: 200, y: 380 }, 80, kinds[i % kinds.length], '#ffeeaa', true, simple);
    assert.equal(field.activeImpacts, 16);
    assert.equal(field.activeParticles, simple ? 0 : 96);
    for (let i = 0; i < 60; i++) field.draw(ink.clear(), glow.clear(), .02, 120, simple);
    assert.equal(field.activeImpacts, 0);
    assert.equal(field.activeParticles, 0);
    ink.destroy();
    glow.destroy();
  }
});

test('particle reservations cap pooled and procedural particles together', () => {
  const budget = new ParticleBudget();
  assert.equal(ParticleBudget.limit, 160);
  budget.reset(96 + 18);
  assert.equal(budget.take(36), 36);
  assert.equal(budget.take(100), 10);
  assert.equal(budget.take(1), 0);
});

test('a full heavy sword keeps its impact within 12 shards, 10 dust and 6 sparks', () => {
  const field = new ImpactField();
  field.burst({ x: 100, y: 200 }, 190, 'greatsword', '#fff', true, false);
  assert.equal(field.activeParticles, 28);
});

test('contact, sound, vibration and stop share one clock for all sword tiers and the ultimate', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  try {
    const cues = [];
    const view = new BattleView({ get: () => Texture.WHITE }, new Run(1),
      (sound, _heavy, ms) => cues.push([sound, ms]));
    view.stage = { layout: makeLayout(780) };
    for (const tier of [1, 2, 3]) {
      view.freeze = 0;
      cues.length = 0;
      view.events([{ type: 'onCast', art: 'greatsword', tier, castKind: 'player_manual', slotIdx: 0 },
        { type: 'hit', src: 'greatsword', damage: 180, lane: 1, z: .5, uid: 1, armorBroken: true }]);
      view.darken = 0;
      view.advanceFeedback(139999);
      assert.equal(view.darken, 0, 'the field stays lit through the wind-up');
      view.advanceFeedback(60000);
      assert.ok(view.darken > 0, 'and dims 60 ms before the blade lands');
      assert.deepEqual(cues, [['seal', 25]]);
      assert.equal(view.freeze, 0);
      assert.equal(view.nextBeat, 1);
      view.advanceFeedback(1);
      assert.deepEqual(cues[1], ['greatsword', 30 + tier * 25]);
      assert.equal(view.freeze, [0, .06, .085, .12][tier]);
      assert.equal(view.trauma, [0, .57, .71, .84][tier]);
      assert.equal(view.diagnostics.impactCount, tier);
    }
    view.freeze = 0;
    cues.length = 0;
    view.events([{ type: 'onProjectileFire', effect: 'guiyuan' }]);
    assert.equal(view.freeze, .39);
    view.freeze = 0;
    view.advanceFeedback(80000);
    assert.equal(view.nextBeat, 310000);
    view.advanceFeedback(309999);
    assert.deepEqual(cues, [['seal', 40], ['drum', 60]]);
    view.advanceFeedback(1);
    assert.equal(view.freeze, .085);
    assert.deepEqual(cues.at(-1), ['ultimate', 140]);
    assert.equal(view.nextBeat, Infinity);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});

test('ordinary volleys stay readable and repeated heavy contacts do not stack camera shake', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  try {
    const view = new BattleView({ get: () => Texture.WHITE }, new Run(1), () => {});
    view.stage = { layout: makeLayout(780) };
    const hit = { type: 'hit', src: 'sword', damage: 32, lane: 1, z: .55, uid: 1 };
    view.events(Array(8).fill(hit));
    assert.equal(view.numbers.filter(n => n.age === 0).length, 1);
    assert.equal(view.freeze, 0);
    view.events(Array(8).fill({ ...hit, damage: 230 }));
    assert.equal(view.numbers.filter(n => n.age === 0 && n.heavy).length, 1);
    assert.equal(view.trauma, .5);
    assert.equal(Math.round(view.freeze * 1e6), 54_000);
    view.setEffects(true);
    view.events([{ ...hit, z: .1 }]);
    assert.equal(view.numbers.filter(n => n.age === 0).length, 2);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});

test('horizontal swipes agree on both halves and through the center, while curved traces follow the rim', () => {
  const center = { x: 0, y: 0 };
  for (const y of [-75, 0, 75]) for (const sign of [1, -1]) {
    const drag = new WheelGesture(0, center, { x: -sign * 35, y }, 0);
    for (let i = 1; i <= 7; i++) drag.move({ x: sign * (10 * i - 35), y }, i * 30);
    assert.deepEqual(drag.release(230), { op: 'drag', dir: -sign, teethPassed: 1, targetSlotIdx: sign > 0 ? 4 : 1, reversed: false });
  }
  for (const start of [-Math.PI / 2, Math.PI / 2, 0]) for (const sign of [1, -1]) {
    const at = t => ({ x: Math.cos(start + t * sign) * 80, y: Math.sin(start + t * sign) * 80 });
    const drag = new WheelGesture(2, center, at(0), 0);
    for (let i = 1; i <= 18; i++) drag.move(at(i * Math.PI / 15), i * 22);
    assert.deepEqual(drag.release(400), { op: 'drag', dir: -sign, teethPassed: 3, targetSlotIdx: sign > 0 ? 4 : 0, reversed: false });
  }
});

test('a short flick commits once, slow movement, pauses, jitter and a last-second reversal cancel the assist', () => {
  const swipe = (distance, duration, end, reverse = false) => {
    const g = new WheelGesture(4, { x: 0, y: 0 }, { x: -20, y: 70 }, 0);
    g.move({ x: -20 + distance, y: 70 }, duration);
    if (reverse) g.move({ x: -15, y: 70 }, duration + 20);
    return g.release(end);
  };
  assert.deepEqual(swipe(-26, 34, 40), { op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: 0, reversed: false });
  assert.equal(swipe(28, 210, 211), null);
  assert.equal(swipe(28, 24, 200), null);
  assert.equal(swipe(10, 8, 9), null);
  assert.equal(swipe(38, 30, 55, true), null);
  const flick = new WheelGesture(0, { x: 0, y: 0 }, { x: 0, y: 60 }, 0);
  flick.move({ x: 10, y: 60 }, 175);
  flick.move({ x: 38, y: 60 }, 209);
  assert.equal(flick.release(214).targetSlotIdx, 4, 'only the last part of a slow-starting gesture counts');
});

test('a press on a ready seal needs a firmer flick, and a quick jab that rolls off it stays a tap', () => {
  const press = (firm, dx, ms) => {
    const g = new WheelGesture(4, { x: 0, y: 0 }, { x: -20, y: 70 }, 0, firm);
    g.move({ x: -20 + dx, y: 70 }, ms);
    return g;
  };
  // 12px in 40ms: a poke. On an ordinary slot the same motion still flicks the wheel one tooth.
  assert.equal(press(true, 12, 40).pokes({ x: -8, y: 70 }, 40), true);
  assert.equal(press(true, 12, 40).release(40), null);
  assert.equal(press(false, 14, 40).pokes({ x: -6, y: 70 }, 40), false);
  assert.equal(press(false, 14, 40).release(40).teethPassed, 1);
  // 17px is under the firm flick angle (.28 rad = 21px) however fast; 24px commits.
  assert.equal(press(true, 17, 30).release(30), null);
  assert.equal(press(true, 24, 30).release(30).teethPassed, 1);
  // Neither a long travel nor a slow press is a poke.
  assert.equal(press(true, 19, 40).pokes({ x: -1, y: 70 }, 40), false);
  assert.equal(press(true, 12, 185).pokes({ x: -8, y: 70 }, 185), false);
  // A deliberate drag past a detent turns the wheel from a ready seal as before.
  assert.equal(press(true, 60, 300).release(300).teethPassed, 1);
});

test('hit-stop holds gaits and hit poses, light hits knock back, and a swept pack earns one shared stop', () => {
  const adapter = mockTextMetrics();
  try {
    const run = new Run(5);
    run.apply({ op: 'choose_starter', art: 'sword' });
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    while (!run.battle.enemies.length) run.step(.25);
    const cues = [];
    const view = new BattleView({ get: () => Texture.WHITE }, run, (sound, _heavy, ms, rate) => cues.push([sound, ms, rate]));
    const draw = (dt, stalled) => view.draw(portrait, dt, 0, null, true, undefined, stalled);
    draw(.5, false);
    const foe = run.battle.enemies[0], vis = view.foes.get(foe.uid);
    const light = { type: 'hit', src: 'sword', damage: 27, lane: foe.lane, z: foe.z, uid: foe.uid };
    view.events([light]);
    assert.equal(view.freeze, 0, 'automatic light hits never stop the simulation');
    assert.equal(view.trauma, 0);
    assert.ok(vis.recoil >= 5 * project(portrait.layout, foe.lane, foe.z).s - 1e-9);
    assert.ok(Math.abs(vis.force - .32) < 1e-9);
    const gait = view.gaitClock, recoil = vis.recoil, squeeze = vis.squeeze;
    vis.hurt = vis.hurtMax = .28;
    draw(.016, true);
    assert.equal(view.gaitClock, gait);
    assert.deepEqual([vis.recoil, vis.squeeze, vis.hurt], [recoil, squeeze, .28], 'the struck pose is held');
    const y = vis.sprite.y;
    draw(.016, false);
    assert.ok(view.gaitClock > gait && vis.recoil < recoil && vis.hurt < .28);
    for (let i = 0; i < 9; i++) draw(.016, false);
    assert.equal(vis.recoil, 0, 'home again in about 120 ms');
    assert.ok(vis.sprite.y > y);

    // Reduced motion and the simple effects mode skip the new displacement.
    for (const quiet of ['setReducedMotion', 'setEffects']) {
      view[quiet](true);
      view.events([light]);
      assert.equal(vis.recoil, 0);
      assert.ok(Math.abs(vis.force - .18) < 1e-9);
      view[quiet](false);
    }

    const kill = uid => ({ type: 'kill', src: 'fire', kind: 'crow', lane: 1, z: .5, uid });
    for (const [count, stop] of [[2, .018], [3, .06], [6, .09]]) {
      draw(2, false);
      view.freeze = view.trauma = 0;
      view.lastKillFrame = -1000;
      cues.length = 0;
      view.events(Array.from({ length: count }, (_, i) => kill(900 + i)));
      assert.equal(view.freeze, stop);
      assert.equal(cues.some(([sound, ms]) => sound === 'kill' && ms === 40), count >= 3);
      assert.deepEqual(cues.filter(([sound, ms]) => sound === 'kill' && !ms).map(([, , rate]) => Math.round(rate * 100)),
        Array.from({ length: count }, (_, i) => 100 + 4 * i), 'each kill of a chain rings a step higher');
    }
    assert.equal(view.comboText.style.fontSize, 31);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});

test('routine pulses and overflow beads stay silent; a full dantian announces itself once', () => {
  const adapter = mockTextMetrics();
  try {
    const run = new Run(5);
    run.apply({ op: 'choose_starter', art: 'sword' });
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    run.step(.25);
    const cues = [];
    const view = new BattleView({ get: () => Texture.WHITE }, run, (sound, _heavy, ms) => cues.push([sound, ms]));
    const draw = () => view.draw(portrait, .05, 0, null, true);
    draw();
    const absorb = () => view.wheel.items.map(item => item.absorb < .05);
    view.events([{ type: 'onNaturalPulse', slotIdx: 0, amountMilli: 3000, requestedMilli: 3000 },
      { type: 'onOverflowHop', from: 0, to: 1, hop: 0, receivedMilli: 500, voidedMilli: 0 },
      { type: 'onGather', slotIdx: 0, amountMilli: 300 }]);
    for (let i = 0; i < 12; i++) {
      draw();
      assert.ok(absorb().every(squeezed => !squeezed), 'no slot squeezes for routine qi');
    }
    assert.deepEqual(cues, []);
    const wheel = run.battle.wheel;
    Object.defineProperty(wheel, 'canUseUltimate', { value: true, configurable: true });
    draw();
    draw();
    assert.deepEqual(cues, [['ready', 40]]);
    assert.ok(view.wheel.readyAge < .2);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});

test('direct taps take the shortest legal path for every slot pair', () => {
  for (let top = 0; top < 5; top++) for (let i = 0; i < 5; i++) {
    const cmd = turnTo(top, i);
    if (top === i) assert.equal(cmd, null);
    else {
      assert.equal(cmd.targetSlotIdx, i);
      assert.equal((top + cmd.teethPassed * cmd.dir + 5) % 5, i);
      assert.ok(cmd.teethPassed === 1 || cmd.teethPassed === 2);
    }
  }
});

test('special cut-in is an opaque masked layer above enemies, world text, stamps and foreground rain', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  try {
    const view = new BattleView({ get: () => Texture.WHITE }, new Run(1), () => {});
    const stage = { width: 393, height: 852, safe: { y: 12, h: 828 }, layout: makeLayout(852) };
    view.stage = stage;
    view.events([{ type: 'onProjectileFire', effect: 'guiyuan' }]);
    for (const us of [70000, 145000, 155000]) {
      view.advanceFeedback(us);
      view.cinematic(stage);
      assert.ok(view.cut.visible);
      assert.equal(view.cut.alpha, 1);
      assert.equal(view.cut.mask, view.cutMask);
      assert.equal(view.cinematicLayer.children[0], view.bars);
      assert.equal(view.cut.parent, view.cinematicLayer);
      assert.equal(view.root.children.at(-1), view.cinematicLayer);
      assert.ok(view.root.getChildIndex(view.world) < view.root.getChildIndex(view.cinematicLayer));
    }
    view.advanceFeedback(20000);
    view.cinematic(stage);
    assert.equal(view.cut.visible, false);
    view.destroy();
  } finally { DOMAdapter.set(adapter); }
});

test('seals mark only hand-released casts and key beats, one at a time, and chip hits merge into one number', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  try {
    const view = new BattleView({ get: () => Texture.WHITE }, new Run(1), () => {});
    view.stage = { layout: makeLayout(780) };
    // The wheel's own casts, a quick clear and kill streaks never stamp.
    view.events([{ type: 'onCast', art: 'bell', tier: 3, castKind: 'auto_base', slotIdx: 0 },
      { type: 'onCast', art: 'stamp', tier: 3, castKind: 'auto_base', slotIdx: 1 },
      { type: 'onCast', art: 'thunder', tier: 3, castKind: 'auto_base', slotIdx: 2 },
      { type: 'waveAdvance', stones: 3 }]);
    assert.equal(view.diagnostics.stamp, null);
    view.events([{ type: 'onCast', art: 'bell', tier: 3, castKind: 'player_manual', slotIdx: 0 }]);
    assert.equal(view.diagnostics.stamp, COPY.arts.bell.verb);
    // Within 1.5 s an equal seal waits; a break is more important and replaces it.
    view.events([{ type: 'onCast', art: 'thunder', tier: 3, castKind: 'player_manual', slotIdx: 2 }]);
    assert.equal(view.diagnostics.stamp, COPY.arts.bell.verb);
    view.events([{ type: 'break', uid: 1 }]);
    assert.equal(view.diagnostics.stamp, COPY.stamps.breakThrough);
    // Three chip hits on one enemy show one number with their total; a 40+ hit elsewhere keeps its own.
    for (let i = 0; i < 3; i++) view.events([{ type: 'hit', src: 'sword', damage: 12, lane: 1, z: .5, uid: 7 }]);
    view.events([{ type: 'hit', src: 'sword', damage: 60, lane: 2, z: .5, uid: 8 }]);
    const shown = view.numbers.filter(n => n.age === 0).map(n => n.text.text);
    assert.deepEqual(shown, ['36', '60']);
    view.destroy();
  } finally { DOMAdapter.set(adapter); }
});

test('bridge projection clears the HUD and round-trips taps from the arch to the gate', () => {
  for (const height of [659, 852]) for (const inset of [0, 44]) {
    const { layout: L, safe } = makeStage({ width: 393, height, capsule: null,
      safeArea: { left: 0, top: inset, right: 393, bottom: height - inset / 2 } });
    assert.ok(L.horizonY >= safe.y + 142 && L.horizonY < safe.y + safe.h * .28);
    const far = project(L, 1, 0);
    assert.equal(far.y, L.horizonY);
    assert.ok(far.s >= .47 && far.s <= .53);
    // The three lanes stay a full small-monster body apart even at the arch.
    assert.ok(project(L, 2, 0).x - far.x >= 54 && far.x - project(L, 0, 0).x >= 54);
    assert.equal(project(L, 1, 1).y, L.lineY);
    assert.ok(project(L, 1, .5).y < (L.horizonY + L.lineY) / 2);
    for (let i = 0; i <= 100; i++) {
      const z = i / 100;
      const p = project(L, 0, z);
      assert.ok(Math.abs(unprojectZ(L, p.y) - z) < 1e-12);
      assert.ok(p.x < L.cx && p.x > safe.x);
      if (i) assert.ok(p.s > project(L, 0, z - .01).s);
    }
  }
});

test('clay interpolates live charge and entrance without changing combat or replaying the fade on knockback', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  const stage = makeStage({ width: 393, height: 659, safeArea: { left: 0, right: 393, top: 0, bottom: 659 }, capsule: null });
  try {
    const run = new Run(5);
    run.apply({ op: 'choose_starter', art: 'sword' });
    run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
    const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
    const draw = dt => view.draw(stage, dt, 0, null, true);
    const sword = view.wheel.items[0];
    draw(0);
    run.step(.25);
    draw(.125);
    assert.equal(sword.shown, 1500);
    assert.equal(run.battle.wheel.slots[0].chargeMilli, 3000);
    draw(.125);
    assert.equal(sword.shown, 3000);

    run.step(.35);
    draw(.01);
    const enemy = run.battle.enemies.at(-1); // the newest arrival is still fading in
    const sprite = view.foes.get(enemy.uid).sprite;
    const start = sprite.width;
    assert.ok(sprite.alpha > 0 && sprite.alpha < .15);
    const hash = run.hash();
    draw(.5);
    assert.equal(run.hash(), hash);
    assert.ok(sprite.width > start);
    enemy.z = 0;
    draw(.01);
    assert.equal(sprite.alpha, 1);
    const hit = view.enemies[0];
    assert.ok(hit.w >= 44 && hit.h >= 44);
    assert.ok(Math.abs(hit.x + hit.w / 2 - sprite.x) < 1e-6);
    // Centred on the body standing above the (padded) foot line.
    assert.ok(Math.abs(hit.y + hit.h / 2 - (sprite.y - sprite.height * sprite.anchor.y / 2)) < 1e-6);
    run.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 2 });
    run.step(.15);
    draw(.125);
    assert.equal(sword.shown, 5800);
    draw(.125);
    assert.equal(sword.shown, 5600);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});

test('all 15 wheel keywords match the artifact and clear adjacent sockets, tier and seal stamps', () => {
  const adapter = mockTextMetrics();
  const view = new WheelView({ get: () => Texture.WHITE });
  const run = new Run(4);
  const colors = { dmg: '#fff5d6', ctrl: '#dffbff', guard: '#e3ffef', buff: '#f5e6ff' };
  try {
    assert.equal(ART_IDS.length, 15);
    for (let i = 0; i < ART_IDS.length; i += 5) {
      const slots = createSlots(ART_IDS.slice(i, i + 5).map(art => ({ art })));
      const { slots: points } = view.draw(portrait, run, 1, .016, 0, null, { preview: slots });
      for (const { art, index } of slots) {
        const { tag, name, badge, seal, shi, stars, mount } = view.items[index];
        const copy = COPY.arts[art];
        assert.equal(name.text, copy.short);
        assert.ok(tag.root.visible);
        assert.equal(tag.text.text, copy.tag);
        assert.equal(tag.text.text.length, 2);
        assert.equal(tag.text.style.fill, colors[copy.tagTone]);
        assert.equal(offerFace({ kind: 'art', id: art }).copy.badge.tag, copy.tag);
        const box = tag.root.getBounds();
        for (const element of [badge, seal, shi, stars, name].filter(node => node.visible)) {
          const b = element.getBounds();
          assert.ok(box.maxX <= b.minX || b.maxX <= box.minX || box.maxY <= b.minY || b.maxY <= box.minY, art);
        }
        if (index === 0) assert.ok(-tag.root.y * mount.scale.y + box.height / 2 < 43);
        for (const p of points.filter(p => p.index !== index)) {
          const dx = Math.max(0, box.minX - p.x, p.x - box.maxX);
          const dy = Math.max(0, box.minY - p.y, p.y - box.maxY);
          assert.ok(Math.hypot(dx, dy) > p.radius, art);
        }
      }
    }
    view.draw(portrait, run, 2, .016, 0, null, { preview: createSlots() });
    assert.ok(view.items.every(item => !item.tag.root.visible));
  } finally {
    view.root.destroy({ children: true });
    DOMAdapter.set(adapter);
  }
});

test('equipment rows, action bar, permanent paged tray and footer fit short and tall portrait safe areas', () => {
  const adapter = mockTextMetrics();
  const root = new Container(), atlas = { get: () => Texture.WHITE };
  const run = new Run(7);
  const bag = [...ART_IDS.slice(0, 6).map((id, index) => ({ kind: 'art', id, index })),
    ...MOD_IDS.map((id, index) => ({ kind: 'mod', id, index }))];
  const slots = createSlots(ART_IDS.slice(-5).map(art => ({ art, mod: MOD_IDS[0] })));
  const inside = (box, outer) => assert.ok(box.x >= outer.x && box.y >= outer.y &&
    box.x + box.w <= outer.x + outer.w && box.y + box.h <= outer.y + outer.h);
  try {
    for (const stage of [portrait, makeStage({ width: 393, height: 852, capsule: null,
      safeArea: { left: 0, top: 0, right: 393, bottom: 852 } })]) {
      const { header, actions, tray, footer, pageSize, slotButtons, bagButtons, footerButtons } = tuneLayout(stage);
      const rows = tuneRows(root, atlas, stage, slots, 3, 3);
      assert.deepEqual(rows.map(row => row.index), [3, 4, 0, 1, 2]);
      assert.equal(actions.h, 40);
      let bottom = stage.safe.y;
      for (const box of [header, ...rows, actions, tray, footer]) {
        inside(box, stage.safe);
        assert.ok(box.y >= bottom);
        bottom = box.y + box.h;
      }
      for (const row of rows) inside(row.detailRect, row);
      for (const group of [slotButtons(slots[0]), slotButtons({ mod: MOD_IDS[0] }), slotButtons({}), bagButtons, footerButtons]) {
        let right = stage.safe.x;
        for (const box of group) {
          inside(box, group === footerButtons ? footer : actions);
          assert.ok(box.x >= right);
          right = box.x + box.w;
        }
      }
      assert.equal(pageSize, stage === portrait ? 4 : 8);
      const shown = [];
      for (let page = 0; page < Math.ceil(bag.length / pageSize); page++) {
        const { prev, next, cards } = bagTray(root, atlas, stage, bag, bag[0], page);
        inside(prev, tray);
        inside(next, tray);
        for (const { rect, item, detailRect } of cards) {
          inside(rect, tray);
          inside(detailRect, rect);
          assert.ok(rect.y >= prev.y + prev.h);
          assert.equal(bagEntry(item, run).badge.tag, item.kind === 'mod' ? COPY.ui.runeLabel : COPY.arts[item.id].tag);
          shown.push(item);
        }
      }
      assert.deepEqual(shown, bag);
      assert.equal(bagTray(root, atlas, stage, [], null, 3).page, 0);
      assert.ok(root.children.some(child => child.text === COPY.ui.bagEmpty));
    }
  } finally {
    root.destroy({ children: true });
    DOMAdapter.set(adapter);
  }
});

test('dantian fields and reflected orbs render and expire without advancing combat in either effects mode', () => {
  const adapter = mockTextMetrics();
  try {
    for (const simple of [false, true]) {
      const run = new Run(5);
      run.apply({ op: 'choose_starter', art: 'sword' });
      run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' });
      run.step(.25);
      const beat = run.battle;
      const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
      view.setEffects(simple);
      const draw = () => view.draw(portrait, .016, 0, null, true);
      for (const key of ['invincible', 'timeStop', 'omniCharge', 'swordDomain']) {
        const field = key + 'Until';
        beat[field] = beat.elapsedMs + 2300;
        const hash = run.hash(), before = beat.elapsedMs;
        draw();
        assert.ok(view.statusPill.visible);
        assert.equal(view.statusPill.text, COPY.statuses[key] + ' 2.3s');
        if (key === 'omniCharge') assert.ok(view.wheel.omni.context.instructions.length >= 15);
        else if (key === 'swordDomain') {
          assert.equal(view.swords.filter(s => s.visible).length, 3);
          assert.equal(view.domains.context.instructions.length, 0, 'no outlined orbit around the sword sprites');
        } else assert.ok(view.domains.context.instructions.length);
        assert.equal(run.hash(), hash);
        assert.equal(beat.elapsedMs, before);
        assert.equal(beat[field], before + 2300);
        beat[field] = before;
        draw();
        assert.equal(view.statusPill.visible, false);
        assert.equal(view.domains.context.instructions.length, 0);
        assert.equal(view.wheel.omni.context.instructions.length, 0);
        assert.ok(view.swords.every(s => !s.visible));
      }
      const shot = Object.freeze({ src: 'qinglian', lane: 1, z: .4, fromLane: 0, fromZ: 1, bornMs: 0, arriveMs: 350 });
      const g = new Graphics();
      view.projectile(g, view.glow, portrait, shot, 200, true);
      assert.ok(g.width > 16 && g.height > 16);
      assert.equal(view.bladeCount, 0);
      g.destroy();
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

function lockScene(simple, mirror = false) {
  const run = new Run(5);
  run.apply({ op: 'choose_starter', art: 'sword' });
  if (mirror) run.state.currentNodeId = 'n10_heartDemon';
  const battle = run.battle = new Battle({ groups: [], puzzle: mirror ? 'heartDemon' : undefined },
    { slots: run.state.slots }, createStreams(5));
  const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
  view.setEffects(simple);
  const draw = (dt, active = true) => {
    const hash = run.hash();
    view.draw(portrait, dt, 0, null, active);
    assert.equal(run.hash(), hash);
  };
  return { run, battle, view, draw };
}

test('clay boss follows the ready, windup, real release and hit stages without changing battle state', () => {
  const adapter = mockTextMetrics();
  try {
    const run = new Run(11);
    const battle = run.battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [] }, createStreams(11));
    const poses = new Map(['walk', 'charge', 'smash', 'hurt'].map(name =>
      [clayPoseFrame('boss', name), new Texture({ source: Texture.WHITE.source })]));
    const view = new BattleView({ get: id => poses.get(id) ?? Texture.WHITE }, run, () => {});
    const boss = battle.spawn('boss', 1);
    const check = name => {
      const hash = run.hash();
      view.draw(portrait, .016, 0, null, true);
      assert.equal(run.hash(), hash);
      assert.equal(view.foes.get(boss.uid).sprite.texture, poses.get(clayPoseFrame('boss', name)));
    };
    const tick = seconds => {
      battle.events.length = 0;
      battle.step(seconds);
      view.events(battle.events);
    };
    check('walk');
    tick(4);
    check('charge');
    tick(2.2);
    assert.equal(battle.events.filter(event => event.type === 'enemyRelease' && event.uid === boss.uid).length, 1);
    check('smash');
    view.events([{ type: 'hit', uid: boss.uid, src: 'sword', damage: 120, lane: boss.lane, z: boss.z, armorBroken: false }]);
    check('hurt');
    view.destroy();
  } finally { DOMAdapter.set(adapter); }
});

test('every clay impact has a bounded runtime sprite in both detail modes, then expires', () => {
  const adapter = mockTextMetrics();
  try {
    const run = new Run(23);
    const textures = new Map(Object.values(CLAY_IMPACTS).map(({ id }) =>
      [id, new Texture({ source: Texture.WHITE.source })]));
    for (const simple of [false, true]) {
      run.battle = new Battle({ groups: [] }, { slots: [] }, createStreams(23));
      const view = new BattleView({ get: id => textures.get(id) ?? Texture.WHITE }, run, () => {});
      view.setEffects(simple);
      for (const [kind, { id }] of Object.entries(CLAY_IMPACTS)) {
        view.effects.burst({ x: 200, y: 330 }, 42, kind, '#ffffff', true, simple);
        view.draw(portrait, .016, 0, null, true);
        assert.equal(view.clayFx.children.filter(sprite => sprite.visible).length, 1);
        assert.equal(view.clayFx.children[0].texture, textures.get(id));
        view.draw(portrait, .7, 0, null, true);
        assert.equal(view.clayFx.children.filter(sprite => sprite.visible).length, 0);
      }
      const visible = () => view.clayFx.children.filter(sprite => sprite.visible).length;
      // Sixteen casts on sixteen spots: the sculpted pieces stop at the per-frame cap.
      for (let i = 0; i < 16; i++) view.effects.burst({ x: 60 + (i % 4) * 70, y: 250 + (i >> 2) * 50 }, 40, 'slash', '#ffffff', false, simple);
      view.draw(portrait, .016, 0, null, true);
      assert.equal(visible(), simple ? 4 : 6);
      view.draw(portrait, .7, 0, null, true);
      // A volley on one spot shares a single piece; per-hit sword and thunder contacts never get one.
      for (let i = 0; i < 8; i++) view.effects.burst({ x: 190, y: 320 }, 40, 'slash', '#ffffff', false, simple);
      view.draw(portrait, .016, 0, null, true);
      assert.equal(visible(), 1);
      view.draw(portrait, .7, 0, null, true);
      for (const [i, kind] of ['slash', 'lightning', 'slash'].entries()) {
        view.effects.burst({ x: 100 + (i && 60), y: 300 }, 30, kind, '#ffffff', false, simple);
      }
      view.draw(portrait, .016, 0, null, true);
      assert.equal(visible(), 0);
      assert.equal(view.diagnostics.impactCount, 2, 'a flurry on one spot shows a single hoop');
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('all three clay boss forms transform at half HP exactly once, without writing simulation state', () => {
  const adapter = mockTextMetrics();
  try {
    for (const kind of CLAY_PHASE_BOSSES) {
      const run = new Run(11);
      const battle = run.battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [] }, createStreams(11));
      const first = new Texture({ source: Texture.WHITE.source });
      const second = new Texture({ source: Texture.WHITE.source });
      const sprites = new Map([[clayPoseFrame(kind, 'walk'), first], [clayPoseFrame(kind, 'walk', true), second]]);
      const view = new BattleView({ get: id => sprites.get(id) ?? Texture.WHITE }, run, () => {});
      const boss = battle.spawn(kind, 1);
      const check = expected => {
        const hash = run.hash();
        view.draw(portrait, .016, 0, null, true);
        assert.equal(run.hash(), hash);
        assert.equal(view.foes.get(boss.uid).sprite.texture, expected);
      };
      boss.hp = boss.maxHp * .51;
      check(first);
      boss.hp = boss.maxHp * .5;
      check(second);
      const firstTransitionAge = view.foes.get(boss.uid).transform;
      boss.hp = boss.maxHp * .72;
      check(second);
      assert.ok(view.foes.get(boss.uid).transform < firstTransitionAge);
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('featured clay motions distinguish falling, digging and rolling; reduced motion keeps a posed frame', () => {
  assert.deepEqual([0, .9, 2, 3, 3.1].map(time => clayPreviewState(time).pose), ['walk', 'charge', 'smash', 'hurt', 'walk']);
  assert.ok(clayMotion('hurt', 1, 1, false, false, 'lanternGhost', .5).lift < 0);
  assert.ok(clayMotion('smash', 1, 1, false, false, 'burrower', .5).lift > 20);
  assert.ok(clayMotion('hurt', 1, 1, false, false, 'fox', .5).rotation < -.2);
  assert.deepEqual(clayMotion('hurt', 1, 1, false, true, 'fox', .5), { shift: 0, lift: 0, rotation: 0, stretch: 0 });
});

test('heavy clay gaits stomp with landing dust; sculpted impacts plant, hover and stay translucent', () => {
  const lifts = Array.from({ length: 90 }, (_, i) => clayMotion('walk', i / 90, 1, false, false, 'boss').lift);
  assert.ok(Math.max(...lifts) > 14 && Math.min(...lifts) === 0, 'the tiger leaves the ground and lands flat');
  let dusty = 0;
  for (let i = 0; i < 200; i++) {
    const dust = clayStepDust('walk', i / 100, 3, 'boss', false, false);
    assert.ok(dust.progress >= 0 && dust.progress < 1);
    if (dust.active) { dusty++; assert.ok(Math.abs(dust.side) === 1); }
  }
  assert.ok(dusty > 10 && dusty < 120);
  for (const args of [['walk', 1, 1, 'crow', false, false], ['charge', 1, 1, 'boss', false, false],
    ['walk', 1, 1, 'boss', true, false], ['walk', 1, 1, 'boss', false, true]]) {
    assert.equal(clayStepDust(...args).active, false);
  }
  const charge = [0, .5, 1].map(p => clayMotion('charge', 2, 1, false, false, 'boss', p).stretch);
  assert.ok(charge[2] > charge[0] && charge[2] <= .15);
  for (const reduced of [false, true]) {
    const sword = clayImpactPose('greatsword', 190, .3, 1, reduced);
    assert.equal(sword.anchorY, .9);
    assert.equal(sword.lift, 0);
    assert.ok(sword.width <= 162);
    assert.ok(clayImpactPose('stamp', 120, .5, 1, reduced).width <= 126);
    for (const size of [20, 60, 140]) {
      const cloud = clayImpactPose('lightning', size, .3, 1, reduced);
      assert.ok(cloud.lift >= 58 && cloud.lift <= 92);
    }
    for (const t of [0, .1, .4]) assert.ok(clayImpactPose('frost', 120, t, 1, reduced).alpha <= .54);
  }
});

test('frozen enemies wear a translucent ice cage and burning lanes roll fire puffs, outside the clay impact pool', () => {
  const adapter = mockTextMetrics();
  try {
    for (const simple of [false, true]) {
      const run = new Run(11);
      const battle = run.battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [] }, createStreams(11));
      const view = new BattleView({ get: () => Texture.WHITE }, run, () => {});
      view.setEffects(simple);
      const foe = battle.spawn('golem', 1);
      foe.z = .5;
      foe.controlledUntil = battle.elapsedMs + 5000;
      const hash = run.hash();
      view.draw(portrait, .016, 0, null, true);
      assert.equal(run.hash(), hash);
      assert.equal(view.iceCages.children.filter(sprite => sprite.visible).length, 1);
      assert.ok(view.iceCages.children[0].alpha <= .46);
      assert.equal(view.clayFx.children.filter(sprite => sprite.visible).length, 0);
      foe.controlledUntil = 0;
      const thawed = run.hash();
      const before = view.effects.activeParticles;
      view.draw(portrait, .016, 0, null, true);
      assert.equal(view.iceCages.children.filter(sprite => sprite.visible).length, 0);
      assert.equal(view.effects.activeParticles > before, !simple);

      view.events([{ type: 'fireField', lanes: [0, 2] }]);
      view.draw(portrait, .1, 0, null, true); // puffs pop in from zero size
      view.draw(portrait, .016, 0, null, true);
      assert.equal(view.firePuffs.children.filter(sprite => sprite.visible).length, simple ? 4 : 6);
      assert.equal(view.clayFx.children.filter(sprite => sprite.visible).length, 0);
      view.draw(portrait, .6, 0, null, true);
      view.draw(portrait, .016, 0, null, true);
      assert.equal(view.firePuffs.children.filter(sprite => sprite.visible).length, 0);
      assert.equal(run.hash(), thawed);
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('selection alone does not reveal HP, hits refresh briefly and then fade even on armored enemies and bosses', () => {
  const adapter = mockTextMetrics();
  try {
    for (const simple of [false, true]) for (const kind of ['crow', 'banner', 'golem', 'boss']) {
      const { battle, view, draw } = lockScene(simple);
      const foe = battle.spawn(kind, 1, .25);
      draw(.4);
      const bars = view.vitals.context.instructions;
      assert.equal(bars.length, 0);
      battle.apply({ op: 'tap_enemy', enemyUid: foe.uid });
      draw(.016);
      assert.equal(view.puzzleMark.context.instructions.length, 0);
      assert.equal(view.vitals.context.instructions.length, 0);
      const hit = () => {
        foe.hp--;
        view.events([{ type: 'hit', uid: foe.uid, src: 'sword', damage: 1, lane: 1, z: foe.z, armorBroken: false }]);
        draw(.016);
        assert.ok(view.vitals.context.instructions.length >= 2);
      };
      hit();
      draw(1);
      draw(.016);
      assert.ok(view.vitals.context.instructions[0].data.style.alpha < 1);
      hit();
      draw(.4);
      assert.equal(view.vitals.context.instructions[0].data.style.alpha, 1);
      draw(.9);
      draw(.016);
      assert.equal(view.vitals.context.instructions.length, 0);
      assert.equal(battle.lockSource, 'manual');
      battle.apply({ op: 'tap_enemy', enemyUid: null });
      assert.notEqual(battle.lockSource, 'manual');
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('wheel feedback changes once per rounded slot and coincides with release in both directions', () => {
  for (const sign of [1, -1]) {
    const drag = new WheelGesture(0, { x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    let ticks = 0;
    for (let i = 1; i <= 190; i++) {
      if (drag.move({ x: sign * i, y: 0 }, i * 12)) ticks++;
    }
    assert.equal(ticks, 2);
    assert.equal(drag.release(2400).teethPassed, ticks);
  }
});

test('393×659 boss markers clear the HUD, silhouettes, HP, windup, skill name and statusPill on flat and notched screens', () => {
  const adapter = mockTextMetrics();
  try {
    const stages = [
      portrait,
      makeStage({ width: 393, height: 659, safeArea: { left: 0, right: 393, top: 47, bottom: 659 }, capsule: null }),
    ];
    const overlaps = (box, rect) =>
      box.maxX > rect.x && box.minX < rect.x + rect.w && box.maxY > rect.y && box.minY < rect.y + rect.h;
    for (const stage of stages) for (const simple of [false, true]) for (const kind of ['boss', 'caveKing', 'heartDemon']) {
      const { battle, view } = lockScene(simple, kind === 'heartDemon');
      const boss = battle.spawn(kind, 1);
      boss.nextActionMs = 10;
      battle.advanceFrame();
      assert.ok(boss.castSkill);
      view.draw(stage, .4, 0, null, true);
      assert.ok(view.castTag.visible);
      assert.equal(view.foes.get(boss.uid).hpTime, 0);
      const hudSecondRowBottom = stage.safe.y + 79;
      const speedBtn = { x: stage.safe.x + stage.safe.w - 64, y: stage.safe.y + 77, w: 64, h: 44 };
      const statusTop = stage.layout.lineY - 56;
      for (const z of [0, .36, .43]) for (const lane of [0, 1, 2]) {
        Object.assign(boss, { z, lane });
        view.events([{ type: 'hit', uid: boss.uid, src: 'sword', damage: 1, lane, z, armorBroken: false }]);
        for (const dt of [0, .11, .25]) {
          view.draw(stage, dt, 0, null, true);
          assert.ok(view.castTag.visible);
          assert.equal(view.castTag.text, COPY.bossSkills[boss.castSkill].name);
          const bars = view.vitals.getBounds();
          const hp = view.vitals.getBounds().minY + 1;
          const castY = view.castTag.y + view.world.y - 14;
          assert.ok(bars.minY >= hudSecondRowBottom);
          assert.ok(bars.maxY <= statusTop);
          assert.ok(!overlaps(bars, speedBtn));
          assert.ok(Math.abs(castY - hp - 9) < .01);
          if (kind === 'heartDemon') {
            assert.ok(view.shades.children.some(icon => icon.visible));
            assert.ok(view.shades.getBounds().maxY < bars.minY);
          }
        }
      }
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

function monsterScene(kind, z, atlas = { get: () => Texture.WHITE }, seed = 11) {
  const run = new Run(seed);
  const battle = run.battle = new Battle({ groups: [], minMs: 60_000 }, { slots: [] }, createStreams(seed));
  const view = new BattleView(atlas, run, () => {});
  const enemy = battle.spawn(kind, 1, z);
  const draw = (dt = 1 / 60) => {
    const hash = run.hash();
    view.draw(portrait, dt, 0, null, true);
    assert.equal(run.hash(), hash);
    return view.foes.get(enemy.uid).sprite;
  };
  return { run, battle, view, enemy, draw };
}
const range = values => Math.max(...values) - Math.min(...values);

test('393×659: every monster near the HUD still visibly hops; the clamp never cancels the jump', () => {
  const adapter = mockTextMetrics();
  try {
    for (const [kind, z] of [['boss', .43], ['caveKing', .4], ['heartDemon', .36], ['golem', .05], ['fox', .05],
      ['crow', .05], ['furnace', .05], ['banner', .2], ['bat', .05]]) {
      const { view, draw } = monsterScene(kind, z);
      draw(.5); // finish the pop-in entrance
      const ys = Array.from({ length: 90 }, () => draw().y);
      assert.ok(range(ys) > 4, `${kind} hops ${range(ys).toFixed(1)}px at z=${z}`);
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('single-frame mobs act every pose procedurally; low-spec keeps the hop, reduced motion stills it', () => {
  const adapter = mockTextMetrics();
  try {
    for (const kind of ['crow', 'fox', 'golem', 'banner', 'furnace']) {
      const walk = new Texture({ source: Texture.WHITE.source });
      for (const pose of ['walk', 'charge', 'smash', 'hurt']) {
        assert.equal(clayTextureId(kind, pose), clayPoseFrame(kind, 'walk'));
        const step = [.2, .5, .8].map(p => clayMotion(pose, 1.3, 2, false, false, kind, p));
        assert.ok(step.some(m => Math.abs(m.lift) + Math.abs(m.shift) + Math.abs(m.rotation) + Math.abs(m.stretch) +
          Math.abs(m.reach ?? 0) > .01), `${kind} ${pose} moves`);
      }
      for (const [simple, reduced] of [[false, false], [true, false], [false, true]]) {
        const { view, draw } = monsterScene(kind, .5, { get: id => id === clayPoseFrame(kind, 'walk') ? walk : Texture.WHITE });
        view.setEffects(simple);
        view.setReducedMotion(reduced);
        draw(.5);
        const frames = Array.from({ length: 60 }, () => { const s = draw(); return [s.y, s.rotation, s.texture]; });
        assert.ok(frames.every(([, , texture]) => texture === walk));
        const moving = range(frames.map(f => f[0])) + range(frames.map(f => f[1]));
        if (reduced) assert.equal(moving, 0, `${kind} is still under prefers-reduced-motion`);
        else assert.ok(moving > 1, `${kind} animates (simple=${simple})`);
        view.destroy();
      }
    }
    assert.deepEqual(clayMotion('walk', 1, 1, false, true, 'boss'), { shift: 0, lift: 0, rotation: 0, stretch: 0 });
  } finally { DOMAdapter.set(adapter); }
});

test('a broken boss staggers in its dizzy hurt pose without an ice cage; a pearl freeze wears the cage', () => {
  const adapter = mockTextMetrics();
  try {
    const poses = new Map(['walk', 'charge', 'smash', 'hurt'].map(name =>
      [clayPoseFrame('boss', name), new Texture({ source: Texture.WHITE.source })]));
    const atlas = { get: id => poses.get(id) ?? Texture.WHITE };
    for (const pearl of [false, true]) {
      const { run, battle, view, enemy: boss, draw } = monsterScene('boss', .43, atlas);
      boss.nextActionMs = battle.elapsedMs + 10;
      battle.advanceFrame();
      assert.ok(boss.breakUntil > battle.elapsedMs);
      draw(.5);
      battle.events.length = 0;
      battle.completeBreak(boss);
      assert.ok(boss.controlledUntil > battle.elapsedMs);
      const events = [...battle.events];
      if (pearl) events.push({ type: 'hit', uid: boss.uid, src: 'pearl', damage: 0, lane: boss.lane, z: boss.z, armorBroken: false });
      const hash = run.hash();
      view.events(events);
      assert.equal(run.hash(), hash);
      const ys = [];
      for (let i = 0; i < 6; i++) {
        battle.elapsedMs += 100; // the stagger follows battle time
        const sprite = draw(.1);
        ys.push(sprite.y);
        const cages = view.iceCages.children.filter(cage => cage.visible).length;
        if (pearl) {
          assert.equal(cages, 1);
          assert.equal(sprite.texture, poses.get(clayPoseFrame('boss', 'walk')));
        } else {
          assert.equal(cages, 0, 'no ice block over a broken boss');
          assert.equal(sprite.texture, poses.get(clayPoseFrame('boss', 'hurt')));
          assert.equal(sprite.tint, 0xffffff);
        }
      }
      if (!pearl) assert.ok(range(ys) > 8, 'the break launches and bounces the boss');
      else assert.equal(range(ys.slice(2)), 0, 'the frozen boss holds still once the hit squeeze settles');
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('light hits never cancel a boss charge or smash; only heavy hits swap to the hurt pose', () => {
  const adapter = mockTextMetrics();
  try {
    const poses = new Map(['walk', 'charge', 'smash', 'hurt'].map(name =>
      [clayPoseFrame('boss', name), new Texture({ source: Texture.WHITE.source })]));
    const { battle, view, enemy: boss, draw } = monsterScene('boss', .43, { get: id => poses.get(id) ?? Texture.WHITE });
    const light = () => ({ type: 'hit', uid: boss.uid, src: 'sword', damage: 24, lane: boss.lane, z: boss.z, armorBroken: false });
    const tick = seconds => { battle.events.length = 0; battle.step(seconds); view.events(battle.events); };
    tick(4);
    for (let i = 0; i < 8; i++) {
      view.events([light()]);
      assert.equal(draw(.03).texture, poses.get(clayPoseFrame('boss', 'charge')));
    }
    tick(2.2);
    const release = battle.events.find(event => event.type === 'enemyRelease' && event.uid === boss.uid);
    assert.equal(release?.skill, 'mountainWave');
    for (let i = 0; i < 4; i++) {
      view.events([light()]);
      assert.equal(draw(.03).texture, poses.get(clayPoseFrame('boss', 'smash')));
    }
    view.events([{ ...light(), damage: 140 }]);
    assert.equal(draw(.016).texture, poses.get(clayPoseFrame('boss', 'hurt')));
    view.destroy();
  } finally { DOMAdapter.set(adapter); }
});

test('summoned squads pop in from zero through rune portals, staggered, with presentation-only spawn metadata', () => {
  const adapter = mockTextMetrics();
  try {
    const plain = new Battle({ groups: [], minMs: 60_000 }, { slots: [] }, createStreams(11));
    const plainBoss = plain.spawn('boss', 1, .43);
    plain.castBossSkill(plainBoss, 'rockFortify');
    const { run, battle, view, enemy: boss, draw } = monsterScene('boss', .43);
    draw(.5);
    battle.events.length = 0;
    battle.castBossSkill(boss, 'rockFortify');
    assert.equal(stateHash(battle.snapshot()), stateHash(plain.snapshot()), 'metadata never touches the simulation');
    const spawns = battle.events.filter(event => event.type === 'spawn');
    assert.equal(spawns.length, 4);
    for (const event of spawns) assert.deepEqual([event.source, event.summonerUid, event.skill], ['boss', boss.uid, 'rockFortify']);
    const summoned = spawns.map(event => battle.enemies.find(enemy => enemy.uid === event.uid));
    assert.ok(summoned.some(enemy => enemy.z >= .06), 'squads can land deep in the field');
    view.events(battle.events);
    const hash = run.hash();
    draw(.01);
    assert.equal(run.hash(), hash);
    const entrances = summoned.map(enemy => view.foes.get(enemy.uid).entrance);
    assert.ok(entrances.every(e => e < .2), 'no arrival skips its entrance');
    for (let i = 1; i < entrances.length; i++) assert.ok(entrances[i] < entrances[i - 1], 'squad members land one after another');
    assert.ok(summoned.every(enemy => view.foes.get(enemy.uid).sprite.alpha < 1));
    assert.equal(view.portals.length, 4);
    for (let i = 0; i < 40; i++) draw(1 / 60);
    assert.ok(summoned.every(enemy => view.foes.get(enemy.uid).entrance === 1 && view.foes.get(enemy.uid).sprite.alpha === 1));
    draw(.5);
    assert.equal(view.portals.length, 0);
    assert.equal(run.hash(), hash);
    view.destroy();
  } finally { DOMAdapter.set(adapter); }
});

test('all six boss skills release their signature visuals within the particle budget, headless and hash-stable', () => {
  const adapter = mockTextMetrics();
  try {
    for (const simple of [false, true]) for (const skill of ['mountainWave', 'rockFortify', 'venomVolley', 'demonBanner', 'soulRend', 'tribulationOrb']) {
      const kind = skill === 'mountainWave' || skill === 'rockFortify' ? 'boss' : skill === 'venomVolley' || skill === 'demonBanner' ? 'caveKing' : 'heartDemon';
      const { run, battle, view, enemy: boss, draw } = monsterScene(kind, .4);
      view.setEffects(simple);
      draw(.5);
      Object.assign(boss, { castSkill: skill, castStartMs: battle.elapsedMs - 2000, breakUntil: battle.elapsedMs + 10 });
      battle.events.length = 0;
      battle.step(.05);
      const release = battle.events.find(event => event.type === 'enemyRelease');
      assert.equal(release?.skill, skill);
      view.events(battle.events);
      for (let i = 0; i < 20; i++) {
        const hash = run.hash();
        view.draw(portrait, .05, 0, null, true);
        assert.equal(run.hash(), hash);
        assert.ok(view.effects.activeParticles <= 156 && view.effects.activeImpacts <= 32);
        assert.ok(view.budget.take(0) === 0 && view.budget.left >= 0);
      }
      assert.equal(view.skillFx.length, 0, 'skill visuals expire');
      view.destroy();
    }
  } finally { DOMAdapter.set(adapter); }
});

test('a one-slot sweep through six o’clock follows the rim in both directions', () => {
  for (const sign of [-1, 1]) {
    const at = t => ({ x: sign * 79 * Math.sin(2.70 + t), y: -79 * Math.cos(2.70 + t) });
    const drag = new WheelGesture(0, { x: 0, y: 0 }, at(0), 0);
    for (let i = 1; i <= 37; i++) drag.move(at(i * .04), i * 16);
    assert.equal(drag.release(600).dir, -sign);
    assert.equal(drag.release(600).teethPassed, 1);
  }
});

test('rune shields stay a compact row of clay beads without an orbit or a frame', () => {
  const g = new Graphics();
  for (const layers of [1, 2, 3]) {
    runeShield(g.clear(), 90, 150, 36, layers, 1);
    assert.ok(g.height <= 8 && g.width <= 26);
    assert.equal(g.context.instructions.length, 3 * layers);
    assert.ok(g.context.instructions.every(i => i.action === 'fill'));
  }
  g.destroy();
});

function startedRun(profile) {
  const run = new Run(7, { profile });
  if (run.state.phase === 'lot') assert.ok(run.apply({ op: 'draw_lot' }));
  assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
  assert.ok(run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
  return run;
}

test('the first fight teaches in order: turn the wheel, then the red seal, then the dantian', () => {
  const hints = COPY.hints;
  const run = startedRun();
  const wheel = run.battle.wheel;
  const red = wheel.slots.find(slot => slot.art === 'greatsword');
  assert.ok(isOpeningLesson(run));
  assert.equal(battleHelp(run, 1), '', 'the opening banner owns the first seconds');
  assert.equal(battleHelp(run, 3), hints.rotate);
  // A full seal and a full dantian still wait behind the first turn of the wheel.
  red.chargeMilli = slotCap(red);
  wheel.dantianMilli = WHEEL_PHYSICS.DANTIAN_CAP;
  assert.ok(wheel.canRelease(red.index));
  assert.equal(battleHelp(run, 30), hints.rotate);
  assert.ok(run.apply({ op: 'drag', dir: 1, teethPassed: 1, targetSlotIdx: (wheel.top + 1) % 5 }));
  assert.ok(hasRotated(run));
  assert.equal(battleHelp(run, 30), wheel.canUseUltimate ? hints.dantian : hints.manual);
  wheel.dantianMilli = 0;
  assert.equal(battleHelp(run, 30), hints.manual);
  red.chargeMilli = 0;
  assert.equal(battleHelp(run, 5), hints.sanxiuDraw);
  assert.equal(battleHelp(run, 30), '');

  // From the second run on the entry-level lines never show, turned or not.
  const profile = createProfile();
  settleProfile(profile, false);
  const veteran = startedRun(profile);
  assert.ok(!isOpeningLesson(veteran));
  for (const clock of [3, 8, 14, 30]) assert.equal(battleHelp(veteran, clock), '');
  const seal = veteran.battle.wheel.slots.find(slot => slot.art === 'greatsword');
  seal.chargeMilli = slotCap(seal);
  assert.equal(battleHelp(veteran, 3), hints.manual);
});

test('the thumb-swipe demo is flat clay dots on the outer teeth and leaves with the first turn', () => {
  const layer = new Container();
  const L = portrait.layout, center = { x: L.cx, y: L.wheelY };
  for (const clock of [0, .4, .9, 1.4, 7]) {
    swipeDemo(layer, true, center, L, clock);
    assert.equal(layer.children.length, 1);
    const g = layer.children[0];
    assert.ok(g.context.instructions.every(i => i.action === 'fill'), 'no outline strokes');
    const b = g.getLocalBounds();
    const reach = L.ringR + L.slotR + 16;
    assert.ok(b.maxX - center.x <= reach && center.y - b.minY <= reach && b.maxY <= center.y && b.minX >= center.x - 16,
      'stays on the upper-right rim of the wheel');
  }
  swipeDemo(layer, false, center, L, 2);
  assert.equal(layer.children.length, 0);
});

test('settlement at 393×659: three stats, one suggestion, a big replay button, and nothing under the buttons', () => {
  const adapter = mockTextMetrics();
  const atlas = { get: () => Texture.WHITE };
  const draw = (run, dao) => {
    const root = new Container(), buttons = [];
    const sheet = settlementScreen(root, atlas, portrait, run, { kills: 12, combo: 5, casts: 2, dantian: 1 },
      (id, title, rect, _action, primary = true) => buttons.push({ id, title, primary, ...rect }), () => {}, () => {}, dao);
    const texts = [];
    const walk = node => { if (typeof node.text === 'string') texts.push(node); node.children?.forEach(walk); };
    walk(root);
    return { sheet, buttons, texts, words: texts.map(t => t.text) };
  };
  try {
    const lost = new Run(4);
    assert.ok(lost.apply({ op: 'choose_starter', art: 'sword' }));
    assert.ok(lost.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
    lost.step(70);
    // The very first fight of a first run cannot be lost (gate floor), so the idle run falls at step two.
    assert.equal(lost.state.settlement, null);
    assert.ok(lost.apply({ op: 'skip' }));
    assert.ok(lost.apply({ op: 'choose_node', targetNodeId: 'n2a_crowTide' }));
    lost.step(90);
    assert.equal(lost.state.settlement.won, false);
    const view = draw(lost);
    assert.equal(view.sheet.diagnoses.length, 1);
    assert.ok(lost.state.settlement.diagnoses.length > 1, 'the kernel still reports every diagnosis');
    assert.ok(view.words.includes(view.sheet.diagnoses[0]));
    assert.ok(view.words.includes('止步第一幕第 2 步 · 距首领 5 步'));
    assert.doesNotMatch(view.sheet.diagnoses[0], /\s/, 'no space for the wrap to break a number off at');
    for (const gone of ['破封次数', '溢出灵力', '丹田绝技']) assert.ok(!view.words.includes(gone), gone);
    for (const kept of Object.values(COPY.ui.stats)) assert.ok(view.words.includes(kept), kept);
    assert.equal(view.sheet.unlocks.length, 5);
    // 构筑称号与本趟出力条：没成套给提示语，出力来源写出名字和占比。
    assert.equal(view.sheet.build, COPY.build.titleNone);
    for (const shown of [view.sheet.build, COPY.build.hintNone, COPY.build.shareRun]) assert.ok(view.words.includes(shown), shown);
    assert.ok(view.sheet.shares.length >= 1 && view.sheet.shares.every(name => view.words.some(text => text.startsWith(name + ' '))));
    assert.ok(view.words.some(text => text.startsWith('下一趟解锁：')));
    const again = view.buttons.find(b => b.id === 'again'), home = view.buttons.find(b => b.id === 'title');
    assert.ok(again.primary && !home.primary);
    assert.ok(again.w > home.w * 2 && again.h > home.h && again.h >= 50);
    const top = Math.min(...view.buttons.map(b => b.y));
    for (const text of view.texts) {
      const bottom = text.y + text.height * (1 - text.anchor.y);
      assert.ok(bottom <= top + .5, `"${text.text}" ends at ${bottom}, buttons start at ${top}`);
    }
    for (const b of view.buttons) {
      assert.ok(b.h >= 44 && b.x >= portrait.safe.x && b.x + b.w <= portrait.safe.x + portrait.safe.w + .1 &&
        b.y + b.h <= portrait.safe.y + portrait.safe.h + .1, b.id);
    }

    // A legacy-sized batch (every unlock at once) is listed in three rows at most, with the rest counted.
    lost.state.settlement.unlocks = { lots: [...ALL_UNLOCKS.lots], mods: [...ALL_UNLOCKS.mods],
      relics: [...ALL_UNLOCKS.relics], arts: [...ALL_UNLOCKS.arts], shortShare: true };
    for (const dao of [undefined, { start() {}, board() {} }]) {
      const big = draw(lost, dao);
      assert.equal(big.sheet.unlocks.length, 23);
      const more = big.words.find(text => /^等 \d+ 项$/.test(text));
      assert.ok(more, 'the overflow is counted, not cut off');
      const listed = big.sheet.unlocks.filter(name => big.words.includes(name)).length;
      assert.equal(listed + Number(more.match(/\d+/)[0]), 23);
      assert.ok(listed >= 11 && listed <= 17, `${listed} cells in at most three rows`);
      const first = Math.min(...big.buttons.map(b => b.y));
      for (const text of big.texts) assert.ok(text.y + text.height * (1 - text.anchor.y) <= first + .5, text.text);
    }
  } finally { DOMAdapter.set(adapter); }
});

test('the starter picker drops the identical tier-cap tag and shows the drawn lot from run two', () => {
  const adapter = mockTextMetrics();
  useMaterials({ get: () => Texture.WHITE });
  try {
    for (const art of ['sword', 'fire', 'bell']) assert.equal(starterFace(art).copy.tag, undefined);
    const words = run => {
      const root = new Container(), texts = [];
      const view = starterScreen(root, { get: () => Texture.WHITE }, portrait, run, 'sword');
      const walk = node => { if (typeof node.text === 'string') texts.push(node.text); node.children?.forEach(walk); };
      walk(root);
      for (const item of view.items) {
        assert.ok(item.rect.y + item.rect.h + 46 + 50 <= portrait.bottom + .5, 'the confirm button fits under the cards');
      }
      return { texts, view };
    };
    const first = words(new Run(7));
    assert.equal(first.view.motion, undefined);
    assert.ok(!first.texts.some(text => text.includes('品阶上限') || text.includes(COPY.ui.lotDrawn)));
    const profile = createProfile();
    settleProfile(profile, false);
    const second = new Run(7, { profile });
    assert.ok(second.apply({ op: 'draw_lot' }));
    const shown = words(second);
    const lot = COPY.lots[second.state.omenId];
    assert.ok(shown.texts.includes(`${COPY.ui.lotDrawn} · ${lot.name}`) && shown.texts.includes(lot.desc));
    for (const t of [0, .2, .4, 2]) shown.view.motion(t);
  } finally {
    useMaterials(undefined);
    DOMAdapter.set(adapter);
  }
});

test('first-run map hides the tribulation clouds until act three or a pact changes them', () => {
  const run = new Run(7);
  assert.equal(cloudsMatter(run), false);
  run.state.worldState.tribulationClouds++;
  assert.equal(cloudsMatter(run), true);
  run.state.worldState.tribulationClouds--;
  run.state.actIndex = 3;
  assert.equal(cloudsMatter(run), true);
  const profile = createProfile();
  settleProfile(profile, false);
  assert.equal(cloudsMatter(new Run(7, { profile })), true);
  for (const id of ['n1_firstFight', 'n1_batRaid']) assert.doesNotMatch(COPY.nodes[id].intro, /可选/);
});
