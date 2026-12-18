import type { GongfaId, ItemId, ItemMods, ItemParams, MonKind, RuleFlag, Shape, Tune, XinfaId } from './defs.js';
import type { LevelDef } from './level.js';
import type { RngStreams } from './rng.js';

export interface Mon {
  id: number; kind: MonKind; x: number; y: number; vx: number; vy: number;
  r: number; m: number; hp: number; maxHp: number; armor: number; phase: number;
  /** 穿山妖是否仍在地下。 */ under: boolean;
  // —— 以下为单掷内的临时量 ——
  /** 0 未动 1 被法器撞 2 被妖/机关撞 */ last: number; cd: number; zap: boolean; dead: boolean;
}

/** 格子地形：0 平地 1 冰面 2 空洞 3 火海 4 荆棘（常量见 terrain.ts）。 */
export interface Grid {
  cols: number; rows: number; cw: number; ch: number;
  /** 每格类型（行主序 r*cols+c）。 */ t: number[];
  /** 每格剩余回合，0 = 永久。 */ ttl: number[];
}

/** 场上障碍/器物：钟（圆柱，挡路可鸣响）、石块（方块挡路）、旗（不挡路，回合末落雷）。 */
export interface Prop { id: number; kind: 'bell' | 'rock' | 'flag'; x: number; y: number; r: number; ttl: number; cd: number }

export interface Pouch {
  carried: ItemId[];
  /** 弹囊队列：queue[0] 是这件，queue[1] 是下一件（可见）。 */
  queue: ItemId[];
  order: 'shuffle' | 'cycle';
  cycleAt: number;
}

export interface GameConfig {
  level: LevelDef;
  seed: number;
  items?: ItemId[];
  gongfa?: GongfaId;
  pouchOrder?: 'shuffle' | 'cycle';
  tune?: Partial<Tune>;
  /** 覆盖关卡补怪速率（难度档）。 */
  rate?: number;
  /** 外层升阶：按法宝改参数（键见 ITEM_PARAM_DOC；未知键忽略）。 */
  itemMods?: ItemMods;
  /** 外层升阶打开的命名规则（见 RULE_FLAGS；未知规则忽略）。 */
  flags?: string[];
  /** 心法（章末试炼三选一，见 XINFA；未知 id 忽略）。 */
  xinfa?: string[];
  /** 起始山门血（试炼跨关继承）；缺省 level.gate。 */
  gate?: number;
  /** 山门血上限；缺省 max(level.gate, gate)。 */
  gateMax?: number;
}

export interface GameState {
  level: LevelDef;
  tune: Tune;
  bridge: { x0: number; x1: number; y0: number; y1: number };
  grid: Grid;
  /** 左右岩壁每行一段的耐久，≤0 为缺口（崖）。 */
  walls: { L: number[]; R: number[] };
  slip: number;
  rng: RngStreams;
  rate: number;
  turn: number;
  gate: number; gateMax: number;
  mons: Mon[]; props: Prop[];
  nextId: number;
  /** kills = 全部击杀；falls = 坠落（坠崖 + 坠洞），其中 holeFalls 为坠洞。 */
  kills: number; falls: number; holeFalls: number; breaches: number; throws: number;
  /** 各法宝解析后的参数（Tune 缺省 + itemMods + 心法）。 */
  ip: ItemParams;
  /** 生效的命名规则与心法（已去重、过滤未知）。 */
  flags: RuleFlag[]; xinfa: XinfaId[];
  pouch: Pouch;
  gongfa: GongfaId; ultCd: number;
  result: 'play' | 'win' | 'lose';
  bossId: number;
  /** 上一次回合末（火海/荆棘/落雷/走路）发生的事件，供界面播放。 */
  turnFx: Fx[];
}

export interface Ball {
  item: ItemId; shape: Shape; x: number; y: number; vx: number; vy: number; r: number; hl: number;
  /** 胶囊朝向（单位向量）。 */ ux: number; uy: number;
  m: number; e: number; k: number; dmg: number;
  alive: boolean; heavy: boolean; hits: number; id: number; spin: number;
  /** 已飞行距离（落星锥按射程落下）。 */ dist: number;
  /** 已反弹过（心法·回响）、已回旋过（axe.return）。 */ bounced: boolean; returned: boolean;
}

export interface ShotEvents {
  kills: number; falls: number; holeFalls: number; hpKills: number; slips: number; direct: number; chain: number; dmg: number;
  zaps: number; armor: number; bounces: number; collapses: number; firstHitT: number; firstHitId: number; lostBalls: number;
  simT: number; showT: number;
}
export type FxKind = 'fall' | 'hole' | 'hp' | 'boom' | 'zap' | 'armor' | 'slip' | 'collapse' | 'crack' | 'drill' | 'thorn' | 'bell' | 'ring' | 'flag' | 'burn' | 'smash' | 'fill' | 'rock';
export interface Fx { k: FxKind; x: number; y: number; t: number; kind?: MonKind; x2?: number; y2?: number }

export interface Shot {
  s: GameState;
  balls: Ball[];
  t: number;
  firstDone: boolean;
  ev: ShotEvents;
  fx: Fx[];
  /** 预览追踪：记录首件法器到首撞的路径、被撞妖之后的路径。 */
  track: null | { ball: number[]; hitId: number; hit: number[]; hitFate: 'stay' | 'fall' | 'die'; until: number };
}

export type Command = { t: 'swap' } | { t: 'throw'; angle: number; ult?: boolean };
