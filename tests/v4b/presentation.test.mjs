import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMAdapter, Graphics, Texture } from 'pixi.js';
import { Run } from '../../build/v4b/core/run.js';
import { setTheme } from '../../build/v4b/ui/theme.js';
import { createSlots, tierStep } from '../../build/v4b/core/slots.js';
import { WheelGesture, turnTo } from '../../build/v4b/game/gesture.js';
import { slotEffect } from '../../build/v4b/game/copy.js';
import { BattleView } from '../../build/v4b/game/battle-view.js';
import { makeStage } from '../../build/v4b/game/layout.js';
import { makeLayout, project, unprojectZ } from '../../build/v4b/ui/layout.js';
import { ImpactField, ParticleBudget } from '../../build/v4b/render/effects.js';

test('held slot detail shows completed tier and progress within the next tier, including capacity mods', () => {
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
      assert.equal(view.freeze, [0, .04, .068, .105][tier]);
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
    const view = new BattleView({ get: () => Texture.WHITE }, { state: { actIndex: 1, frame: 0 } }, () => {});
    view.stage = { layout: makeLayout(780) };
    const hit = { type: 'hit', src: 'sword', damage: 32, lane: 1, z: .55, uid: 1 };
    view.events(Array(8).fill(hit));
    assert.equal(view.numbers.filter(n => n.age === 0).length, 1);
    assert.equal(view.freeze, 0);
    view.events(Array(8).fill({ ...hit, damage: 230 }));
    assert.equal(view.numbers.filter(n => n.age === 0 && n.heavy).length, 1);
    assert.equal(view.trauma, .39);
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
    const view = new BattleView({ get: () => Texture.WHITE }, { state: { actIndex: 1, frame: 0 } }, () => {});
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

test('bridge projection clears the HUD and round-trips taps from the arch to the gate', () => {
  for (const height of [659, 852]) for (const inset of [0, 44]) {
    const { layout: L, safe } = makeStage({ width: 393, height, capsule: null,
      safeArea: { left: 0, top: inset, right: 393, bottom: height - inset / 2 } });
    assert.ok(L.horizonY >= safe.y + 142 && L.horizonY < safe.y + safe.h * .28);
    const far = project(L, 1, 0);
    assert.equal(far.y, L.horizonY);
    assert.ok(far.s >= .38 && far.s <= .44);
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

test('both themes interpolate live charge and entrance without changing combat or replaying the fade on knockback', () => {
  const adapter = DOMAdapter.get();
  DOMAdapter.set({ ...adapter, createCanvas: () => ({ getContext: () => null }) });
  const stage = makeStage({ width: 393, height: 659, safeArea: { left: 0, right: 393, top: 0, bottom: 659 }, capsule: null });
  try {
    for (const theme of ['cartoon', 'clay']) {
      setTheme(theme);
      const run = new Run(5);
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
      const enemy = run.battle.enemies[0];
      const sprite = view.foes.get(enemy.uid).sprite;
      const start = sprite.width;
      assert.ok(sprite.alpha > 0 && sprite.alpha < .1);
      const hash = run.hash();
      draw(.5);
      assert.equal(run.hash(), hash);
      assert.ok(sprite.width > start);
      enemy.z = 0;
      draw(.01);
      assert.equal(sprite.alpha, 1);
      const hit = view.enemies[0];
      assert.ok(hit.w >= 44 && hit.h >= 44);
      assert.equal(hit.x + hit.w / 2, sprite.x);
      assert.equal(hit.y + hit.h / 2, sprite.y - sprite.height / 2);
      run.apply({ op: 'drag', dir: 1, teethPassed: 2, targetSlotIdx: 2 });
      run.step(.15);
      draw(.125);
      assert.equal(sword.shown, 5400);
      draw(.125);
      assert.equal(sword.shown, 4800);
      view.destroy();
    }
  } finally {
    setTheme('cartoon');
    DOMAdapter.set(adapter);
  }
});
