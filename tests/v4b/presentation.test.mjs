import assert from 'node:assert/strict';
import test from 'node:test';
import { Graphics } from 'pixi.js';
import { createSlots, tierStep } from '../../build/v4b/core/slots.js';
import { slotEffect } from '../../build/v4b/game/copy.js';
import { ImpactField } from '../../build/v4b/render/effects.js';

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
    assert.equal(field.activeParticles, simple ? 0 : 112);
    for (let i = 0; i < 60; i++) field.draw(ink.clear(), glow.clear(), .02, 120, simple);
    assert.equal(field.activeImpacts, 0);
    assert.equal(field.activeParticles, 0);
    ink.destroy();
    glow.destroy();
  }
});
