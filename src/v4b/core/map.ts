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
/** A tactical wave entry: several groups share a wave number and press in together. */
const wave = (n: number, seconds: number, kind: EnemyId, count: number, gap: number,
  { lane, hp, shield }: { lane?: number; hp?: number; shield?: number } = {}): SpawnGroup =>
  ({ atMs: seconds * 1000, kind, count, gapMs: gap * 1000, lane, hp, hitShield: shield, wave: n });

// 每场三个战术波次：前排重甲顶线、侧翼疾狐突进、后排幡主施法，成组压境。清场后动态拉下波。
// 第二、三幕每个节点独立配置，血量按幕递进（hpScale），精锐带 3–6 层玄符盾。
const BATTLES = {
  n1_firstFight: { groups: [
    wave(1, .1, 'crow', 6, .2), wave(1, .5, 'crow', 4, .25, { lane: 1 }), wave(1, 1.2, 'fox', 1, 0, { lane: 0 }),
    wave(1, 2.4, 'fox', 1, 0, { lane: 2 }),
    wave(2, 7, 'golem', 1, 0, { lane: 1, hp: 260 }), wave(2, 7.2, 'crow', 7, .2), wave(2, 8, 'bat', 5, .2),
    wave(2, 9, 'fox', 1, 0),
    wave(3, 14, 'crow', 7, .2), wave(3, 14.4, 'bat', 7, .2), wave(3, 15, 'fox', 3, .4),
  ] },
  n1_batRaid: { groups: [
    wave(1, .1, 'bat', 8, .2), wave(1, .5, 'crow', 5, .2), wave(1, 1.2, 'fox', 1, 0, { lane: 1 }), wave(1, 2.6, 'fox', 1, 0),
    wave(2, 7, 'fox', 1, 0, { lane: 0 }), wave(2, 7.2, 'fox', 1, 0, { lane: 2 }), wave(2, 7.4, 'bat', 8, .2),
    wave(2, 8.4, 'crow', 5, .2),
    wave(3, 14, 'crow', 7, .2), wave(3, 14.4, 'fox', 3, .4), wave(3, 15, 'bat', 8, .2),
  ] },
  n2a_crowTide: { hpScale: 1.1, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), wave(1, .6, 'crow', 10, .2),
    wave(2, 8, 'fox', 1, 0, { lane: 0 }), wave(2, 8, 'fox', 1, 0, { lane: 2 }), wave(2, 8.4, 'crow', 9, .2), wave(2, 9, 'fox', 1, 0),
    wave(3, 16, 'golem', 1, 0, { lane: 0 }), wave(3, 16.3, 'bat', 10, .2), wave(3, 17, 'fox', 2, .4),
  ] },
  n2b_bannerHunt: { hpScale: 1.1, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), wave(1, .6, 'crow', 5, .3), wave(1, 1, 'banner', 1, 0, { lane: 2 }),
    wave(2, 9, 'banner', 1, 0, { lane: 0 }), wave(2, 9.3, 'fox', 3, .4), wave(2, 9.8, 'crow', 5, .3),
    wave(3, 17, 'golem', 1, 0, { lane: 2, hp: 460, shield: 3 }), wave(3, 17.3, 'bat', 7, .25), wave(3, 18, 'fox', 2, .4),
  ] },
  n4_mountainLord: { boss: 'boss', bossCall: ['crow', 'crow'], bossCallMs: 9_000, groups: [
    wave(1, .1, 'crow', 6, .25), wave(1, 1.2, 'boss', 1, 0, { lane: 1, hp: 1_700 }),
    wave(2, 11, 'golem', 1, 0, { lane: 0 }), wave(2, 11.3, 'fox', 3, .3),
    wave(3, 22, 'bat', 8, .2), wave(3, 22.5, 'fox', 2, .3),
  ] },
  a2_pass: { hpScale: 1.3, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, shield: 3 }), wave(1, .6, 'crow', 9, .22),
    wave(2, 8, 'fox', 4, .35), wave(2, 8.4, 'crow', 6, .25), wave(2, 9, 'bat', 4, .25),
    wave(3, 16, 'golem', 1, 0, { lane: 0, shield: 3 }), wave(3, 16, 'golem', 1, 0, { lane: 2 }),
    wave(3, 16.5, 'fox', 2, .3), wave(3, 17, 'bat', 8, .22),
  ] },
  a2_patrol: { hpScale: 1.3, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1 }), wave(1, .8, 'banner', 1, 0, { lane: 0, shield: 3 }),
    wave(1, 1.2, 'banner', 1, 0, { lane: 2 }), wave(1, 1, 'crow', 4, .3),
    wave(2, 9, 'fox', 4, .35), wave(2, 9.4, 'crow', 6, .25),
    wave(3, 17, 'banner', 1, 0, { lane: 1, shield: 4 }), wave(3, 17.2, 'golem', 1, 0, { lane: 2 }), wave(3, 17.6, 'bat', 7, .25),
  ] },
  n7_eliteBreak: { hpScale: 1.3, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, hp: 980, shield: 4 }), wave(1, .8, 'crow', 7, .3),
    wave(2, 9, 'golem', 1, 0, { lane: 0, hp: 860, shield: 3 }), wave(2, 9.3, 'fox', 4, .4),
    wave(3, 18, 'golem', 1, 0, { lane: 2, hp: 700, shield: 3 }), wave(3, 18.2, 'banner', 1, 0, { lane: 1, shield: 4 }),
    wave(3, 18.6, 'bat', 8, .25),
  ] },
  a2_tide: { hpScale: 1.3, groups: [
    wave(1, .1, 'bat', 10, .2), wave(1, 1, 'fox', 2, .5),
    wave(2, 8, 'fox', 5, .35), wave(2, 8.5, 'crow', 6, .25),
    wave(3, 16, 'fox', 3, .4), wave(3, 16.3, 'bat', 10, .2), wave(3, 17, 'golem', 1, 0, { lane: 1, shield: 3 }),
  ] },
  n8_caveKing: { boss: 'caveKing', bossCall: ['fox', 'crow'], bossCallMs: 9_000, hpScale: 1.3, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, shield: 3 }), wave(1, .6, 'crow', 6, .3),
    wave(1, 1, 'caveKing', 1, 0, { lane: 1, hp: 3_000 }),
    wave(2, 11, 'fox', 5, .35), wave(2, 11.4, 'banner', 1, 0, { lane: 2, shield: 4 }),
    wave(3, 22, 'bat', 10, .25), wave(3, 22.5, 'golem', 1, 0, { lane: 2, shield: 4 }),
  ] },
  n9_harvest: { hpScale: 1.75, groups: [
    wave(1, .1, 'crow', 12, .18), wave(1, .8, 'golem', 1, 0, { lane: 1, shield: 4 }),
    wave(2, 8, 'bat', 12, .18), wave(2, 8.5, 'fox', 4, .35),
    wave(3, 16, 'fox', 5, .3), wave(3, 16.3, 'golem', 1, 0, { lane: 0, shield: 4 }),
    wave(3, 16.3, 'golem', 1, 0, { lane: 2, shield: 4 }), wave(3, 16.8, 'banner', 1, 0, { lane: 1, shield: 4 }),
  ] },
  a3_patrol: { hpScale: 1.75, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 1, shield: 4 }), wave(1, .8, 'banner', 1, 0, { lane: 0, shield: 5 }),
    wave(1, .8, 'banner', 1, 0, { lane: 2, shield: 5 }), wave(1, 1, 'crow', 6, .25),
    wave(2, 9, 'banner', 1, 0, { lane: 1, shield: 5 }), wave(2, 9.3, 'fox', 5, .35), wave(2, 9.6, 'bat', 6, .22),
    wave(3, 17, 'banner', 1, 0, { lane: 0, shield: 6 }), wave(3, 17, 'golem', 1, 0, { lane: 2, shield: 5 }),
    wave(3, 17.4, 'crow', 8, .22),
  ] },
  n10_heartDemon: { puzzle: 'heartDemon', hpScale: 1.75, groups: [
    wave(1, .1, 'heartDemon', 1, 0, { lane: 1, hp: 4_200 }), wave(1, 1, 'crow', 6, .3),
    wave(2, 10, 'bat', 10, .22), wave(2, 10.5, 'fox', 3, .4),
    wave(3, 20, 'golem', 1, 0, { lane: 0, shield: 4 }), wave(3, 20, 'golem', 1, 0, { lane: 2, shield: 4 }),
    wave(3, 20.5, 'crow', 8, .22),
  ] },
  a3_elite: { hpScale: 1.75, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, hp: 1_200, shield: 5 }), wave(1, .1, 'golem', 1, 0, { lane: 2, hp: 1_200, shield: 5 }),
    wave(1, 1, 'crow', 6, .25),
    wave(2, 10, 'golem', 1, 0, { lane: 1, hp: 1_500, shield: 6 }), wave(2, 10.3, 'fox', 5, .35),
    wave(3, 19, 'golem', 1, 0, { lane: 0, shield: 5 }), wave(3, 19, 'banner', 1, 0, { lane: 2, shield: 5 }),
    wave(3, 19.4, 'bat', 10, .2),
  ] },
  n12_tribulation: { boss: 'caveKing', tribulation: true, bossCall: ['fox', 'bat', 'bat', 'crow'], bossCallMs: 7_000, hpScale: 1.75, groups: [
    wave(1, .1, 'golem', 1, 0, { lane: 0, shield: 5 }), wave(1, .6, 'crow', 8, .25),
    wave(1, 1, 'caveKing', 1, 0, { lane: 1, hp: 5_600 }),
    wave(2, 12, 'fox', 6, .3), wave(2, 12.4, 'banner', 1, 0, { lane: 2, shield: 6 }),
    wave(3, 24, 'bat', 12, .2), wave(3, 24.5, 'golem', 1, 0, { lane: 2, shield: 5 }),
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

export function battleSpec(node: RunNode, clouds: number): BattleSpec | undefined {
  const destination = destinations[node.id];
  if (!destination.trait) return;
  const base = BATTLES[destination.wave];
  const groups = [...base.groups];
  if (node.variation) groups.push({ ...group(8.5, node.variation, node.variation === 'golem' ? 1 : 5, .3), wave: 2 });
  return { ...base, groups, ...(node.id === 'n12_tribulation' ? { clouds } : {}) };
}
