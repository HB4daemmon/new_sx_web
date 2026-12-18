// V5 外层单元测试：npm run test:v5:meta（或随 npm run test:v5 一起跑）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../build/v5/core/index.js';
import * as M from '../../build/v5/meta/index.js';

const out = (o = {}) => ({ result: 'win', turn: 10, throws: 10, gate: 10, gateMax: 10, kills: 5, falls: 3, turnLimit: 10, ...o });
const book = M.DEFAULT_BOOK, chapters = M.DEFAULT_CHAPTERS, ch1 = chapters[0];

/** 简单 bot：对每只地面妖试正撞，取 evalShot 最好的角；跑到关卡结束，返回命令序列与终局。 */
function botPlay(cfg, maxTurns = 40) {
  const s = C.createGame(cfg), cmds = [];
  for (let n = 0; s.result === 'play' && n < maxTurns; n++) {
    const item = C.currentItem(s); let best = 0, bv = -1e9;
    for (const m of s.mons) for (const off of [-3, 0, 3]) {
      const a = C.clampAngle(C.angleTo(m.x, m.y) + off), { v } = C.evalShot(s, item, a);
      if (v > bv) { bv = v; best = a; }
    }
    const cmd = { t: 'throw', angle: best }; cmds.push(cmd); C.apply(s, cmd);
  }
  return { s, cmds };
}

test('随机工具确定：同种子同序列，不同种子不同', () => {
  const a = { seed: 7, n: 0 }, b = { seed: 7, n: 0 }, c = { seed: 8, n: 0 };
  const xs = Array.from({ length: 5 }, () => M.next(a));
  assert.deepEqual(xs, Array.from({ length: 5 }, () => M.next(b)));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, () => M.next(c)));
  assert.equal(M.checksum({ b: 1, a: [1, 2] }), M.checksum({ a: [1, 2], b: 1 }));
});

test('三星：缺省规则、关卡两种写法、outcomeFromState 容错', () => {
  const protect = { ...book.std };
  assert.equal(M.starsFor(protect, out({ gate: 10 })), 3);
  assert.equal(M.starsFor(protect, out({ gate: 6 })), 2);
  assert.equal(M.starsFor(protect, out({ gate: 2 })), 1);
  assert.equal(M.starsFor(protect, out({ result: 'lose' })), 0);
  const fall = { ...book.cliff }; // turnLimit 14 → 二星剩 2 掷、三星剩 4 掷
  assert.deepEqual(M.starRule(fall), { by: 'spare', two: 2, three: 4 });
  assert.equal(M.starsFor(fall, out({ turn: 10, throws: 10, turnLimit: 14 })), 3);
  assert.equal(M.starsFor(fall, out({ turn: 11, throws: 12, turnLimit: 14 })), 2, '剩余掷数按 throws 算（当场达成目标时 turn 少 1）');
  assert.equal(M.starsFor(fall, out({ turn: 13, throws: 13, turnLimit: 14 })), 1);
  assert.deepEqual(M.starRule({ ...fall, stars: { by: 'throwsLeft', two: 1, three: 6 } }), { by: 'spare', two: 1, three: 6 }, 'content/v5 写法');
  assert.deepEqual(M.starRule({ ...fall, stars: { by: 'kills', two: 5, three: 9 } }), { by: 'kills', two: 5, three: 9 });
  assert.deepEqual(M.starRule({ ...fall, stars: { throws: [8, 6] } }), { by: 'throws', two: 8, three: 6 });
  assert.equal(M.starsFor({ ...fall, stars: { throws: [8, 6] } }, out({ throws: 6 })), 3);
  assert.equal(M.starsFor({ ...fall, stars: { throws: [8, 6] } }, out({ throws: 7 })), 2);
  assert.equal(M.outcomeFromState({ result: 'play' }), null);
  assert.deepEqual(M.outcomeFromState({ result: 'win', level: { turnLimit: 6, gate: 10 }, turn: 6, gate: 7 }),
    { result: 'win', turn: 6, throws: 6, gate: 7, gateMax: 10, kills: 0, falls: 0, turnLimit: 6 });
  assert.equal(M.parseOutcome({ result: 'win', turn: -1 }), null);
});

test('存档：校验和往返；篡改退备份；未来版本只读且拒写；存储异常不崩', () => {
  const st = M.memoryStorage(), p = M.createProfile();
  assert.equal(M.loadProfile(st).source, 'new');
  p.jade = 33; assert.ok(M.saveProfile(st, p));
  p.jade = 44; assert.ok(M.saveProfile(st, p));
  let r = M.loadProfile(st); assert.equal(r.source, 'main'); assert.equal(r.profile.jade, 44);
  st.data[M.PROFILE_KEY] = st.data[M.PROFILE_KEY].replace('"jade":44', '"jade":9999');
  r = M.loadProfile(st); assert.equal(r.source, 'backup'); assert.equal(r.issue, 'checksum'); assert.equal(r.profile.jade, 33);
  st.data[M.PROFILE_KEY] = '{oops'; assert.equal(M.loadProfile(st).issue, 'parse');
  const fut = M.memoryStorage({ [M.PROFILE_KEY]: JSON.stringify({ v: 99, sum: 'x', data: {} }) });
  r = M.loadProfile(fut); assert.equal(r.readOnly, true); assert.equal(r.issue, 'future');
  assert.equal(M.saveProfile(fut, p), false);
  assert.ok(fut.data[M.PROFILE_KEY].includes('"v":99'));
  const broken = { get() { throw new Error('x'); }, set() { throw new Error('x'); }, remove() {} };
  assert.equal(M.loadProfile(broken).issue, 'storage'); assert.equal(M.saveProfile(broken, p), false);
  const clean = M.sanitize({ jade: -5, artifacts: { sword: 9, nope: 1 }, levels: { a: { stars: 7 } }, loadout: ['nope', 'sword', 'sword'], daily: { records: { bad: {}, '2026-12-01': { score: 5 } } } });
  assert.equal(clean.jade, 0); assert.equal(clean.artifacts.sword, M.MAX_TIER); assert.ok(!('nope' in clean.artifacts));
  assert.equal(clean.levels.a.stars, 3); assert.deepEqual(clean.loadout, ['sword']); assert.deepEqual(Object.keys(clean.daily.records), ['2026-12-01']);
});

test('主线（content/v5 第一章）：顺序解锁、首通奖励与法宝、星级灵玉只给新增、试炼在全通后解锁', () => {
  const p = M.createProfile(), [l1, l2, l3, l4] = ch1.levels;
  assert.equal(ch1.levels.length, 11); assert.ok(ch1.levels.every(id => book[id] && book[id].stars), '关卡来自 content/v5 且带星级');
  assert.ok(M.levelUnlocked(p, chapters, 'ch1', l1));
  assert.ok(!M.levelUnlocked(p, chapters, 'ch1', l2));
  const lv1 = book[l1], T = lv1.turnLimit, rule = M.starRule(lv1);
  assert.equal(rule.by, 'spare');
  const win = spare => out({ turnLimit: T, throws: T - spare, turn: T - spare });
  let r = M.recordLevel(p, chapters, 'ch1', lv1, win(rule.two));
  assert.equal(r.stars, 2); assert.ok(r.firstClear); assert.equal(r.reward.jade, 20 + 2 * M.STAR_JADE);
  assert.deepEqual(r.unlocked.levels, [l2]);
  r = M.recordLevel(p, chapters, 'ch1', lv1, win(rule.three));
  assert.equal(r.stars, 3); assert.ok(!r.firstClear); assert.equal(r.reward.jade, M.STAR_JADE); assert.ok(r.newBest);
  r = M.recordLevel(p, chapters, 'ch1', lv1, win(0));
  assert.equal(r.reward.jade, 0); assert.equal(p.levels[l1].stars, 3);
  for (const id of [l2, l3]) M.recordLevel(p, chapters, 'ch1', book[id], out({ turnLimit: book[id].turnLimit }));
  r = M.recordLevel(p, chapters, 'ch1', book[l4], out({ result: 'lose', gate: 0 }));
  assert.equal(r.stars, 0); assert.equal(p.levels[l4].tries, 1); assert.ok(!('axe' in p.artifacts));
  r = M.recordLevel(p, chapters, 'ch1', book[l4], out({ turnLimit: book[l4].turnLimit }));
  assert.deepEqual(r.reward.artifacts, ['axe'], '破壁关教开山斧，过关收下'); assert.equal(p.artifacts.axe, 0);
  assert.ok(!M.trialUnlocked(p, chapters, 'ch1'));
  for (const id of ch1.levels.slice(4)) M.recordLevel(p, chapters, 'ch1', book[id], out({ turnLimit: book[id].turnLimit }));
  assert.ok(M.trialUnlocked(p, chapters, 'ch1'));
  const v = M.progressView(p, chapters, book)[0];
  assert.equal(v.cleared, true); assert.equal(v.next, null); assert.equal(v.trial.unlocked, true); assert.equal(v.levels[0].name, book[l1].name);
  assert.equal(Object.keys(p.artifacts).length, 8, '第一章收齐 8 件');
  // 教学关强制带本关法宝；后段关自由选带
  assert.deepEqual(M.loadoutRules(p, book[l4]).fixed, book[l4].items);
  assert.equal(M.loadoutRules(p, book[ch1.levels.at(-1)]).fixed, null);
});

test('关前选带：2 件起，总星达标后 3 件；关卡 fixed 强制；配置能被内核开局', () => {
  const p = M.createProfile();
  let rules = M.loadoutRules(p, book.std);
  assert.equal(rules.slots, 2); assert.deepEqual(rules.suggested.sort(), ['gourd', 'sword']);
  assert.equal(M.checkLoadout(rules, ['gourd']), '至少带 2 件');
  assert.equal(M.checkLoadout(rules, ['gourd', 'axe']), '未收藏');
  p.artifacts.seal = 0; p.levels.x = { stars: 3, clears: 1, tries: 1, bestSpare: 0, bestGate: 0 }; p.levels.y = { ...p.levels.x };
  rules = M.loadoutRules(p, book.std); assert.equal(rules.slots, 3);
  const prep = M.prepareLevel(p, book.std, ['seal', 'sword', 'gourd'], 5);
  assert.ok(prep.ok); assert.deepEqual(p.loadout, ['seal', 'sword', 'gourd']);
  const s = C.createGame(prep.config); assert.equal(s.result, 'play'); assert.deepEqual(s.pouch.carried, ['seal', 'sword', 'gourd']);
  const fixed = { ...book.first, loadout: { fixed: ['gourd'] } };
  const f = M.prepareLevel(p, fixed, [], 1); assert.ok(f.ok); assert.deepEqual(f.config.meta.artifacts, ['gourd']);
  assert.deepEqual(p.loadout, ['seal', 'sword', 'gourd'], '教学关不改上次选带');
});

test('法宝升阶：花费、上限，规则修改编译进内核配置', () => {
  const p = M.createProfile();
  assert.equal(M.upgradeArtifact(p, 'gourd').reason, 'jade');
  p.jade = 200;
  assert.ok(M.upgradeArtifact(p, 'gourd').ok); assert.equal(p.artifacts.gourd, 1); assert.equal(p.jade, 160);
  assert.equal(M.upgradeArtifact(p, 'gourd').reason, 'shards');
  p.shards.gourd = 3; assert.ok(M.upgradeArtifact(p, 'gourd').ok); assert.equal(p.shards.gourd, 0);
  assert.equal(M.upgradeArtifact(p, 'gourd').reason, 'maxTier');
  assert.equal(M.upgradeArtifact(p, 'axe').reason, 'notOwned');
  const cfg = M.buildPlayConfig(book.std, { seed: 1, artifacts: ['gourd', 'axe', 'flag'], tiers: { gourd: 2, axe: 0, flag: 2 } });
  assert.ok(Math.abs(cfg.tune.arcR - C.BASE_TUNE.arcR * 1.2) < 1e-9);
  assert.deepEqual(cfg.flags, ['gourd.chain']);
  assert.deepEqual(cfg.itemMods.gourd, { blastR: { mul: 1.2 }, fireTurns: { add: 1 } });
  assert.deepEqual(cfg.itemMods.flag, { strikes: { add: 1 }, arcs: { add: 1 } });
  assert.deepEqual(cfg.items, ['gourd', 'axe', 'flag'], '外层 id 即内核 id');
  assert.equal(M.coreItemOf('thorn'), 'thorn'); assert.equal(M.coreItemOf('vine'), null); assert.equal(M.coreItemOf('bell', ['x']), null);
  assert.deepEqual(Object.keys(M.ARTIFACTS).sort(), C.ITEM_IDS.slice().sort());
  const view = M.collectionView(p); assert.equal(view.length, 8); assert.equal(view.find(v => v.id === 'gourd').tier, 2);
  const s = C.createGame(cfg);
  assert.ok(s.ip.gourd.blastR > C.BASE_TUNE.blastR && s.ip.gourd.fireTurns === C.BASE_TUNE.fireTtl + 1, '内核吃到升阶后的法宝参数');
  assert.equal(s.ip.flag.strikes, 2); assert.equal(s.ip.flag.arcs, C.BASE_TUNE.flagChain + 1); assert.deepEqual(s.flags, ['gourd.chain']);
  // 每件每阶的修改都被内核认得（没有被忽略的键）
  for (const id of M.ARTIFACT_IDS) { const c = M.compileMods({ [id]: 2 }, [id]); assert.deepEqual(c.ignored, [], id); for (const f of c.flags) assert.ok(f in C.RULE_FLAGS, f); }
});

test('试炼：关序确定且不重复，最后一关为首领；三选一、山门血继承；命令回放一致', () => {
  const p = M.createProfile();
  const init = M.trialInit(p, ch1, book, { seed: 12345, loadout: ['gourd', 'sword'] });
  const a = M.startTrial(init), b = M.startTrial(init);
  assert.deepEqual(a.stages, b.stages);
  assert.equal(a.stages.length, 5); assert.equal(a.stages[4].level, 'c1-11', '末关首领·石傀王');
  assert.deepEqual(a.stages.slice(0, 4).map(s => s.level), ['trial-1', 'trial-2', 'trial-3', 'trial-4'], '生成器一关一档');
  assert.notDeepEqual(init.levels['trial-1'].initial, M.trialInit(p, ch1, book, { seed: 999, loadout: ['gourd'] }).levels['trial-1'].initial, '换种子换关');
  assert.equal(new Set(a.stages.slice(0, 4).map(s => s.level)).size, 4);
  assert.notDeepEqual(M.startTrial(M.trialInit(p, ch1, book, { seed: 999, loadout: ['gourd'] })).stages.map(s => s.seed), a.stages.map(s => s.seed));
  assert.equal(M.trialApply(a, { t: 'pick', i: 0 }).ok, false);
  const cfg0 = M.stageConfig(a); assert.equal(cfg0.gate, 10); assert.equal(cfg0.gateMax, 10); assert.equal(cfg0.meta.gateMax, 10);
  let e = M.trialApply(a, { t: 'stage', outcome: out({ gate: 7, gateMax: 10 }) });
  assert.ok(e.ok); assert.equal(a.phase, 'draft'); assert.equal(a.gate, 7); assert.equal(a.offers.length, 3);
  assert.deepEqual(a.offers.map(o => o.kind), ['artifact', 'xinfa', 'upgrade']);
  const pickArt = a.offers[0];
  assert.ok(M.trialApply(a, { t: 'pick', i: 0 }).ok); assert.ok(a.items.includes(pickArt.id));
  assert.equal(M.stageConfig(a).gate, 7, '山门血跨关继承'); assert.equal(M.stageConfig(a).gateMax, 10);
  { const s = C.createGame(M.stageConfig(a)); assert.equal(s.gate, 7); assert.equal(s.gateMax, 10); }
  e = M.trialApply(a, { t: 'stage', outcome: out({ gate: 50 }) }); assert.equal(a.gate, 7, '上报的山门血不能超过起始值');
  M.trialApply(a, { t: 'skip' });
  M.trialApply(a, { t: 'stage', outcome: out({ gate: 5 }) });
  const xi = a.offers.findIndex(o => o.kind === 'xinfa'); M.trialApply(a, { t: 'pick', i: xi });
  assert.equal(a.xinfa.length, 1); assert.deepEqual(M.stageConfig(a).xinfa, a.xinfa);
  assert.ok(a.xinfa[0] in C.XINFA); assert.deepEqual(C.createGame(M.stageConfig(a)).xinfa, a.xinfa, '心法进内核');
  M.trialApply(a, { t: 'stage', outcome: out({ gate: 4 }) }); M.trialApply(a, { t: 'pick', i: 2 });
  M.trialApply(a, { t: 'stage', outcome: out({ gate: 3 }) });
  assert.equal(a.phase, 'won'); assert.equal(M.trialDepth(a), 5);
  const back = M.replayTrial(init, JSON.parse(JSON.stringify(a.log)));
  assert.equal(M.canonical(back), M.canonical(a));
  const view = M.trialView(a); assert.equal(view.depth, 5); assert.equal(view.level.final, true);
  // 结算：一次有效
  const s1 = M.settleTrial(p, a);
  assert.ok(s1.ok && s1.won && s1.firstClear);
  assert.equal(s1.reward.jade, 10 * 5 + 40 + 80);
  assert.equal(p.shards.gourd, 2); assert.equal(p.shards.sword, 2); assert.ok(!(pickArt.id in p.shards) || pickArt.id in p.artifacts);
  assert.equal(M.settleTrial(p, a).already, true);
  assert.equal(p.trials.ch1.cleared, true);
});

test('试炼：输一关即结束；中途放弃按已过关数结算；山门血归零即输', () => {
  const p = M.createProfile();
  const a = M.createTrial(p, ch1, book, { seed: 1, loadout: ['gourd', 'sword'] });
  M.trialApply(a, { t: 'stage', outcome: out({ gate: 4 }) }); M.trialApply(a, { t: 'pick', i: 0 });
  M.trialApply(a, { t: 'stage', outcome: out({ result: 'lose', gate: 0 }) });
  assert.equal(a.phase, 'lost'); assert.equal(M.trialApply(a, { t: 'abandon' }).ok, false);
  const s = M.settleTrial(p, a); assert.equal(s.depth, 1); assert.equal(s.reward.jade, 10); assert.deepEqual(s.reward.shards, {});
  const b = M.createTrial(p, ch1, book, { seed: 1, loadout: ['gourd', 'sword'] });
  assert.notEqual(b.init.id, a.init.id, '同种子第二次试炼 id 不同，可再结算');
  M.trialApply(b, { t: 'abandon' }); assert.equal(M.settleTrial(p, b).ok, true); assert.equal(p.trials.ch1.runs, 2);
  const c = M.createTrial(p, ch1, book, { seed: 2, loadout: ['gourd'] });
  M.trialApply(c, { t: 'stage', outcome: out({ result: 'win', gate: 0 }) }); assert.equal(c.phase, 'lost');
  assert.throws(() => M.createTrial(p, ch1, book, { seed: 3, loadout: ['axe'] }), /至少带 1 件/);
});

test('试炼 × 真实内核：上报命令序列，外层用内核回放得成绩，整段试炼可回放', () => {
  const p = M.createProfile();
  const init = M.trialInit(p, { ...ch1, trial: { ...ch1.trial, stages: 3, final: 'c1-01' } }, book, { seed: 77, loadout: ['gourd', 'sword'] });
  const run = M.startTrial(init); let stages = 0;
  while (run.phase === 'stage' || run.phase === 'draft') {
    if (run.phase === 'draft') { M.trialApply(run, { t: 'pick', i: 0 }); continue; }
    const cfg = M.stageConfig(run); const { s, cmds } = botPlay(cfg);
    const e = M.trialApply(run, { t: 'stage', cmds });
    assert.ok(e.ok, e.error);
    assert.deepEqual(e.outcome, { ...M.outcomeFromState(s), gate: Math.min(e.outcome.gate, s.gate) });
    stages++;
  }
  assert.ok(stages >= 1);
  assert.equal(M.trialApply(M.startTrial(init), { t: 'stage', cmds: [] }).error, '本关尚未结束');
  const back = M.replayTrial(init, run.log);
  assert.equal(M.canonical(back), M.canonical(run));
  console.log('  试炼 bot：', run.phase, '过关', M.trialDepth(run), '/', run.stages.length, '山门', run.gate);
});

test('每日一关：同日同题、换日换题；连续天数；配置可开局', () => {
  const k = '2026-12-18';
  assert.deepEqual(M.dailyChallenge(k, book), M.dailyChallenge(k, book));
  const days = Array.from({ length: 7 }, (_, i) => M.dailyChallenge(M.shiftKey(k, i), book));
  assert.ok(new Set(days.map(d => d.seed)).size === 7);
  assert.ok(new Set(days.map(d => d.level + d.artifacts.join())).size > 1);
  assert.equal(M.shiftKey('2026-12-31', 1), '2027-01-01'); assert.equal(M.shiftKey('2024-03-01', -1), '2024-02-29');
  assert.equal(M.dateKey(new Date(2026, 0, 5)), '2026-01-05');
  const ch = M.dailyChallenge(k, book), cfg = M.dailyConfig(ch, book), s = C.createGame(cfg);
  assert.equal(s.result, 'play'); assert.equal(cfg.seed, ch.seed);
  const p = M.createProfile(), lv = book[ch.level];
  let r = M.recordDaily(p, k, lv, out({ result: 'lose', gate: 0, kills: 3 }));
  assert.equal(r.streak, 1); assert.equal(r.score, M.dailyScore(out({ result: 'lose', gate: 0, kills: 3 })));
  r = M.recordDaily(p, k, lv, out()); assert.ok(r.newBest); assert.equal(r.tries, 2); assert.equal(r.streak, 1);
  r = M.recordDaily(p, M.shiftKey(k, 1), lv, out()); assert.equal(r.streak, 2);
  r = M.recordDaily(p, M.shiftKey(k, -5), lv, out()); assert.equal(p.daily.streak, 2, '补记旧日子不动连续天数');
  r = M.recordDaily(p, M.shiftKey(k, 3), lv, out()); assert.equal(r.streak, 1);
  const st = M.memoryStorage(); M.saveProfile(st, p); assert.deepEqual(M.loadProfile(st).profile.daily, p.daily);
});

test('章节格式校验', () => {
  assert.doesNotThrow(() => M.parseChapter(JSON.parse(JSON.stringify(ch1)), book));
  const l1 = ch1.levels[0];
  assert.throws(() => M.parseChapter({ ...ch1, levels: [l1, 'nope'] }, book), /未知关卡 nope/);
  assert.throws(() => M.parseChapter({ ...ch1, levels: [l1, l1] }), /重复/);
  assert.throws(() => M.parseChapter({ ...ch1, firstClear: { [l1]: { artifacts: ['vine'] } } }), /未知法宝/);
  assert.throws(() => M.parseChapter({ ...ch1, trial: { ...ch1.trial, pool: [], gen: undefined } }), /pool/);
});
