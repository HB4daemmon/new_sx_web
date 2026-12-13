import type { BattleSpec, SpawnGroup } from './battle.js';
import type { EnemyId, NodeId } from './ids.js';
import { pick, type RngStreams } from './rng.js';

type Act = 1 | 2 | 3;
type NodeKind = 'battle' | 'event' | 'choice';
export interface RunNode {
  id: NodeId;
  act: Act;
  step: number;
  kind: NodeKind;
  next: NodeId[];
  variation?: EnemyId;
}

export type ActMapGraph = RunNode[];

function node(id: NodeId, step: number, kind: NodeKind, ...next: NodeId[]): RunNode {
  const act: Act = step <= 4 ? 1 : step <= 8 ? 2 : 3;
  return { id, act, step, kind, next };
}

export function createMap(first: boolean, rng: RngStreams): ActMapGraph {
  const nodes = [
    node('n1_firstFight', 1, 'battle', 'n2a_crowTide', 'n2b_bannerHunt'),
    node('n2a_crowTide', 2, 'battle', 'n3_teahouse'),
    node('n2b_bannerHunt', 2, 'battle', 'n3_teahouse'),
    node('n3_teahouse', 3, 'event', 'n4_mountainLord'),
    node('n4_mountainLord', 4, 'battle', 'n5_omen'),
    node('n5_omen', 5, 'event', 'n6a_fawn', 'n6b_escort'),
    node('n6a_fawn', 6, 'choice', 'n7_eliteBreak'),
    node('n6b_escort', 6, 'choice', 'n7_eliteBreak'),
    node('n7_eliteBreak', 7, 'battle', 'n8_caveKing'),
    node('n8_caveKing', 8, 'battle', 'n9_harvest'),
    node('n9_harvest', 9, 'battle', 'n10_heartDemon'),
    node('n10_heartDemon', 10, 'battle', 'n11_rest'),
    node('n11_rest', 11, 'event', 'n12_tribulation'),
    node('n12_tribulation', 12, 'battle'),
  ];
  if (first) return nodes;
  for (const current of nodes) {
    if (current.kind === 'battle' && !['n10_heartDemon', 'n12_tribulation'].includes(current.id)) {
      current.variation = pick(['bat', 'crow', 'fox', 'golem'] as const, rng, 'mapStream');
    }
    if (current.next.length > 1 && pick([false, true], rng, 'mapStream')) current.next.reverse();
  }
  // The optional encounter and teahouse can trade places in later expeditions.
  if (pick([false, true], rng, 'mapStream')) {
    nodes[0].next = ['n3_teahouse'];
    nodes[3].next = ['n2a_crowTide', 'n2b_bannerHunt'];
    nodes[3].step = 2;
    for (const alternate of [nodes[1], nodes[2]]) {
      alternate.step = 3;
      alternate.next = ['n4_mountainLord'];
    }
  }
  return nodes;
}

const group = (seconds: number, kind: EnemyId, count: number, gap: number, lane?: number, hp?: number): SpawnGroup =>
  ({ atMs: seconds * 1000, kind, count, gapMs: gap * 1000, lane, hp });

const BATTLES: Partial<Record<NodeId, BattleSpec>> = {
  n1_firstFight: { minMs: 30_000, groups: [
    group(0.6, 'crow', 6, 1.4), group(12, 'bat', 8, 0.55), group(18, 'golem', 1, 0, 1, 230),
    group(23, 'crow', 6, 0.5),
  ] },
  n2a_crowTide: { minMs: 32_000, groups: [
    group(0.7, 'crow', 16, 1.1), group(6, 'golem', 2, 5), group(11, 'fox', 8, 1.5), group(24, 'bat', 9, 0.55),
  ] },
  n2b_bannerHunt: { minMs: 32_000, groups: [
    group(0.6, 'crow', 8, 1), group(5, 'banner', 1, 0, 2), group(8, 'golem', 2, 5), group(17, 'banner', 1, 0, 0),
    group(23, 'fox', 5, 1.2),
  ] },
  n3_teahouse: { minMs: 10_000, groups: [
    group(0.5, 'crow', 5, 1.1), group(6, 'fox', 1, 0, 1),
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
};

export function battleSpec(node: RunNode, clouds: number): BattleSpec | undefined {
  const base = BATTLES[node.id];
  if (!base) return undefined;
  if (node.id === 'n12_tribulation') return { ...base, clouds };
  return node.variation ? { ...base,
    groups: [...base.groups, group(19, node.variation, node.variation === 'golem' ? 1 : 6, 0.9)] } : base;
}
