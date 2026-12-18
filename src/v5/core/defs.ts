// V5《一掷下山》静态定义：画面尺寸、物理调参、妖怪、法宝、功法。
// 第二阶段 A：地形可破坏（格子底图 + 分段岩壁），法宝为有形法器。数值为灰盒数值，由 tests/v5 的 bot 实验校准。

export const W = 393;
export const H = 659;
export const DT = 1 / 120;
export const LAUNCH = { x: 196.5, y: 548 } as const;

/** 物理、地形与节奏调参；关卡/实验可覆盖其中任意字段（见 GameConfig.tune）。 */
export interface Tune {
  monK: number; monDecel: number; monE: number; crashV: number; railE: number;
  /** 崖边失足：被撞动过的妖停在岩壁缺口旁、外沿距岩壁线小于该值即失足坠崖（px）。 */
  slip: number;
  /** 演出阻尼：超过 lateT 秒后摩擦按 (1+(t-lateT)*lateK) 加大，保证收尾不拖。 */
  lateT: number; lateK: number;
  /** 演出快进：超过 ffT 秒的部分按 ffRate 倍速播放（显示时长）。 */
  ffT: number; ffRate: number;
  ballStopV: number; shotMaxT: number;
  /** 风火葫芦爆炸：半径、冲量、近身伤害半径。 */
  blastR: number; blastJ: number; blastDmgR: number;
  /** 岩壁每段耐久；法器撞壁造成破坏的最低法向速度。 */
  wallHp: number; wallV: number;
  /** 崩塌落石：以该段中心为圆心、半径（格）内的妖受伤。 */
  rockfallR: number; rockfallDmg: number;
  /** 火海：持续回合、每回合伤害。 */
  fireTtl: number; fireDmg: number;
  /** 荆棘：持续回合、每回合伤害、铺开格数、掷中时妖在荆棘上的摩擦倍率。 */
  thornTtl: number; thornDmg: number; thornLen: number; thornK: number;
  /** 落星锥：飞越妖群落到固定射程 coneRange（px，从出手点算；先撞岩壁/桥头则就地落下），
   *  在空地开 coneW 格宽的空洞（有妖站着的格不开），持续 coneTtl 回合；coneShakeR 格内的妖以 coneShakeV 受震滑向洞口。 */
  coneTtl: number; coneShakeV: number; coneRange: number; coneW: number; coneShakeR: number;
  /** 镇岳印停下后的形态：hole 砸出空洞 / rock 留作石块障碍；持续回合。 */
  sealForm: 'hole' | 'rock'; sealTtl: number;
  /** 铜钟：留场回合、鸣响震退半径与冲量。 */
  bellTtl: number; bellR: number; bellJ: number;
  /** 引雷旗：留场回合、同时最多几面（多插顶掉最旧的）、索敌半径、首击伤害、传导次数、传导半径。 */
  flagTtl: number; flagMax: number; flagR: number; flagDmg: number; flagChain: number; arcR: number;
  /** 飞剑最多穿透几只妖。 */
  swordPierce: number;
  /** 飞剑削过时把妖向两侧拨开的速度。 */
  swordKnock: number;
  /** 首撞增益（仅本掷第一次法器撞妖，给妖的冲量倍率）。 */
  firstBoost: number;
  /** 冰面摩擦倍率（关卡可预设冰面格）。 */
  iceK: number;
  /** 洞边失足：被撞动过的妖停下时，圆心离空洞格小于 r×该值即滑入。 */
  holeSlip: number;
  /** 爆炸塌洞：爆点所在十字内有空洞时，十字格全部塌成空洞（持续回合）。0 = 关。 */
  blastCaveTtl: number;
  /** 荆棘导雷：落雷沿荆棘上的妖无限传导（每只受首击伤害）。 */
  thornConduct: boolean;
  /** 穿山妖离山门还剩几行时破土。 */
  surfaceRows: number;
}

export const BASE_TUNE: Tune = {
  monK: 2.6, monDecel: 60, monE: 0.5, crashV: 220, railE: 0.45,
  slip: 12,
  lateT: 1.1, lateK: 2.2, ffT: 1.0, ffRate: 1.8,
  ballStopV: 40, shotMaxT: 6,
  blastR: 70, blastJ: 500, blastDmgR: 30,
  wallHp: 4, wallV: 260,
  rockfallR: 1.5, rockfallDmg: 2,
  fireTtl: 2, fireDmg: 1,
  thornTtl: 3, thornDmg: 1, thornLen: 5, thornK: 3,
  coneTtl: 2, coneShakeV: 170, coneRange: 300, coneW: 3, coneShakeR: 1.7,
  sealForm: 'hole', sealTtl: 3,
  bellTtl: 4, bellR: 84, bellJ: 470,
  flagTtl: 3, flagMax: 2, flagR: 175, flagDmg: 2, flagChain: 1, arcR: 100,
  swordPierce: 3, swordKnock: 200,
  firstBoost: 1,
  iceK: 0.35,
  surfaceRows: 4,
  holeSlip: 0.5, thornConduct: true, blastCaveTtl: 2,
};

export type MonKind = 'crow' | 'fox' | 'bat' | 'golem' | 'mole' | 'banner' | 'boss';

export interface MonDef {
  name: string; glyph: string; r: number; m: number; hp: number;
  /** 每回合走几格。 */ step: number;
  gate: number; bounty: number;
  /** 轻法器给它的速度上限：石傀「推不动」。重器（质量≥4）不受限。 */
  ballCap?: number; kMul?: number;
  /** 爆炸与钟震推不动。 */ blastProof?: boolean;
  /** 飞行：无视空洞、荆棘、火海、缺口与妖间碰撞；只吃法器直接命中、爆炸、雷。 */ air?: boolean;
  noSlip?: boolean;
  /** 护阵半径：阵内妖不受推。 */ aura?: number;
  /** 多段甲（石傀王）。 */ armor?: number;
  /** 带甲：法器直伤、火、荆棘、雷每次减伤该值（撞击、落石不减）。 */ plate?: number;
  /** 走路撞碎障碍物（钟、石块）。 */ smash?: boolean;
  /** 寻路绕行（狐）；其他妖贪心绕行。 */ smart?: boolean;
  /** 地下潜行（穿山妖）。 */ burrow?: boolean;
}

export const MON: Record<MonKind, MonDef> = {
  crow: { name: '鸦', glyph: '鸦', r: 16, m: 0.6, hp: 2, step: 1, gate: 1, bounty: 1 },
  fox: { name: '狐', glyph: '狐', r: 17, m: 1.0, hp: 2, step: 2, gate: 1, bounty: 1.5, smart: true },
  bat: { name: '蝠', glyph: '蝠', r: 15, m: 0.5, hp: 1, step: 1, gate: 1, bounty: 1, air: true },
  golem: { name: '石傀', glyph: '傀', r: 22, m: 6, hp: 4, step: 1, gate: 3, bounty: 3, ballCap: 70, kMul: 1.6, noSlip: true, blastProof: true, plate: 1, smash: true },
  mole: { name: '穿山妖', glyph: '穿', r: 17, m: 1.2, hp: 2, step: 1, gate: 2, bounty: 2, burrow: true },
  banner: { name: '幡主', glyph: '幡', r: 17, m: 0.8, hp: 1, step: 1, gate: 2, bounty: 2.5, aura: 72 },
  boss: { name: '石傀王', glyph: '王', r: 34, m: 14, hp: 1, step: 1, gate: 99, bounty: 12, ballCap: 50, kMul: 1.6, noSlip: true, armor: 4, smash: true },
};
/** 石傀王甲尽「失重」后的数值。 */
export const BOSS_P2 = { m: 1.6, kMul: 1 };

export type ItemId = 'sword' | 'axe' | 'seal' | 'cone' | 'gourd' | 'thorn' | 'bell' | 'flag';
export type Shape = 'circle' | 'capsule' | 'box';
/** 触发类法器碰到地面妖/障碍/岩壁/桥头或自己停下时的效果。 */
export type Trigger = 'blast' | 'drill' | 'thorn' | 'flag';
/** 撞岩壁的效果：nail 钉入开裂；cleave 直接崩塌；bump 撞损 1 并反弹。 */
export type WallHit = 'nail' | 'cleave' | 'bump';

export interface ItemDef {
  name: string; desc: string; shape: Shape;
  /** 圆半径 / 胶囊半径 / 方块半边长。 */ r: number;
  /** 胶囊半长（飞剑）。 */ hl?: number;
  m: number; v: number; e: number; k: number; dmg: number;
  pierce?: boolean; trigger?: Trigger; wall?: WallHit; wallDmg?: number;
  /** 停下后的形态。 */ onStop?: 'seal' | 'bell';
}

export const ITEMS: Record<ItemId, ItemDef> = {
  sword: { name: '飞剑', desc: '细长快，直线穿透至多 3 妖：轻妖（鸦、蝠、幡主）伤 2，其余伤 1（带甲再减）并拨向两侧；高速撞壁钉入开裂（两次崩塌）', shape: 'capsule', r: 5, hl: 18, m: 1, v: 1000, e: 1, k: 0.5, dmg: 2, pierce: true, wall: 'nail', wallDmg: 2 },
  axe: { name: '开山斧', desc: '重而旋，撞妖重推；撞岩壁直接崩塌一段（落石伤妖）', shape: 'circle', r: 17, m: 4, v: 605, e: 0.3, k: 0.75, dmg: 0, wall: 'cleave' },
  seal: { name: '镇岳印', desc: '很重很慢，平推沿路妖；停下砸出 2 格空洞', shape: 'box', r: 19, m: 6, v: 520, e: 0.1, k: 0.95, dmg: 0, wall: 'bump', wallDmg: 1, onStop: 'seal' },
  cone: { name: '落星锥', desc: '飞越妖群落到固定射程（先撞壁则就地落下），在空地钻出横 3 格空洞 2 回合；洞边的妖受震滑入', shape: 'circle', r: 9, m: 1, v: 950, e: 0.6, k: 0.6, dmg: 0, trigger: 'drill' },
  gourd: { name: '风火葫芦', desc: '首碰爆炸外推，爆点留十字火海 2 回合（每回合伤 1）；在洞口炸则十字塌成空洞', shape: 'circle', r: 18, m: 1.2, v: 800, e: 0.5, k: 0.3, dmg: 0, trigger: 'blast' },
  thorn: { name: '荆棘藤', desc: '落地沿横线铺 5 格荆棘 3 回合：拦路减速，经过/停留伤 1', shape: 'circle', r: 13, m: 1, v: 850, e: 0.6, k: 0.5, dmg: 0, trigger: 'thorn' },
  bell: { name: '铜钟', desc: '重，停下立为障碍柱 4 回合；被妖或法器撞到即鸣响，震退周围', shape: 'circle', r: 23, m: 4.5, v: 560, e: 0.3, k: 1.1, dmg: 0, wall: 'bump', wallDmg: 1, onStop: 'bell' },
  flag: { name: '引雷旗', desc: '插在落点 3 回合（最多两面），每回合末落雷劈最近的妖（伤 2）并传导一跳（伤 1）', shape: 'circle', r: 10, m: 0.8, v: 880, e: 0.6, k: 0.5, dmg: 0, trigger: 'flag' },
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const HEAVY_M = 4;

/**
 * 法宝的可升阶参数（外层 GameConfig.itemMods 按「法宝 → 参数 → {add,mul,set}」改它们）。缺省值取自 Tune，
 * 开局时解析进 GameState.ip，之后内核只读 s.ip，不再读对应的 Tune 键。
 */
export const ITEM_PARAM_DOC: Record<ItemId, Record<string, string>> = {
  sword: { pierce: '最多穿透几妖', dmg: '对轻妖（质量<1）的伤害；其余妖少 1，带甲再减', wallDmg: '钉壁伤岩壁耐久' },
  axe: { rockR: '劈塌岩壁时落石半径（格）', rockDmg: '落石伤害' },
  seal: { holeCells: '砸出的空洞格数（1–3）', holeTurns: '空洞持续回合', rockTurns: '石块持续回合（seal.both）' },
  cone: { range: '射程（px）', holeW: '空洞宽（格）', holeTurns: '空洞持续回合', shakeR: '受震半径（格）' },
  gourd: { blastR: '爆炸半径（px）', fireTurns: '火海持续回合', fireDmg: '火海每回合伤害' },
  thorn: { cells: '荆棘长（格）', turns: '荆棘持续回合', dmg: '每回合伤害' },
  bell: { ringR: '鸣响震退半径（px）', turns: '留场回合' },
  flag: { strikes: '每回合落雷次数', arcs: '传导跳数', dmg: '首击伤害', turns: '留场回合' },
};
export type ItemParams = Record<ItemId, Record<string, number>>;
export function defaultItemParams(T: Tune): ItemParams {
  return {
    sword: { pierce: T.swordPierce, dmg: ITEMS.sword.dmg, wallDmg: ITEMS.sword.wallDmg || 2 },
    axe: { rockR: T.rockfallR, rockDmg: T.rockfallDmg },
    seal: { holeCells: 2, holeTurns: T.sealTtl, rockTurns: T.sealTtl },
    cone: { range: T.coneRange, holeW: T.coneW, holeTurns: T.coneTtl, shakeR: T.coneShakeR },
    gourd: { blastR: T.blastR, fireTurns: T.fireTtl, fireDmg: T.fireDmg },
    thorn: { cells: T.thornLen, turns: T.thornTtl, dmg: T.thornDmg },
    bell: { ringR: T.bellR, turns: T.bellTtl },
    flag: { strikes: 1, arcs: T.flagChain, dmg: T.flagDmg, turns: T.flagTtl },
  };
}
export interface ModOp { add?: number; mul?: number; set?: number }
export type ItemMods = Partial<Record<ItemId, Record<string, ModOp>>>;

/** 升阶打开的命名规则（GameConfig.flags）。 */
export const RULE_FLAGS = {
  'sword.wallBreak': '飞剑钉壁直接崩塌该段',
  'axe.return': '开山斧劈塌岩壁后回旋折返，再撞一次',
  'seal.both': '镇岳印砸洞的同时在洞旁留石块',
  'gourd.chain': '火海里的妖被撞时再爆一次（每格火海一次）',
  'thorn.root': '荆棘也缠住飞行的蝠（停步并受伤）',
  'bell.dmg': '铜钟鸣响时周围妖各伤 1',
} as const;
export type RuleFlag = keyof typeof RULE_FLAGS;
export const RULE_FLAG_IDS = Object.keys(RULE_FLAGS) as RuleFlag[];

/** 心法：只在章末试炼三选一里出现（主线不带），与地形/法宝相关的小被动。 */
export type XinfaId = 'cliff' | 'ember' | 'thunder' | 'echo';
export const XINFA: Record<XinfaId, { name: string; desc: string }> = {
  cliff: { name: '崖风', desc: '崖边与洞边失足范围加大' },
  ember: { name: '余烬', desc: '火海与荆棘多留 1 回合' },
  thunder: { name: '雷引', desc: '引雷旗落雷多传导一跳' },
  echo: { name: '回响', desc: '法器首次反弹（岩壁、桥头、障碍）后，撞妖伤害 +1' },
};
export const XINFA_IDS = Object.keys(XINFA) as XinfaId[];

export type GongfaId = 'stone';
export interface GongfaDef { name: string; desc: string; ult: string; ultDesc: string; cd: number }
export const GONGFA: Record<GongfaId, GongfaDef> = {
  stone: { name: '掷石诀', desc: '每回合一掷', ult: '崩山', ultDesc: '本掷质量×3（轻器也算重器）', cd: 5 },
};
