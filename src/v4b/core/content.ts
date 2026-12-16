import type { ArtId, BodyId, BossSkillId, LotId, ModId, PassiveProcId, RelicId, UltId } from './ids.js';

export type ArtKind = 'auto' | 'manual' | 'passive';
/** z 从远端 0 到阵门 1。战斗判定与地面特效共用边界。 */
export const FIRE_MIN_Z = .28;
export const BELL_MIN_Z = { normal: .42, full: .25 };
export const FOX_DASH = { intervalMs: 2400, windupMs: 480, durationMs: 200, distance: .16 };
export const BANNER_CAST = { stopZ: .2, intervalMs: 4900, windupMs: 1250, flightMs: 1100 };

/** skills：一阶段轮换；rage：血量过半后的二阶段轮换。 */
export const BOSS_CAST = {
  boss: { stopZ: .43, skills: ['mountainWave', 'rockFortify', 'tigerPounce'], rage: ['tigerPounce', 'mountainWave', 'rockFortify'] },
  caveKing: { stopZ: .40, skills: ['venomVolley', 'demonBanner', 'broodCocoon'], rage: ['broodCocoon', 'venomVolley', 'demonBanner'] },
  heartDemon: { stopZ: .36, skills: ['soulRend', 'tribulationOrb', 'fateCloud'], rage: ['fateCloud', 'soulRend', 'tribulationOrb'] },
} as const;
/** 终局天劫妖王：借洞主的身躯，一阶段毒与雷，二阶段心魔附体、劫云再聚。 */
export const TRIBULATION_CAST = {
  skills: ['stormBrand', 'venomVolley', 'tribulationOrb'],
  rage: ['soulRend', 'stormBrand', 'tribulationOrb', 'fateCloud'],
} as const satisfies Record<string, readonly BossSkillId[]>;
export const BOSS_WINDUP_MS: Record<BossSkillId, number> = {
  mountainWave: 2200, rockFortify: 2000, venomVolley: 2100, demonBanner: 2200, soulRend: 2000, tribulationOrb: 2200,
  tigerPounce: 2000, broodCocoon: 2200, fateCloud: 2000, stormBrand: 2200,
};
/**
 * 首领二阶段：血量降到 at 以下自动触发（按百分比，与首领血量数值无关）。
 * shiftMs：转阶段演出期间无敌；intervalMs：一 / 二阶段的出招间隔；shield：转阶段时补上的符盾层数。
 */
export const BOSS_PHASE = { at: .5, shiftMs: 1200, restMs: 2400, intervalMs: [7000, 6000], shield: 3, clouds: 1, cloudMs: 7000 } as const;
/** 山君重扑：从立定处跃到 reachZ 砸门；windowMs 内没扑到（被击退、冰封）就扑空。 */
export const TIGER_POUNCE = { speed: .55, reachZ: .9, windowMs: 1200, retreat: .4 } as const;
/** 洞主蛊茧：layers 层符茧（一 / 二阶段），茧在时每 tickMs 回 healBp‱ 血，最多 durationMs。 */
export const BROOD_COCOON = { layers: [5, 7], durationMs: 5000, tickMs: 500, healBp: 120 } as const;
/**
 * 引劫：凭空聚出的劫云多久后落雷。首领读条期间飞剑不拦云，所以落雷前的自动拦截窗口（最后 1.2 秒）
 * 要落在两次读条之间：招式放出 4 秒后落雷；转阶段聚的云（BOSS_PHASE.cloudMs）等二阶段第一招放完再落。
 */
export const FATE_CLOUD_MS = 4000;
/** 天劫妖王：斩断一朵劫云，妖王露出这么久的破绽（易伤）。 */
export const TRIBULATION_SEVER_MS = 3500;

/** 噬灵童子：飘到 stopZ 停住吸灵，每只让入灵 −drainBp（合计封顶 capBp）；被击杀时回灵 refundMs。 */
export const SIPHON = { stopZ: .45, drainBp: 2500, capBp: 5000, refundBp: 5000, refundMs: 3000 } as const;
/** 提灯鬼：高飞到 diveZ 前贴地招式打不着；随后鼓灯 windupMs，再以 diveSpeed 倍速俯冲撞门。被击落时灯火砸向身下。 */
export const LANTERN = { diveZ: .5, windupMs: 900, diveSpeed: 4.5, blast: 70, blastZ: .16 } as const;
/** 遁地穿山妖：潜到 surfaceZ 才破土，潜行时不可选中、只有带击退的招式能把它震出来。 */
export const BURROW = { surfaceZ: .6, pauseMs: 600, forcedPauseMs: 1100, walk: .6 } as const;
/** 精英词缀数值。 */
export const AFFIX = {
  thick: { hp: 1.5, armor: 1 },
  swift: { speed: 1.5 },
  split: { count: 2, hp: .35 },
  guard: { reduce: .4, rangeZ: .22 },
  mend: { heal: .25 },
} as const;

export type PassiveBuffTarget = 'allDamage' | 'statusDamage' | 'manualDamage' | 'gateDamageTaken' | 'topInflow';

export interface PassiveDef {
  target: PassiveBuffTarget;
  /** 每 1000‰ 有效层的基点；topInflow 为毫点/拍。 */
  perLayer: number;
  /** 该件自身上限（基点或毫点/拍）。 */
  cap: number;
  /** 对应 3 / 5 / 8 阶。 */
  milestones: readonly [PassiveProcId, PassiveProcId, PassiveProcId];
}

export interface ArtDef {
  kind: ArtKind;
  conduit?: boolean;
  engine: 'sword' | 'thunder' | 'overflow' | 'seal' | 'blood';
  /** 被动为 0：不出手、不计入 usedArtifacts 和心魔影子。 */
  power: number;
  passive?: PassiveDef;
}

export const ART: Record<ArtId, ArtDef> = {
  sword: { kind: 'auto', engine: 'sword', power: 21 },
  fire: { kind: 'auto', engine: 'overflow', power: 22 },
  bell: { kind: 'auto', engine: 'blood', power: 24 },
  greatsword: { kind: 'manual', engine: 'seal', power: 145 },
  thunder: { kind: 'manual', engine: 'thunder', power: 76 },
  pearl: { kind: 'manual', engine: 'seal', power: 45 },
  stamp: { kind: 'manual', engine: 'seal', power: 86 },
  pipe: { kind: 'auto', engine: 'overflow', power: 38, conduit: true },
  ladle: { kind: 'manual', engine: 'overflow', power: 0, conduit: true },
  censer: { kind: 'auto', engine: 'overflow', power: 0, conduit: true },
  swordStele: { kind: 'passive', engine: 'sword', power: 0,
    passive: { target: 'allDamage', perLayer: 600, cap: 4800, milestones: ['swordGleam', 'swordShard', 'swordRain'] } },
  thunderBanner: { kind: 'passive', engine: 'thunder', power: 0,
    passive: { target: 'statusDamage', perLayer: 600, cap: 4800, milestones: ['dragBolt', 'heavenBolt', 'thunderPool'] } },
  riverVase: { kind: 'passive', engine: 'overflow', power: 0,
    passive: { target: 'topInflow', perLayer: 80, cap: 720, milestones: ['vaseFloor', 'vaseFlow', 'vaseReturn'] } },
  sealStele: { kind: 'passive', engine: 'seal', power: 0,
    passive: { target: 'manualDamage', perLayer: 500, cap: 2500, milestones: ['sealRefill', 'sealQuake', 'sealCrush'] } },
  turtleShell: { kind: 'passive', engine: 'blood', power: 0,
    passive: { target: 'gateDamageTaken', perLayer: 300, cap: 2400, milestones: ['turtleShield', 'turtleRecoil', 'turtleMend'] } },
};

export const isPassiveArt = (art: ArtId | null | undefined): art is ArtId => !!art && ART[art].kind === 'passive';
export const PASSIVE_FORBIDDEN_MODS: readonly ModId[] = [];
/** 盘上最多 2 件被动，同名唯一。 */
export const PASSIVE_MAX_EQUIPPED = 2;
/** 首发版本：盘上和行囊合计同时只给 1 件被动。 */
export const PASSIVE_LAUNCH_OFFER_LIMIT = 1;
/** 被动首局前移：新玩家开局即有剑碑、雷旗、龟甲三件代表被动。 */
export const PASSIVE_STARTERS: readonly ArtId[] = ['swordStele', 'thunderBanner', 'turtleShell'];
/** 解锁队列：第 2 趟结算解锁玉壶，第 3 趟解锁镇碑（其余批次见 profile.ts 的 UNLOCK_QUEUE）。 */
export const PASSIVE_UNLOCKS: readonly (readonly [number, readonly ArtId[]])[] = [
  [2, ['riverVase']],
  [3, ['sealStele']],
];

export const BODY: Record<BodyId, UltId> = { sanxiu: 'guiyuan', yaotong: 'jiuzhuan', leigu: 'zixiao' };
export type RelicEngine = ArtDef['engine'] | 'market';
interface RelicDef { engine: RelicEngine; bridge?: RelicEngine; max?: number }
export const RELIC: Record<RelicId, RelicDef> = {
  splitSword: { engine: 'sword', max: 3 },
  prism: { engine: 'sword' },
  pierceFeather: { engine: 'sword' },
  whirlTassel: { engine: 'sword' },
  swordManual: { engine: 'sword' },
  thunderBell: { engine: 'thunder' },
  chimeJade: { engine: 'thunder' },
  thunderCore: { engine: 'thunder' },
  arcRing: { engine: 'thunder', bridge: 'seal' },
  twinChannel: { engine: 'overflow' },
  chainClasp: { engine: 'overflow', max: 3 },
  bridge: { engine: 'overflow' },
  triBell: { engine: 'overflow', bridge: 'sword' },
  volley: { engine: 'seal', max: 1 },
  quakeDrum: { engine: 'seal' },
  abacus: { engine: 'market', bridge: 'overflow' },
  stoneLion: { engine: 'blood', max: 3 },
};

/** Small equipment combinations with a concrete interaction in the core. */
export const RELIC_SETS = [
  { art: 'sword', relics: ['splitSword', 'pierceFeather'] },
  { art: 'thunder', relics: ['thunderCore', 'arcRing'] },
  { art: 'ladle', relics: ['chainClasp', 'volley'] },
] as const satisfies readonly { art: ArtId; relics: readonly RelicId[] }[];

export const LOT_GROUP: Record<LotId, 'plain' | 'double'> = {
  qingshi: 'plain', qingzhuang: 'plain', shunfeng: 'plain', shouzhuo: 'plain',
  jianming: 'double', xiangchi: 'double',
};
