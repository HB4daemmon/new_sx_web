// V4-B「墨焰聚灵」static content: artifacts (法宝), slot mods (拓窍), mantras (心法), enemies and waves.

export type ArtId = 'sword' | 'fire' | 'bell' | 'greatsword' | 'thunder' | 'pearl' | 'pipe' | 'ladle';
export type ModId = 'shallow' | 'abyss' | 'twin' | 'lock' | 'burst' | 'backflow';
export type MantraId = 'volley' | 'tricolor' | 'lockback' | 'thick' | 'surge' | 'still';
export type EvoId = 'spring' | 'raise' | 'echo';
export type EnemyKind = 'crow' | 'bat' | 'fox' | 'golem' | 'banner' | 'boss';

export interface ArtDef {
  id: ArtId; name: string; short: string; kind: 'auto' | 'manual'; support?: boolean;
  /** One line per tier (青瓷 / 哑金 / 朱砂). */
  tiers: [string, string, string];
}

export const ARTS: Record<ArtId, ArtDef> = {
  sword: { id: 'sword', name: '青冥飞剑', short: '飞剑', kind: 'auto', tiers: ['单剑追击', '穿列破轻甲', '四剑齐落'] },
  fire: { id: 'fire', name: '离火阵', short: '离火', kind: 'auto', tiers: ['一路火阵', '两路烈焰', '三路封门火海'] },
  bell: { id: 'bell', name: '护山玉钟', short: '玉钟', kind: 'auto', tiers: ['近身震退', '震退+护盾', '全线震退定身'] },
  greatsword: { id: 'greatsword', name: '破岳重剑', short: '重剑', kind: 'manual', tiers: ['重斩破轻甲', '开山碎甲', '断岳斩首'] },
  thunder: { id: 'thunder', name: '九霄雷印', short: '雷印', kind: 'manual', tiers: ['三连雷链', '七连雷链', '全屏天雷'] },
  pearl: { id: 'pearl', name: '定风珠', short: '定风', kind: 'manual', tiers: ['全场迟滞', '全场冰封', '冰封+易伤'] },
  pipe: { id: 'pipe', name: '虹吸灵管', short: '灵管', kind: 'auto', support: true, tiers: ['在顶时把灵气 150% 泵向 6 点两印', '', ''] },
  ladle: { id: 'ladle', name: '渡灵玉瓢', short: '玉瓢', kind: 'manual', support: true, tiers: ['点击把自身灵能复制泼给左右邻印', '', ''] },
};

export interface ModDef { id: ModId; name: string; desc: string }
export const MODS: Record<ModId, ModDef> = {
  shallow: { id: 'shallow', name: '浅口窍', desc: '每阶容量减半，升阶极快，威力略降' },
  abyss: { id: 'abyss', name: '深渊窍', desc: '每阶容量翻倍，威力 ×1.7' },
  twin: { id: 'twin', name: '双溢窍', desc: '此印在顶满阶时，溢渡翻倍' },
  lock: { id: 'lock', name: '锁灵封', desc: '自动法宝改为红封手动：蓄满点放，一口气倾泻 ×1.6' },
  burst: { id: 'burst', name: '破封口', desc: '手动法宝蓄满三阶自动轰出' },
  backflow: { id: 'backflow', name: '回流底', desc: '手动释放后保留 40% 灵能' },
};

export interface MantraDef { id: MantraId; name: string; desc: string }
export const MANTRAS: Record<MantraId, MantraDef> = {
  volley: { id: 'volley', name: '同色齐射', desc: '点放朱砂手动印时，盘上其他朱砂手动印一齐免费开火' },
  tricolor: { id: 'tricolor', name: '三色同鸣', desc: '盘上同时有青、金、朱三色时，全部威力 ×1.5' },
  lockback: { id: 'lockback', name: '锁头回灌', desc: '锁定目标被击杀时，化作 60 灵气倒灌顶印' },
  thick: { id: 'thick', name: '灵丝变粗', desc: '3 秒内连斩 6 只，灵丝变粗 2 倍持续 4 秒' },
  surge: { id: 'surge', name: '拨盘冲涌', desc: '每拨一格，新顶印立得 14 灵气' },
  still: { id: 'still', name: '静心吐纳', desc: '3 秒不拨盘，顶印吸灵翻倍' },
};

export interface EvoDef { id: EvoId; name: string; desc: string }
export const EVOS: Record<EvoId, EvoDef> = {
  spring: { id: 'spring', name: '双泉反哺', desc: '丹田另引一股灵泉，持续灌注 6 点两印' },
  raise: { id: 'raise', name: '全盘拔高', desc: '掀丹田底牌后，所有外印各拔高一阶' },
  echo: { id: 'echo', name: '本命复刻', desc: '每 12 秒免费复刻一次盘上最高阶手动印' },
};

export interface EnemyDef {
  kind: EnemyKind; name: string; hp: number; speed: number; armor: 0 | 1 | 2;
  /** Damage dealt on reaching the gate (kamikaze) or per second while pounding (stays). */
  dmg: number; stays: boolean; size: number; flying?: boolean; qi: number; elite?: boolean;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  crow: { kind: 'crow', name: '墨鸦', hp: 40, speed: 0.088, armor: 0, dmg: 5, stays: false, size: 72, flying: true, qi: 3 },
  bat: { kind: 'bat', name: '鬼蝠', hp: 28, speed: 0.125, armor: 0, dmg: 4, stays: false, size: 66, flying: true, qi: 3 },
  fox: { kind: 'fox', name: '赤狐', hp: 130, speed: 0.105, armor: 0, dmg: 9, stays: false, size: 86, qi: 6 },
  golem: { kind: 'golem', name: '玄铁石傀', hp: 520, speed: 0.04, armor: 2, dmg: 8, stays: true, size: 116, qi: 10, elite: true },
  banner: { kind: 'banner', name: '招魂幡主', hp: 380, speed: 0.06, armor: 1, dmg: 6, stays: true, size: 100, qi: 14, elite: true },
  boss: { kind: 'boss', name: '山君', hp: 14000, speed: 0.016, armor: 2, dmg: 24, stays: true, size: 196, qi: 0, elite: true },
};

export interface SpawnGroup { at: number; kind: EnemyKind; count: number; gap: number; lane?: number }
export interface WaveDef { name: string; groups: SpawnGroup[] }

const g = (at: number, kind: EnemyKind, count: number, gap: number, lane?: number): SpawnGroup => ({ at, kind, count, gap, lane });

export const WAVES: WaveDef[] = [
  { name: '墨鸦试锋', groups: [g(1, 'crow', 6, 1.6), g(12, 'crow', 8, 0.9), g(22, 'bat', 6, 0.8)] },
  { name: '石傀推线', groups: [g(1, 'crow', 6, 1.0), g(6, 'golem', 1, 0, 1), g(14, 'bat', 8, 0.6), g(22, 'golem', 1, 0, 0), g(26, 'crow', 10, 0.5), g(30, 'golem', 1, 0, 2)] },
  { name: '幡主招魂', groups: [g(1, 'fox', 4, 1.6), g(5, 'banner', 1, 0, 0), g(10, 'crow', 10, 0.6), g(18, 'golem', 2, 2.5), g(24, 'banner', 1, 0, 2), g(28, 'bat', 12, 0.4)] },
  { name: '百鬼夜行', groups: [g(1, 'bat', 14, 0.35), g(7, 'fox', 6, 0.9), g(12, 'golem', 3, 2.2), g(18, 'banner', 2, 4), g(22, 'crow', 18, 0.3), g(32, 'fox', 8, 0.6)] },
  { name: '铁壁压城', groups: [g(1, 'golem', 4, 2.4), g(4, 'crow', 12, 0.45), g(12, 'banner', 2, 3), g(18, 'fox', 10, 0.5), g(24, 'golem', 4, 1.8), g(30, 'bat', 20, 0.25)] },
  { name: '山君临门', groups: [g(1, 'crow', 10, 0.5), g(5, 'boss', 1, 0, 1), g(9, 'golem', 2, 4), g(16, 'fox', 8, 0.7), g(26, 'bat', 16, 0.35), g(36, 'banner', 2, 6), g(44, 'crow', 16, 0.4)] },
];

/** Realm after clearing wave index i (0-based): 筑基 after wave 2, 金丹 after wave 4. */
export const REALM_AFTER: Record<number, 1 | 2> = { 1: 1, 3: 2 };
export const REALM_NAMES = ['练气', '筑基', '金丹'] as const;
