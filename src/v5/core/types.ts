import type { GongfaId, ItemId, MonKind, Tune, XinfaId } from './defs.js';
import type { Gap, LevelDef } from './level.js';
import type { RngStreams } from './rng.js';

export interface Mon {
  id: number; kind: MonKind; x: number; y: number; vx: number; vy: number;
  r: number; m: number; hp: number; maxHp: number; armor: number; phase: number;
  /** 带雷剩余回合 */ charged: number;
  // —— 以下为单掷内的临时量 ——
  /** 0 未动 1 被球撞 2 被妖/机关撞 */ last: number; cd: number; zap: boolean; dead: boolean;
}
export interface Pillar { x: number; y: number; r: number; ttl: number }
export interface IceZone { x: number; y: number; r: number; ttl: number }
export interface Tether { a: number; b: number; L: number }

export interface Pouch {
  carried: ItemId[];
  /** 弹囊队列：queue[0] 是这颗，queue[1] 是下一颗（可见）。 */
  queue: ItemId[];
  order: 'shuffle' | 'cycle';
  cycleAt: number;
}

export interface GameConfig {
  level: LevelDef;
  seed: number;
  items?: ItemId[];
  gongfa?: GongfaId;
  xinfa?: XinfaId[];
  pouchOrder?: 'shuffle' | 'cycle';
  tune?: Partial<Tune>;
  /** 覆盖关卡补怪速率（难度档）。 */
  rate?: number;
}

export interface GameState {
  level: LevelDef;
  tune: Tune;
  bridge: { x0: number; x1: number; y0: number; y1: number };
  rails: { L: Gap[]; R: Gap[] };
  slip: number;
  rng: RngStreams;
  rate: number;
  turn: number;
  gate: number; gateMax: number;
  mons: Mon[]; pillars: Pillar[]; ice: IceZone[]; tethers: Tether[];
  nextId: number;
  kills: number; falls: number; breaches: number; throws: number;
  pouch: Pouch;
  gongfa: GongfaId; ultCd: number;
  xinfa: XinfaId[];
  result: 'play' | 'win' | 'lose';
  bossId: number;
}

export interface Ball {
  item: ItemId; x: number; y: number; vx: number; vy: number; r: number; m: number; e: number; k: number; dmg: number;
  alive: boolean; child: boolean; used: boolean; echo: boolean; heavy: boolean; hits: number; id: number;
  /** 飞剑撞墩淬锋次数 */ hone: number;
}

export interface ShotEvents {
  kills: number; falls: number; hpKills: number; slips: number; direct: number; chain: number; dmg: number;
  zaps: number; dragged: number; armor: number; bounces: number; firstHitT: number; firstHitId: number; lostBalls: number;
  simT: number; showT: number;
}
export interface Fx { k: 'fall' | 'hp' | 'boom' | 'zap' | 'armor' | 'slip' | 'ice' | 'tether' | 'pillar'; x: number; y: number; t: number; kind?: MonKind; x2?: number; y2?: number }

export interface Shot {
  s: GameState;
  balls: Ball[];
  pending: { at: number; ball: Ball }[];
  t: number;
  firstDone: boolean;
  ev: ShotEvents;
  fx: Fx[];
  /** 预览追踪：记录首颗球到首撞的路径、被撞妖之后的路径。 */
  track: null | { ball: number[]; hitId: number; hit: number[]; hitFate: 'stay' | 'fall' | 'die'; until: number };
}

export type Command = { t: 'swap' } | { t: 'throw'; angle: number; ult?: boolean };
