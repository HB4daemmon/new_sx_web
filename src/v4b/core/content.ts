import type { ArtId, BodyId, BossSkillId, LotId, ModId, PassiveProcId, RelicId, UltId } from './ids.js';

export type ArtKind = 'auto' | 'manual' | 'passive';
/** z 从远端 0 到阵门 1。战斗判定与地面特效共用边界。 */
export const FIRE_MIN_Z = .34;
export const BELL_MIN_Z = { normal: .42, full: .25 };
export const FOX_DASH = { intervalMs: 2400, windupMs: 480, durationMs: 200, distance: .16 };
export const BANNER_CAST = { stopZ: .2, intervalMs: 4900, windupMs: 1250, flightMs: 1100 };

export const BOSS_CAST = {
  boss: { stopZ: .42, skills: ['mountainWave', 'rockFortify'] },
  caveKing: { stopZ: .36, skills: ['venomVolley', 'demonBanner'] },
  heartDemon: { stopZ: .32, skills: ['soulRend', 'tribulationOrb'] },
} as const;
export const BOSS_WINDUP_MS: Record<BossSkillId, number> = {
  mountainWave: 2200, rockFortify: 2000, venomVolley: 2100, demonBanner: 2200, soulRend: 2000, tribulationOrb: 2200,
};

export type PassiveBuffTarget = 'swordDamage' | 'thunderDamage' | 'manualDamage' | 'gateDamageTaken' | 'topInflow';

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
  bell: { kind: 'auto', engine: 'blood', power: 21 },
  greatsword: { kind: 'manual', engine: 'seal', power: 145 },
  thunder: { kind: 'manual', engine: 'thunder', power: 76 },
  pearl: { kind: 'manual', engine: 'seal', power: 45 },
  stamp: { kind: 'manual', engine: 'seal', power: 86 },
  pipe: { kind: 'auto', engine: 'overflow', power: 38, conduit: true },
  ladle: { kind: 'manual', engine: 'overflow', power: 0, conduit: true },
  censer: { kind: 'auto', engine: 'overflow', power: 0, conduit: true },
  swordStele: { kind: 'passive', engine: 'sword', power: 0,
    passive: { target: 'swordDamage', perLayer: 500, cap: 4000, milestones: ['swordGleam', 'swordShard', 'swordRain'] } },
  thunderBanner: { kind: 'passive', engine: 'thunder', power: 0,
    passive: { target: 'thunderDamage', perLayer: 500, cap: 4000, milestones: ['dragBolt', 'heavenBolt', 'thunderPool'] } },
  riverVase: { kind: 'passive', engine: 'overflow', power: 0,
    passive: { target: 'topInflow', perLayer: 80, cap: 720, milestones: ['vaseFloor', 'vaseFlow', 'vaseReturn'] } },
  sealStele: { kind: 'passive', engine: 'seal', power: 0,
    passive: { target: 'manualDamage', perLayer: 500, cap: 2500, milestones: ['sealRefill', 'sealQuake', 'sealCrush'] } },
  turtleShell: { kind: 'passive', engine: 'blood', power: 0,
    passive: { target: 'gateDamageTaken', perLayer: 300, cap: 2400, milestones: ['turtleShield', 'turtleRecoil', 'turtleMend'] } },
};

export const isPassiveArt = (art: ArtId | null | undefined): art is ArtId => !!art && ART[art].kind === 'passive';
/** 被动装配禁用的拓窍：没有封印可锁、没有释放动作、只对 Manual 生效。 */
export const PASSIVE_FORBIDDEN_MODS: readonly ModId[] = ['lock', 'burst', 'hover'];
/** 盘上最多 2 件被动，同名唯一。 */
export const PASSIVE_MAX_EQUIPPED = 2;
/** 首发版本：盘上和行囊合计同时只给 1 件被动。 */
export const PASSIVE_LAUNCH_OFFER_LIMIT = 1;
/** 被动首局前移：新玩家开局即有剑碑、雷旗、龟甲三件代表被动。 */
export const PASSIVE_STARTERS: readonly ArtId[] = ['swordStele', 'thunderBanner', 'turtleShell'];
/** 解锁队列：第 1 趟结算解锁玉壶、镇碑。 */
export const PASSIVE_UNLOCKS: readonly (readonly [number, readonly ArtId[]])[] = [
  [1, ['riverVase', 'sealStele']],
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
