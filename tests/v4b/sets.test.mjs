import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../build/v4b/core/battle.js';
import { ART_IDS, MOD_IDS, RELIC_IDS } from '../../build/v4b/core/ids.js';
import { fillOffers, HIGH_RELICS, offerSet, steerOffers, STEER_CHANCE, STONE_OFFER } from '../../build/v4b/core/offers.js';
import { ALL_UNLOCKS, createProfile } from '../../build/v4b/core/profile.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import {
  damageShares, loadoutOf, mainSet, pieceGain, SET_IDS, SET_RULES, SETS, setCount, setShare, setTiers, sourceKey,
} from '../../build/v4b/core/sets.js';
import { createSlots } from '../../build/v4b/core/slots.js';
import { COPY } from '../../build/v4b/content/copy.js';
import { buildTitle, offerFace, setTag, shareRows } from '../../build/v4b/game/copy.js';
import { playFirstRun, veteranProfile } from './bot-p1.mjs';

const full = art => ({ art, chargeMilli: 36_000 });
const field = (slots, setup = {}) => new Battle({ groups: [], minMs: 600_000 }, { slots, ...setup }, createStreams(11));
const hits = (battle, src) => battle.events.filter(event => event.type === 'hit' && event.src === src);
const procs = battle => battle.events.filter(event => event.type === 'setProc').map(event => event.set + event.tier);
const tap = (battle, slotIdx = 0) => battle.apply({ op: 'tap_slot', slotIdx });

test('五条套路：件表合法，每件奇珍都拿得到，盘上的件才计数', () => {
  assert.deepEqual(SET_IDS, ['sword', 'thunder', 'flow', 'seal', 'guard']);
  for (const id of SET_IDS) {
    const set = SETS[id];
    assert.ok(set.arts.every(art => ART_IDS.includes(art)) && set.relics.every(relic => RELIC_IDS.includes(relic)) &&
      set.mods.every(mod => MOD_IDS.includes(mod)), id);
    assert.ok(set.arts.length + set.relics.length + set.mods.length >= 5, `${id} 至少五件可凑`);
    const copy = COPY.sets[id];
    assert.ok(copy.name.length <= 3 && copy.two.name.length <= 2 && copy.three.name.length <= 2);
    assert.ok(copy.two.desc.length <= 12 && copy.three.desc.length <= 12, `${id} 成套说明一眼读完`);
  }
  // 每件奇珍至少属于一条套路，且都排进了解锁队列或高阶池。
  for (const relic of RELIC_IDS) {
    assert.ok(SET_IDS.some(id => SETS[id].relics.includes(relic)), `${relic} 属于某条套路`);
    assert.ok(ALL_UNLOCKS.relics.includes(relic) || HIGH_RELICS.includes(relic), `${relic} 拿得到`);
  }
  const slots = createSlots([{ art: 'sword' }, { art: 'swordStele' }, { art: 'bell', mod: 'ward' }]);
  const loadout = loadoutOf(slots, { splitSword: 3, stoneLion: 1, prism: 0 });
  assert.equal(setCount('sword', loadout), 3, '叠层不重复计件');
  assert.equal(setCount('guard', loadout), 3, '灵纹装在盘上才计件');
  assert.deepEqual(setTiers(loadout), { sword: 3, thunder: 0, flow: 0, seal: 0, guard: 3 });
  assert.deepEqual(mainSet(loadout), { id: 'sword', count: 3 });
  assert.equal(mainSet(loadoutOf(createSlots([]), {})), null);
  // 桥梁件两边都算；已有的件不再加数。
  assert.deepEqual(pieceGain({ kind: 'relic', id: 'triBell' }, loadout), { id: 'sword', count: 4 });
  assert.equal(pieceGain({ kind: 'relic', id: 'splitSword' }, loadout), null);
  assert.deepEqual(pieceGain({ kind: 'relic', id: 'arcRing' }, loadout, 'seal'), { id: 'seal', count: 1 });
});

test('万剑流：2 件击杀追影，3 件每 12 次剑中落剑雨；noSets 关闭一切成套效果', () => {
  const two = field([full('sword')], { relics: { splitSword: 1 } });
  assert.equal(two.sets.sword, 2);
  two.spawn('crow', 1, .6, 1);
  const far = two.spawn('golem', 1, .2, 9999);
  two.step(3);
  assert.ok(hits(two, 'setSword').length >= 1, '击杀后追出一剑');
  assert.ok(hits(two, 'setSword').every(event => event.uid === far.uid));
  assert.deepEqual(procs(two), ['sword2'], '同一档只亮相一次');
  assert.ok(two.stats.damage.setSword > 0 && two.stats.damage.sword > 0);

  const three = field([full('sword'), { art: 'swordStele' }], { relics: { splitSword: 1 } });
  assert.equal(three.sets.sword, 3);
  three.spawn('golem', 1, .3, 99_999);
  three.step(12);
  const swordHits = three.events.filter(event => event.type === 'hit' &&
    ['sword', 'splitSword', 'swordGleam', 'swordShard', 'swordRain', 'swordManual'].includes(event.src)).length;
  assert.ok(swordHits >= SET_RULES.swordRainEvery);
  const rains = Math.floor(swordHits / SET_RULES.swordRainEvery);
  assert.ok(hits(three, 'setSword').length <= 3 * rains && hits(three, 'setSword').length >= 3 * (rains - 1), '每轮三柄');
  assert.ok(procs(three).includes('sword3'));

  const plain = field([full('sword')], { relics: { splitSword: 1 }, noSets: true });
  plain.spawn('crow', 1, .6, 1);
  plain.spawn('golem', 1, .2, 9999);
  plain.step(3);
  assert.equal(hits(plain, 'setSword').length, 0);
  assert.deepEqual(procs(plain), []);
});

test('连雷流：2 件感电，3 件每道雷再跳一个目标', () => {
  const two = field([full('thunder')], { relics: { thunderBell: 1 } });
  const a = two.spawn('golem', 0, .5, 99_999);
  tap(two);
  assert.equal(a.shockUntil, SET_RULES.shockMs);
  assert.equal(hits(two, 'setThunder').length, 0);
  assert.deepEqual(procs(two), ['thunder2']);

  const three = field([full('thunder')], { relics: { thunderBell: 1, chimeJade: 1 } });
  const b = three.spawn('golem', 0, .5, 99_999), c = three.spawn('golem', 2, .5, 99_999);
  tap(three);
  const direct = hits(three, 'thunder'), jumps = hits(three, 'setThunder');
  assert.ok(direct.length > 0);
  assert.equal(jumps.length, direct.length, '每道雷跳一次，跳出的雷不再接着跳');
  assert.ok(jumps.every(event => [b.uid, c.uid].includes(event.uid)));
});

test('流转流：2 件溢渡不漏，3 件每 6 次溢渡掀一道灵潮', () => {
  const one = field([full('fire')]);
  const two = field([full('fire'), { art: 'pipe' }]);
  assert.ok(one.wheel.overflowEfficiency < 100);
  assert.equal(two.wheel.overflowEfficiency, 100);
  const three = field([full('fire'), { art: 'pipe' }, { art: 'censer' }]);
  const foe = three.spawn('golem', 1, .05, 99_999);
  for (let i = 0; i < 60 && !hits(three, 'setFlow').length; i++) three.pulse();
  const pulses = three.events.filter(event => event.type === 'onOverflowPulse').length;
  assert.equal(pulses, SET_RULES.flowTideEvery, '第 6 次溢渡起潮');
  assert.equal(hits(three, 'setFlow')[0].uid, foe.uid);
  assert.deepEqual(procs(three), ['flow2', 'flow3']);
});

test('重击流：2 件红封命中易伤，3 件红封击杀震出余波', () => {
  const two = field([full('greatsword'), { art: 'stamp' }]);
  const tough = two.spawn('golem', 1, .6, 99_999);
  tap(two);
  assert.equal(tough.vulnerableUntil, SET_RULES.sealVulnerableMs);
  assert.equal(hits(two, 'setSeal').length, 0);

  const three = field([full('greatsword'), { art: 'stamp' }, { art: 'pearl' }]);
  three.spawn('crow', 1, .7, 1);
  const other = three.spawn('golem', 0, .4, 99_999);
  tap(three);
  assert.deepEqual(hits(three, 'setSeal').map(event => event.uid), [other.uid]);
  assert.ok(procs(three).includes('seal3'));
});

test('守御流：2 件护盾碎时反震该路，3 件每挡 3 次回 3 点门血', () => {
  const two = field([{ art: 'bell' }], { relics: { stoneLion: 1 }, shield: 1 });
  const same = two.spawn('golem', 1, .5, 99_999), away = two.spawn('golem', 2, .5, 99_999);
  two.damageGate(9, 1);
  assert.deepEqual(hits(two, 'setGuard').map(event => event.uid), [same.uid]);
  assert.ok(same.z < .5 && away.z === .5, '只震退这一路');
  assert.equal(two.gateHp, 100);

  const three = field([{ art: 'bell' }, { art: 'turtleShell' }], { relics: { stoneLion: 1 }, shield: 4, gateHp: 50 });
  assert.equal(three.sets.guard, 3);
  three.damageGate(9, 1);
  three.damageGate(9, 1);
  assert.equal(three.gateHp, 50);
  three.damageGate(9, 1);
  assert.equal(three.gateHp, 50 + SET_RULES.guardMend);
  assert.deepEqual(procs(three), ['guard2', 'guard3']);
});

test('出力统计：只记实际打掉的血，按法宝、奇珍、绝技、套路归并', () => {
  const battle = field([full('greatsword')]);
  battle.spawn('crow', 1, .6, 30);
  tap(battle);
  assert.deepEqual(battle.stats.damage, { greatsword: 30 }, '溢出的伤害不计');
  assert.equal(sourceKey('swordRain'), 'art:swordStele');
  assert.equal(sourceKey('splitSword'), 'relic:splitSword');
  assert.equal(sourceKey('guiyuan'), 'ult:guiyuan');
  assert.equal(sourceKey('setSword'), 'set:sword');
  assert.equal(sourceKey('lightning'), 'misc:lightning');
  const reports = [{ damage: { sword: 50, swordGleam: 10, setSword: 20 } }, { damage: { sword: 10, greatsword: 10 } }, {}];
  const shares = damageShares(reports);
  assert.deepEqual(shares.map(row => [row.key, row.damage]), [['art:sword', 60], ['set:sword', 20], ['art:greatsword', 10]]);
  assert.ok(Math.abs(shares.reduce((sum, row) => sum + row.share, 0) - .9) < 1e-9);
  assert.equal(setShare('sword', reports), .9);
  assert.deepEqual(damageShares([{}]), []);
  assert.deepEqual(shareRows(reports).map(row => row.name), [COPY.arts.sword.short, COPY.sets.sword.name, COPY.arts.greatsword.short]);
});

test('成型保底：主套路有件时首位常换成同套的件，其余两张留作岔路', () => {
  const slots = createSlots([{ art: 'sword' }, { art: 'swordStele' }]);
  const ctx = { slots, body: 'sanxiu', relics: {} };
  const loadout = loadoutOf(slots, {});
  const base = () => ['thunderBell', 'stoneLion', 'quakeDrum'].map(id => ({ kind: 'relic', id, resonance: [] }));
  const reach = { relics: ['splitSword', 'pierceFeather', 'thunderBell', 'stoneLion', 'quakeDrum', 'twinChannel'], arts: [] };
  let steered = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const offers = base();
    steerOffers(offers, ctx, reach, createStreams(seed));
    assert.deepEqual(offers.slice(1).map(offer => offer.id), ['stoneLion', 'quakeDrum'], '后两张不动');
    if (offers[0].id !== 'thunderBell') {
      steered++;
      assert.deepEqual(offerSet(offers[0], loadout), { id: 'sword', count: 3 });
    }
  }
  assert.ok(Math.abs(steered / 400 - STEER_CHANCE[2]) < .06, `两件时约九成补件：${steered}/400`);
  // 已经有同套的件在列，不再多换。
  const already = [{ kind: 'relic', id: 'splitSword', resonance: [] }, ...base().slice(1)];
  steerOffers(already, ctx, reach, createStreams(5));
  assert.equal(already[0].id, 'splitSword');
  // 三张全是主套路：末位换成别套的奇珍。
  const mono = ['splitSword', 'pierceFeather', 'prism'].map(id => ({ kind: 'relic', id, resonance: [] }));
  steerOffers(mono, ctx, reach, createStreams(5));
  assert.equal(offerSet(mono[2], loadout, 'sword'), null);
  assert.deepEqual(mono.slice(0, 2).map(offer => offer.id), ['splitSword', 'pierceFeather']);
  // 没有任何套路件时不动、不耗随机数。
  const rng = createStreams(9), before = JSON.stringify(rng);
  steerOffers(base(), { slots: createSlots([]), body: 'sanxiu', relics: {} }, reach, rng);
  assert.equal(JSON.stringify(rng), before);
});

test('奖励兜底：池子见底依次补升阶、灵纹、灵石，绝不出空位', () => {
  const rng = createStreams(3);
  const fresh = { slots: createSlots([{ art: 'sword', maxTier: 1 }, { art: 'fire', maxTier: 3 }]), body: 'sanxiu', relics: {} };
  const sparse = [];
  sparse[2] = { kind: 'relic', id: 'prism', resonance: [] };
  const filled = fillOffers(sparse, fresh, ['swift'], rng);
  assert.deepEqual(filled.map(offer => [offer.kind, offer.id]), [['relic', 'prism'], ['art', 'sword'], ['mod', 'swift']]);
  assert.equal(filled[1].nextTier, 2);
  const maxed = { slots: createSlots([{ art: 'sword', maxTier: 3 }]), body: 'sanxiu', relics: {} };
  const stones = fillOffers([], maxed, [], rng);
  assert.equal(stones.length, 3);
  assert.ok(stones.every(offer => offer.kind === 'stones' && offer.amount === STONE_OFFER));
  assert.equal(offerFace(stones[0]).copy.name, COPY.build.stones.name);

  // 整趟远征的战报都带出力账。
  for (const seed of [2, 5]) {
    const { run } = playFirstRun(seed, { profile: veteranProfile() });
    assert.ok(run.state.battleReports.every(report => report.damage && Object.values(report.damage).every(Number.isInteger)));
  }
  // 三选一是三张不同的牌；灵石牌点了就到账。
  const run = new Run(8, { profile: veteranProfile() });
  if (run.state.phase === 'lot') run.apply({ op: 'draw_lot' });
  assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
  assert.ok(run.apply({ op: 'choose_node', targetNodeId: run.availableNodes[0].id }));
  run.battle.finish('won');
  run.step(.1);
  assert.equal(run.state.phase, 'offer');
  assert.equal(run.state.offers.length, 3);
  assert.equal(new Set(run.state.offers.map(offer => offer.kind + offer.id)).size, 3);
  run.state.offers[0] = stones[0];
  const had = run.state.spiritStones;
  assert.ok(run.apply({ op: 'choose_offer', index: 0 }));
  assert.equal(run.state.spiritStones, had + STONE_OFFER);
});

test('拿不到的四件奇珍进了解锁队列；血玉算盘每战首次拨盘注入 12 灵', () => {
  for (const relic of ['whirlTassel', 'chimeJade', 'chainClasp', 'abacus']) assert.ok(ALL_UNLOCKS.relics.includes(relic), relic);
  assert.deepEqual(createProfile().unlockedRelics, [], '首局池子不变');
  const run = new Run(8, { profile: veteranProfile() });
  if (run.state.phase === 'lot') run.apply({ op: 'draw_lot' });
  run.apply({ op: 'choose_starter', art: 'sword' });
  run.state.relics.abacus = 1;
  assert.ok(run.apply({ op: 'choose_node', targetNodeId: run.availableNodes[0].id }));
  assert.equal(run.battle.wheel.abacusMilli, 12_000);
});

test('卡面红标与结算称号：凑成几件说清楚，没成套只给温和提示', () => {
  const slots = createSlots([{ art: 'sword' }]);
  const loadout = loadoutOf(slots, {});
  const relic = id => ({ kind: 'relic', id, resonance: [] });
  assert.equal(setTag(relic('splitSword'), loadout).text, '凑成万剑流 2/3');
  assert.equal(setTag(relic('thunderBell'), loadout).text, '连雷流 1/3');
  assert.equal(setTag({ kind: 'art', id: 'sword', upgrade: true, nextTier: 2, resonance: [] }, loadout), undefined);
  assert.equal(offerFace(relic('splitSword'), loadout).copy.tag, '凑成万剑流 2/3');
  assert.equal(offerFace({ kind: 'art', id: 'sword', upgrade: true, nextTier: 2, resonance: [] }, loadout).copy.tag, '升至 2 阶');
  const big = loadoutOf(createSlots([{ art: 'sword' }, { art: 'swordStele' }]), { splitSword: 1 });
  assert.equal(setTag(relic('prism'), big).text, '万剑流 第4件');

  const titled = state => buildTitle({ state });
  assert.deepEqual(titled({ slots, relics: {} }), { title: COPY.build.titleNone, sub: COPY.build.hintNone, sets: [] });
  assert.equal(titled({ slots, relics: { splitSword: 1 } }).title, '万剑流 · 两件小成');
  const done = titled({ slots: createSlots([{ art: 'sword' }, { art: 'swordStele' }]), relics: { splitSword: 2, prism: 1 } });
  assert.equal(done.title, '万剑流 · 4件成套');
  assert.equal(done.sub, '追影 · 归宗');
  const dual = titled({ slots: createSlots([{ art: 'sword' }, { art: 'swordStele' }, { art: 'thunder' }]),
    relics: { splitSword: 1, thunderBell: 1, chimeJade: 1 } });
  assert.equal(dual.title, '万剑流兼连雷流');
  assert.doesNotMatch(COPY.build.hintNone, /错|差|不该|失误/, '不批评玩家');
});
