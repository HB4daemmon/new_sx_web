// V4 聚灵玉轮 demo content: artifacts (玉印), slot mods (拓窍), global arts (行气心法),
// enemies and waves. Numbers are first-pass demo tuning, not measured balance.

export type ArtifactId = 'sword' | 'fire' | 'bell' | 'greatsword' | 'thunder' | 'pearl' | 'pipe' | 'ladle';
export type Mode = 'auto' | 'manual' | 'support';
export type ModId = 'shallow' | 'abyss' | 'twinflow' | 'seal' | 'breach' | 'backflow';
export type ArtId = 'volley' | 'tricolor' | 'lockback' | 'thickqi' | 'surge' | 'stillness';
export type EnemyKind = 'crow' | 'bat' | 'golem' | 'banner' | 'boss';
export type EvolutionId = 'twinspring' | 'uplift' | 'echo';

export interface ArtifactDef {
  id: ArtifactId;
  name: string;      // 全名
  short: string;     // 玉印上的水平短名
  mode: Mode;
  icon: string;      // 素材 id
  cd: number;        // auto 出手间隔
  cost: number;      // auto 每次出手消耗的灵气
  tiers: [string, string, string];
}

export const ARTIFACTS: Record<ArtifactId, ArtifactDef> = {
  sword: { id: 'sword', name: '青冥飞剑', short: '飞剑', mode: 'auto', icon: 'ic-sword', cd: 0.85, cost: 0.16,
    tiers: ['单剑点射', '双剑穿列', '剑雨四射'] },
  fire: { id: 'fire', name: '离火阵', short: '离火', mode: 'auto', icon: 'ic-fire', cd: 2.4, cost: 0.4,
    tiers: ['一路火阵', '两路火阵', '三路封门火海'] },
  bell: { id: 'bell', name: '护山玉钟', short: '玉钟', mode: 'auto', icon: 'ic-bell', cd: 3.4, cost: 0.5,
    tiers: ['震退前三', '震退前五 + 补一层护盾', '全线震退 + 护盾'] },
  greatsword: { id: 'greatsword', name: '破岳重剑', short: '重剑', mode: 'manual', icon: 'ic-greatsword', cd: 0, cost: 0,
    tiers: ['重斩（破轻甲）', '断岳斩（破重甲）', '斩首（破重甲·眩晕）'] },
  thunder: { id: 'thunder', name: '九霄雷印', short: '雷印', mode: 'manual', icon: 'ic-thunder', cd: 0, cost: 0,
    tiers: ['三路落雷', '六连雷链', '全屏天雷（破重甲）'] },
  pearl: { id: 'pearl', name: '定风珠', short: '定风', mode: 'manual', icon: 'ic-pearl', cd: 0, cost: 0,
    tiers: ['定住前三', '冰封前半场', '全屏停步'] },
  pipe: { id: 'pipe', name: '虹吸灵管', short: '虹吸', mode: 'support', icon: 'ic-pipe', cd: 0, cost: 0,
    tiers: ['顶位时把灵气 150% 泵向底部两印', '', ''] },
  ladle: { id: 'ladle', name: '渡灵玉瓢', short: '玉瓢', mode: 'manual', icon: 'ic-ladle', cd: 0, cost: 0,
    tiers: ['把自身灵气泼给左右邻印', '', ''] },
};

export interface ModDef { id: ModId; name: string; glyph: string; desc: string }
export const MODS: Record<ModId, ModDef> = {
  shallow: { id: 'shallow', name: '浅口窍', glyph: '浅', desc: '容量减半，极速升阶' },
  abyss: { id: 'abyss', name: '深渊窍', glyph: '深', desc: '容量翻倍，威力 ×1.8' },
  twinflow: { id: 'twinflow', name: '双溢窍', glyph: '双', desc: '此印满阶溢渡翻倍' },
  seal: { id: 'seal', name: '锁灵封', glyph: '锁', desc: '自动法宝改为蓄满手放：一次倾泻六轮' },
  breach: { id: 'breach', name: '破封口', glyph: '破', desc: '手动法宝满三阶自动轰出' },
  backflow: { id: 'backflow', name: '回流底', glyph: '回', desc: '手动释放后保留 40% 底能' },
};

export interface ArtDef { id: ArtId; name: string; desc: string }
export const ARTS: Record<ArtId, ArtDef> = {
  volley: { id: 'volley', name: '同色齐射', desc: '点放朱砂手动印时，其余朱砂手动印一齐免费开火' },
  tricolor: { id: 'tricolor', name: '三色同鸣', desc: '盘上同时有青、金、红三色时，全场威力翻倍' },
  lockback: { id: 'lockback', name: '锁头回灌', desc: '锁定目标被斩时化作粗灵流，顶位印 +1 阶' },
  thickqi: { id: 'thickqi', name: '灵丝变粗', desc: '每斩 5 妖，灵丝变粗 2 倍持续 3 秒' },
  surge: { id: 'surge', name: '拨灵冲涌', desc: '每拨入一格，新顶位印立得 0.8 秒灵气' },
  stillness: { id: 'stillness', name: '静心吸灵', desc: '连续 3 秒不拨盘，顶位吸灵翻倍' },
};

export interface EvolutionDef { id: EvolutionId; name: string; desc: string }
export const EVOLUTIONS: Record<EvolutionId, EvolutionDef> = {
  twinspring: { id: 'twinspring', name: '双泉反哺', desc: '掀丹田底牌后，五印各回一阶灵气' },
  uplift: { id: 'uplift', name: '全盘拔高', desc: '掀丹田底牌时，全盘拔高一阶并齐射一轮' },
  echo: { id: 'echo', name: '周天复刻', desc: '每 12 秒免费复刻一次盘上最高阶手动印' },
};

export interface EnemyDef { kind: EnemyKind; name: string; hp: number; speed: number; armor: 0 | 1 | 2; gate: number; size: number }
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  crow: { kind: 'crow', name: '墨鸦', hp: 10, speed: 0.1, armor: 0, gate: 1, size: 44 },
  bat: { kind: 'bat', name: '鬼蝠', hp: 7, speed: 0.135, armor: 0, gate: 1, size: 40 },
  golem: { kind: 'golem', name: '玄铁石傀', hp: 80, speed: 0.04, armor: 1, gate: 4, size: 66 },
  banner: { kind: 'banner', name: '招魂幡', hp: 42, speed: 0.07, armor: 0, gate: 2, size: 54 },
  boss: { kind: 'boss', name: '山君', hp: 2600, speed: 0.016, armor: 2, gate: 99, size: 112 },
};

export interface Spawn { t: number; kind: EnemyKind; lane: number }
export interface WaveDef { name: string; hint: string; spawns: Spawn[] }

const lanes = [0, 1, 2];
function stream(kind: EnemyKind, from: number, count: number, gap: number, laneOf: (i: number) => number): Spawn[] {
  return Array.from({ length: count }, (_, i) => ({ t: from + i * gap, kind, lane: laneOf(i) }));
}
const cycle = (seq: number[]) => (i: number) => seq[i % seq.length];

export const WAVES: WaveDef[] = [
  { name: '墨鸦潮', hint: '快脆群妖：自动飞剑就能清', spawns: [
    ...stream('crow', 1, 10, 1.6, cycle([1, 0, 2, 1, 2, 0])),
    ...stream('crow', 18, 6, 0.5, cycle(lanes)),
  ] },
  { name: '石傀推线', hint: '厚甲石傀：把重剑拨进金框蓄阶破甲', spawns: [
    ...stream('crow', 1, 8, 1.4, cycle([0, 2, 1])),
    { t: 4, kind: 'golem', lane: 1 },
    { t: 14, kind: 'golem', lane: 0 },
    ...stream('bat', 10, 8, 0.7, cycle([2, 1, 0, 1])),
    { t: 22, kind: 'golem', lane: 2 },
  ] },
  { name: '招魂幡', hint: '后排幡主会招妖：点它打上朱砂角标再放大招', spawns: [
    { t: 2, kind: 'banner', lane: 2 },
    ...stream('crow', 3, 12, 1.2, cycle([0, 1, 2, 1])),
    { t: 8, kind: 'golem', lane: 0 },
    { t: 16, kind: 'golem', lane: 1 },
    { t: 20, kind: 'banner', lane: 0 },
    ...stream('bat', 22, 6, 0.6, cycle(lanes)),
  ] },
  { name: '鬼蝠夜袭', hint: '快潮叠甲：用满阶溢渡养两侧重炮', spawns: [
    ...stream('bat', 1, 12, 0.55, cycle([0, 2, 1, 1, 0, 2])),
    { t: 5, kind: 'golem', lane: 1 },
    { t: 7, kind: 'golem', lane: 2 },
    ...stream('crow', 12, 14, 0.6, cycle([2, 1, 0])),
    { t: 15, kind: 'banner', lane: 1 },
    { t: 24, kind: 'golem', lane: 0 },
    ...stream('bat', 28, 10, 0.4, cycle(lanes)),
  ] },
  { name: '玄铁围山', hint: '三路石傀压线：雷印、定风与玉钟拖住它们', spawns: [
    ...stream('golem', 2, 6, 4.5, cycle([0, 2, 1])),
    { t: 6, kind: 'banner', lane: 0 },
    { t: 6, kind: 'banner', lane: 2 },
    ...stream('crow', 4, 20, 0.9, cycle([1, 0, 2, 2, 1])),
    ...stream('bat', 26, 10, 0.4, cycle(lanes)),
    ...stream('golem', 30, 3, 2.5, cycle([1, 0, 2])),
    ...stream('crow', 32, 12, 0.45, cycle(lanes)),
  ] },
  { name: '山君压境', hint: '锁定山君：朱砂重剑 + 丹田底牌越级斩杀', spawns: [
    { t: 3, kind: 'boss', lane: 1 },
    ...stream('crow', 1, 10, 1.5, cycle([0, 2])),
    { t: 12, kind: 'golem', lane: 0 },
    { t: 20, kind: 'golem', lane: 2 },
    { t: 26, kind: 'banner', lane: 0 },
    ...stream('bat', 30, 12, 0.6, cycle(lanes)),
    { t: 34, kind: 'golem', lane: 1 },
    ...stream('crow', 40, 16, 0.5, cycle([2, 0, 1])),
    { t: 46, kind: 'banner', lane: 2 },
    ...stream('golem', 50, 3, 3, cycle([0, 2, 1])),
  ] },
];

export const START_LOADOUT: ArtifactId[] = ['sword', 'fire', 'bell', 'thunder', 'greatsword'];
export const REALMS = ['练气', '筑基', '金丹'] as const;
