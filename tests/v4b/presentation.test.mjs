import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMAdapter, Graphics, Texture } from 'pixi.js';
import { createSlots, tierStep } from '../../build/v4b/core/slots.js';
import { slotEffect } from '../../build/v4b/game/copy.js';
import { BattleView } from '../../build/v4b/game/battle-view.js';
import { makeLayout } from '../../build/v4b/ui/layout.js';
import { ImpactField, ParticleBudget } from '../../build/v4b/render/effects.js';

test('top label shows completed tier and progress within the next tier, including capacity mods', () => {
  for (const mod of [null, 'abyss', 'shallow']) {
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
  const kinds = ['ring', 'slash', 'greatsword', 'lightning', 'bell', 'fire', 'frost'];
  for (const simple of [false, true]) {
    const field = new ImpactField();
    const ink = new Graphics(), glow = new Graphics();
    for (let i = 0; i < 70; i++) field.burst({ x: 200, y: 380 }, 80, kinds[i % kinds.length], '#ffeeaa', true, simple);
    assert.equal(field.activeImpacts, 32);
    assert.equal(field.activeParticles, simple ? 0 : 156);
    for (let i = 0; i < 60; i++) field.draw(ink.clear(), glow.clear(), .02, 120, simple);
    assert.equal(field.activeImpacts, 0);
    assert.equal(field.activeParticles, 0);
    ink.destroy();
    glow.destroy();
  }
});

test('particle reservations cap pooled and procedural particles together', () => {
  const budget = new ParticleBudget();
  budget.reset(156 + 18 + 24 + 27);
  assert.equal(budget.take(36), 36);
  assert.equal(budget.take(100), 39);
  assert.equal(budget.take(1), 0);
});

test('a full heavy sword emits 28 shards, 22 dust and 12 sparks, without a ground sigil', () => {
  const field = new ImpactField();
  field.burst({ x: 100, y: 200 }, 190, 'greatsword', '#fff', true, false);
  assert.equal(field.activeParticles, 62);
});

test('contact, sound, vibration and stop share one clock for all sword tiers and the ultimate', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  try {
    const cues = [];
    const view = new BattleView({ get: () => Texture.WHITE }, { state: { actIndex: 1, frame: 0 } },
      (sound, _heavy, ms) => cues.push([sound, ms]));
    view.stage = { layout: makeLayout(780) };
    for (const tier of [1, 2, 3]) {
      view.freeze = 0;
      cues.length = 0;
      view.events([{ type: 'onCast', art: 'greatsword', tier, castKind: 'player_manual', slotIdx: 0 },
        { type: 'hit', src: 'greatsword', damage: 180, lane: 1, z: .5, uid: 1, armorBroken: true }]);
      view.advanceFeedback(259999);
      assert.deepEqual(cues, [['seal', 25]]);
      assert.equal(view.freeze, 0);
      assert.equal(view.nextBeat, 1);
      view.advanceFeedback(1);
      assert.deepEqual(cues[1], ['greatsword', 30 + tier * 25]);
      assert.equal(view.freeze, [0, .08, .12, .2][tier]);
      assert.equal(view.diagnostics.impactCount, tier);
    }
    view.freeze = 0;
    cues.length = 0;
    view.events([{ type: 'onProjectileFire', effect: 'guiyuan' }]);
    assert.equal(view.freeze, .55);
    view.freeze = 0;
    view.advanceFeedback(90000);
    assert.equal(view.nextBeat, 460000);
    view.advanceFeedback(459999);
    assert.deepEqual(cues, [['seal', 40], ['drum', 60]]);
    view.advanceFeedback(1);
    assert.equal(view.freeze, .16);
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
    const view = new BattleView({ get: () => Texture.WHITE }, { state: { actIndex: 1, frame: 0 } }, () => {});
    view.stage = { layout: makeLayout(780) };
    const hit = { type: 'hit', src: 'sword', damage: 32, lane: 1, z: .55, uid: 1 };
    view.events(Array(8).fill(hit));
    assert.equal(view.numbers.filter(n => n.age === 0).length, 1);
    assert.equal(view.freeze, 0);
    view.events(Array(8).fill({ ...hit, damage: 230 }));
    assert.equal(view.numbers.filter(n => n.age === 0 && n.heavy).length, 1);
    assert.equal(view.trauma, .39);
    assert.equal(view.freeze, .09);
    view.setEffects(true);
    view.events([{ ...hit, z: .1 }]);
    assert.equal(view.numbers.filter(n => n.age === 0).length, 2);
    view.destroy();
  } finally {
    DOMAdapter.set(adapter);
  }
});
