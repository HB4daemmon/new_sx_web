// 战斗节奏大修（动态清波、Boss 死即胜、无罚站）与终局「问道试剑」60 秒打榜。只跑无头内核。
import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle, KILL_STONES, PACE_LEAD_MS, PACE_STONES } from '../../build/v4b/core/battle.js';
import { assertLedger } from '../../build/v4b/core/bus.js';
import { DAO_BOARD_MAX, DAO_MS, DAO_RANKS, daoRank } from '../../build/v4b/core/dao.js';
import { DaoRun } from '../../build/v4b/core/dao-run.js';
import { battleSpec, createMap, FIGHT_MAX_MS, isFight } from '../../build/v4b/core/map.js';
import { createProfile, migrate, recordDao } from '../../build/v4b/core/profile.js';
import { createStreams } from '../../build/v4b/core/rng.js';
import { Run, RUN_SAVE_KEY } from '../../build/v4b/core/run.js';
import { TrialRun, PRESETS } from '../../build/v4b/game/trial.js';
import { fight, playFirstRun } from './bot-p1.mjs';

const memory = () => {
  const map = new Map();
  return { get: key => map.get(key) ?? null, set: (key, value) => map.set(key, value), remove: key => map.delete(key) };
};
const sword = { slots: [{ art: 'sword', chargeMilli: 36_000 }] };

test('map fights run three waves at the opening, four to five after and six to seven against a boss, without a minMs stand-still', () => {
  const map = createMap(true, createStreams(1));
  const specs = new Map();
  for (const node of map.filter(isFight)) {
    const spec = battleSpec(node, 3);
    assert.equal(spec.minMs, undefined, node.id);
    const waves = [...new Set(spec.groups.map(group => group.wave))].sort((a, b) => a - b);
    assert.deepEqual(waves, waves.map((_, i) => i + 1), node.id);
    const [least, most] = node.step === 1 ? [3, 3] : node.kind === 'boss' ? [6, 7] : node.act === 1 ? [4, 4] : [5, 5];
    assert.ok(waves.length >= least && waves.length <= most, `${node.id}: ${waves.length} waves`);
    // 首战沿用战斗默认时限；之后按战斗种类放宽，慢手也打得完。
    assert.equal(spec.maxMs, node.step === 1 ? undefined : FIGHT_MAX_MS[node.kind], node.id);
    assert.ok(spec.groups.some(group => group.wave === 1 && group.atMs <= 1000), `${node.id}: pressure within a second`);
    specs.set(node.id, JSON.stringify(spec.groups));
    if (node.act > 1) {
      for (const early of ['n1_firstFight', 'n1_batRaid', 'n2a_crowTide', 'n2b_bannerHunt']) {
        assert.notEqual(specs.get(node.id), specs.get(early), `${node.id} reuses ${early}`);
      }
    }
  }
  // 二三幕精锐带 3–6 层玄符盾。
  const shields = map.filter(node => isFight(node) && node.act > 1)
    .flatMap(node => battleSpec(node, 3).groups.map(group => group.hitShield ?? 0)).filter(Boolean);
  assert.ok(Math.min(...shields) >= 3 && Math.max(...shields) <= 6);
});

test('dynamic wave pacing: a cleared field pulls the next wave to +800 ms with a small stone bonus', () => {
  const battle = new Battle({ groups: [
    { atMs: 100, kind: 'crow', count: 1, gapMs: 0, lane: 1, hp: 1, wave: 1 },
    { atMs: 20_000, kind: 'crow', count: 2, gapMs: 300, lane: 1, wave: 2 },
  ] }, sword, createStreams(4));
  let advance;
  for (let i = 0; i < 400 && !advance; i++) {
    battle.advanceFrame();
    advance = battle.drainEvents().find(event => event.type === 'waveAdvance');
  }
  assert.deepEqual(advance, { type: 'waveAdvance', wave: 2, stones: PACE_STONES });
  const cleared = battle.elapsedMs;
  assert.ok(cleared < 3000);
  assert.equal(battle.stonesEarned, KILL_STONES.minion + PACE_STONES);
  assert.ok(battle.stats.pacedMs > 15_000);
  for (let i = 0; i < PACE_LEAD_MS / 10; i++) battle.advanceFrame();
  assert.equal(battle.waveCurrent, 2);
  assert.equal(battle.enemies.length, 1, 'the wave keeps its own spacing');
  // A field that still holds enemies never pulls the next wave.
  const busy = new Battle({ groups: [
    { atMs: 0, kind: 'golem', count: 1, gapMs: 0, lane: 1, wave: 1 },
    { atMs: 20_000, kind: 'crow', count: 1, gapMs: 0, wave: 2 },
  ] }, {}, createStreams(4));
  for (let i = 0; i < 300; i++) busy.advanceFrame();
  assert.equal(busy.stats.pacedMs, 0);
});

test('a normal fight is won the moment the last wave is cleared, never held by a minimum time', () => {
  const run = new Run(3);
  assert.ok(run.apply({ op: 'choose_starter', art: 'sword' }));
  assert.ok(run.apply({ op: 'choose_node', targetNodeId: 'n1_firstFight' }));
  run.step(.5);
  run.battle.spawns.length = run.battle.enemies.length = 0;
  run.step(.02);
  assert.equal(run.state.phase, 'offer');
  assert.ok(run.state.battleReports[0].elapsedMs < 1000);
});

test('boss fights: the boss calls adds while alive and its fall routs the field, clouds included', () => {
  const node = createMap(true, createStreams(2)).find(item => item.id === 'n12_tribulation');
  const spec = battleSpec(node, 4);
  assert.equal(spec.boss, 'caveKing');
  const battle = new Battle(spec, { slots: [{ art: 'sword', chargeMilli: 36_000 }], gateHp: 100 }, createStreams(2));
  battle.shield = 99;
  for (let i = 0; i < spec.bossCallMs / 10 + 20; i++) battle.advanceFrame();
  const boss = battle.enemies.find(enemy => enemy.kind === 'caveKing');
  const called = battle.drainEvents().filter(event => event.type === 'spawn').length;
  assert.ok(called > spec.groups.filter(group => group.atMs <= battle.elapsedMs).reduce((n, g) => n + g.count, 0));
  assert.ok(battle.cloudsRemaining > 0 && battle.enemies.length > 1);
  boss.hp = 1;
  boss.armor = 0;
  boss.hitShield = 0;
  battle.apply({ op: 'tap_enemy', enemyUid: boss.uid });
  for (let i = 0; i < 300 && !battle.outcome; i++) battle.advanceFrame();
  assert.equal(battle.outcome, 'won');
  assert.ok(battle.elapsedMs < 15_000, 'no waiting after the boss falls');
  assert.equal(battle.enemies.length, 0);
  assert.equal(battle.cloudsRemaining, 0);
  const events = battle.drainEvents();
  assert.ok(events.some(event => event.type === 'bossRout' && event.uid === boss.uid && event.cleared > 0));
  assert.ok(events.some(event => event.type === 'cloud' && event.status === 'severed'));
});

test('问道试剑: 60 s on the cleared loadout, invincible gate, immortal stele, rotating guards, deterministic score', () => {
  const { run } = playFirstRun(2);
  assert.equal(run.state.settlement.won, true);
  const play = () => {
    const dao = new DaoRun(run.state);
    assert.equal(dao.battle.wheel.dantianTotalMilli, 36_000, '满丹田起手');
    assert.equal(dao.state.realm, run.state.realm);
    const breaks = [];
    for (let i = 0; i < 400 && dao.battle; i++) {
      fight(dao);
      if (dao.battle) {
        assert.ok(dao.battle.enemies.some(enemy => enemy.uid === dao.daoBattle.dao.steleUid), 'the stele never falls');
        assert.equal(dao.battle.gateHp, dao.state.gateMaxHp);
        if (dao.battle.lastLedger) assertLedger(dao.battle.lastLedger);
      }
      breaks.push(...dao.drainEvents().filter(event => event.type === 'daoBreak'));
    }
    assert.equal(dao.state.phase, 'settlement');
    assert.equal(dao.daoBattle.elapsedMs, DAO_MS);
    assert.ok(breaks.length >= 1, 'at least one 破境波纹');
    return dao.entry(1);
  };
  const entry = play();
  assert.ok(entry.damage > 5_000 && entry.peakDps > 0);
  assert.equal(entry.rank, daoRank(entry.damage));
  assert.deepEqual(entry.arts, run.state.slots.flatMap(slot => slot.art ? [slot.art] : []));
  assert.deepEqual(play(), entry, 'replays score the same');
  // The source run's own profile is untouched by the trial run.
  assert.equal(run.profile.totalRuns, 1);
});

test('问道榜: top 10 by damage, new-record flag, profile migration and save round trip', () => {
  assert.deepEqual(migrate({ runs: 3 }).daoBoard, []);
  const profile = createProfile();
  const entry = (damage, at) => ({ damage, peakDps: damage / 10, rank: daoRank(damage), bodyId: 'sanxiu', arts: ['sword'], at });
  assert.deepEqual(recordDao(profile, entry(9_000, 1)), { place: 1, record: true });
  assert.deepEqual(recordDao(profile, entry(5_000, 2)), { place: 2, record: false });
  for (let i = 0; i < 12; i++) recordDao(profile, entry(6_000 + i, 10 + i));
  assert.equal(profile.daoBoard.length, DAO_BOARD_MAX);
  assert.deepEqual(profile.daoBoard.map(e => e.damage), [...profile.daoBoard.map(e => e.damage)].sort((a, b) => b - a));
  assert.equal(recordDao(profile, entry(1, 99)).place, 0, 'below the board');
  const migrated = migrate({ ...profile, daoBoard: [...profile.daoBoard, { damage: -1 }, { ...entry(70_000, 5), rank: '假' }, 'x'] });
  assert.deepEqual(migrated.daoBoard, profile.daoBoard);
  assert.deepEqual(DAO_RANKS.map(([floor]) => daoRank(floor)), DAO_RANKS.map(([, name]) => name));

  const storage = memory();
  const { run } = playFirstRun(3, { storage });
  assert.equal(run.state.phase, 'settlement');
  const result = run.recordDao(entry(12_345, 7));
  assert.deepEqual(result, { place: 1, record: true });
  assert.equal(Run.readProfile(storage).daoBoard[0].damage, 12_345);
  assert.equal(JSON.parse(storage.get(RUN_SAVE_KEY)).run.phase, 'settlement');
  assert.equal(Run.resume(storage).profile.daoBoard[0].damage, 12_345);
});

test('the workbench offers the 60 s trial on any preset without touching the expedition board', () => {
  const trial = new TrialRun(PRESETS[0], 'dao');
  assert.ok(trial.battle.dao);
  while (trial.battle) trial.step(1);
  assert.equal(trial.state.phase, 'settlement');
  assert.ok(trial.daoTally.damage > 0);
  assert.deepEqual(trial.profile.daoBoard, []);
});

test('jiuzhuan executes the three weakest normal foes through shields, excluding bosses and the immortal stele', () => {
  for (const shield of [0, 4]) {
    const b = new Battle({ groups: [], dao: true }, { shield, ultId: 'jiuzhuan', dantianMilli: 36_000 }, createStreams(20));
    const stele = b.enemies[0];
    stele.hp = 1;
    const bosses = ['boss', 'heartDemon', 'caveKing'].map(kind => b.spawn(kind, 0, .2, 1));
    const foes = [90, 70, 110, 30, 50].map(hp => b.spawn('golem', 1, .7, hp, undefined, 8));
    b.apply({ op: 'tap_dantian' });
    assert.deepEqual(b.enemies, [stele, ...bosses, foes[0], foes[2]]);
    assert.deepEqual(b.events.filter(e => e.type === 'kill').map(e => e.uid), [foes[3].uid, foes[4].uid, foes[1].uid]);
    assert.equal(b.shield, Math.min(5, shield + 1), '开炉只结一层护盾');
    assert.deepEqual(b.wheel.slots.map(s => s.chargeMilli), Array(5).fill(7200));
    b.drainLedgers().forEach(assertLedger);
  }
});
