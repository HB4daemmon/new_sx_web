import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../build/v5/core/index.js';
import { Battle, flight, Gesture, project, rowHeight, unproject } from '../../build/v5/game/battle.js';
import { fullLine, quickLine, shields } from '../../build/v5/game/aim.js';

const config = { level: C.LEVELS.first, seed: 1 };

test('透视与反投影互逆，任意起手点都能对准桥面坐标', () => {
  const s = C.createGame(config);
  const start = project(C.LAUNCH.x, C.LAUNCH.y);
  let last = 0;
  for (let r = 0; r < s.grid.rows; r++) {
    const y = C.cy(s, r), height = rowHeight(y, s.grid.ch);
    assert.ok(height > last);
    last = height;
    for (let c = 0; c < s.grid.cols; c++) {
      const x = C.cx(s, c), p = project(x, y), q = unproject(p.x, p.y);
      assert.ok(Math.hypot(q.x - x, q.y - y) < 1e-9);
      const g = new Gesture(1, { x: 164, y: 471 });
      g.move({ x: g.start.x + p.x - start.x, y: g.start.y + p.y - start.y });
      assert.ok(Math.abs(g.release(s) - C.clampAngle(C.angleTo(x, y))) < 1e-9);
    }
  }
});

test('一帧只处理最新位置，停稳 80ms 请求一次完整预演，启用软吸后按展示角出手', () => {
  const s = C.createGame(config), hash = C.hashState(s);
  const g = new Gesture(1, { x: 180, y: 450 });
  const calls = [];
  const frame = time => g.frame(s, time, false, true, request => calls.push(request));
  g.move({ x: 170, y: 330 }); g.move({ x: 180, y: 350 });
  assert.equal(g.line, undefined);
  frame(0);
  assert.equal(g.line.angle, 0);
  frame(79);
  assert.equal(calls.length, 0);
  frame(80); frame(100);
  assert.equal(calls.length, 1);
  g.line = fullLine(calls[0]);
  assert.equal(g.release(s), C.assist(s, C.currentItem(s), 0, 2));
  g.move({ x: 180, y: 448 });
  assert.equal(g.release(s), undefined);
  g.move({ x: 190, y: 330 }); frame(120);
  g.move({ x: 190, y: 490 }); frame(150);
  assert.equal(g.cancel, true);
  assert.equal(g.release(s), undefined);
  const m = s.mons[0], p = project(m.x, m.y);
  const tap = new Gesture(2, p, m.id);
  for (const side of [-1, 0, 1]) {
    tap.move({ x: p.x + side * 32, y: p.y });
    assert.equal(tap.release(s), C.tapAngles(s, C.currentItem(s), m.id)[side + 1].angle);
  }
  assert.equal(C.hashState(s), hash);
});

test('轻器被挡、借鸦碎石皮和重器破王甲的预演与播放一致', () => {
  for (const [item, kind, crow, broken] of [
    ['gourd', 'golem', false, false], ['sword', 'boss', false, false],
    ['gourd', 'golem', true, true], ['axe', 'boss', false, true],
  ]) {
    const s = board([item], [{ kind, c: 3.5, r: 5 }, ...(crow ? [{ kind: 'crow', c: 3.5, r: 8 }] : [])]);
    const count = shields(s.mons[0]), hash = C.hashState(s);
    const short = quickLine(s, 0), line = fullLine({ state: s, raw: 0, ult: false, tap: false, snap: false });
    assert.equal(short.hitId, line.hitId);
    assert.deepEqual(line.brokenShields, broken ? [s.mons[0].id] : []);
    assert.equal(C.hashState(s), hash);
    const b = new Battle(s), effects = new Set();
    b.fire(0, false);
    for (let i = 0; i < 150 && b.busy; i++) {
      b.tick(1 / 60);
      for (const f of b.effects) effects.add(f.event);
    }
    const kinds = Array.from(effects, f => f.k);
    assert.equal(kinds.includes('blocked'), !broken);
    assert.equal(kinds.filter(k => k === 'armor').length, count - shields(s.mons[0]));
    assert.equal(count > shields(s.mons[0]), broken);
  }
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

test('八件法宝的飞行朝向、胶囊长度、方印与旋转斧', () => {
  const s = C.createGame(config);
  for (const item of C.ITEM_IDS) {
    const ball = C.beginShot(s, item, 30).balls[0];
    const { angle, size } = flight(ball);
    assert.ok(Number.isFinite(angle) && size > 0, item);
    if (item === 'sword') {
      assert.ok(size > ball.hl * 2);
      assert.equal(flight({ ...ball, ux: 1, uy: 0 }).angle, Math.PI / 2);
      assert.equal(flight({ ...ball, ux: -1, uy: 0 }).angle, -Math.PI / 2);
    }
    if (item === 'seal') assert.equal(flight({ ...ball, spin: 7 }).angle, 0);
    if (item === 'axe') assert.equal(flight({ ...ball, spin: 7 }).angle, 7);
  }
});

function board(items, initial = []) {
  return C.createGame({ seed: 5, items, level: {
    id: 'fx', name: '演出', rails: { L: [], R: [] }, initial, spawn: {},
    objective: { type: 'protect' }, gate: 10, turnLimit: 8,
  } });
}

test('回合末只收一次落雷、灼烧、荆棘、地下填洞、障碍撞碎，消退不修改内核', () => {
  const s = board(['sword'], [
    { kind: 'mole', c: 0, r: 2 }, { kind: 'golem', c: 2, r: 5 },
    { kind: 'crow', c: 5, r: 4 }, { kind: 'crow', c: 7, r: 3 },
  ]);
  assert.deepEqual([s.grid.cols, s.grid.rows], [8, 14]);
  assert.equal(s.mons[0].under, true);
  C.setCell(s, 0, 3, C.T_HOLE, 0);
  C.setCell(s, 5, 4, C.T_FIRE, 1);
  C.setCell(s, 7, 3, C.T_THORN, 2);
  C.setCell(s, 1, 9, C.T_ICE, 0);
  C.addProp(s, 'rock', C.cx(s, 2), C.cy(s, 6), 12, 5);
  C.addProp(s, 'flag', C.cx(s, 6), C.cy(s, 5), 10, 3);
  C.addProp(s, 'bell', C.cx(s, 7), C.cy(s, 10), 15, 3);
  const expected = C.cloneState(s), b = new Battle(s);
  C.throwNow(expected, 0);
  b.fire(0, false);
  for (let i = 0; i < 120 && !b.walking; i++) b.tick(1 / 60);
  assert.ok(b.walking);
  assert.deepEqual(b.effects.slice(-s.turnFx.length).map(f => f.event), s.turnFx);
  const kinds = s.turnFx.map(e => e.k);
  for (const k of ['zap', 'burn', 'thorn', 'fill', 'smash']) assert.ok(kinds.includes(k), k + ': ' + kinds);
  assert.deepEqual(b.fading.map(f => f.tile), [C.T_HOLE, C.T_FIRE]);
  assert.equal(s.grid.ttl[3 * 8 + 7], 1);
  assert.equal(s.grid.t[9 * 8 + 1], C.T_ICE);
  assert.equal(s.props.find(p => p.kind === 'bell').ttl, 2);
  assert.equal(s.props.find(p => p.kind === 'flag').ttl, 2);
  for (let i = 0; i < 50; i++) b.tick(1 / 60);
  assert.equal(b.fading.length + b.effects.length, 0);
  assert.equal(C.hashState(s), C.hashState(expected));
});

test('飞剑钉壁开裂、开山斧崩塌都保留对应事件和左右段耐久', () => {
  for (const [id, fx, side, angle] of [['sword', 'crack', 'L', -42], ['axe', 'collapse', 'R', 42]]) {
    const s = board([id]), b = new Battle(s);
    b.fire(angle, false);
    let hit;
    for (let i = 0; i < 120 && !hit; i++) {
      b.tick(1 / 60);
      hit = b.effects.find(f => f.event.k === fx);
    }
    assert.ok(hit, fx);
    const hp = s.walls[side][C.rowOf(s, hit.event.y)];
    assert.ok(fx === 'crack' ? hp > 0 && hp < s.tune.wallHp : hp === 0);
  }
});
