import { ALIVE_CAP, type BattleSpec, type SpawnGroup } from './battle.js';
import type { AffixId, ChoiceId, EnemyId, NodeId } from './ids.js';
import { pick, type RngStreams } from './rng.js';

type Act = 1 | 2 | 3;
type FightKind = 'battle' | 'elite' | 'boss';
type Venue = 'market' | 'forge' | 'ruins' | 'spring';
export type NodeKind = FightKind | Venue;
type Trait = '重甲压阵' | '疾影突进' | '后排施法' | '妖潮群聚' | '心魔封印' | '首领渡劫';
export interface RunNode {
  id: NodeId;
  act: Act;
  /** Global step, also used by settlement diagnostics. */
  step: number;
  kind: NodeKind;
  trait?: Trait;
  next: NodeId[];
  variation?: EnemyId;
  /** 第二趟起本节点位抽到的波次（与节点同名的那套不写）。 */
  wave?: WaveId;
}

export type ActMapGraph = RunNode[];
/** 每幕七步：四场战斗、两处场所、幕末首领。 */
export const STEPS_PER_ACT = 7;
export const isFight = (node: RunNode) => node.trait !== undefined;
export const decisions: Record<NodeKind, readonly ChoiceId[]> = {
  battle: [], elite: [], boss: [],
  market: ['refresh', 'leave'],
  forge: ['hone', 'reforge', 'salvage'],
  ruins: ['explore', 'pact', 'withdraw'],
  spring: ['heal', 'restFill', 'restTune'],
};

// Each choice advances to the entire next hand. No hidden edges or preview-only destinations.
// 每幕：开路两战 → 场所 → 再两战 → 场所 → 首领。每手都给一张清群向、一张破甲/点杀向的牌，按构筑挑路。
const routes = [
  [['n1_firstFight', 'n1_batRaid'], ['n2a_crowTide', 'n2b_bannerHunt'], ['a1_ruins', 'a1_forge', 'a1_market'],
    ['a1_ridge', 'a1_dusk'], ['a1_swarm', 'a1_guard'], ['a1_spring', 'a1_market2', 'a1_forge2'], ['n4_mountainLord']],
  [['a2_pass', 'a2_patrol'], ['a2_tide', 'a2_wall'], ['a2_ruins', 'a2_forge', 'a2_market'],
    ['n7_eliteBreak', 'a2_hunt'], ['a2_flood', 'a2_kiln', 'a2_rampart'], ['a2_spring', 'a2_market2', 'a2_forge2'], ['n8_caveKing']],
  [['n9_harvest', 'a3_patrol'], ['a3_raid', 'a3_bastion'], ['a3_ruins', 'a3_forge', 'a3_market'],
    ['n10_heartDemon', 'a3_elite'], ['a3_legion', 'a3_storm', 'a3_rite'], ['a3_spring', 'a3_market2', 'a3_forge2'], ['n12_tribulation']],
] as const satisfies readonly (readonly (readonly NodeId[])[])[];

const group = (seconds: number, kind: EnemyId, count: number, gap: number, lane?: number, hp?: number): SpawnGroup =>
  ({ atMs: seconds * 1000, kind, count, gapMs: gap * 1000, lane, hp });
/** A tactical wave entry: several groups share a wave number and press in together. */
const wave = (n: number, seconds: number, kind: EnemyId, count: number, gap: number,
  { lane, hp, shield }: { lane?: number; hp?: number; shield?: number } = {}): SpawnGroup =>
  ({ atMs: seconds * 1000, kind, count, gapMs: gap * 1000, lane, hp, hitShield: shield, wave: n });

/** 同组出怪的队形约束：一组最多 6 只、同组间隔不短于 0.45 秒；更大的群拆成多排，排间留 1.2 秒空档。 */
export const FORMATION = { maxCount: 6, minGapMs: 450, rowRestMs: 1_200 } as const;
const GAP = FORMATION.minGapMs / 1000;
/** 一群小怪按 ≤6 只一排、三路轮排压上来。 */
const pack = (n: number, seconds: number, kind: EnemyId, count: number): SpawnGroup[] => {
  const rows: SpawnGroup[] = [];
  for (let left = count, at = seconds; left > 0; left -= FORMATION.maxCount) {
    const size = Math.min(FORMATION.maxCount, left);
    rows.push(wave(n, at, kind, size, GAP));
    at += (size - 1) * GAP + FORMATION.rowRestMs / 1000;
  }
  return rows;
};

// 波次小语言：stage(波距, [第一波…], [第二波…], …)。each 是单只（定路、可带血量与玄符盾），
// mob 是一群（>6 只自动拆排；赤狐与爆傀跑得快，间隔放宽到 0.6 秒）。at 是波内延后秒数。
type Part = (n: number, seconds: number) => SpawnGroup[];
const each = (kind: EnemyId, lane?: number, shield?: number, hp?: number, at = 0): Part =>
  (n, seconds) => [wave(n, seconds + at, kind, 1, 0, { lane, hp, shield })];
const mob = (kind: EnemyId, count: number, at = .5): Part => (n, seconds) =>
  kind === 'fox' || kind === 'furnace' ? [wave(n, seconds + at, kind, count, count > 1 ? .6 : 0)] : pack(n, seconds + at, kind, count);
const stage = (spacing: number, ...waves: Part[][]): SpawnGroup[] =>
  waves.flatMap((parts, i) => parts.flatMap(part => part(i + 1, i ? i * spacing : .1)));

/** 每幕的血量倍率（未写明 hp 的怪）；第二趟起各幕再乘 VETERAN_HP（写明 hp 的怪同乘）。 */
export const ACT_HP = { 1: 1.6, 2: 2.9, 3: 4.6 } as const;
export const VETERAN_HP = { 1: 1.15, 2: 1.25, 3: 1.3 } as const;
/** 第二场（首幕第二步）的血量倍率：玩家手里只有两三件法宝。 */
const OPENING_HP = 1.4;
/** 三位首领的血量：幕末总考，要撑过数轮读条与援军。 */
export const BOSS_HP = { n4_mountainLord: 24_000, n8_caveKing: 40_000, n12_tribulation: 70_000 } as const;
/** 波距（秒）：清场会提前拉下一波，所以这是上限节奏。普通战按幕 8 / 9 / 10，精英与首领更宽。 */
const PACE = { 1: 8, 2: 9, 3: 10 } as const;
const ELITE_PACE = { 1: 9, 2: 10, 3: 11 } as const;
const BOSS_PACE = 13;
/** 各类战斗的时限：场次拉长后，慢手也该有打完的余地；超时仍判负。 */
export const FIGHT_MAX_MS = { battle: 120_000, elite: 150_000, boss: 240_000 } as const;

// 首战三波教学；此后第一幕四波、第二三幕五波。每套各考一样：妖潮群聚、重甲压阵、后排施法、疾影突进。
// 血量按幕递进（hpScale），精锐带 3–6 层玄符盾。首领战援军贯穿全程，斩首即胜。
const BATTLES = {
  // ── 第一幕 ──
  n1_firstFight: { groups: [
    ...pack(1, .1, 'crow', 6), wave(1, 1.6, 'fox', 1, 0, { lane: 0 }),
    wave(2, 8, 'golem', 1, 0, { lane: 1, hp: 260 }), ...pack(2, 8.3, 'crow', 5), wave(2, 9.5, 'bat', 3, GAP),
    wave(2, 10.4, 'fox', 1, 0),
    ...pack(3, 17, 'crow', 6), wave(3, 17.6, 'bat', 4, GAP), wave(3, 18.6, 'fox', 2, .6),
  ] },
  n1_batRaid: { groups: [
    ...pack(1, .1, 'bat', 6), wave(1, .9, 'crow', 3, GAP), wave(1, 1.6, 'fox', 1, 0, { lane: 1 }),
    wave(2, 8, 'fox', 1, 0, { lane: 0 }), wave(2, 8.5, 'fox', 1, 0, { lane: 2 }), ...pack(2, 8.8, 'bat', 6),
    wave(2, 10, 'crow', 3, GAP),
    ...pack(3, 17, 'crow', 5), wave(3, 17.6, 'fox', 2, .6), ...pack(3, 18.4, 'bat', 5),
  ] },
  // 第二场仍是入门档：只比首战多一波，血量另算，停盘不拨也撑得过去。
  n2a_crowTide: { hpScale: OPENING_HP, groups: stage(PACE[1],
    [each('golem', 1), mob('crow', 9)],
    [each('fox', 0), each('fox', 2), mob('crow', 8), each('fox', undefined, undefined, undefined, 2)],
    [each('golem', 0), mob('bat', 9, .4), mob('fox', 2, 1.4)],
    [mob('crow', 10, 0), mob('bat', 5, 1), mob('fox', 2, 1.8)]) },
  n2b_bannerHunt: { hpScale: OPENING_HP, groups: stage(ELITE_PACE[1],
    [each('golem', 1), mob('crow', 5), each('banner', 2, undefined, undefined, .9)],
    [each('banner', 0), mob('fox', 3, .4), mob('crow', 5, 1)],
    [each('golem', 2, 3, 520), mob('bat', 6, .4), mob('fox', 2, 1.2)],
    [each('banner', 1, 4), mob('crow', 6), mob('fox', 2, 1.4)]) },
  a1_ridge: { hpScale: ACT_HP[1], groups: stage(PACE[1],
    [each('golem', 0), each('golem', 2), mob('crow', 5)],
    [each('golem', 1), mob('bat', 6), mob('fox', 2, 1.2)],
    [each('golem', 1, 3, 480), mob('crow', 8)],
    [each('golem', 0), each('golem', 2), mob('fox', 3), mob('bat', 4, 1.2)]) },
  a1_ridgeAlt: { hpScale: ACT_HP[1], groups: stage(PACE[1],
    [each('golem', 1, 3, 480), mob('bat', 6)],
    [each('golem', 0), each('golem', 2), mob('crow', 6)],
    [each('golem', 1), each('banner', 0, undefined, undefined, .6), mob('fox', 2, 1)],
    [each('golem', 0), each('golem', 1), each('golem', 2), mob('crow', 8, .8)]) },
  a1_dusk: { hpScale: ACT_HP[1] * 1.35, groups: stage(PACE[1],
    [mob('fox', 3, 0), mob('bat', 6, .6)],
    [each('fox', 0), each('fox', 2), mob('crow', 6), mob('bat', 3, 1.4)],
    [mob('bat', 9, 0), mob('fox', 2, 1.2)],
    [mob('fox', 4, 0), mob('bat', 6, .8), each('golem', 1, undefined, undefined, .4)]) },
  a1_duskAlt: { hpScale: ACT_HP[1] * 1.35, groups: stage(PACE[1],
    [mob('bat', 8, 0), each('fox', 1, undefined, undefined, 1)],
    [mob('fox', 4, 0), mob('crow', 5, .8)],
    [each('golem', 1), mob('bat', 6, .4), mob('fox', 3, 1.2)],
    [mob('fox', 3, 0), mob('bat', 9, .6), each('fox', undefined, undefined, undefined, 2.4)]) },
  a1_swarm: { hpScale: ACT_HP[1] * 1.4, groups: stage(PACE[1],
    [mob('bat', 9, 0), mob('crow', 4, 1)],
    [mob('crow', 10, 0), mob('fox', 2, 1.2)],
    [each('golem', 1), mob('bat', 6), mob('crow', 6, 1.2)],
    [mob('crow', 9, 0), mob('bat', 6, .8), mob('fox', 3, 1.6)]) },
  a1_guard: { hpScale: ACT_HP[1], groups: stage(ELITE_PACE[1],
    [each('golem', 1, 3, 620), mob('crow', 6)],
    [each('golem', 0, 3, 520), mob('fox', 3), mob('bat', 4, 1.2)],
    [each('golem', 2, 3, 520), each('banner', 1, undefined, undefined, .6), mob('crow', 5, 1)],
    [each('golem', 1, 4, 760), each('golem', 0), each('golem', 2), mob('bat', 6, .8)]) },
  n4_mountainLord: { boss: 'boss', bossCall: ['crow', 'crow'], bossCallMs: 15_000, hpScale: ACT_HP[1], groups: stage(BOSS_PACE,
    [mob('crow', 3, 0), each('boss', 1, undefined, BOSS_HP.n4_mountainLord, 1.1)],
    [mob('fox', 2, 0), mob('crow', 3, .8)],
    [mob('bat', 4, 0), each('golem', 0, undefined, undefined, .6)],
    [mob('crow', 5, 0), each('banner', 2, undefined, undefined, .6)],
    [mob('fox', 2, 0), mob('bat', 4, .8)],
    [mob('crow', 6, 0), each('fox', undefined, undefined, undefined, 1.2)]) },

  // ── 第二幕 ──
  a2_pass: { hpScale: ACT_HP[2] * 1.25, groups: stage(PACE[2],
    [each('golem', 1, 3), mob('crow', 9)],
    [mob('fox', 4, 0), mob('crow', 5), each('furnace', 1, undefined, undefined, 1.5), mob('bat', 3, 2)],
    [each('golem', 0, 3), each('golem', 2), mob('fox', 2, .6), mob('bat', 7, 1.2)],
    [mob('crow', 10, 0), mob('fox', 2, 1), each('furnace', undefined, undefined, undefined, 1.8)],
    [each('golem', 1, 3), mob('bat', 9, .4), mob('crow', 6, 1), mob('fox', 3, 1.8)]) },
  a2_patrol: { hpScale: ACT_HP[2] * 1.1, groups: stage(PACE[2],
    [each('golem', 1), each('banner', 0, 3, undefined, .7), each('banner', 2, undefined, undefined, 1.1), mob('crow', 4, .9)],
    [mob('fox', 3, 0), mob('crow', 6), each('banner', 1, 3, undefined, 1)],
    [each('banner', 1, 4), each('golem', 2, undefined, undefined, .2), mob('bat', 6, .8)],
    [each('banner', 0, 3), each('golem', 1, 3, undefined, .3), mob('fox', 2, .6), mob('crow', 5, 1.2)],
    [each('banner', 0, 4), each('banner', 2, 4), each('golem', 1, 3), mob('bat', 6, .8)]) },
  a2_patrolAlt: { hpScale: ACT_HP[2] * 1.1, groups: stage(PACE[2],
    [each('banner', 1, 3), mob('bat', 6), mob('fox', 2, 1.4)],
    [each('banner', 0, 3), each('banner', 2, 3), mob('crow', 6, .6)],
    [each('golem', 1, 3), each('banner', 1, 4, undefined, .5), mob('fox', 3, .8)],
    [each('banner', 2, 4), each('golem', 0), mob('bat', 6, .6), mob('crow', 4, 1.6)],
    [each('banner', 0, 4), each('banner', 2, 4), each('golem', 1, 3, undefined, .4), mob('crow', 5, .8), mob('fox', 2, 2)]) },
  a2_tide: { hpScale: ACT_HP[2] * 1.45, groups: stage(PACE[2],
    [mob('bat', 9, 0), mob('fox', 2, .9)],
    [mob('fox', 5, 0), mob('crow', 6)],
    [mob('fox', 3, 0), mob('furnace', 2, .3), mob('bat', 8, .8), each('golem', 1, 3, undefined, 1.6)],
    [mob('bat', 6, 0), mob('fox', 4, .6), mob('crow', 4, 1.6)],
    [mob('fox', 5, 0), mob('furnace', 2, .8), mob('bat', 9, 1.2)]) },
  a2_wall: { hpScale: ACT_HP[2], groups: stage(PACE[2],
    [each('golem', 0, 3), each('golem', 2, 3), mob('crow', 6)],
    [each('golem', 1, 3), mob('fox', 3), mob('bat', 4, 1.4)],
    [each('golem', 0), each('golem', 2), each('banner', 1, 3, undefined, .6), mob('crow', 6, 1)],
    [each('golem', 1, 3), mob('furnace', 2, .6), mob('bat', 6, 1)],
    [each('golem', 0), each('golem', 1, 4), each('golem', 2), mob('fox', 3, .8), mob('crow', 5, 1.6)]) },
  a2_rampart: { hpScale: ACT_HP[2], groups: stage(PACE[2],
    [each('golem', 1, 4), mob('bat', 6), mob('crow', 3, 1.6)],
    [each('golem', 0), each('golem', 2, 3), mob('fox', 3, .8)],
    [each('golem', 1, 3), mob('crow', 9, .4), each('furnace', undefined, undefined, undefined, 2)],
    [each('golem', 0, 3), each('golem', 2), mob('bat', 6, .8)],
    [each('golem', 0), each('golem', 1, 4), each('golem', 2), each('banner', 1, 3, undefined, .8), mob('fox', 3, 1.2)]) },
  n7_eliteBreak: { hpScale: ACT_HP[2], groups: stage(ELITE_PACE[2],
    [each('golem', 1, 4, 1_450), mob('crow', 6, .7)],
    [each('golem', 0, 3, 1_270), mob('fox', 4, .4)],
    [each('golem', 2, 3, 1_030), each('banner', 1, 4, undefined, .2), mob('bat', 6, .8)],
    [each('golem', 1, 4, 1_450), mob('furnace', 2, .6), mob('crow', 6, 1.2)],
    [each('golem', 0, 4, 1_270), each('golem', 2, 4, 1_270), mob('fox', 4, .6), mob('bat', 5, 1.8)]) },
  a2_hunt: { hpScale: ACT_HP[2], groups: stage(ELITE_PACE[2],
    [each('banner', 0, 4, 800), each('banner', 2, 4, 800), each('golem', 1, 3), mob('crow', 5, .8)],
    [each('banner', 1, 4), mob('fox', 4, .4), mob('bat', 6, 1.2)],
    [each('banner', 0, 5, 900), each('golem', 2, 3), mob('crow', 8, .6)],
    [each('banner', 2, 4), mob('furnace', 2, .4), mob('fox', 3, 1), mob('bat', 5, 1.8)],
    [each('banner', 1, 5, 1_100), each('banner', 0, 4), each('banner', 2, 4), each('golem', 1, 3, undefined, .6), mob('crow', 6, 1)]) },
  a2_flood: { hpScale: ACT_HP[2] * 1.25, groups: stage(PACE[2],
    [mob('crow', 11, 0), mob('bat', 4, 1)],
    [mob('bat', 10, 0), mob('fox', 3, 1)],
    [each('golem', 1, 3), mob('crow', 9, .4), mob('furnace', 2, 1.6)],
    [mob('fox', 4, 0), mob('bat', 8, .6), mob('crow', 5, 1.4)],
    [mob('crow', 10, 0), mob('bat', 8, .8), each('golem', 0, 3, undefined, .4), each('golem', 2, undefined, undefined, .4)]) },
  a2_kiln: { hpScale: ACT_HP[2] * 1.55, groups: stage(PACE[2],
    [mob('furnace', 2, 0), mob('bat', 6, .4), mob('fox', 2, 1.2)],
    [mob('fox', 4, 0), each('furnace', 1, undefined, undefined, .5), mob('crow', 5, 1)],
    [mob('bat', 9, 0), mob('furnace', 2, .8), each('golem', 1, 3, undefined, .4)],
    [mob('fox', 5, 0), mob('bat', 5, .8)],
    [mob('furnace', 3, 0), mob('fox', 4, .8), mob('bat', 8, 1.4)]) },
  n8_caveKing: { boss: 'caveKing', bossCall: ['fox', 'crow'], bossCallMs: 12_000, hpScale: ACT_HP[2], groups: stage(BOSS_PACE,
    [each('golem', 0, 3), mob('crow', 4), each('caveKing', 1, undefined, BOSS_HP.n8_caveKing, .9)],
    [mob('fox', 3, 0), each('banner', 2, 4, undefined, .6)],
    [mob('bat', 5, 0), each('golem', 2, 3, undefined, .6)],
    [mob('furnace', 2, 0), mob('crow', 5, .6)],
    [each('banner', 0, 4), mob('fox', 3, .4)],
    [each('golem', 0, 3), mob('bat', 6, .6)]) },

  // ── 第三幕 ──
  n9_harvest: { hpScale: ACT_HP[3] * 1.3, groups: stage(PACE[3],
    [mob('crow', 11, 0), each('golem', 1, 4, undefined, .7)],
    [mob('bat', 10, 0), mob('fox', 4, .6), mob('furnace', 2, 1.4)],
    [mob('fox', 5, 0), each('golem', 0, 4, undefined, .3), each('golem', 2, 4, undefined, .3), each('banner', 1, 4, undefined, 1)],
    [mob('crow', 10, 0), mob('bat', 6, .8), mob('furnace', 2, 1.6)],
    [mob('bat', 10, 0), mob('crow', 8, .6), mob('fox', 4, 1.4), each('golem', 1, 5, undefined, .4)]) },
  a3_patrol: { hpScale: ACT_HP[3], groups: stage(PACE[3],
    [each('golem', 1, 4), each('banner', 0, 5, undefined, .7), each('banner', 2, 5, undefined, .7), mob('crow', 6, .9)],
    [each('banner', 1, 5), each('banner', 0, 5, undefined, .5), mob('fox', 3, .3), mob('bat', 4, 1.2)],
    [each('banner', 0, 6), each('banner', 2, 5, undefined, .4), each('golem', 2, 5), mob('crow', 6)],
    [each('banner', 2, 5), each('banner', 1, 5, undefined, .4), each('golem', 0, 4, undefined, .2), mob('fox', 3, .6), mob('bat', 4, 1.4)],
    [each('banner', 0, 6), each('banner', 1, 6), each('banner', 2, 6), each('golem', 1, 5, undefined, .4), mob('crow', 6, .8),
      each('furnace', undefined, undefined, undefined, 2)]) },
  a3_rite: { hpScale: ACT_HP[3], groups: stage(PACE[3],
    [each('banner', 1, 5), each('banner', 0, 5, undefined, .6), mob('bat', 6), mob('fox', 2, 1.4)],
    [each('banner', 0, 5), each('banner', 2, 5), each('golem', 1, 4, undefined, .3), mob('crow', 6, .8)],
    [each('banner', 1, 6), each('banner', 2, 5, undefined, .4), mob('fox', 3, .2), each('furnace', undefined, undefined, undefined, .8)],
    [each('banner', 0, 6), each('banner', 1, 5, undefined, .5), each('golem', 2, 5), mob('bat', 6, .6)],
    [each('banner', 0, 6), each('banner', 2, 6), each('banner', 1, 6, undefined, .6), each('golem', 0, 5, undefined, .4),
      each('golem', 2, 5, undefined, .4), mob('crow', 6, .8), mob('fox', 2, 2)]) },
  a3_raid: { hpScale: ACT_HP[3] * 1.55, groups: stage(PACE[3],
    [mob('fox', 4, 0), mob('bat', 9, .6)],
    [mob('furnace', 3, 0), mob('fox', 3, .6), mob('crow', 6, 1.2)],
    [mob('bat', 10, 0), mob('fox', 5, .8), each('golem', 1, 4, undefined, .4)],
    [mob('fox', 6, 0), mob('furnace', 2, .8), mob('bat', 6, 1.4)],
    [mob('fox', 6, 0), mob('bat', 10, .6), mob('furnace', 3, 1.4), each('banner', 1, 5, undefined, .4)]) },
  a3_bastion: { hpScale: ACT_HP[3], groups: stage(PACE[3],
    [each('golem', 0, 5), each('golem', 2, 5), mob('crow', 8)],
    [each('golem', 1, 5, 1_700), mob('fox', 4), mob('bat', 5, 1.4)],
    [each('golem', 0, 4), each('golem', 1, 4), each('golem', 2, 4), each('banner', 1, 5, undefined, .8)],
    [each('golem', 1, 6, 1_900), mob('furnace', 3, .6), mob('crow', 8, 1)],
    [each('golem', 0, 5, 1_700), each('golem', 2, 5, 1_700), each('golem', 1, 5), mob('fox', 5, .8), mob('bat', 6, 1.6)]) },
  a3_bastionAlt: { hpScale: ACT_HP[3], groups: stage(PACE[3],
    [each('golem', 1, 6, 1_900), mob('bat', 8), mob('crow', 4, 1.8)],
    [each('golem', 0, 5), each('golem', 2, 5), mob('fox', 4, .8)],
    [each('golem', 1, 5), each('banner', 0, 5, undefined, .6), each('banner', 2, 5, undefined, .6), mob('crow', 8, 1)],
    [each('golem', 0, 5, 1_700), each('golem', 2, 5, 1_700), mob('furnace', 2, .8), mob('bat', 6, 1.4)],
    [each('golem', 0, 5), each('golem', 1, 6, 1_900), each('golem', 2, 5), mob('fox', 5, .8), mob('crow', 6, 1.8)]) },
  n10_heartDemon: { puzzle: 'heartDemon', hpScale: ACT_HP[3], groups: stage(ELITE_PACE[3],
    [each('heartDemon', 1, undefined, 12_000), mob('crow', 6, .9)],
    [mob('bat', 9, 0), mob('fox', 3, .6)],
    [each('golem', 0, 4), each('golem', 2, 4), mob('crow', 8, .6)],
    [mob('fox', 5, 0), mob('furnace', 2, .8), mob('bat', 6, 1.4)],
    [each('banner', 0, 5), each('banner', 2, 5), mob('crow', 8, .6), mob('fox', 3, 1.8)]) },
  a3_elite: { hpScale: ACT_HP[3], groups: stage(ELITE_PACE[3],
    [each('golem', 0, 5, 1_800), each('golem', 2, 5, 1_800), mob('crow', 6, .9)],
    [each('golem', 1, 6, 2_250), mob('fox', 5, .4)],
    [each('golem', 0, 5), each('banner', 2, 5), mob('bat', 9, .6)],
    [each('golem', 1, 6, 2_250), mob('furnace', 3, .6), mob('crow', 8, 1.2)],
    [each('golem', 0, 6, 2_000), each('golem', 2, 6, 2_000), each('banner', 1, 6, undefined, .4), mob('fox', 5, .8), mob('bat', 6, 1.8)]) },
  a3_legion: { hpScale: ACT_HP[3] * 1.45, groups: stage(PACE[3],
    [mob('crow', 12, 0), mob('bat', 6, 1)],
    [mob('bat', 12, 0), mob('fox', 4, 1)],
    [mob('crow', 10, 0), mob('furnace', 3, .8), each('golem', 1, 4, undefined, .4)],
    [mob('fox', 6, 0), mob('bat', 9, .6), mob('crow', 6, 1.6)],
    [mob('crow', 12, 0), mob('bat', 10, .8), each('golem', 0, 5, undefined, .4), each('golem', 2, 5, undefined, .4), mob('fox', 4, 2)]) },
  a3_storm: { hpScale: ACT_HP[3] * 1.45, groups: stage(PACE[3],
    [mob('furnace', 3, 0), mob('bat', 8, .4), mob('fox', 3, 1.2)],
    [mob('fox', 6, 0), mob('crow', 8, .6)],
    [mob('bat', 12, 0), mob('furnace', 2, .8), each('banner', 1, 5, undefined, .4)],
    [mob('fox', 5, 0), mob('furnace', 3, .6), each('golem', 1, 5, undefined, .4)],
    [mob('fox', 6, 0), mob('bat', 12, .6), mob('furnace', 3, 1.4)]) },
  n12_tribulation: { boss: 'caveKing', tribulation: true, bossCall: ['fox', 'bat', 'bat', 'crow'], bossCallMs: 10_000, hpScale: ACT_HP[3],
    groups: stage(BOSS_PACE,
      [each('golem', 0, 5), mob('crow', 4), each('caveKing', 1, undefined, BOSS_HP.n12_tribulation, .9)],
      [mob('fox', 4, 0), each('banner', 2, 6, undefined, .6)],
      [mob('bat', 5, 0), each('golem', 2, 5, undefined, .6)],
      [mob('furnace', 3, 0), each('banner', 0, 6, undefined, .6)],
      [each('golem', 0, 5), each('golem', 2, 5), mob('fox', 4, .6)],
      [mob('bat', 6, 0), mob('furnace', 2, .8), each('banner', 2, 6, undefined, .4)],
      [each('golem', 0, 6), each('golem', 2, 6), mob('fox', 5, .6)]) },
} satisfies Record<string, BattleSpec>;

// 新怪与精英词缀编进既有波次：提灯鬼自第一幕后半登场，噬灵童子、穿山妖与词缀精英自第二幕起；
// 第三幕把它们混编成「验证构筑」的考题（点名、对空、近身防守、多段命中各有高光场）。
const tagged = (affix: AffixId, part: Part): Part => (n, seconds) => part(n, seconds).map(item => ({ ...item, affix }));
const reinforce = (key: keyof typeof BATTLES, act: 1 | 2 | 3, ...extras: readonly (readonly [number, ...Part[]])[]) => {
  const groups: SpawnGroup[] = BATTLES[key].groups;
  for (const [n, ...parts] of extras) for (const part of parts) groups.push(...part(n, n > 1 ? (n - 1) * PACE[act] : .1));
};
reinforce('a1_dusk', 1, [3, mob('lanternGhost', 2, 1)]);
reinforce('a1_duskAlt', 1, [4, mob('lanternGhost', 2, 1)]);
reinforce('a1_swarm', 1, [3, mob('lanternGhost', 3, 1.2)]);
reinforce('a1_ridgeAlt', 1, [4, mob('lanternGhost', 2, 1)]);
reinforce('a1_guard', 1, [3, mob('lanternGhost', 2, 1.2)]);
reinforce('a2_pass', 2, [3, mob('lanternGhost', 3, 1.5)], [4, each('burrower', 1, undefined, undefined, 1)]);
reinforce('a2_flood', 2, [3, tagged('split', mob('crow', 2, 1.5))], [5, mob('lanternGhost', 3, 1.5)]);
reinforce('a2_patrol', 2, [2, each('spiritboy', 2, undefined, undefined, 1.2)], [4, each('spiritboy', 0, undefined, undefined, 1.5)]);
reinforce('a2_patrolAlt', 2, [3, mob('spiritboy', 2, 1.2)]);
reinforce('a2_tide', 2, [2, each('burrower', 1, undefined, undefined, 1)], [4, mob('burrower', 2, 1)]);
reinforce('a2_kiln', 2, [3, tagged('swift', mob('fox', 2, 1.2))], [4, each('burrower', 0, undefined, undefined, 1)]);
reinforce('a2_wall', 2, [3, tagged('guard', each('golem', 1, undefined, undefined, .6))], [4, each('spiritboy', 1, undefined, undefined, 1.2)]);
reinforce('a2_rampart', 2, [3, tagged('thick', each('golem', 1, undefined, undefined, .6))], [4, mob('lanternGhost', 2, 1.2)]);
reinforce('n7_eliteBreak', 2, [2, tagged('guard', each('golem', 2, 3, undefined, .8))], [4, mob('burrower', 2, 1)]);
reinforce('a2_hunt', 2, [3, mob('spiritboy', 2, 1.2)], [4, tagged('mend', each('banner', 1, 3, undefined, .8))]);
reinforce('n8_caveKing', 2, [2, each('spiritboy', 0, undefined, undefined, 1.5)]);
reinforce('n9_harvest', 3, [3, tagged('split', mob('crow', 3, 1.5))], [4, mob('lanternGhost', 4, 1.2)]);
reinforce('a3_legion', 3, [2, mob('lanternGhost', 4, 1.2)], [4, tagged('split', mob('bat', 2, 1.5)), tagged('mend', each('banner', 1, 4, undefined, 1))]);
reinforce('a3_patrol', 3, [2, mob('spiritboy', 2, 1.2)], [4, tagged('mend', each('banner', 1, 4, undefined, .8))]);
reinforce('a3_rite', 3, [3, mob('spiritboy', 2, 1.2)], [4, mob('burrower', 2, 1)]);
reinforce('a3_raid', 3, [2, mob('burrower', 3, 1)], [4, tagged('swift', mob('fox', 3, 1.2))]);
reinforce('a3_storm', 3, [3, mob('lanternGhost', 4, 1.2)], [4, mob('burrower', 2, 1)]);
reinforce('a3_bastion', 3, [3, tagged('guard', each('golem', 1, 4, undefined, .6))], [4, tagged('thick', each('golem', 0, undefined, undefined, .6))]);
reinforce('a3_bastionAlt', 3, [2, tagged('guard', each('golem', 1, 4, undefined, .6))], [4, mob('burrower', 2, 1)]);
reinforce('a3_elite', 3, [2, tagged('thick', each('golem', 2, 4, undefined, .8))], [4, tagged('guard', each('golem', 1, 5, undefined, .6)), each('spiritboy', 0, undefined, undefined, 1.5)]);
reinforce('n10_heartDemon', 3, [2, mob('lanternGhost', 3, 1.2)]);
reinforce('n12_tribulation', 3, [2, mob('burrower', 2, 1.2)], [3, each('spiritboy', 2, undefined, undefined, 1.5)]);
export type WaveId = keyof typeof BATTLES;

// Keep the preview and the actual encounter together, including reused waves.
// waves[0] 是首局固定打的那套；第二趟起同一节点位从整个列表里抽（同一趟不重复出同一套）。
type Destination = { kind: Venue; trait?: never } |
  { kind: FightKind; trait: Trait; waves: readonly [WaveId, ...WaveId[]] };
const destinations: Record<NodeId, Destination> = {
  n1_firstFight: { kind: 'battle', trait: '重甲压阵', waves: ['n1_firstFight'] },
  n1_batRaid: { kind: 'battle', trait: '疾影突进', waves: ['n1_batRaid'] },
  n2a_crowTide: { kind: 'battle', trait: '妖潮群聚', waves: ['n2a_crowTide', 'a1_swarm'] },
  n2b_bannerHunt: { kind: 'elite', trait: '后排施法', waves: ['n2b_bannerHunt'] },
  a1_ridge: { kind: 'battle', trait: '重甲压阵', waves: ['a1_ridge', 'a1_ridgeAlt'] },
  a1_dusk: { kind: 'battle', trait: '疾影突进', waves: ['a1_dusk', 'a1_duskAlt'] },
  a1_swarm: { kind: 'battle', trait: '妖潮群聚', waves: ['a1_swarm', 'n2a_crowTide'] },
  a1_guard: { kind: 'elite', trait: '重甲压阵', waves: ['a1_guard'] },
  n4_mountainLord: { kind: 'boss', trait: '重甲压阵', waves: ['n4_mountainLord'] },
  a2_pass: { kind: 'battle', trait: '妖潮群聚', waves: ['a2_pass', 'a2_flood'] },
  a2_patrol: { kind: 'battle', trait: '后排施法', waves: ['a2_patrol', 'a2_patrolAlt'] },
  a2_tide: { kind: 'battle', trait: '疾影突进', waves: ['a2_tide', 'a2_kiln'] },
  a2_wall: { kind: 'battle', trait: '重甲压阵', waves: ['a2_wall', 'a2_rampart'] },
  n7_eliteBreak: { kind: 'elite', trait: '重甲压阵', waves: ['n7_eliteBreak'] },
  a2_hunt: { kind: 'elite', trait: '后排施法', waves: ['a2_hunt'] },
  a2_flood: { kind: 'battle', trait: '妖潮群聚', waves: ['a2_flood', 'a2_pass'] },
  a2_kiln: { kind: 'battle', trait: '疾影突进', waves: ['a2_kiln', 'a2_tide'] },
  a2_rampart: { kind: 'battle', trait: '重甲压阵', waves: ['a2_rampart', 'a2_wall'] },
  n8_caveKing: { kind: 'boss', trait: '重甲压阵', waves: ['n8_caveKing'] },
  n9_harvest: { kind: 'battle', trait: '妖潮群聚', waves: ['n9_harvest', 'a3_legion'] },
  a3_patrol: { kind: 'battle', trait: '后排施法', waves: ['a3_patrol', 'a3_rite'] },
  a3_raid: { kind: 'battle', trait: '疾影突进', waves: ['a3_raid', 'a3_storm'] },
  a3_bastion: { kind: 'battle', trait: '重甲压阵', waves: ['a3_bastion', 'a3_bastionAlt'] },
  n10_heartDemon: { kind: 'elite', trait: '心魔封印', waves: ['n10_heartDemon'] },
  a3_elite: { kind: 'elite', trait: '重甲压阵', waves: ['a3_elite'] },
  a3_legion: { kind: 'battle', trait: '妖潮群聚', waves: ['a3_legion', 'n9_harvest'] },
  a3_storm: { kind: 'battle', trait: '疾影突进', waves: ['a3_storm', 'a3_raid'] },
  a3_rite: { kind: 'battle', trait: '后排施法', waves: ['a3_rite', 'a3_patrol'] },
  n12_tribulation: { kind: 'boss', trait: '首领渡劫', waves: ['n12_tribulation'] },
  a1_market: { kind: 'market' }, a2_market: { kind: 'market' }, a3_market: { kind: 'market' },
  a1_market2: { kind: 'market' }, a2_market2: { kind: 'market' }, a3_market2: { kind: 'market' },
  a1_forge: { kind: 'forge' }, a2_forge: { kind: 'forge' }, a3_forge: { kind: 'forge' },
  a1_forge2: { kind: 'forge' }, a2_forge2: { kind: 'forge' }, a3_forge2: { kind: 'forge' },
  a1_ruins: { kind: 'ruins' }, a2_ruins: { kind: 'ruins' }, a3_ruins: { kind: 'ruins' },
  a1_spring: { kind: 'spring' }, a2_spring: { kind: 'spring' }, a3_spring: { kind: 'spring' },
};
/** 遭遇池里波次的套数。 */
export const WAVE_COUNT = Object.keys(BATTLES).length;

export function createMap(first: boolean, rng: RngStreams): ActMapGraph {
  const hands = routes.flat();
  const used = new Set<WaveId>();
  return hands.flatMap((ids, i) => ids.map(id => {
    const destination = destinations[id];
    const { kind, trait } = destination;
    const act = (Math.floor(i / STEPS_PER_ACT) + 1) as Act;
    const node: RunNode = { id, act, step: i + 1, kind, next: [...(hands[i + 1] ?? [])] };
    if (trait) node.trait = trait;
    if (first) return node;
    if (kind === 'battle' || kind === 'elite') node.variation = pick(['bat', 'crow', 'fox', 'golem'], rng, 'mapStream');
    if (destination.trait && destination.waves.length > 1) {
      // 第二趟起：同一节点位换着打，同一趟里一套波次只出一次。
      const fresh = destination.waves.filter(wave => !used.has(wave));
      const chosen = pick(fresh.length ? fresh : destination.waves, rng, 'mapStream')!;
      used.add(chosen);
      if (chosen !== destination.waves[0]) node.wave = chosen;
    }
    return node;
  }));
}

/** `first`：首局不加第二趟起的血量倍率（老少皆宜的入门档，深度留给后续趟数）。 */
export function battleSpec(node: RunNode, clouds: number, first = true): BattleSpec | undefined {
  const destination = destinations[node.id];
  if (!destination.trait) return;
  const base: BattleSpec = BATTLES[node.wave && destination.waves.includes(node.wave) ? node.wave : destination.waves[0]];
  let groups = [...base.groups];
  if (node.variation) {
    // 第二趟起的添头跟着第二波一起压上来。
    const second = Math.min(...groups.filter(item => item.wave === 2).map(item => item.atMs)) / 1000;
    const count = { golem: 1, fox: 3 }[node.variation as string] ?? 5;
    groups.push({ ...group(second + 1.2, node.variation, count, count > 1 ? GAP : 0), wave: 2 });
  }
  const veteran = first ? 1 : VETERAN_HP[node.act];
  const hpScale = (base.hpScale ?? 1) * veteran;
  if (!first) groups = groups.map(item => item.hp ? { ...item, hp: Math.round(item.hp * veteran) } : item);
  return {
    ...base, groups, ...(hpScale === 1 ? {} : { hpScale }),
    aliveCap: base.boss ? ALIVE_CAP.boss : ALIVE_CAP.battle,
    // 首战沿用战斗默认时限（首局保底场靠它收场）。
    ...(node.step > 1 ? { maxMs: FIGHT_MAX_MS[node.kind as FightKind] } : {}),
    ...(node.id === 'n12_tribulation' ? { clouds } : {}),
  };
}
