import type { BattleSpec, SpawnGroup } from './battle.js';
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

const BATTLES = {
  n1_firstFight: { minMs: 30_000, groups: [
    group(0.6, 'crow', 6, 1.4), group(12, 'bat', 8, 0.55), group(18, 'golem', 1, 0, 1, 230),
    group(23, 'crow', 6, 0.5),
  ] },
  n1_batRaid: { minMs: 28_000, groups: [
    group(.6, 'bat', 8, 1), group(9, 'crow', 7, .7), group(15, 'fox', 3, 2), group(20, 'bat', 9, .6),
  ] },
  n2a_crowTide: { minMs: 32_000, groups: [
    group(0.7, 'crow', 16, 1.1), group(6, 'golem', 2, 5), group(11, 'fox', 8, 1.5), group(24, 'bat', 9, 0.55),
  ] },
  n2b_bannerHunt: { minMs: 32_000, groups: [
    group(0.6, 'crow', 8, 1), group(5, 'banner', 1, 0, 2), group(8, 'golem', 2, 5), group(17, 'banner', 1, 0, 0),
    group(23, 'fox', 5, 1.2),
  ] },
  n4_mountainLord: { minMs: 42_000, groups: [
    group(0.5, 'crow', 9, 0.72), group(5, 'boss', 1, 0, 1), group(23, 'fox', 8, 1.2),
    group(33, 'bat', 9, 0.64),
  ] },
  n7_eliteBreak: { minMs: 35_000, groups: [
    group(1, 'golem', 1, 0, 1, 980), group(2, 'crow', 11, 1.1),
    group(15, 'golem', 1, 0, 2, 900), group(23, 'fox', 7, 1.2),
  ] },
  n8_caveKing: { minMs: 45_000, groups: [
    group(1, 'caveKing', 1, 0, 1), group(4, 'golem', 2, 9), group(16, 'fox', 10, 1.35),
    group(33, 'bat', 12, 0.64),
  ] },
  n9_harvest: { minMs: 34_000, groups: [
    group(1, 'crow', 22, 0.5), group(12, 'bat', 24, 0.5), group(24, 'fox', 9, 0.68),
  ] },
  n10_heartDemon: { minMs: 44_000, puzzle: 'heartDemon', groups: [
    group(0.5, 'heartDemon', 1, 0, 1), group(13, 'bat', 12, 0.9), group(29, 'golem', 2, 7),
  ] },
  n12_tribulation: { minMs: 45_000, groups: [
    group(1, 'caveKing', 1, 0, 1, 3800), group(14, 'fox', 12, 0.95), group(25, 'golem', 2, 4.5), group(31, 'bat', 15, 0.62),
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
  a2_pass: { kind: 'battle', trait: '妖潮群聚', wave: 'n2a_crowTide' },
  a2_patrol: { kind: 'battle', trait: '后排施法', wave: 'n2b_bannerHunt' },
  n7_eliteBreak: { kind: 'elite', trait: '重甲压阵', wave: 'n7_eliteBreak' },
  a2_tide: { kind: 'battle', trait: '疾影突进', wave: 'n9_harvest' },
  n8_caveKing: { kind: 'boss', trait: '重甲压阵', wave: 'n8_caveKing' },
  n9_harvest: { kind: 'battle', trait: '妖潮群聚', wave: 'n9_harvest' },
  a3_patrol: { kind: 'battle', trait: '后排施法', wave: 'n2b_bannerHunt' },
  n10_heartDemon: { kind: 'elite', trait: '心魔封印', wave: 'n10_heartDemon' },
  a3_elite: { kind: 'elite', trait: '重甲压阵', wave: 'n7_eliteBreak' },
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

export function battleSpec(node: RunNode, clouds: number): BattleSpec | undefined {
  const destination = destinations[node.id];
  if (!destination.trait) return;
  const base = BATTLES[destination.wave];
  const groups = [...base.groups];
  if (node.variation) groups.push(group(19, node.variation, node.variation === 'golem' ? 1 : 6, .9));
  return { ...base, groups, ...(node.id === 'n12_tribulation' ? { clouds } : {}) };
}
