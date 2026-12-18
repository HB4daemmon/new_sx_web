// V5 关卡工具单元测试（T 组）：npm run test:v5:tools（也随 npm run test:v5 一起跑）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../../build/v5/tools/index.js';
import * as C from '../../build/v5/core/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTENT = path.join(root, 'content/v5');
const manifest = JSON.parse(readFileSync(path.join(CONTENT, 'manifest.json'), 'utf8'));
const files = manifest.chapters.flatMap(ch => ch.levels.map(rel => ({ rel, text: readFileSync(path.join(CONTENT, rel), 'utf8') })));
const caps = T.kernelCaps();

test('清单：与目录一一对应，id 唯一、序号连续', () => {
  for (const ch of manifest.chapters) {
    const dir = path.dirname(ch.levels[0]);
    const onDisk = readdirSync(path.join(CONTENT, dir)).filter(f => f.endsWith('.json')).map(f => dir + '/' + f).sort();
    assert.deepEqual([...ch.levels].sort(), onDisk, '清单须列出 ' + dir + ' 下全部关卡');
    const L = ch.levels.map(rel => JSON.parse(readFileSync(path.join(CONTENT, rel), 'utf8')));
    assert.deepEqual(L.map(l => l.index), L.map((_, i) => i + 1));
    assert.ok(L.every(l => l.chapter === ch.id));
  }
  const ids = files.map(f => JSON.parse(f.text).id);
  assert.equal(new Set(ids).size, ids.length);
});

test('第一章 10–12 关，教学顺序：坠崖 → 穿透 → 借妖撞 → 破壁 → 开洞 → 持续伤害 → 障碍 → 混战 → 首领', () => {
  const ch1 = manifest.chapters.find(c => c.id === 1).levels.map(rel => JSON.parse(readFileSync(path.join(CONTENT, rel), 'utf8')));
  assert.ok(ch1.length >= 10 && ch1.length <= 12);
  const order = ['坠崖', '穿透', '借妖撞', '破壁', '开洞', '持续伤害', '障碍', '混战', '首领'];
  let at = 0;
  for (const l of ch1) { const k = order.findIndex(o => (l.teach || '').startsWith(o)); assert.ok(k >= at, `${l.id} 教学「${l.teach}」顺序不对`); at = k; }
  assert.equal(ch1[0].firstItem, 'gourd', '首关首件是风火葫芦');
  assert.ok(ch1[0].initial.length >= 6, '首关预摆阵');
  assert.equal(ch1.at(-1).objective.type, 'boss');
});

test('关卡文件：作者校验通过、规范格式、能适配当前内核并开局', () => {
  for (const { rel, text } of files) {
    const f = JSON.parse(text);
    assert.deepEqual(T.validateLevelFile(f), [], rel);
    assert.equal(text, T.formatJson(f) + '\n', rel + ' 不是规范格式（用 T.formatJson 写回）');
    const ad = T.toCoreLevel(f, caps);
    const lv = C.parseLevel(JSON.parse(JSON.stringify(ad.level)));
    const s = C.createGame({ level: lv, seed: f.seed ?? 1 });
    assert.equal(s.result, 'play', rel);
    assert.ok(s.mons.length > 0, rel + ' 开局有妖');
    for (const it of ad.level.items) assert.ok(caps.items.has(it), rel + ' 适配后法宝须为内核已有：' + it);
    if (f.stars) assert.ok(f.stars.two <= f.stars.three, rel);
  }
});

test('校验能抓出常见错误', () => {
  const ok = JSON.parse(files[0].text);
  assert.deepEqual(T.validateLevelFile(ok), []);
  const bad = (patch, re) => { const errs = T.validateLevelFile({ ...ok, ...patch }); assert.ok(errs.some(e => re.test(e)), JSON.stringify(patch) + ' → ' + errs.join('；')); };
  bad({ items: ['nope'] }, /未知法宝/);
  bad({ firstItem: 'sword' }, /firstItem/);
  bad({ initial: [{ kind: 'crow' }] }, /位置/);
  bad({ initial: [{ kind: 'dragon', c: 1, r: 1 }] }, /未知妖/);
  bad({ stars: { by: 'throwsLeft', two: 5, three: 3 } }, /two ≤ three/);
  bad({ objective: { type: 'protect' }, stars: { by: 'throwsLeft', two: 1, three: 2 } }, /守关/);
  bad({ terrain: { walls: { L: [[0, 99]] } } }, /岩壁缺口/);
  bad({ terrain: { cells: [{ c: 1, r: 0, t: 'hole' }], walls: {} } }, /第 0 行/);
  const wall = Array.from({ length: 8 }, (_, c) => ({ c, r: 5, t: 'hole' }));
  bad({ terrain: { cells: wall, walls: {} } }, /堵死/);
});

test('坐标换算与岩壁行段折算', () => {
  const g = T.geometry({});
  assert.equal(g.cols, 8); assert.equal(g.rows, 14);
  assert.ok(Math.abs(T.cellX(g, 3.5) - (g.x0 + g.x1) / 2) < 1e-9, '第 3.5 列是桥中线');
  assert.deepEqual(T.rowsToGap(g, [0, 13]), [g.y0, g.y1]);
  const ad = T.toCoreLevel({ id: 't', chapter: 0, index: 0, name: 't', objective: { type: 'protect' }, gate: 3, turnLimit: 3, items: ['gourd'],
    terrain: { walls: { L: [[2, 3]], R: [] } }, initial: [{ kind: 'crow', c: 0, r: 0 }], spawn: {} }, caps);
  assert.deepEqual(ad.level.rails.L, [T.rowsToGap(g, [2, 3])]);
  assert.equal(ad.level.initial[0].x, Math.round(T.cellX(g, 0) * 10) / 10);
});

test('代用：内核缺法宝/妖/地形时按代用链替换并标临时，fallback 字段生效', () => {
  const fake = { items: new Set(['stone', 'gourd', 'seal']), mons: new Set(['crow', 'fox']), terrain: false };
  const f = { id: 't', chapter: 0, index: 0, name: 't', objective: { type: 'protect' }, gate: 3, turnLimit: 3, items: ['axe', 'bell', 'cone'], firstItem: 'cone',
    terrain: { cells: [{ c: 1, r: 3, t: 'hole' }], walls: { L: [], R: [] } }, initial: [{ kind: 'mole', c: 1, r: 1 }], spawn: { table: [{ turn: 1, mons: [{ kind: 'banner' }] }] },
    fallback: { note: '给缺口', rails: { L: [[100, 200]], R: [] } } };
  const ad = T.toCoreLevel(f, fake);
  assert.equal(ad.provisional, true);
  assert.deepEqual(ad.missing.sort(), ['item:axe', 'item:bell', 'item:cone', 'mon:banner', 'mon:mole', 'terrain'].sort());
  assert.deepEqual(ad.level.items, ['seal', 'gourd'], '去重后的代用');
  assert.equal(ad.level.firstItem, 'gourd');
  assert.equal(ad.level.initial[0].kind, 'crow');
  assert.equal(ad.level.spawn.table[0].mons[0].kind, 'fox');
  assert.deepEqual(ad.level.rails.L, [[100, 200]]);
  const full = { items: new Set(T.KNOWN_ITEMS), mons: new Set(T.KNOWN_MONS), terrain: true };
  const ad2 = T.toCoreLevel(f, full);
  assert.equal(ad2.provisional, false);
  assert.deepEqual(ad2.level.items, ['axe', 'bell', 'cone']);
  assert.deepEqual(ad2.level.terrain, f.terrain, '地形原样透传');
  assert.notDeepEqual(ad2.level.rails.L, [[100, 200]], '内核能力齐全时不用 fallback');
});

test('星级：分数、星数与建议阈值', () => {
  const f = { objective: { type: 'fall', n: 3 }, turnLimit: 8, stars: { by: 'throwsLeft', two: 2, three: 5 } };
  assert.equal(T.starsOf(f, { win: false, throws: 2, gate: 9 }), 0);
  assert.equal(T.starsOf(f, { win: true, throws: 8, gate: 9 }), 1);
  assert.equal(T.starsOf(f, { win: true, throws: 6, gate: 9 }), 2);
  assert.equal(T.starsOf(f, { win: true, throws: 3, gate: 9 }), 3);
  assert.equal(T.starsOf({ objective: { type: 'protect' }, turnLimit: 5, stars: { by: 'gate', two: 6, three: 9 } }, { win: true, throws: 5, gate: 7 }), 2);
  assert.equal(T.starsOf({ objective: { type: 'protect' }, turnLimit: 5 }, { win: true, throws: 5, gate: 7 }), 1, '无阈值时过关一星');
  assert.equal(T.achievedBy([5, null, 3, 4], 0.5), 4);
  assert.equal(T.achievedBy([null, null, 3], 0.5), null);
  const o = (throws, win = true) => ({ win, throws, gate: 10 });
  const sug = T.suggestStars('throwsLeft', 10, { nearest: [o(6), o(7), o(9), o(5, false)], line: [o(2), o(3), o(3), o(4)], oracle: [o(1), o(1), o(2), o(2)] });
  assert.deepEqual([sug.two, sug.three], [3, 7]);
  const deg = T.suggestStars('throwsLeft', 10, { nearest: [o(10)], line: [o(10)], oracle: [o(10)] });
  assert.ok(deg.two >= 1 && deg.three > deg.two, '最低过关只拿一星');
  const gate = T.suggestStars('gate', 5, { nearest: [o(5), o(5)], line: [o(5), o(5)] });
  assert.deepEqual([gate.two, gate.three], [9, 10]);
  assert.equal(T.suggestStars('gate', 5, { line: [o(5, false)], oracle: [o(5, false)] }), null);
  assert.equal(T.difficultyLabel(0.97), '入门'); assert.equal(T.difficultyLabel(0.3), '极难');
  assert.equal(T.solvability(0.95), '可解'); assert.equal(T.solvability(0), '未解出');
});

test('生成器：确定、合法、有通路，体型配比生效；试炼五档能开局', () => {
  const p = { seed: 7, mix: T.MIX_PRESETS.heavy, initial: 10, terrain: { hole: 4, fire: 2, rocks: 3 }, turnLimit: 12 };
  const a = T.generateLevel(p), b = T.generateLevel(p);
  assert.deepEqual(a, b);
  assert.notDeepEqual(T.generateLevel({ ...p, seed: 8 }), a);
  assert.deepEqual(T.validateLevelFile(a), []);
  assert.ok(T.walkable(a));
  const kinds = [...a.initial, ...a.spawn.table.flatMap(r => r.mons)].map(m => m.kind);
  assert.ok(kinds.every(k => k === 'crow' || k === 'golem'));
  assert.ok(kinds.filter(k => k === 'golem').length > 0);
  assert.equal(a.terrain.cells.filter(c => c.t === 'hole').length, 4);
  for (let tier = 1; tier <= T.TRIAL_TIERS.length; tier++) for (let seed = 1; seed <= 6; seed++) {
    const lf = T.trialLevel(seed, tier);
    assert.deepEqual(T.validateLevelFile(lf), [], lf.id);
    const s = C.createGame({ level: C.parseLevel(JSON.parse(JSON.stringify(T.toCoreLevel(lf, caps).level))), seed });
    assert.equal(s.result, 'play');
  }
});

test('规范格式：往返不变，短对象单行', () => {
  const v = { a: [1, 2, { b: 'x, "y"' }], long: Array.from({ length: 30 }, (_, i) => ({ kind: 'crow', c: i })) };
  const s = T.formatJson(v);
  assert.deepEqual(JSON.parse(s), v);
  assert.match(s, /"a": \[1, 2, \{"b": "x, \\"y\\""\}\]/);
  assert.ok(s.split('\n').length > 30);
});
