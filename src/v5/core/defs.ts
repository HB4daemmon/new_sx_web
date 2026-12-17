// V5《一掷下山》静态定义：画面尺寸、物理调参、妖怪、法宝、功法、心法。
// 所有数值都是第一阶段灰盒数值，由 tests/v5 的 bot 实验校准。

export const W = 393;
export const H = 659;
export const DT = 1 / 120;
export const LAUNCH = { x: 196.5, y: 548 } as const;

/** 物理与节奏调参；关卡/实验可覆盖其中任意字段（见 GameConfig.tune）。 */
export interface Tune {
  monK: number; monDecel: number; monE: number; crashV: number; railE: number;
  /** 崖边失足：被撞动过的妖停在缺口旁、外沿距栏杆线小于该值即失足坠崖（px）。 */
  slip: number;
  /** 演出阻尼：超过 lateT 秒后摩擦按 (1+(t-lateT)*lateK) 加大，保证收尾不拖。 */
  lateT: number; lateK: number;
  /** 演出快进：超过 ffT 秒的部分按 ffRate 倍速播放（显示时长）。 */
  ffT: number; ffRate: number;
  ballStopV: number; shotMaxT: number;
  blastR: number; blastJ: number; blastDmgR: number;
  iceR: number; iceK: number; tetherR: number; arcR: number;
  /** 首撞增益（仅本掷第一次球撞妖，给妖的冲量倍率）。 */
  firstBoost: number;
  /** 引雷珠「碎而不推」：true 时引雷珠穿过妖只挂雷不推。 */
  leiPierce: boolean;
  /** 雷击伤害（带雷妖被收割件碰到、或带雷妖相撞时）。 */
  zapDmg: number;
  /** 石墩对球的反弹：恢复系数与提速倍率（反弹桩）。 */
  pillarE: number; pillarBoost: number;
  /** 冰面上的石傀失去铁脚（ballCap 失效）。 */
  iceUnanchor: boolean;
  /** 石墩撞击伤害阈值（×crashV）；余震心法降到 1×。 */
  pillarSlam: number;
  /** 飞剑撞墩折返淬锋：每次 +1 伤，最多叠几次。 */
  pillarHone: number;
  /** 缚妖索一颗最多把被撞妖连到几个最近邻。 */
  tetherLinks: number;
  /** 火烧连索：爆炸碰到带索妖，整张索网上的妖都受此伤害。 */
  ropeBurn: number;
  /** 冰魄珠碎而不推：首碰即碎成冰面，不再前进。 */
  iceShatter: boolean;
  /** 冰面上的妖不前进（冻住）。 */
  iceFreeze: boolean;
  /** 冰脆：冰面上的妖相撞/撞墩/被重物撞，伤害改为该值。 */
  iceBrittle: number;
  /** 爆炸碎墩：崩石半径（0 = 不碎墩）。 */
  shardR: number;
  /** 缚妖索：被拖的伙伴只要不重于坠崖者 tetherMassRatio 倍就一起坠（12 = 不论轻重互拖）。 */
  tetherMassRatio: number;
  /** 镇岳印在冰面上的摩擦倍率（越小滑得越远）。 */
  sealIceK: number;
}

export const BASE_TUNE: Tune = {
  monK: 2.6, monDecel: 60, monE: 0.5, crashV: 220, railE: 0.45,
  slip: 12,
  lateT: 1.1, lateK: 2.2, ffT: 1.0, ffRate: 1.8,
  ballStopV: 40, shotMaxT: 6,
  blastR: 82, blastJ: 560, blastDmgR: 45,
  iceR: 110, iceK: 0.35, tetherR: 150, arcR: 110,
  firstBoost: 1,
  leiPierce: true, zapDmg: 2, pillarE: 1, pillarBoost: 1.2, iceUnanchor: true, pillarSlam: 1.5, pillarHone: 3, tetherLinks: 2, ropeBurn: 2, iceShatter: true, iceFreeze: true, iceBrittle: 2, shardR: 80, tetherMassRatio: 12, sealIceK: 0.15,
};

export type MonKind = 'crow' | 'fox' | 'bat' | 'golem' | 'banner' | 'boss';

export interface MonDef {
  name: string; glyph: string; r: number; m: number; hp: number; step: number; gate: number; bounty: number;
  /** 球（非重物）给它的速度上限：石傀「铁脚」。 */
  ballCap?: number; kMul?: number; blastProof?: boolean; air?: boolean; noSlip?: boolean; aura?: number; armor?: number;
}

export const MON: Record<MonKind, MonDef> = {
  crow: { name: '鸦', glyph: '鸦', r: 18, m: 0.6, hp: 2, step: 44, gate: 1, bounty: 1 },
  fox: { name: '狐', glyph: '狐', r: 20, m: 1.0, hp: 2, step: 66, gate: 1, bounty: 1.5 },
  bat: { name: '蝠', glyph: '蝠', r: 17, m: 0.5, hp: 1, step: 44, gate: 1, bounty: 1, air: true },
  golem: { name: '石傀', glyph: '傀', r: 29, m: 6, hp: 4, step: 33, gate: 3, bounty: 3, ballCap: 150, kMul: 1.6, noSlip: true, blastProof: true },
  banner: { name: '幡主', glyph: '幡', r: 19, m: 1.0, hp: 2, step: 33, gate: 2, bounty: 2.5, aura: 74 },
  boss: { name: '石傀王', glyph: '王', r: 40, m: 14, hp: 1, step: 24, gate: 99, bounty: 12, ballCap: 50, kMul: 1.6, noSlip: true, armor: 4 },
};
/** 石傀王二阶段「失重」后的数值。 */
export const BOSS_P2 = { m: 1.6, step: 33, kMul: 1 };

export type ItemId = 'stone' | 'sword' | 'gourd' | 'split' | 'lei' | 'ice' | 'seal' | 'rope';

export interface ItemDef {
  name: string; desc: string; r: number; m: number; v: number; e: number; k: number; dmg: number;
  pierce?: boolean; explode?: boolean; split?: boolean; charge?: boolean; ice?: boolean; stay?: number; tether?: boolean;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  stone: { name: '铜丸', desc: '弹开，撞谁谁飞', r: 16.5, m: 1.6, v: 900, e: 0.85, k: 0.30, dmg: 0 },
  sword: { name: '飞剑', desc: '穿透，路过各伤 1', r: 12, m: 1, v: 950, e: 1, k: 0.55, dmg: 1, pierce: true },
  gourd: { name: '风火葫芦', desc: '首碰爆炸外推，近身伤 1', r: 19.5, m: 1.2, v: 800, e: 0.5, k: 0.30, dmg: 0, explode: true },
  split: { name: '分光珠', desc: '首碰一分为三', r: 15, m: 1.3, v: 900, e: 0.85, k: 0.30, dmg: 0, split: true },
  lei: { name: '引雷珠', desc: '穿过一路挂雷 3 回合（不推），带雷妖被碰即放电传雷', r: 15, m: 1.4, v: 900, e: 0.85, k: 0.30, dmg: 0, charge: true },
  ice: { name: '冰魄珠', desc: '首碰即碎成冰面 3 回合：冰上妖冻住不前、被球撞即裂伤 1、相撞伤 2、石傀失铁脚', r: 18, m: 1.6, v: 880, e: 0.7, k: 0.30, dmg: 0, ice: true },
  seal: { name: '镇岳印', desc: '重而慢，停下留场 2 回合当石墩（挡路、反弹）', r: 27, m: 7, v: 620, e: 0.15, k: 0.7, dmg: 0, stay: 2 },
  rope: { name: '缚妖索', desc: '命中轻妖，连上最近两只；坠崖互拖，遇火整网烧伤', r: 18, m: 1.6, v: 880, e: 0.85, k: 0.30, dmg: 0, tether: true },
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export type GongfaId = 'stone' | 'beads';
export interface GongfaDef { name: string; desc: string; ult: string; ultDesc: string; cd: number }
export const GONGFA: Record<GongfaId, GongfaDef> = {
  stone: { name: '掷石诀', desc: '每回合一掷', ult: '崩山', ultDesc: '本掷质量×3', cd: 5 },
  beads: { name: '连珠手', desc: '同角连发两颗，各 80% 力', ult: '三连', ultDesc: '同角连发三颗', cd: 5 },
};

export type XinfaId = 'yafeng' | 'huixiang' | 'bobing' | 'yuzhen';
export const XINFA: Record<XinfaId, { name: string; desc: string }> = {
  yafeng: { name: '崖风', desc: '崖边失足距离 +16' },
  huixiang: { name: '回响', desc: '每颗首次反弹后伤害 +1' },
  bobing: { name: '薄冰', desc: '全场摩擦 ×0.55' },
  yuzhen: { name: '余震', desc: '石墩多留 1 回合，妖撞石墩受伤' },
};
