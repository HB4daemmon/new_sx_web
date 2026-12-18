import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, hashState, throwNow } from '../../build/v5/core/index.js';
import { DEFAULT_BOOK } from '../../build/v5/meta/index.js';
import { Battle } from '../../build/v5/game/battle.js';
import { battleHelp, lessonFor } from '../../build/v5/game/onboarding.js';
import { makeStage } from '../../build/v5/game/layout.js';
import { feedback } from '../../build/v5/game/feedback.js';
import { ImpactField } from '../../build/v5/render/effects.js';

test('安全区、胶囊、窄屏和横屏下，场景和墨线始终按同一比例居中', () => {
  for (const [width, height] of [[320, 568], [393, 659], [430, 932], [844, 390]]) {
    const safeArea = { left: 8, right: width - 12, top: 22, bottom: height - 21 };
    const { safe, scale } = makeStage({ width, height, safeArea, capsule: { bottom: 64 } });
    assert.ok(safe.x >= safeArea.left - .01 && safe.x + safe.w <= safeArea.right + .01);
    assert.ok(safe.y >= 63.99 && safe.y + safe.h <= safeArea.bottom + .01);
    assert.equal(safe.w, 393 * scale);
    assert.equal(safe.h, 659 * scale);
  }
});

test('首关和破甲引导只在未通关时出现，取消和真实预演优先', () => {
  const a = createGame({ level: DEFAULT_BOOK['c1-01'], seed: 1 });
  const first = lessonFor(a.level.id, false);
  assert.match(battleHelp(a, first, 'drag', false), /向上拖动/);
  assert.match(battleHelp(a, first, 'tap', false), /按住妖怪/);
  assert.equal(battleHelp(a, lessonFor(a.level.id, true), 'drag', false), '');
  const b = createGame({ level: DEFAULT_BOOK['c1-03'], seed: 3 });
  const lesson = lessonFor(b.level.id, false);
  assert.match(battleHelp(b, lesson, 'drag', false), /鸦.*石傀.*破甲/);
  assert.match(battleHelp(b, lesson, 'drag', false, { line: { brokenShields: [1] } }), /能破甲.*松手/);
  assert.equal(battleHelp(b, lesson, 'drag', false, { cancel: true }), '松手取消');
  assert.equal(lessonFor('c1-03', true), undefined);
  assert.equal(lessonFor('c1-02', false), undefined);
});

test('1.5 倍速、顿帧及命中回调不改出手结果，重复落点共用一件黏土特效', () => {
  const config = { level: DEFAULT_BOOK['c1-01'], items: ['gourd'], seed: 1 };
  const events = [], b = new Battle(createGame(config), f => events.push(f.k));
  const control = createGame(config);
  throwNow(control, -5);
  b.fire(-5, false);
  let frozen = false;
  for (let i = 0; b.busy && i < 140; i++) {
    const before = b.shot?.t;
    b.tick(1.5 / 60);
    if (before > 0 && b.shot?.t === before && b.shake > 0) frozen = true;
  }
  assert.ok(frozen && events.includes('boom'));
  assert.equal(hashState(b.state), hashState(control));
  const impacts = new ImpactField();
  for (let i = 0; i < 30; i++) impacts.burst({ x: 10, y: 10 }, 58, 'fire', true, false);
  assert.equal(impacts.activeImpacts, 2);
  assert.equal(impacts.activeParticles, 7);
});

test('音效先用采样，缺采样走平台提示音。静音和震动开关分别生效', () => {
  const calls = [], settings = { sfx: true, shake: 2 };
  const fx = feedback({ audio: {
    playSample: sound => sound === 'fire', playCue: sound => calls.push(sound),
    music: track => calls.push(track), duck: ms => calls.push(ms),
  }, vibrate: type => calls.push(type) }, settings);
  fx.music('title'); fx.music('play'); fx.music('draft');
  fx.play('fire'); fx.play('ultimate', 82); fx.play('hit', 12);
  assert.deepEqual(calls, ['roam', 'battle', 'rest', 700, 'ultimate', 'heavy', 'hit']);
  settings.sfx = false; settings.shake = 0;
  fx.music('play'); fx.play('bell', 120);
  assert.equal(calls.length, 8);
  assert.equal(calls[7], null);
});
