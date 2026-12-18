import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../build/v5/core/index.js';
import { Battle, Gesture, project } from '../../build/v5/game/battle.js';

const config = { level: C.LEVELS.first, seed: 1 };

test('软吸预览不污染实战，拖回、下滑取消和点妖切位', () => {
  const s = C.createGame(config);
  const hash = C.hashState(s);
  const g = new Gesture(1, { x: 180, y: 450 });
  g.move(s, { x: 180, y: 350 }, false, 0);
  assert.equal(g.line.angle, C.assist(s, C.currentItem(s), 0, 2));
  g.move(s, { x: 180, y: 448 }, false, 50);
  assert.equal(g.release(), undefined);
  g.move(s, { x: 190, y: 330 }, false, 120);
  g.move(s, { x: 190, y: 490 }, false, 150);
  assert.equal(g.cancel, true);
  assert.equal(g.release(), undefined);
  const m = s.mons[0], p = project(m.x, m.y);
  const tap = new Gesture(2, p, m.id);
  for (const side of [-1, 0, 1]) {
    tap.move(s, { x: p.x + side * 32, y: p.y }, false, 180);
    assert.equal(tap.release(), C.tapAngles(s, C.currentItem(s), m.id)[side + 1].angle);
  }
  assert.equal(C.hashState(s), hash);
});

test('30、60、144 Hz 与抖帧下的固定步长、快进、回合推进和即时结算一致', () => {
  for (const level of [C.LEVELS.first, C.LEVELS.mixed, C.LEVELS.cliff]) {
    for (const frames of [[1 / 30], [1 / 60], [1 / 144], [0.004, 0.097, 0.025, 0.011]]) {
      const cfg = { level, seed: 3 };
      const b = new Battle(C.createGame(cfg)), reference = C.createGame(cfg);
      for (const angle of [-2, 22, -18, 0, 55, -30, 6]) {
        if (reference.result !== 'play') break;
        const useUlt = angle === 22;
        b.fire(angle, useUlt);
        b.fire(70, false);
        C.throwNow(reference, angle, useUlt);
        let time = 0, i = 0;
        while (b.busy && time < 2.2) {
          const dt = frames[i++ % frames.length];
          time += dt;
          b.tick(dt);
        }
        assert.ok(!b.busy && time <= 2 + Math.max(...frames), String(time));
        assert.equal(C.hashState(b.state), C.hashState(reference));
      }
    }
  }
});

test('首掷落崖事件可播放，出手不会重复结算', () => {
  const b = new Battle(C.createGame(config));
  const angle = C.assist(b.state, C.currentItem(b.state), Math.atan2(-12, 132) * 180 / Math.PI, 2);
  b.fire(angle, false);
  let fell = false;
  for (let i = 0; i < 150; i++) {
    b.tick(1 / 60);
    fell ||= b.effects.some(f => ['fall', 'slip', 'hole'].includes(f.event.k));
  }
  assert.ok(fell && b.state.falls > 0);
  assert.equal(b.state.throws, 1);
});
