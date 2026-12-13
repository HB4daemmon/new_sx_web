import type { BattleSpec, SpawnGroup } from './battle.js';
import type { ChoiceId, EnemyId, FactionId, NodeId } from './ids.js';
import { pick, random, type RngStreams } from './rng.js';

type Act = 1 | 2 | 3;
export type NodeKind = 'battle' | 'elite' | 'market' | 'forge' | 'dojo' | 'ruins' | 'spring' | 'boss';
export interface RunNode {
  id: NodeId;
  act: Act;
  step: number;
  kind: NodeKind;
  faction: FactionId;
  next: NodeId[];
  variation?: EnemyId;
}

export type ActMapGraph = RunNode[];
export const isFight = (node: RunNode) => ['battle', 'elite', 'boss'].includes(node.kind);
export const decisions: Record<NodeKind, readonly ChoiceId[]> = {
  battle: [], elite: [], boss: [],
  market: ['refresh', 'dispel', 'leave'],
  forge: ['hone', 'reforge', 'salvage'],
  dojo: ['sword', 'thunder', 'overflow', 'seal'],
  ruins: ['explore', 'pact', 'withdraw'],
  spring: ['heal', 'restFill', 'restTune'],
};

const routes = [
  [['n1_firstFight'], ['n2a_crowTide', 'n2b_bannerHunt'], ['a1_market', 'a1_dojo', 'a1_ruins'],
    ['a1_forge', 'a1_spring', 'a1_elite'], ['n4_mountainLord']],
  [['a2_pass'], ['a2_market', 'a2_ruins'], ['a2_patrol', 'a2_dojo', 'n7_eliteBreak'],
    ['a2_spring', 'a2_forge', 'a2_tide'], ['n8_caveKing']],
  [['n9_harvest'], ['n10_heartDemon', 'a3_dojo'], ['a3_market', 'a3_ruins', 'a3_patrol'],
    ['a3_spring', 'a3_forge', 'a3_elite'], ['n12_tribulation']],
] as const satisfies readonly (readonly (readonly NodeId[])[])[];

function kindOf(id: NodeId): NodeKind {
  if (['n4_mountainLord', 'n8_caveKing', 'n12_tribulation'].includes(id)) return 'boss';
  if (id === 'n7_eliteBreak' || id === 'n10_heartDemon') return 'elite';
  for (const kind of ['market', 'forge', 'dojo', 'ruins', 'spring', 'elite'] as const) {
    if (id.endsWith('_' + kind)) return kind;
  }
  return 'battle';
}

export function createMap(first: boolean, rng: RngStreams): ActMapGraph {
  const graph: RunNode[] = [];
  let previous: RunNode[] = [];
  for (const act of [1, 2, 3] as const) {
    for (const [layer, ids] of routes[act - 1].entries()) {
      const row: RunNode[] = ids.map(id => {
        const kind = kindOf(id);
        const faction = kind === 'market' || kind === 'forge' ? 'market' :
          kind === 'dojo' || kind === 'boss' ? 'righteous' :
          kind === 'ruins' || kind === 'spring' ? 'wild' :
          pick(['wild', 'market', 'righteous'] as const, rng, 'mapStream')!;
        const node: RunNode = { id, act, step: (act - 1) * 5 + layer + 1, kind, faction, next: [] };
        if (!first && kind === 'battle') node.variation = pick(['bat', 'crow', 'fox', 'golem'], rng, 'mapStream');
        return node;
      });
      // Shuffle destinations, not just the order of buttons. Two paths share the
      // centre but retain exclusive edges. Only the act boss funnels all paths.
      for (let i = row.length - 1; i > 0; i--) {
        const j = Math.floor(random(rng, 'mapStream') * (i + 1));
        [row[i], row[j]] = [row[j], row[i]];
      }
      const fork = layer === 3 && random(rng, 'mapStream') < .5;
      previous.forEach((node, i) => {
        node.next = row.filter((_, j) => row.length < 3 || (previous.length === 2 ? j === i || j === i + 1 :
          i === 1 ? (fork || j !== 1) : j === i || j === 1)).map(n => n.id);
      });
      graph.push(...row);
      previous = row;
    }
  }
  return graph;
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

export function battleSpec(node: RunNode, clouds: number, ambush = false): BattleSpec | undefined {
  if (!isFight(node)) return;
  const base = BATTLES[node.id] ?? (node.kind === 'elite' ? BATTLES.n7_eliteBreak :
    node.act === 3 || node.id === 'a2_tide' ? BATTLES.n9_harvest :
    node.id === 'a2_patrol' ? BATTLES.n2b_bannerHunt : BATTLES.n2a_crowTide)!;
  const groups = [...base.groups];
  if (node.variation) groups.push(group(19, node.variation, node.variation === 'golem' ? 1 : 6, .9));
  if (ambush) groups.push(group(3, 'golem', 1, 0, 1, 460), group(5, 'fox', 5, .75));
  return { ...base, groups, ...(node.id === 'n12_tribulation' ? { clouds } : {}) };
}
