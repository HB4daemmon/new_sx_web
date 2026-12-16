import { ALIVE_CAP, type BattleSpec, type SpawnGroup } from './battle.js';
import type { ChoiceId, EnemyId, NodeId } from './ids.js';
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
}

export type ActMapGraph = RunNode[];
export const STEPS_PER_ACT = 4;
export const isFight = (node: RunNode) => node.trait !== undefined;
export const decisions: Record<NodeKind, readonly ChoiceId[]> = {
  battle: [], elite: [], boss: [],
  market: ['refresh', 'leave'],
  forge: ['hone', 'reforge', 'salvage'],
  ruins: ['explore', 'pact', 'withdraw'],
  spring: ['heal', 'restFill', 'restTune'],
};

// Each choice advances to the entire next hand. No hidden edges or preview-only destinations.
const routes = [
  [['n1_firstFight', 'n1_batRaid'], ['n2a_crowTide', 'n2b_bannerHunt', 'a1_ruins'],
    ['a1_forge', 'a1_market', 'a1_spring'], ['n4_mountainLord']],
  [['a2_pass', 'a2_patrol'], ['n7_eliteBreak', 'a2_market', 'a2_ruins'],
    ['a2_forge', 'a2_tide', 'a2_spring'], ['n8_caveKing']],
  [['n9_harvest', 'a3_patrol'], ['n10_heartDemon', 'a3_market', 'a3_ruins'],
    ['a3_forge', 'a3_elite', 'a3_spring'], ['n12_tribulation']],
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

/** 每幕的血量倍率（未写明 hp 的怪）；第二趟起各幕再乘 VETERAN_HP（写明 hp 的怪同乘）。 */
export const ACT_HP = { 1: 1.25, 2: 2.1, 3: 3.0 } as const;
export const VETERAN_HP = { 1: 1.15, 2: 1.4, 3: 1.5 } as const;

// 每场三个战术波次：前排重甲顶线、侧翼疾狐突进、后排幡主施法，成排压境。清场后动态拉下波。
// 第二、三幕每个节点独立配置，血量按幕递进（hpScale），精锐带 3–6 层玄符盾。
const BATTLES = {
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
  n2a_crowTide: { hpScale: ACT_HP[1], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), ...pack(1, .6, 'crow', 9),
    wave(2, 9, 'fox', 1, 0, { lane: 0 }), wave(2, 9, 'fox', 1, 0, { lane: 2 }), ...pack(2, 9.5, 'crow', 8), wave(2, 11, 'fox', 1, 0),
    wave(3, 18, 'golem', 1, 0, { lane: 0 }), ...pack(3, 18.4, 'bat', 9), wave(3, 19.4, 'fox', 2, .6),
  ] },
  n2b_bannerHunt: { hpScale: ACT_HP[1], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), ...pack(1, .6, 'crow', 5), wave(1, 1, 'banner', 1, 0, { lane: 2 }),
    wave(2, 9, 'banner', 1, 0, { lane: 0 }), wave(2, 9.4, 'fox', 3, .6), ...pack(2, 10, 'crow', 5),
    wave(3, 18, 'golem', 1, 0, { lane: 2, hp: 520, shield: 3 }), ...pack(3, 18.4, 'bat', 6), wave(3, 19.2, 'fox', 2, .6),
  ] },
  n4_mountainLord: { boss: 'boss', bossCall: ['crow', 'crow'], bossCallMs: 12_000, hpScale: ACT_HP[1], groups: [
    wave(1, .1, 'crow', 3, GAP), wave(1, 1.2, 'boss', 1, 0, { lane: 1, hp: 4_400 }),
    wave(2, 9, 'golem', 1, 0, { lane: 0 }), wave(2, 9.4, 'fox', 2, .6),
    wave(3, 18, 'bat', 4, GAP), wave(3, 18.6, 'fox', 1, 0),
  ] },
  a2_pass: { hpScale: ACT_HP[2], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, shield: 3 }), ...pack(1, .6, 'crow', 9),
    wave(2, 10, 'fox', 4, .6), ...pack(2, 10.5, 'crow', 5), wave(2, 11.5, 'furnace', 1, 0, { lane: 1 }), wave(2, 12, 'bat', 3, GAP),
    wave(3, 20, 'golem', 1, 0, { lane: 0, shield: 3 }), wave(3, 20, 'golem', 1, 0, { lane: 2 }),
    wave(3, 20.6, 'fox', 2, .6), ...pack(3, 21.2, 'bat', 7),
  ] },
  a2_patrol: { hpScale: ACT_HP[2], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), wave(1, .8, 'banner', 1, 0, { lane: 0, shield: 3 }),
    wave(1, 1.2, 'banner', 1, 0, { lane: 2 }), wave(1, 1, 'crow', 4, GAP),
    wave(2, 10, 'fox', 4, .6), ...pack(2, 10.5, 'crow', 6),
    wave(3, 20, 'banner', 1, 0, { lane: 1, shield: 4 }), wave(3, 20.2, 'golem', 1, 0, { lane: 2 }), ...pack(3, 20.8, 'bat', 6),
  ] },
  n7_eliteBreak: { hpScale: ACT_HP[2], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, hp: 1_450, shield: 4 }), ...pack(1, .8, 'crow', 6),
    wave(2, 10, 'golem', 1, 0, { lane: 0, hp: 1_270, shield: 3 }), wave(2, 10.4, 'fox', 4, .6),
    wave(3, 20, 'golem', 1, 0, { lane: 2, hp: 1_030, shield: 3 }), wave(3, 20.2, 'banner', 1, 0, { lane: 1, shield: 4 }),
    ...pack(3, 20.8, 'bat', 6),
  ] },
  a2_tide: { hpScale: ACT_HP[2], groups: [
    ...pack(1, .1, 'bat', 9), wave(1, 1, 'fox', 2, .6),
    wave(2, 10, 'fox', 5, .6), ...pack(2, 10.5, 'crow', 6),
    wave(3, 20, 'fox', 3, .6), wave(3, 20.3, 'furnace', 2, 1.2), ...pack(3, 20.8, 'bat', 8),
    wave(3, 21.6, 'golem', 1, 0, { lane: 1, shield: 3 }),
  ] },
  n8_caveKing: { boss: 'caveKing', bossCall: ['fox', 'crow'], bossCallMs: 9_000, hpScale: ACT_HP[2], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, shield: 3 }), wave(1, .6, 'crow', 4, GAP),
    wave(1, 1, 'caveKing', 1, 0, { lane: 1, hp: 7_800 }),
    wave(2, 10, 'fox', 4, .6), wave(2, 10.6, 'banner', 1, 0, { lane: 2, shield: 4 }),
    wave(3, 20, 'bat', 5, GAP), wave(3, 20.6, 'golem', 1, 0, { lane: 2, shield: 4 }),
  ] },
  n9_harvest: { hpScale: ACT_HP[3], groups: [
    ...pack(1, .1, 'crow', 11), wave(1, .8, 'golem', 1, 0, { lane: 1, shield: 4 }),
    ...pack(2, 11, 'bat', 10), wave(2, 11.6, 'fox', 4, .6), wave(2, 12.4, 'furnace', 2, 1.5),
    wave(3, 22, 'fox', 5, .6), wave(3, 22.3, 'golem', 1, 0, { lane: 0, shield: 4 }),
    wave(3, 22.3, 'golem', 1, 0, { lane: 2, shield: 4 }), wave(3, 23, 'banner', 1, 0, { lane: 1, shield: 4 }),
  ] },
  a3_patrol: { hpScale: ACT_HP[3], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, shield: 4 }), wave(1, .8, 'banner', 1, 0, { lane: 0, shield: 5 }),
    wave(1, .8, 'banner', 1, 0, { lane: 2, shield: 5 }), ...pack(1, 1, 'crow', 6),
    wave(2, 11, 'banner', 1, 0, { lane: 1, shield: 5 }), wave(2, 11.3, 'fox', 5, .6), wave(2, 11.8, 'furnace', 1, 0, { lane: 0 }),
    wave(2, 12.2, 'bat', 5, GAP),
    wave(3, 22, 'banner', 1, 0, { lane: 0, shield: 6 }), wave(3, 22, 'golem', 1, 0, { lane: 2, shield: 5 }),
    ...pack(3, 22.5, 'crow', 8),
  ] },
  n10_heartDemon: { puzzle: 'heartDemon', hpScale: ACT_HP[3], groups: [
    wave(1, .1, 'heartDemon', 1, 0, { lane: 1, hp: 7_400 }), ...pack(1, 1, 'crow', 6),
    ...pack(2, 11, 'bat', 9), wave(2, 11.6, 'fox', 3, .6),
    wave(3, 22, 'golem', 1, 0, { lane: 0, shield: 4 }), wave(3, 22, 'golem', 1, 0, { lane: 2, shield: 4 }),
    ...pack(3, 22.6, 'crow', 8),
  ] },
  a3_elite: { hpScale: ACT_HP[3], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, hp: 1_800, shield: 5 }), wave(1, .1, 'golem', 1, 0, { lane: 2, hp: 1_800, shield: 5 }),
    ...pack(1, 1, 'crow', 6),
    wave(2, 11, 'golem', 1, 0, { lane: 1, hp: 2_250, shield: 6 }), wave(2, 11.4, 'fox', 5, .6),
    wave(3, 22, 'golem', 1, 0, { lane: 0, shield: 5 }), wave(3, 22, 'banner', 1, 0, { lane: 2, shield: 5 }),
    ...pack(3, 22.6, 'bat', 9),
  ] },
  n12_tribulation: { boss: 'caveKing', tribulation: true, bossCall: ['fox', 'bat', 'bat', 'crow'], bossCallMs: 8_000, hpScale: ACT_HP[3], groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, shield: 5 }), wave(1, .6, 'crow', 4, GAP),
    wave(1, 1, 'caveKing', 1, 0, { lane: 1, hp: 14_000 }),
    wave(2, 11, 'fox', 4, .6), wave(2, 11.6, 'banner', 1, 0, { lane: 2, shield: 6 }),
    wave(3, 22, 'bat', 5, GAP), wave(3, 22.6, 'golem', 1, 0, { lane: 2, shield: 5 }),
  ] },
} satisfies Partial<Record<NodeId, BattleSpec>>;

// Keep the preview and the actual encounter together, including reused waves.
type Destination = { kind: Venue; trait?: never } |
  { kind: FightKind; trait: Trait; wave: keyof typeof BATTLES };
const destinations: Record<NodeId, Destination> = {
  n1_firstFight: { kind: 'battle', trait: '重甲压阵', wave: 'n1_firstFight' },
  n1_batRaid: { kind: 'battle', trait: '疾影突进', wave: 'n1_batRaid' },
  n2a_crowTide: { kind: 'battle', trait: '妖潮群聚', wave: 'n2a_crowTide' },
  n2b_bannerHunt: { kind: 'elite', trait: '后排施法', wave: 'n2b_bannerHunt' },
  n4_mountainLord: { kind: 'boss', trait: '重甲压阵', wave: 'n4_mountainLord' },
  a2_pass: { kind: 'battle', trait: '妖潮群聚', wave: 'a2_pass' },
  a2_patrol: { kind: 'battle', trait: '后排施法', wave: 'a2_patrol' },
  n7_eliteBreak: { kind: 'elite', trait: '重甲压阵', wave: 'n7_eliteBreak' },
  a2_tide: { kind: 'battle', trait: '疾影突进', wave: 'a2_tide' },
  n8_caveKing: { kind: 'boss', trait: '重甲压阵', wave: 'n8_caveKing' },
  n9_harvest: { kind: 'battle', trait: '妖潮群聚', wave: 'n9_harvest' },
  a3_patrol: { kind: 'battle', trait: '后排施法', wave: 'a3_patrol' },
  n10_heartDemon: { kind: 'elite', trait: '心魔封印', wave: 'n10_heartDemon' },
  a3_elite: { kind: 'elite', trait: '重甲压阵', wave: 'a3_elite' },
  n12_tribulation: { kind: 'boss', trait: '首领渡劫', wave: 'n12_tribulation' },
  a1_market: { kind: 'market' }, a2_market: { kind: 'market' }, a3_market: { kind: 'market' },
  a1_forge: { kind: 'forge' }, a2_forge: { kind: 'forge' }, a3_forge: { kind: 'forge' },
  a1_ruins: { kind: 'ruins' }, a2_ruins: { kind: 'ruins' }, a3_ruins: { kind: 'ruins' },
  a1_spring: { kind: 'spring' }, a2_spring: { kind: 'spring' }, a3_spring: { kind: 'spring' },
};

export function createMap(first: boolean, rng: RngStreams): ActMapGraph {
  const hands = routes.flat();
  return hands.flatMap((ids, i) => ids.map(id => {
    const { kind, trait } = destinations[id];
    const act = (Math.floor(i / STEPS_PER_ACT) + 1) as Act;
    const node: RunNode = { id, act, step: i + 1, kind, next: [...(hands[i + 1] ?? [])] };
    if (trait) node.trait = trait;
    if (!first && kind === 'battle') node.variation = pick(['bat', 'crow', 'fox', 'golem'], rng, 'mapStream');
    return node;
  }));
}

/** `first`：首局不加第二趟起的血量倍率（老少皆宜的入门档，深度留给后续趟数）。 */
export function battleSpec(node: RunNode, clouds: number, first = true): BattleSpec | undefined {
  const destination = destinations[node.id];
  if (!destination.trait) return;
  const base: BattleSpec = BATTLES[destination.wave];
  let groups = [...base.groups];
  if (node.variation) {
    groups.push({ ...group(10.2, node.variation, node.variation === 'golem' ? 1 : 5, node.variation === 'golem' ? 0 : GAP), wave: 2 });
  }
  const veteran = first ? 1 : VETERAN_HP[node.act];
  const hpScale = (base.hpScale ?? 1) * veteran;
  if (!first) groups = groups.map(item => item.hp ? { ...item, hp: Math.round(item.hp * veteran) } : item);
  return {
    ...base, groups, ...(hpScale === 1 ? {} : { hpScale }),
    aliveCap: base.boss ? ALIVE_CAP.boss : ALIVE_CAP.battle,
    ...(node.id === 'n12_tribulation' ? { clouds } : {}),
  };
}
