import {
  AFFIX, ART, BANNER_CAST, BELL_MIN_Z, BOSS_CAST, BOSS_PHASE, BOSS_WINDUP_MS, BROOD_COCOON, BURROW, FATE_CLOUD_MS, FIRE_MIN_Z,
  FOX_DASH, LANTERN, SIPHON, TIGER_POUNCE, TRIBULATION_CAST, TRIBULATION_SEVER_MS,
} from './content.js';
import { ENEMIES as BASE_ENEMIES } from './data.js';
import { DAO_BREAK_DAMAGE, DAO_MS, DAO_STAGES, DAO_STELE, DAO_TIDE, daoTide, daoTideHp } from './dao.js';
import type { AffixId, ArtId, BossSkillId, EnemyId, UltId } from './ids.js';
import {
  assertLedger, Wheel, type BusEvent, type CastKind, type EffectId, type ProjectileKind, type TickLedger,
  type WheelCommand, type WheelSetup,
} from './bus.js';
import { FRAME_MS, FrameClock } from './clock.js';
import { random, type RngStreams } from './rng.js';
import { PASSIVE_PHYSICS, WHEEL_PHYSICS, type SlotIndex } from './slots.js';
import { loadoutOf, SET_RULES, setTiers, type SetId, type SetSource, type SetTier } from './sets.js';

const P = WHEEL_PHYSICS;
const PROJECTILE_MS = 180;
const CLOUD_INTERCEPT_MS = 1200;
const PP = PASSIVE_PHYSICS;
/** 三大首领：势区对它们减半。 */
export const BOSS_KINDS: readonly EnemyId[] = ['boss', 'caveKing', 'heartDemon'];
const isBoss = (kind: EnemyId): kind is keyof typeof BOSS_CAST => BOSS_KINDS.includes(kind);
/** 龟甲来源的护盾同时最多 2 层。 */
const TURTLE_SHIELD_MAX = 2;
const NO_FURY = { furyUntil: 0, dmgBp: 0, autoSpeedMult: 1, inflowBp: 0 };
export { FRAME_MS } from './clock.js';
type Cause = Pick<BusEvent, 'originCausalId' | 'chainDepth'>;
type CombatSource = ArtId | EffectId | SetSource | 'splitSword' | 'puzzleTap' | 'furnace';
const SWORD_SOURCES: ReadonlySet<CombatSource> = new Set<CombatSource>(
  ['sword', 'splitSword', 'swordGleam', 'swordShard', 'swordRain', 'swordManual', 'setSword']);
type Exit = 'won' | 'lost' | 'timeout' | 'retreat' | 'stop';
export type Puzzle = 'treasure' | 'stone' | 'heartDemon';
const PUZZLE_CONDITION = { treasure: 'firstLatch', stone: 'firstCrack', heartDemon: 'firstBreak' } as const;
const PUZZLE_BREAK_HITS = 3;
const PUZZLE_TAP_POWER = 55;
/** Light (non-armor-breaking) hits keep only this share against heavy armor (04_DEMO_B: 挂机守不住重甲). */
export const ARMOR_CHIP = 0.04;
const SHIELD_CHIP = .08;
const VULNERABLE_FACTOR = 1.35;
const LEFT_WALL_LANE = -0.35;
const RIGHT_WALL_LANE = 2.35;
/** 清场后下一波最迟这么久就压上来（动态清波）。 */
export const PACE_LEAD_MS = 800;
/** 清场提前拉下波时的小额灵石。 */
export const PACE_STONES = 3;
/** 击杀掉落的灵石：小怪 / 精英与首领。 */
export const KILL_STONES = { minion: 1, elite: 5 } as const;
/** 远征同屏上限（不含首领）：到上限后波次顺延，召唤只补到上限。 */
export const ALIVE_CAP = { battle: 9, boss: 6 } as const;
/** 封脉时长：碎魂命中后封住当前顶位槽，逼玩家拨盘。 */
export const SEAL_PULSE_MS = 3500;
/** 翻山铜印各阶的回血与护盾。 */
export const STAMP_MEND = { heal: [2, 4, 6], shield: [0, 1, 2] } as const;
/**
 * 红封按已蓄阶数结算：每阶一份基础威力，再乘憋阶加成（三阶一发 ≈ 三发一阶的 1.3 倍）。
 * 雷印的雷数本身随阶数翻倍，只吃憋阶加成。
 */
export const SEAL_TIER_BONUS = [1, 1.15, 1.3] as const;
export const SEAL_BASE_SCALE = { greatsword: .85, other: 1.06 } as const;
export function sealScale(art: ArtId, tier: number) {
  const t = Math.max(1, Math.min(3, tier));
  const base = art === 'greatsword' ? SEAL_BASE_SCALE.greatsword : SEAL_BASE_SCALE.other;
  return base * SEAL_TIER_BONUS[t - 1] * (art === 'thunder' ? 1 : t);
}
/**
 * bossBreakTier：打断首领读条所需的红封阶数；该红封上限只有 1 阶时 1 阶即可。精英读条任意阶可断。
 * manualMarkBonus：手动点名——玩家亲手点选的目标受到的伤害倍率；自动选敌不享受，目标死亡或取消点选即失效。
 */
export const COMBAT_RULES = { bossBreakTier: 1, manualMarkBonus: 1.2 };
export const BOSS_BREAK_TIER = COMBAT_RULES.bossBreakTier;
export const MANUAL_MARK_BONUS = COMBAT_RULES.manualMarkBonus;
/** 首领弹幕每发对山门的伤害（山岳震波三路、毒瘴三路、碎魂两路）。 */
export const BOSS_SHOT = { mountainWave: 2, venomVolley: 5, soulRend: 8, stormBrand: 3, tigerPounce: [5, 7] } as const;
/** “还没到时候”的行动时刻（提灯鬼俯冲前、俯冲中）：有限大数，快照可序列化。 */
const NEVER = 1e12;
/** 贴地招式：打不着高飞的提灯鬼。 */
export const GROUND_SOURCES: readonly string[] = ['fire', 'stamp', 'sealQuake', 'sealCrush', 'quakeDrum', 'furnace'];
/** 首局首场保底：山门血量最低留这么多，不会战败；超时也按过关结算。 */
export const FIRST_FIGHT_GATE_FLOOR = 1;
export const FIRST_FIGHT_MAX_MS = 60_000;
export type BattleCommand = WheelCommand | { op: 'tap_enemy'; enemyUid: number | null } |
  { op: 'tap_cloud'; cloud: number | null } | { op: 'retreat' } | { op: 'puzzle_stop' };

export interface SpawnGroup {
  atMs: number;
  kind: EnemyId;
  count: number;
  gapMs: number;
  lane?: number;
  hp?: number;
  hitShield?: number;
  /** Tactical wave (1-based). Untagged groups count as wave 1; the HUD and pacing read it. */
  wave?: number;
  /** 精英词缀：这一组每只都带；首领忽略。 */
  affix?: AffixId;
}

export interface BattleSpec {
  groups: readonly SpawnGroup[];
  /** Optional title for battles outside the map. */
  title?: string;
  /** Fixtures and the training dummy only: map fights end the moment the field is clear (no stand-still). */
  minMs?: number;
  maxMs?: number;
  puzzle?: Puzzle;
  puzzleTargetKind?: EnemyId;
  clouds?: number;
  /** Boss fight: slaying this enemy routs the field and wins at once. */
  boss?: EnemyId;
  /** 终局天劫沿用洞主实体，轮换心魔技能。 */
  tribulation?: boolean;
  /** While the boss lives it calls these adds every `bossCallMs`. */
  bossCall?: readonly EnemyId[];
  bossCallMs?: number;
  /** Act scaling for every spawn without an explicit hp (boss calls included). */
  hpScale?: number;
  /** 问道试剑: an immortal stele, an invincible gate and a fixed clock (see dao.ts). */
  dao?: boolean;
  /** 同屏存活上限（不含首领）。到上限后波次顺延，召唤只补到上限；不填则不限。 */
  aliveCap?: number;
}

export interface BattleSetup extends WheelSetup {
  gateHp?: number;
  gateMaxHp?: number;
  shield?: number;
  preStakedStones?: 0 | 25;
  lastBattleUsedArtifacts?: readonly ArtId[];
  suppressStones?: boolean;
  guestSword?: boolean;
  /** 保底：山门血量不会低于此值（首局首场用）。 */
  gateFloor?: number;
  /** 孤立机制的测试用：不启用成套效果。 */
  noSets?: boolean;
}

interface EnemyDef {
  hp: number;
  speed: number;
  armor: number;
  dmg: number;
  stays: boolean;
  elite?: boolean;
  hitShield?: number;
}
/** 首领出招表：天劫战沿用洞主实体，但有自己的一套。 */
const castGroup = (tribulation: boolean | undefined, kind: keyof typeof BOSS_CAST) =>
  tribulation ? TRIBULATION_CAST : BOSS_CAST[kind];

// 推进速度上调：开战 1–2 秒内妖物便进入中场，攻防拉扯不再等远景慢走。
export const ENEMIES: Record<EnemyId, EnemyDef> = {
  crow: { ...BASE_ENEMIES.crow, hp: 56, speed: .11 },
  bat: { ...BASE_ENEMIES.bat, hp: 40, speed: .19 },
  fox: { ...BASE_ENEMIES.fox, hp: 180, speed: .14 },
  golem: { ...BASE_ENEMIES.golem, hp: 330, speed: .055 },
  banner: { ...BASE_ENEMIES.banner, hp: 270, armor: 0, hitShield: 3, speed: .08 },
  furnace: { hp: 210, speed: .12, armor: 0, dmg: 14, stays: false },
  boss: { ...BASE_ENEMIES.boss, hp: 1700, speed: .11 },
  caveKing: { hp: 3000, speed: .10, armor: 2, dmg: 16, stays: true, elite: true },
  heartDemon: { hp: 3500, speed: .09, armor: 2, dmg: 18, stays: true, elite: true },
  // 噬灵童子：停在中场吸灵，不攻门；提灯鬼：高飞后俯冲撞门；穿山妖：潜行贴脸后捶门。
  spiritboy: { hp: 150, speed: .13, armor: 0, dmg: 0, stays: true },
  lanternGhost: { hp: 110, speed: .10, armor: 0, dmg: 10, stays: false },
  burrower: { hp: 200, speed: .15, armor: 0, dmg: 7, stays: true },
};

export interface Enemy {
  uid: number;
  kind: EnemyId;
  lane: number;
  z: number;
  hp: number;
  maxHp: number;
  armor: number;
  hitShield: number;
  carry: { stones: number };
  controlledUntil: number;
  immuneUntil: number;
  slowUntil: number;
  dashUntil: number;
  vulnerableUntil: number;
  zixiaoUntil: number;
  nextActionMs: number;
  nextGateAttackMs: number;
  breakUntil: number;
  castSkill: BossSkillId | null;
  castStartMs: number;
  frenzyUntil: number;
  weakenUntil: number;
  burnUntil: number;
  burnNextMs: number;
  burnSource?: Pick<Attack, 'slotIdx' | 'zoneBp' | 'statusBp'>;
  shockUntil: number;
  silhouetteIndex: number;
  telegraphedArt: ArtId | null;
  summons: number;
  affix: AffixId | null;
  /** 穿山妖潜行中：不可选中，只有带击退的招式能震出来。 */
  hidden: boolean;
  /** 首领阶段；shiftUntil 之前处于转阶段演出（无敌）。 */
  phase: 1 | 2;
  shiftUntil: number;
  /** 山君重扑：>0 扑击截止时刻，<0 正在退回立定处。 */
  lungeUntil: number;
  /** 洞主蛊茧回血。 */
  regenUntil: number;
  regenNextMs: number;
}

/** 提灯鬼还在高处：贴地招式打不着。 */
export function isAloft(enemy: Pick<Enemy, 'kind' | 'nextActionMs' | 'dashUntil'>) {
  return enemy.kind === 'lanternGhost' && !enemy.dashUntil && enemy.nextActionMs >= NEVER / 2;
}
/** 提灯鬼俯冲中。 */
export const isDiving = (enemy: Pick<Enemy, 'kind' | 'dashUntil'>) => enemy.kind === 'lanternGhost' && enemy.dashUntil > 0;

export function isFurnaceOverheat(enemy: Pick<Enemy, 'kind' | 'z' | 'hp' | 'maxHp'>) {
  return enemy.kind === 'furnace' && (enemy.z >= .58 || enemy.hp <= enemy.maxHp * .55);
}

interface Attack extends Cause {
  src: CombatSource;
  power: number;
  armorBreak?: number;
  knock?: number;
  ccMs?: number;
  slowMs?: number;
  burnTick?: boolean;
  minZ?: number;
  thunder?: boolean;
  castKind?: CastKind;
  slotIdx?: SlotIndex;
  statusBp?: number;
  /** 势区加成（基点），只在命中时乘一次；对首领减半。派生弹继承，不重复乘。 */
  zoneBp?: number;
  extraPierce?: number;
  /** 阶数不够：这一击的控制破不了首领读条。 */
  noBossBreak?: boolean;
}

export interface Projectile extends Attack {
  uid: number;
  projectileKind: ProjectileKind;
  targetUid: number | null;
  cloudIndex: number | null;
  lane: number;
  z: number;
  fromLane: number;
  toLane: number;
  fromZ: number;
  viaLane?: number;
  viaZ?: number;
  bornMs: number;
  arriveMs: number;
  bounces: number;
  wallContactPending?: boolean;
  pierce: number;
  returning: boolean;
}

export interface EnemyProjectile {
  kind: 'normal' | 'bossWave' | 'venom' | 'soulOrb';
  debuff?: 'erode' | 'sealPulse';
  uid: number;
  casterUid: number;
  lane: number;
  fromZ: number;
  z: number;
  bornMs: number;
  arriveMs: number;
  damage: number;
}

interface Zone extends Attack {
  lane: number;
  untilMs: number;
  nextMs: number;
}

export interface InkCloud {
  index: number;
  hp: number;
  strikeMs: number;
  status: 'gathering' | 'struck' | 'severed';
}

/** Presentation-only metadata on spawn events: who called the enemy in. Never read by the simulation. */
export interface SpawnOrigin {
  source?: 'wave' | 'reinforce' | 'boss' | 'banner' | 'split';
  summonerUid?: number;
  skill?: BossSkillId;
}

export type BattleEvent =
  | BusEvent
  | { type: 'dantianDomain'; ult: UltId; untilMs: number }
  | ({ type: 'spawn'; uid: number; kind: EnemyId; lane: number; affix?: AffixId } & SpawnOrigin)
  | { type: 'surface'; uid: number; lane: number; z: number; forced: boolean }
  | { type: 'lanternBurst'; uid: number; lane: number; z: number; gate: boolean }
  | { type: 'affixMend'; uid: number; lane: number; z: number; healed: number[] }
  | { type: 'bossPhase'; uid: number; kind: EnemyId; tribulation: boolean }
  | { type: 'bossLunge'; uid: number; lane: number; hit: boolean; blocked: boolean }
  | { type: 'shot'; uid: number; src: CombatSource; targetUid: number | null; originCausalId: number;
      projectileKind: ProjectileKind }
  | { type: 'hit'; uid: number; src: CombatSource; damage: number; lane: number; z: number; armorBroken: boolean;
      shieldRemaining?: number; marked?: true }
  | { type: 'gateFloor'; hp: number }
  | { type: 'enemyImpact'; lane: number; z: number; blocked: boolean; projectile: EnemyProjectile['kind'] }
  | { type: 'furnaceBlast'; uid: number; lane: number; z: number; friendlyFire: boolean; fizzled: boolean }
  | { type: 'fireField'; lanes: number[] }
  | { type: 'kill'; uid: number; kind: EnemyId; src: CombatSource; lane: number; z: number }
  | { type: 'telegraph'; uid: number; art: ArtId | null; untilMs: number }
  | { type: 'bossSkill'; uid: number; skill: BossSkillId }
  | { type: 'enemyRelease'; uid: number; skill?: BossSkillId }
  | { type: 'status'; target: 'player' | 'enemies'; kind: 'erode' | 'sealPulse' | 'fury' | 'bossFrenzy' | 'spiritReturn'; untilMs: number; slotIdx?: SlotIndex }
  | { type: 'interruptReward'; uid: number; dantianMilli: number }
  | { type: 'break'; uid: number; slotIdx?: SlotIndex }
  | { type: 'cloud'; index: number; status: InkCloud['status'] }
  | { type: 'cloudSlash'; index: number }
  | { type: 'cloudGather'; index: number; strikeMs: number }
  | { type: 'wall'; damage: number; lane: number }
  | { type: 'shield'; remaining: number }
  | { type: 'puzzleUnlocked'; puzzle: Puzzle }
  | { type: 'waveAdvance'; wave: number; stones: number }
  | { type: 'bossRout'; uid: number; cleared: number }
  | { type: 'daoBreak'; stage: number; armor: number; hitShield: number }
  | { type: 'setProc'; set: SetId; tier: 2 | 3 }
  | { type: 'finished'; outcome: Exit };

type Spawn = Omit<SpawnGroup, 'count' | 'gapMs'> & { lane: number; wave: number };

interface PuzzleProgress {
  condition: typeof PUZZLE_CONDITION[Puzzle];
  targetUid: number | null;
  hits: number;
  windowUntil: number;
  lastHitMs?: number;
}

export class Battle {
  readonly wheel: Wheel;
  readonly clouds: InkCloud[];
  readonly silhouettes: ArtId[];
  readonly gateMaxHp: number;
  readonly spec: BattleSpec;
  elapsedMs = 0;
  invincibleUntil = 0;
  timeStopUntil = 0;
  omniChargeUntil = 0;
  swordDomainUntil = 0;
  gateHp: number;
  shield: number;
  buffs = { ...NO_FURY };
  private activeBuffs: (typeof NO_FURY)[] = [];
  debuffs = { erodeUntil: 0, sealedSlot: null as SlotIndex | null, sealedUntil: 0 };
  /** 击杀噬灵童子后的回灵（入灵加成）截止时刻。 */
  spiritReturnUntil = 0;
  lockId: number | null = null;
  lockSource: 'manual' | 'auto' | null = null;
  cloudLock: number | null = null;
  outcome: Exit | null = null;
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  enemyProjectiles: EnemyProjectile[] = [];
  events: BattleEvent[] = [];
  lastLedger: TickLedger | null = null;
  private ledgers: TickLedger[] = [];
  usedArtifacts: ArtId[] = [];
  refundedStones = 0;
  stonesEarned = 0;
  private readonly spawns: Spawn[] = [];
  protected zones: Zone[] = [];
  private nextId = 1;
  private readonly clock = new FrameClock();
  private preStakedStones: 0 | 25;
  private readonly puzzleProgress: PuzzleProgress | null;
  private readonly lastRedMs = [0, 0, 0, 0, 0];
  private readonly suppressStones: boolean;
  private guestSword: boolean;
  private resolvingCast = false;
  private fullSinceMs: number | null = null;
  private readonly projectileCounts = new Map<number, number>();
  private readonly arcHits = new Map<number, Set<number>>();
  private turtleShields = 0;
  private bellShields = 0;
  private readonly bellCasts = [0, 0, 0, 0, 0];
  /** Highest wave already spawned (0 before the first). */
  waveSpawned = 0;
  readonly waveTotal: number;
  private bossSlain: number | null = null;
  private nextBossCallMs: number;
  /** Highest passive tier per slot during this battle (战间保留底势). */
  readonly passivePeak = [0, 0, 0, 0, 0];
  /** 问道试剑 tallies; null outside the trial. */
  readonly dao: { damage: number; peakDps: number; stage: number; stageDamage: number; steleUid: number;
    recent: [number, number][]; tides: number } | null = null;
  readonly stats = {
    voidedMilli: 0, timeFullDantianMs: 0, redCount: 0, redTotalMs: 0,
    wallLost: 0, missedLockMs: 0, interrupts: 0, redSealSlots: 0, passiveTierTotal: 0, passivePulses: 0,
    idleMs: 0, pacedMs: 0, peakAlive: 0, heldMs: 0, damage: {},
  } as {
    voidedMilli: number; timeFullDantianMs: number; redCount: number; redTotalMs: number; wallLost: number;
    missedLockMs: number; interrupts: number; redSealSlots: number; passiveTierTotal: number; passivePulses: number;
    idleMs: number; pacedMs: number; peakAlive: number; heldMs: number;
    /** 各来源实际打掉的血量（不计溢出），战后与结算的「谁在出力」读这里。 */
    damage: Record<string, number>;
    /** 首局首场保底生效过。 */
    gateFloorHit?: boolean;
  };
  private readonly gateFloor: number;
  /** 成套效果档位，开战时按盘面与奇珍定死。 */
  readonly sets: Record<SetId, SetTier>;
  /** 本场已亮过相的成套档（每档只提示一次）。 */
  readonly setProcs: string[] = [];
  private readonly setTally = { swordHits: 0, overflows: 0, blocks: 0, sealWave: -1 };

  constructor(spec: BattleSpec, setup: BattleSetup, readonly streams: RngStreams) {
    this.spec = spec;
    this.wheel = new Wheel(setup);
    this.sets = setTiers(setup.noSets ? { arts: [], relics: [], mods: [] } : loadoutOf(this.wheel.slots, this.wheel.relics));
    this.wheel.lossless = this.sets.flow >= 2;
    this.trackPearl();
    this.stats.redSealSlots = this.wheel.slots.filter(slot => this.wheel.kindOf(slot.index) === 'manual').length;
    this.gateMaxHp = setup.gateMaxHp ?? 100;
    this.gateHp = setup.gateHp ?? this.gateMaxHp;
    this.gateFloor = Math.max(0, Math.min(this.gateHp, setup.gateFloor ?? 0));
    this.shield = Math.min(5, (setup.shield ?? 0) + this.wheel.stacks('stoneLion'));
    this.preStakedStones = setup.preStakedStones ?? 0;
    this.suppressStones = setup.suppressStones ?? false;
    this.guestSword = setup.guestSword ?? false;
    const currentArts = new Set(this.wheel.slots.flatMap(slot => slot.art ? [slot.art] : []));
    this.silhouettes = [...new Set(setup.lastBattleUsedArtifacts ?? [])].filter(art => currentArts.has(art)).slice(0, 3);
    if (!this.silhouettes.length) this.silhouettes.push(...[...currentArts].filter(art => ART[art].power > 0).slice(0, 3));
    this.puzzleProgress = spec.puzzle ?
      { condition: PUZZLE_CONDITION[spec.puzzle], targetUid: null, hits: 0, windowUntil: 0 } : null;
    if (this.puzzleProgress) {
      this.wheel.puzzleLockActive = true;
      for (const slot of this.wheel.slots) {
        if (this.wheel.kindOf(slot.index) === 'manual') slot.chargeMilli = 0;
      }
    }
    const cloudCount = Math.max(0, Math.min(P.CLOUDS_MAX, spec.clouds ?? 0));
    const strikeGap = Math.min(8500, Math.floor(33_000 / Math.max(1, cloudCount - 1)));
    this.clouds = Array.from({ length: cloudCount }, (_, index) =>
      ({ index, hp: 95, strikeMs: 9000 + index * strikeGap, status: 'gathering' }));
    for (const group of spec.groups) {
      const veteran = group.kind === 'golem' && (group.hp ?? 0) > ENEMIES.golem.hp;
      // 未指定车道的组按三路轮排：随机只定起始道，同一排三只互不同路。
      const startLane = group.lane ?? Math.floor(random(streams, 'combatStream') * 3);
      for (let i = 0; i < group.count; i++) {
        this.spawns.push({
          atMs: group.atMs + i * group.gapMs, kind: group.kind,
          lane: group.lane ?? (startLane + i) % 3, hp: group.hp ?? this.scaledHp(group.kind),
          hitShield: group.hitShield ?? (veteran ? 3 : undefined), wave: group.wave ?? 1, affix: group.affix,
        });
      }
    }
    this.spawns.sort((a, b) => a.atMs - b.atMs);
    this.waveTotal = spec.groups.reduce((most, group) => Math.max(most, group.wave ?? 1), spec.groups.length ? 1 : 0);
    this.nextBossCallMs = spec.bossCallMs ?? Infinity;
    if (spec.dao) {
      const stele = this.spawn(DAO_STELE.kind, DAO_STELE.lane, DAO_STELE.z, 1e9, { stones: 0 }, DAO_STAGES[0].hitShield);
      stele.armor = DAO_STAGES[0].armor;
      stele.controlledUntil = stele.immuneUntil = stele.nextActionMs = Infinity;
      this.dao = { damage: 0, peakDps: 0, stage: 0, stageDamage: 0, steleUid: stele.uid, recent: [], tides: 0 };
    }
  }

  private scaledHp(kind: EnemyId) {
    return this.spec.hpScale ? Math.round(ENEMIES[kind].hp * this.spec.hpScale) : undefined;
  }

  /** 同屏上限之下还能再出几只（首领不占名额）。 */
  private room() {
    const cap = this.spec.aliveCap;
    if (cap === undefined) return Infinity;
    return cap - this.enemies.reduce((count, enemy) => count + Number(!isBoss(enemy.kind)), 0);
  }

  /** Current wave for the HUD: the newest spawned wave (1-based), never above the total. */
  get waveCurrent() { return Math.max(1, Math.min(this.waveTotal, this.waveSpawned)); }

  get puzzleTargetUid() {
    const puzzle = this.puzzleProgress;
    if (!this.wheel.puzzleLockActive || !puzzle) return null;
    if (puzzle.condition === 'firstBreak' &&
        !this.enemies.some(e => e.uid === puzzle.targetUid && e.breakUntil > this.elapsedMs)) return null;
    return puzzle.targetUid;
  }
  /** 手动点名中的目标（享受 MANUAL_MARK_BONUS），没有则为 null。 */
  get markedUid() { return this.lockSource === 'manual' ? this.lockId : null; }
  get breakWindow() { return this.enemies.some(enemy => enemy.breakUntil > this.elapsedMs); }
  get cloudsRemaining() { return this.clouds.filter(cloud => cloud.status === 'gathering').length; }

  private trackPearl() {
    if (this.wheel.guardReady) {
      this.fullSinceMs ??= this.elapsedMs;
    } else this.fullSinceMs = null;
  }

  get guardRemainingMs() {
    if (this.fullSinceMs === null || this.wheel.puzzleLockActive) return null;
    // 雷劲没攒满时只在险情下代劈，不因为「亮了四秒」提前放掉。
    if (this.wheel.usesMomentum && this.wheel.leiguMomentum < P.LEIGU_MOMENTUM_CAP) return P.DANTIAN_GUARD_MS;
    return Math.max(0, P.DANTIAN_GUARD_MS - (this.elapsedMs - this.fullSinceMs));
  }

  private inGateRange(enemy: Enemy) {
    // Boss telegraphs still hit the gate after knockback.
    return enemy.z >= .28 || isBoss(enemy.kind);
  }

  private guardGate() {
    const remaining = this.guardRemainingMs;
    const protect = this.wheel.ultId === 'qinglian' && this.enemyProjectiles.length > 0;
    if (remaining === null || (!this.enemies.length && !protect) || this.gateHp <= 0) return;
    const cloud = this.cloudLock === null ? null : this.clouds[this.cloudLock];
    const lightning = cloud?.status === 'gathering' && cloud.strikeMs <= this.elapsedMs;
    if (remaining && !lightning && !(protect && this.enemyProjectiles.some(shot => shot.arriveMs <= this.elapsedMs)) &&
        !this.enemies.some(enemy => enemy.z >= P.DANTIAN_DANGER_Z ||
      (enemy.breakUntil > 0 && enemy.breakUntil <= this.elapsedMs + FRAME_MS && this.inGateRange(enemy)))) return;
    // Use the same effect, spending and hit resolution as a tap. A replay
    // derives this action from its frame count, never from the input log.
    this.wheel.breakWindow = this.breakWindow;
    this.consumeWheelEvents(this.wheel.apply({ op: 'tap_dantian' }, this.elapsedMs));
    this.syncTargeting();
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  drainLedgers() {
    const ledgers = this.ledgers;
    this.ledgers = [];
    return ledgers;
  }

  apply(command: BattleCommand): boolean {
    if (this.outcome) return false;
    switch (command.op) {
      case 'tap_enemy': {
        const target = this.enemies.find(enemy => enemy.uid === command.enemyUid);
        if (command.enemyUid !== null && (!target || target.hidden)) return false;
        // Puzzle taps are actions, never persistent target overrides.
        if (target && this.puzzleTargetUid === target.uid) {
          this.tapPuzzleTarget(target);
          return true;
        }
        if (!target && this.lockSource === 'manual') {
          this.lockSource = null;
          this.syncAutoLock();
          return true;
        }
        this.lockId = command.enemyUid;
        this.lockSource = target ? 'manual' : null;
        if (target) this.cloudLock = null;
        return true;
      }
      case 'tap_cloud':
        if (command.cloud !== null && this.clouds[command.cloud]?.status !== 'gathering') return false;
        this.cloudLock = command.cloud;
        this.lockId = null;
        this.lockSource = null;
        return true;
      case 'retreat':
        this.finish('retreat');
        return true;
      case 'puzzle_stop':
        if (this.spec.puzzle !== 'stone' || this.elapsedMs < 3000) return false;
        this.finish('stop');
        return true;
      default: {
        this.wheel.breakWindow = this.breakWindow;
        this.consumeWheelEvents(this.wheel.apply(command, this.elapsedMs));
        this.syncTargeting();
        this.checkExit();
        return true;
      }
    }
  }

  private tapPuzzleTarget(enemy: Enemy) {
    const puzzle = this.puzzleProgress;
    if (!this.wheel.puzzleLockActive || puzzle?.targetUid !== enemy.uid) return;
    if (puzzle.condition === 'firstBreak') {
      if (enemy.breakUntil <= this.elapsedMs) return;
      this.wheel.breakWindow = true;
      this.completeBreak(enemy);
    } else this.unlockPuzzle();
    this.hit(enemy, { ...this.wheel.cause(), src: 'puzzleTap', power: PUZZLE_TAP_POWER, armorBreak: 2 });
    this.syncTargeting();
    this.checkExit();
  }

  /** Advances simulation in seconds, independent of the renderer's frame cadence. */
  step(dt: number) {
    if (this.outcome) return;
    const frames = this.clock.takeFrames(dt);
    for (let i = 0; i < frames && !this.outcome; i++) this.advanceFrame();
  }

  advanceFrame() {
    if (this.outcome) return;
    this.trackPearl();
    const stopped = this.elapsedMs < this.timeStopUntil;
    this.elapsedMs += FRAME_MS;
    this.syncStatuses();
    for (let spawn = this.spawns[0]; spawn && spawn.atMs <= this.elapsedMs; spawn = this.spawns[0]) {
      if (this.room() <= 0 && !isBoss(spawn.kind)) {
        // 同屏已满：剩余出怪整体顺延一帧，队形与间隔不变。
        for (const pending of this.spawns) if (!isBoss(pending.kind)) pending.atMs += FRAME_MS;
        this.stats.heldMs += FRAME_MS;
        break;
      }
      this.spawns.shift();
      this.waveSpawned = Math.max(this.waveSpawned, spawn.wave);
      this.spawn(spawn.kind, spawn.lane, 0, spawn.hp, undefined, spawn.hitShield, { source: 'wave' }, spawn.affix);
    }
    if (this.dao) this.daoFrame();
    if (stopped) this.nextBossCallMs += FRAME_MS;
    else this.callBossAdds();
    this.pace();
    if (!this.enemies.length) this.stats.idleMs += FRAME_MS;
    this.guardGate();
    this.advanceEnemies(stopped);
    // Resolve simultaneous windups before a projectile can retarget in this frame.
    this.syncAutoLock();
    if (stopped) {
      for (const shot of this.enemyProjectiles) {
        shot.bornMs += FRAME_MS;
        shot.arriveMs += FRAME_MS;
      }
      for (const cloud of this.clouds) if (cloud.status === 'gathering') cloud.strikeMs += FRAME_MS;
    } else {
      this.advanceEnemyProjectiles();
      this.advanceClouds();
    }
    this.advanceProjectiles();
    this.advanceZones();
    const pulseDue = this.elapsedMs % P.PULSE_INTERVAL_MS === 0;
    this.syncTargeting();
    this.checkExit();
    if (this.outcome) return;
    if (this.wheel.canUseUltimate && !this.wheel.usesMomentum) this.stats.timeFullDantianMs += FRAME_MS;
    // Only diagnose a player skipping the back line, never a second banner or an automatic boss interrupt.
    if (this.lockSource === 'manual' && this.enemies.some(enemy => enemy.kind === 'banner') &&
        !this.enemies.some(enemy => enemy.uid === this.lockId && enemy.kind === 'banner')) this.stats.missedLockMs += FRAME_MS;
    if (pulseDue) this.pulse();
    this.guardGate();
    this.checkExit();
  }

  /** Dynamic wave pacing: once the field is clear, the next spawn arrives within PACE_LEAD_MS. */
  private pace() {
    const next = this.spawns[0];
    if (!next || this.dao || this.enemies.length || this.enemyProjectiles.length || this.wheel.puzzleLockActive) return;
    const lead = next.atMs - this.elapsedMs;
    if (lead <= PACE_LEAD_MS) return;
    const shift = lead - PACE_LEAD_MS;
    for (const spawn of this.spawns) spawn.atMs -= shift;
    this.stats.pacedMs += shift;
    if (next.wave <= this.waveSpawned) return;
    const stones = this.suppressStones ? 0 : PACE_STONES;
    this.events.push({ type: 'waveAdvance', wave: next.wave, stones });
    if (stones) {
      this.stonesEarned += stones;
      this.events.push({ ...this.wheel.cause(), type: 'onEconomyOrHp', resource: 'stones', amount: stones });
    }
  }

  /** A living boss calls adds on a fixed period; they carry no stones of their own. */
  private callBossAdds() {
    if (this.elapsedMs < this.nextBossCallMs) return;
    this.nextBossCallMs += this.spec.bossCallMs ?? Infinity;
    const boss = this.enemies.find(enemy => enemy.kind === this.spec.boss);
    if (!boss) return;
    (this.spec.bossCall ?? []).slice(0, Math.max(0, this.room())).forEach((kind, i) => {
      this.spawn(kind, (boss.lane + i) % 3, Math.max(0, Math.min(boss.z, .55) - .06 * (i % 2)), this.scaledHp(kind), { stones: 0 },
        undefined, { source: 'reinforce', summonerUid: boss.uid });
    });
  }

  private daoFrame() {
    const dao = this.dao!;
    const stele = this.enemies.find(enemy => enemy.uid === dao.steleUid);
    if (stele) stele.z = DAO_STELE.z;
    const since = this.elapsedMs - DAO_TIDE.firstMs;
    if (since >= 0 && since % DAO_TIDE.everyMs === 0 && this.enemies.length < DAO_TIDE.maxEnemies) {
      const cycle = dao.tides++;
      for (const lane of [0, 2]) {
        daoTide(cycle).forEach((kind, i) => {
          const enemy = this.spawn(kind, lane, Math.max(0, .12 - i * .03), undefined, { stones: 0 }, undefined, { source: 'wave' });
          enemy.hp = enemy.maxHp = Math.round(enemy.maxHp * daoTideHp(cycle));
        });
      }
    }
    dao.recent = dao.recent.filter(([at]) => at > this.elapsedMs - 1000);
  }

  private daoHit(enemy: Enemy, damage: number) {
    const dao = this.dao!;
    const dealt = enemy.uid === dao.steleUid ? damage : Math.min(damage, Math.max(0, enemy.hp));
    dao.damage += dealt;
    dao.recent.push([this.elapsedMs, dealt]);
    dao.peakDps = Math.max(dao.peakDps, dao.recent.reduce((sum, [, n]) => sum + n, 0));
    if (enemy.uid !== dao.steleUid) return;
    dao.stageDamage += damage;
    if (dao.stageDamage < DAO_BREAK_DAMAGE) return;
    // 破境波纹：碑换一身护体，伴生小怪被震退。
    dao.stageDamage = 0;
    dao.stage++;
    const next = DAO_STAGES[dao.stage % DAO_STAGES.length];
    enemy.armor = next.armor;
    enemy.hitShield = next.hitShield;
    for (const other of this.enemies) if (other !== enemy) other.z = Math.max(0, other.z - .06);
    this.events.push({ type: 'daoBreak', stage: dao.stage, armor: next.armor, hitShield: next.hitShield });
  }

  private syncStatuses() {
    const { buffs, debuffs, elapsedMs, wheel } = this;
    if (buffs.furyUntil && buffs.furyUntil <= elapsedMs) {
      this.activeBuffs = this.activeBuffs.filter(buff => buff.furyUntil > elapsedMs);
      this.buffs = this.activeBuffs[0] ?? { ...NO_FURY };
    }
    if (debuffs.erodeUntil <= elapsedMs) debuffs.erodeUntil = 0;
    if (debuffs.sealedUntil <= elapsedMs) {
      debuffs.sealedSlot = null;
      debuffs.sealedUntil = 0;
    }
    if (this.spiritReturnUntil <= elapsedMs) this.spiritReturnUntil = 0;
    wheel.inflowBp = this.buffs.inflowBp - (debuffs.erodeUntil ? 3500 : 0) -
      Math.min(SIPHON.capBp, this.siphoning * SIPHON.drainBp) + (this.spiritReturnUntil ? SIPHON.refundBp : 0);
    wheel.autoSpeedMult = this.buffs.autoSpeedMult;
    wheel.omniChargeActive = elapsedMs < this.omniChargeUntil;
    wheel.sealedSlot = debuffs.sealedSlot;
  }

  /** 正在吸灵的噬灵童子数：到位、没被控住的才算。 */
  get siphoning() {
    let count = 0;
    for (const enemy of this.enemies) {
      if (enemy.kind === 'spiritboy' && enemy.z >= SIPHON.stopZ - 1e-9 && enemy.controlledUntil <= this.elapsedMs) count++;
    }
    return count;
  }

  /** 护卫词缀：身边（同路或邻路、纵深相近）有活着的护卫时受到的伤害打折。护卫自己不受庇护。 */
  guarded(enemy: Enemy) {
    if (isBoss(enemy.kind)) return false;
    return this.enemies.some(other => other !== enemy && other.affix === 'guard' && !other.hidden && other.hp > 0 &&
      Math.abs(other.lane - enemy.lane) <= 1 && Math.abs(other.z - enemy.z) <= AFFIX.guard.rangeZ);
  }

  private fury(duration: number, dmgBp: number, inflowBp: number, autoSpeedMult = 1) {
    const furyUntil = this.elapsedMs + duration;
    // 同档刷新，重叠时取最强一档，万法结束后仍可延续尚未到期的铜印。
    this.activeBuffs = this.activeBuffs.filter(buff => buff.dmgBp !== dmgBp && buff.furyUntil > this.elapsedMs);
    this.activeBuffs.push({ furyUntil, dmgBp, autoSpeedMult, inflowBp });
    this.activeBuffs.sort((a, b) => b.dmgBp - a.dmgBp);
    this.buffs = this.activeBuffs[0];
    this.syncStatuses();
    this.events.push({ type: 'status', target: 'player', kind: 'fury', untilMs: furyUntil });
  }

  /** Explicit pulse entry point for headless fixtures. The frame driver calls this every 250 ms. */
  pulse(extraNaturalMilli = 0) {
    this.wheel.breakWindow = this.breakWindow;
    this.syncStatuses();
    const ledger = this.wheel.pulse(extraNaturalMilli);
    for (const slot of this.wheel.slots) {
      if (this.wheel.kindOf(slot.index) === 'passive') {
        this.passivePeak[slot.index] = Math.max(this.passivePeak[slot.index], this.wheel.passiveTier(slot.index));
      }
    }
    const passive = this.wheel.slots.reduce((best, slot) =>
      this.wheel.kindOf(slot.index) === 'passive' ? Math.max(best, this.wheel.passiveTier(slot.index)) : best, -1);
    if (passive >= 0) {
      this.stats.passivePulses++;
      this.stats.passiveTierTotal += passive;
    }
    this.consumeWheelEvents(ledger);
    this.syncTargeting();
    return ledger;
  }

  protected syncTargeting() {
    this.wheel.breakWindow = this.breakWindow;
    this.syncAutoLock();
  }

  /** One pass in simulation order. Never reorder the enemy array or synthesize a puzzle tap. */
  private autoLockTarget() {
    let casting: Enemy | null = null, banner: Enemy | null = null, boss: Enemy | null = null;
    let urgent: Enemy | null = null, windup: Enemy | null = null;
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0 || enemy.hidden) continue;
      const open = enemy.breakUntil > this.elapsedMs;
      if (open && !isBoss(enemy.kind) && (!windup || enemy.breakUntil < windup.breakUntil ||
          (enemy.breakUntil === windup.breakUntil && enemy.uid < windup.uid))) windup = enemy;
      if (enemy.controlledUntil <= this.elapsedMs &&
          (enemy.z >= .95 || (enemy.z >= .85 && (enemy.dashUntil > this.elapsedMs || isFurnaceOverheat(enemy)))) &&
          (!urgent || enemy.z > urgent.z || (enemy.z === urgent.z && enemy.uid < urgent.uid))) urgent = enemy;
      if (enemy.kind === 'banner') {
        if (!banner || (enemy.hp - banner.hp ||
            Number(banner.breakUntil > this.elapsedMs) - Number(open) ||
            banner.z - enemy.z || enemy.uid - banner.uid) < 0) banner = enemy;
      } else if (isBoss(enemy.kind)) {
        if (open) {
          if (!casting || (enemy.breakUntil - casting.breakUntil || enemy.hp - casting.hp ||
              enemy.uid - casting.uid) < 0) casting = enemy;
        } else if (!boss || (enemy.hp - boss.hp || enemy.uid - boss.uid) < 0) boss = enemy;
      }
    }
    return casting ?? urgent ?? windup ?? banner ?? boss;
  }

  // Route attacks at cast time. Never pause enemy selection or spend the guard ultimate to target a cloud.
  private cloudTarget(travelMs = 0) {
    if (this.cloudLock !== null) return this.cloudLock;
    if (!this.clouds.length || this.enemies.some(e => isBoss(e.kind) && e.breakUntil > this.elapsedMs)) return null;
    let next: number | null = null;
    for (const cloud of this.clouds) {
      if (cloud.status !== 'gathering' || cloud.strikeMs <= this.elapsedMs + travelMs ||
          cloud.strikeMs - this.elapsedMs > CLOUD_INTERCEPT_MS) continue;
      if (next === null || cloud.strikeMs < this.clouds[next].strikeMs) next = cloud.index;
    }
    return next;
  }

  private syncAutoLock() {
    if (this.cloudLock !== null) return;
    if (this.lockSource === 'manual' && this.enemies.some(e => e.uid === this.lockId && e.hp > 0)) return;
    const target = this.autoLockTarget();
    this.lockId = target?.uid ?? null;
    this.lockSource = target ? 'auto' : null;
  }

  spawn(kind: EnemyId, lane: number, z = 0, hp?: number, carry?: Enemy['carry'], hitShield = ENEMIES[kind].hitShield ?? 0,
    origin?: SpawnOrigin, affix: AffixId | null = null): Enemy {
    const def = ENEMIES[kind];
    if (isBoss(kind)) affix = null;
    const maxHp = Math.round((hp ?? def.hp) * (affix === 'thick' ? AFFIX.thick.hp : 1));
    if (kind === 'banner') z = Math.min(z, BANNER_CAST.stopZ);
    if (kind === 'spiritboy') z = Math.min(z, SIPHON.stopZ);
    if (isBoss(kind)) z = Math.min(z, BOSS_CAST[kind].stopZ);
    const enemy: Enemy = {
      uid: this.nextId++, kind, lane, z, hp: maxHp, maxHp,
      armor: affix === 'thick' ? Math.max(def.armor, AFFIX.thick.armor) : def.armor,
      hitShield: Math.max(0, Math.floor(hitShield)),
      carry: carry ?? { stones: this.suppressStones ? 0 : def.elite ? KILL_STONES.elite : KILL_STONES.minion },
      controlledUntil: 0, immuneUntil: 0, slowUntil: 0, dashUntil: 0, vulnerableUntil: 0, zixiaoUntil: 0,
      nextActionMs: kind === 'lanternGhost' ? NEVER :
        this.elapsedMs + (kind === 'fox' ? FOX_DASH.intervalMs : kind === 'banner' ? 3400 : 4000),
      castSkill: null, castStartMs: 0, frenzyUntil: 0, weakenUntil: 0, burnUntil: 0, burnNextMs: 0, shockUntil: 0,
      breakUntil: 0, silhouetteIndex: 0, telegraphedArt: null, summons: 0, nextGateAttackMs: 0,
      affix, hidden: kind === 'burrower' && z < BURROW.surfaceZ, phase: 1, shiftUntil: 0, lungeUntil: 0,
      regenUntil: 0, regenNextMs: 0,
    };
    this.enemies.push(enemy);
    this.stats.peakAlive = Math.max(this.stats.peakAlive, this.enemies.length);
    const puzzle = this.puzzleProgress;
    const puzzleTargetKind = this.spec.puzzle === 'heartDemon' ? 'heartDemon' : this.spec.puzzleTargetKind;
    if (puzzle && puzzle.targetUid === null && (!puzzleTargetKind || kind === puzzleTargetKind)) puzzle.targetUid = enemy.uid;
    this.syncAutoLock();
    this.events.push({ type: 'spawn', uid: enemy.uid, kind, lane, ...origin, ...(affix ? { affix } : {}) });
    return enemy;
  }

  hardControl(enemy: Enemy, durationMs: number) {
    if (durationMs <= 0 || enemy.immuneUntil > this.elapsedMs || this.enemies.indexOf(enemy) < 0) return false;
    enemy.controlledUntil = this.elapsedMs + Math.min(P.MAX_HARD_CC_MS, durationMs);
    enemy.immuneUntil = enemy.controlledUntil + P.CC_IMMUNITY_AFTER_MS;
    if (enemy.kind === 'fox') this.cancelDash(enemy, enemy.controlledUntil);
    return true;
  }

  primary(minZ = 0) {
    return this.enemies.find(enemy => enemy.z >= minZ && enemy.uid === this.lockId && !enemy.hidden) ??
      this.enemies.find(enemy => enemy.z >= minZ && enemy.breakUntil > this.elapsedMs) ??
      this.targetList().find(enemy => enemy.z >= minZ);
  }

  /** 潜行中的穿山妖不在选敌名单里；`hidden` 为真时（带击退的横扫）才把它们算进来。 */
  private targetList(hidden = false) {
    const list = hidden ? [...this.enemies] : this.enemies.filter(enemy => !enemy.hidden);
    return list.sort((a, b) => b.z - a.z || a.uid - b.uid);
  }

  /** 穿山妖破土：到位自己钻出来，或被带击退的招式震出来（多晕一会儿）。 */
  private surface(enemy: Enemy, forced: boolean) {
    if (!enemy.hidden) return;
    enemy.hidden = false;
    enemy.nextActionMs = this.elapsedMs + (forced ? BURROW.forcedPauseMs : BURROW.pauseMs);
    this.events.push({ type: 'surface', uid: enemy.uid, lane: enemy.lane, z: enemy.z, forced });
    this.syncAutoLock();
  }

  private burrowMovement(enemy: Enemy, walk: number) {
    if (enemy.hidden) {
      if (enemy.z < BURROW.surfaceZ) return walk;
      this.surface(enemy, false);
    }
    return enemy.nextActionMs > this.elapsedMs ? 0 : walk * BURROW.walk;
  }

  /** 提灯鬼：高飞到位 → 鼓灯蓄势 → 俯冲。 */
  private lanternMovement(enemy: Enemy, walk: number) {
    if (enemy.dashUntil) return walk * LANTERN.diveSpeed;
    if (isAloft(enemy)) {
      if (enemy.z < LANTERN.diveZ) return walk;
      enemy.nextActionMs = this.elapsedMs + LANTERN.windupMs;
    }
    if (enemy.nextActionMs > this.elapsedMs) return 0;
    enemy.dashUntil = NEVER;
    return walk * LANTERN.diveSpeed;
  }

  /** 新聚一朵劫云；云位已满时改为催动最近的一朵。 */
  private conjureCloud(delayMs = FATE_CLOUD_MS) {
    if (this.clouds.length >= P.CLOUDS_MAX) {
      const cloud = this.clouds.filter(c => c.status === 'gathering').sort((a, b) => a.strikeMs - b.strikeMs)[0];
      if (cloud) cloud.strikeMs -= 2500;
      return;
    }
    const cloud: InkCloud = { index: this.clouds.length, hp: 95, strikeMs: this.elapsedMs + delayMs, status: 'gathering' };
    this.clouds.push(cloud);
    this.events.push({ type: 'cloudGather', index: cloud.index, strikeMs: cloud.strikeMs });
  }

  /** 血量过半：打断手头的招式，无敌演出一拍，换二阶段出招表。 */
  private enterRage(enemy: Enemy) {
    enemy.phase = 2;
    enemy.breakUntil = enemy.regenUntil = 0;
    enemy.castSkill = null;
    enemy.telegraphedArt = null;
    enemy.silhouetteIndex = 0;
    if (enemy.lungeUntil > 0) enemy.lungeUntil = -1;
    enemy.shiftUntil = this.elapsedMs + BOSS_PHASE.shiftMs;
    enemy.controlledUntil = Math.min(enemy.controlledUntil, this.elapsedMs);
    enemy.immuneUntil = Math.max(enemy.immuneUntil, enemy.shiftUntil + P.CC_IMMUNITY_AFTER_MS);
    enemy.nextActionMs = this.elapsedMs + BOSS_PHASE.restMs;
    enemy.armor = ENEMIES[enemy.kind].armor;
    enemy.hitShield = Math.max(enemy.hitShield, BOSS_PHASE.shield);
    enemy.burnUntil = 0;
    if (this.spec.tribulation) for (let i = 0; i < BOSS_PHASE.clouds; i++) this.conjureCloud(BOSS_PHASE.cloudMs + i * 3000);
    this.events.push({ type: 'bossPhase', uid: enemy.uid, kind: enemy.kind, tribulation: !!this.spec.tribulation });
    this.syncAutoLock();
  }

  /** 山君重扑：扑到门前砸一记；窗口内没扑到就扑空，随后退回立定处。 */
  private lunge(enemy: Enemy, stopZ: number) {
    const step = FRAME_MS / 1000;
    if (enemy.lungeUntil > 0) {
      if (enemy.z >= TIGER_POUNCE.reachZ || this.elapsedMs >= enemy.lungeUntil) {
        const hit = enemy.z >= TIGER_POUNCE.reachZ;
        const blocked = this.shield > 0 || this.elapsedMs < this.invincibleUntil;
        this.events.push({ type: 'bossLunge', uid: enemy.uid, lane: enemy.lane, hit, blocked });
        if (hit) this.damageGate(BOSS_SHOT.tigerPounce[enemy.phase - 1], enemy.lane);
        enemy.lungeUntil = -1;
      } else enemy.z = Math.min(TIGER_POUNCE.reachZ, enemy.z + TIGER_POUNCE.speed * step);
      return;
    }
    enemy.z = Math.max(stopZ, enemy.z - TIGER_POUNCE.retreat * step);
    if (enemy.z <= stopZ) enemy.lungeUntil = 0;
  }

  private cancelDash(enemy: Enemy, until: number) {
    enemy.dashUntil = 0;
    enemy.nextActionMs = Math.max(enemy.nextActionMs, until + FOX_DASH.windupMs);
  }

  private foxMovement(enemy: Enemy, walk: number) {
    if (enemy.slowUntil > this.elapsedMs) return walk;
    if (enemy.nextActionMs <= this.elapsedMs) {
      enemy.dashUntil = this.elapsedMs + FOX_DASH.durationMs;
      enemy.nextActionMs = this.elapsedMs + FOX_DASH.intervalMs;
    }
    if (enemy.dashUntil > this.elapsedMs) return FOX_DASH.distance * FRAME_MS / FOX_DASH.durationMs;
    return enemy.nextActionMs - this.elapsedMs <= FOX_DASH.windupMs ? 0 : walk;
  }

  private fireEnemyShot(enemy: Enemy, kind: EnemyProjectile['kind'], lane: number, damage: number,
    debuff?: EnemyProjectile['debuff'], lagMs = 0) {
    this.enemyProjectiles.push({
      uid: this.nextId++, casterUid: enemy.uid, lane, kind, debuff, damage, fromZ: enemy.z, z: enemy.z,
      bornMs: this.elapsedMs, arriveMs: this.elapsedMs + BANNER_CAST.flightMs + lagMs,
    });
  }

  private fireBanner(enemy: Enemy) {
    this.fireEnemyShot(enemy, 'normal', enemy.lane, ENEMIES.banner.dmg);
    // 召来的墨鸦与幡主共用一份灵石，不会靠拖延反复产出。
    if (enemy.summons < 8) {
      for (const offset of [1, 2].slice(0, Math.max(0, this.room()))) {
        this.spawn('crow', (enemy.lane + offset) % 3, enemy.z, undefined, enemy.carry, undefined,
          { source: 'banner', summonerUid: enemy.uid });
      }
      enemy.summons += 2;
    }
  }

  private castBossSkill(enemy: Enemy, skill: BossSkillId) {
    const summon = (...kinds: EnemyId[]) => kinds.slice(0, Math.max(0, this.room())).forEach((kind, i) => {
      this.spawn(kind, (enemy.lane + i) % 3, Math.max(0, enemy.z - .04 * i), this.scaledHp(kind), { stones: 0 }, undefined,
        { source: 'boss', summonerUid: enemy.uid, skill });
    });
    const rage = enemy.phase === 2;
    switch (skill) {
      case 'mountainWave':
        for (const lane of [0, 1, 2]) this.fireEnemyShot(enemy, 'bossWave', lane, BOSS_SHOT.mountainWave);
        // 二阶段：两翼慢半拍再跟一叠。
        if (rage) for (const lane of [0, 2]) this.fireEnemyShot(enemy, 'bossWave', lane, BOSS_SHOT.mountainWave, undefined, 600);
        break;
      case 'rockFortify':
        enemy.armor = Math.max(enemy.armor, 2);
        enemy.hitShield = Math.max(enemy.hitShield, rage ? 4 : 3);
        summon('crow', 'crow', 'crow', 'crow');
        break;
      case 'tigerPounce':
        enemy.lungeUntil = this.elapsedMs + TIGER_POUNCE.windowMs;
        break;
      case 'venomVolley':
        for (const lane of [0, 1, 2]) this.fireEnemyShot(enemy, 'venom', lane, BOSS_SHOT.venomVolley, 'erode');
        break;
      case 'broodCocoon':
        enemy.hitShield = Math.max(enemy.hitShield, BROOD_COCOON.layers[enemy.phase - 1]);
        enemy.regenUntil = this.elapsedMs + BROOD_COCOON.durationMs;
        enemy.regenNextMs = this.elapsedMs + BROOD_COCOON.tickMs;
        break;
      case 'fateCloud':
        this.conjureCloud();
        break;
      case 'stormBrand':
        for (const lane of [0, 1, 2]) this.fireEnemyShot(enemy, 'bossWave', lane, BOSS_SHOT.stormBrand);
        for (const cloud of this.clouds) if (cloud.status === 'gathering') cloud.strikeMs -= 1000;
        break;
      case 'demonBanner': {
        summon('banner', 'fox', 'fox');
        const untilMs = this.elapsedMs + (rage ? 6000 : 4000);
        for (const other of this.enemies) if (!isBoss(other.kind)) other.frenzyUntil = untilMs;
        this.events.push({ type: 'status', target: 'enemies', kind: 'bossFrenzy', untilMs });
        break;
      }
      case 'soulRend':
        for (const offset of [1, 2]) this.fireEnemyShot(enemy, 'soulOrb', (enemy.lane + offset) % 3, BOSS_SHOT.soulRend, 'sealPulse');
        break;
      case 'tribulationOrb': {
        enemy.hitShield = Math.max(enemy.hitShield, rage ? 5 : 4);
        summon('fox', 'fox', 'bat', 'bat', 'bat');
        const cloud = this.clouds.filter(c => c.status === 'gathering').sort((a, b) => a.strikeMs - b.strikeMs)[0];
        if (cloud) cloud.strikeMs -= 2500;
        break;
      }
    }
  }

  private inflict(kind: NonNullable<EnemyProjectile['debuff']>) {
    if (kind === 'erode') {
      const untilMs = this.elapsedMs + 4000;
      if (this.debuffs.erodeUntil === untilMs) return;
      this.debuffs.erodeUntil = untilMs;
      this.events.push({ type: 'status', target: 'player', kind, untilMs });
    } else {
      // 封脉封住当前顶位槽：停盘的主武器哑火，拨开就能继续打。
      const untilMs = this.elapsedMs + SEAL_PULSE_MS;
      if (this.debuffs.sealedUntil === untilMs) return; // 同轮双弹只封一次。
      let slotIdx = this.wheel.top;
      if (!this.wheel.slots[slotIdx].art) {
        // 顶位空着时退回旧规则：随机封一个有法宝的槽。
        const candidates = this.wheel.slots.filter(slot => slot.art);
        if (!candidates.length) return;
        slotIdx = candidates[Math.floor(random(this.streams, 'combatStream') * candidates.length)].index;
      }
      this.debuffs.sealedSlot = slotIdx;
      this.debuffs.sealedUntil = untilMs;
      this.events.push({ type: 'status', target: 'player', kind, untilMs, slotIdx });
    }
    this.syncStatuses();
  }

  private clearShots(matches: (shot: EnemyProjectile) => boolean = () => true) {
    this.enemyProjectiles = this.enemyProjectiles.filter(shot => {
      if (!matches(shot)) return true;
      this.events.push({ type: 'enemyImpact', lane: shot.lane, z: shot.z, blocked: true, projectile: shot.kind });
      return false;
    });
  }

  private advanceEnemyProjectiles() {
    // 先移除命中弹。龟甲反震可以清掉同帧尚未结算的其他弹。
    if (!this.enemyProjectiles.length) return;
    for (const shot of [...this.enemyProjectiles]) {
      const index = this.enemyProjectiles.indexOf(shot);
      if (index < 0) continue;
      if (this.elapsedMs < shot.arriveMs) {
        shot.z = trajectory(shot.fromZ, undefined, 1, (this.elapsedMs - shot.bornMs) / (shot.arriveMs - shot.bornMs));
        continue;
      }
      this.enemyProjectiles.splice(index, 1);
      const blocked = this.shield > 0 || this.elapsedMs < this.invincibleUntil;
      this.events.push({ type: 'enemyImpact', lane: shot.lane, z: 1, blocked, projectile: shot.kind });
      this.damageGate(shot.damage, shot.lane);
      if (!blocked && shot.debuff && !this.dao) this.inflict(shot.debuff);
    }
  }

  private beginTelegraph(enemy: Enemy) {
    const { kind } = enemy;
    let duration = BANNER_CAST.windupMs;
    if (isBoss(kind)) {
      const group = castGroup(this.spec.tribulation, kind);
      const skills: readonly BossSkillId[] = enemy.phase === 2 ? group.rage : group.skills;
      const cycle = enemy.silhouetteIndex++;
      const skill = enemy.castSkill = skills[cycle % skills.length];
      duration = BOSS_WINDUP_MS[skill];
      if (kind === 'heartDemon') enemy.telegraphedArt = this.silhouettes[cycle % Math.max(1, this.silhouettes.length)] ?? null;
      this.events.push({ type: 'bossSkill', uid: enemy.uid, skill });
    }
    enemy.castStartMs = this.elapsedMs;
    enemy.breakUntil = this.elapsedMs + duration;
    // Only the start of a boss cast may take a manual lock off ordinary melee.
    // A tap during the window stays manual on all subsequent frame refreshes.
    if (isBoss(kind) && this.cloudLock === null) {
      const manual = this.lockSource === 'manual' && this.enemies.find(e => e.uid === this.lockId);
      if (!manual || (!isBoss(manual.kind) && manual.kind !== 'banner' &&
          manual.breakUntil <= this.elapsedMs && manual.uid !== this.puzzleProgress?.targetUid)) {
        this.lockId = enemy.uid;
        this.lockSource = 'auto';
      }
    }
    enemy.nextActionMs = this.elapsedMs + (kind === 'banner' ? BANNER_CAST.intervalMs :
      isBoss(kind) ? BOSS_PHASE.intervalMs[enemy.phase - 1] : 7000);
    this.events.push({ type: 'telegraph', uid: enemy.uid, art: enemy.telegraphedArt, untilMs: enemy.breakUntil });
  }

  private advanceEnemies(stopped: boolean) {
    for (const enemy of [...this.enemies]) {
      if (enemy.hp <= 0) continue; // Earlier gate recoil can clear this lane mid-frame.
      if (enemy.burnNextMs && enemy.burnNextMs <= this.elapsedMs && this.elapsedMs <= enemy.burnUntil) {
        enemy.burnNextMs += 500;
        const source = enemy.burnSource;
        const breaker = source?.slotIdx !== undefined && this.wheel.slots[source.slotIdx].mod === 'breaker';
        this.hit(enemy, { ...this.wheel.cause(), ...source, src: 'fire', power: breaker ? 15 * 1.35 : 15,
          armorBreak: Number(breaker), burnTick: true });
        if (enemy.hp <= 0) continue;
      }
      if (stopped) {
        if (enemy.breakUntil) {
          enemy.breakUntil += FRAME_MS;
          enemy.castStartMs += FRAME_MS;
        }
        enemy.nextActionMs += FRAME_MS;
        if (enemy.nextGateAttackMs) enemy.nextGateAttackMs += FRAME_MS;
        if (enemy.dashUntil) enemy.dashUntil += FRAME_MS;
        if (enemy.frenzyUntil) enemy.frenzyUntil += FRAME_MS;
        if (enemy.shiftUntil) enemy.shiftUntil += FRAME_MS;
        if (enemy.lungeUntil > 0) enemy.lungeUntil += FRAME_MS;
        if (enemy.regenUntil) { enemy.regenUntil += FRAME_MS; enemy.regenNextMs += FRAME_MS; }
        continue;
      }
      const def = ENEMIES[enemy.kind];
      if (enemy.regenUntil) {
        // 蛊茧：茧碎或到时即止。
        if (!enemy.hitShield || enemy.regenUntil < this.elapsedMs) enemy.regenUntil = 0;
        else if (enemy.regenNextMs <= this.elapsedMs) {
          enemy.regenNextMs += BROOD_COCOON.tickMs;
          enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * BROOD_COCOON.healBp / 10_000);
        }
      }
      if (enemy.shiftUntil > this.elapsedMs) continue;
      const controlled = enemy.controlledUntil > this.elapsedMs && this.spec.puzzle !== 'treasure';
      const banner = enemy.kind === 'banner';
      if (banner && controlled) {
        if (enemy.breakUntil) enemy.breakUntil += FRAME_MS;
        enemy.nextActionMs += FRAME_MS;
        continue;
      }
      if (enemy.breakUntil && enemy.breakUntil <= this.elapsedMs) {
        enemy.breakUntil = 0;
        if (banner || enemy.castSkill || !isBoss(enemy.kind) && this.inGateRange(enemy)) {
          this.events.push({ type: 'enemyRelease', uid: enemy.uid, ...(enemy.castSkill ? { skill: enemy.castSkill } : {}) });
          if (banner) this.fireBanner(enemy);
          else if (enemy.castSkill) this.castBossSkill(enemy, enemy.castSkill);
          else this.damageGate(def.dmg * .42, enemy.lane);
        }
        enemy.castSkill = null;
        enemy.telegraphedArt = null;
      }
      if (def.elite && !enemy.breakUntil && !enemy.lungeUntil && enemy.nextActionMs <= this.elapsedMs) this.beginTelegraph(enemy);
      if (controlled) continue;
      const walk = def.speed * FRAME_MS / 1000 * (enemy.slowUntil > this.elapsedMs ? .4 : 1);
      const speed = (enemy.frenzyUntil > this.elapsedMs ? 1.35 : 1) * (enemy.weakenUntil > this.elapsedMs ? .55 : 1) *
        (enemy.affix === 'swift' ? AFFIX.swift.speed : 1);
      const stopZ = banner ? BANNER_CAST.stopZ : isBoss(enemy.kind) ? BOSS_CAST[enemy.kind].stopZ :
        enemy.kind === 'spiritboy' ? SIPHON.stopZ : 1;
      if (enemy.lungeUntil) {
        this.lunge(enemy, stopZ);
        continue;
      }
      const stride = enemy.kind === 'fox' ? this.foxMovement(enemy, walk) :
        enemy.kind === 'lanternGhost' ? this.lanternMovement(enemy, walk) :
        enemy.kind === 'burrower' ? this.burrowMovement(enemy, walk) : walk;
      enemy.z = Math.min(stopZ, enemy.z + speed * stride);
      if (enemy.z < 1) continue;
      if (def.stays) {
        if (enemy.nextGateAttackMs <= this.elapsedMs) {
          enemy.nextGateAttackMs = this.elapsedMs + 1000;
          this.events.push({ type: 'enemyRelease', uid: enemy.uid });
          this.damageGate(def.dmg, enemy.lane);
        }
      } else if (enemy.kind === 'furnace') {
        // 先移出撞门者，避免同一只爆傀被龟甲反震击杀后再炸一次。
        this.removeEnemy(enemy);
        if (this.elapsedMs < this.invincibleUntil) continue;
        this.damageGate(def.dmg, enemy.lane);
        if (this.shield > 0) this.damageGate(0, enemy.lane);
        this.events.push({ type: 'furnaceBlast', uid: enemy.uid, lane: enemy.lane, z: 1, friendlyFire: false, fizzled: false });
      } else {
        this.events.push({ type: 'enemyRelease', uid: enemy.uid });
        if (enemy.kind === 'lanternGhost') {
          this.events.push({ type: 'lanternBurst', uid: enemy.uid, lane: enemy.lane, z: 1, gate: true });
        }
        this.damageGate(def.dmg, enemy.lane);
        this.removeEnemy(enemy);
      }
    }
  }

  private advanceClouds() {
    for (const cloud of this.clouds) {
      if (cloud.status !== 'gathering' || cloud.strikeMs > this.elapsedMs) continue;
      cloud.status = 'struck';
      if (this.cloudLock === cloud.index) this.cloudLock = null;
      this.events.push({ type: 'cloud', index: cloud.index, status: cloud.status });
      this.damageGate(11, cloud.index % 3);
    }
  }

  private addShield(amount: number) {
    if (this.shield >= 5) return false;
    this.shield = Math.min(5, this.shield + amount);
    this.events.push({ type: 'shield', remaining: this.shield });
    return true;
  }

  private restoreGateHp(points: number) {
    const amount = Math.min(points, this.gateMaxHp - this.gateHp);
    if (amount <= 0) return;
    this.gateHp += amount;
    this.events.push({ ...this.wheel.cause(), type: 'onEconomyOrHp', resource: 'gateHp', amount });
  }

  protected damageGate(damage: number, lane: number) {
    if (this.elapsedMs < this.invincibleUntil) return;
    if (this.dao && this.shield <= 0) return; // 问道试剑：阵门无敌，护盾仍可被击碎以触发反震
    if (this.shield > 0) {
      this.shield--;
      if (this.bellShields) this.bellShields--;
      else if (this.turtleShields) this.turtleShields--;
      this.events.push({ type: 'shield', remaining: this.shield });
      this.setOnBlock(lane);
      const turtle = this.wheel.passiveOf('turtleShell');
      if (turtle && turtle.tier >= 5) {
        // 玄甲反震：护盾被击碎时，对这一路所有敌人反震。
        const cause = this.wheel.cause();
        const recoil = { ...cause, chainDepth: 1, type: 'onProjectileFire' as const, effect: 'turtleRecoil' as const,
          slotIdx: turtle.index, count: 1, amountMilli: lane * 1000 };
        this.events.push(recoil);
        this.castEffect(recoil);
      }
      return;
    }
    const reduction = this.wheel.passiveBuffs().gateReductionBp;
    if (reduction > 0) damage = Math.floor(damage * (10_000 - reduction) / 100) / 100;
    const actual = Math.min(this.gateHp - this.gateFloor, damage);
    if (this.gateFloor && actual < damage && !this.stats.gateFloorHit) {
      this.stats.gateFloorHit = true;
      this.events.push({ type: 'gateFloor', hp: this.gateFloor });
    }
    this.gateHp -= actual;
    this.stats.wallLost += actual;
    this.events.push({ type: 'wall', damage: actual, lane });
    this.events.push({ ...this.wheel.cause(), type: 'onEconomyOrHp', resource: 'gateHp', amount: -actual });
  }

  protected consumeWheelEvents(ledger: TickLedger) {
    this.lastLedger = ledger;
    this.ledgers.push(ledger);
    this.stats.voidedMilli += ledger.voided;
    this.resolvingCast = true;
    for (const event of this.wheel.events) {
      this.events.push(event);
      if (event.type === 'onTierUp' && event.tier === (this.wheel.slots[event.slotIdx].maxTier ?? 3) &&
          this.wheel.kindOf(event.slotIdx) === 'manual') {
        this.stats.redCount++;
        this.stats.redTotalMs += this.elapsedMs - this.lastRedMs[event.slotIdx];
        this.lastRedMs[event.slotIdx] = this.elapsedMs;
      }
      if (event.type === 'onCast' || event.type === 'onSwordVolley') this.castArtifact(event);
      if (event.type === 'onProjectileFire' && 'effect' in event) this.castEffect(event);
      if (event.type === 'onOverflowPulse' && this.sets.flow) this.setOnOverflow();
    }
    this.resolvingCast = false;
    this.trackPearl();
    for (const id of this.projectileCounts.keys()) {
      if (!this.projectiles.some(projectile => projectile.originCausalId === id)) this.projectileCounts.delete(id);
    }
    for (const id of this.arcHits.keys()) {
      if (!this.projectiles.some(projectile => projectile.originCausalId === id) &&
          !this.zones.some(zone => zone.originCausalId === id)) this.arcHits.delete(id);
    }
    assertLedger(ledger);
  }

  private castArtifact(event: Extract<BusEvent, { type: 'onCast' | 'onSwordVolley' }>) {
    const { tier, slotIdx } = event;
    const art = event.type === 'onSwordVolley' ? 'sword' : event.art;
    const castKind = event.type === 'onSwordVolley' ? undefined : event.castKind;
    if (castKind !== 'projection' && !this.usedArtifacts.includes(art) && this.usedArtifacts.length < 3 && ART[art].power) {
      this.usedArtifacts.push(art);
    }
    const minZ = art === 'fire' ? FIRE_MIN_Z : art === 'bell' ? (tier === 3 ? BELL_MIN_Z.full : BELL_MIN_Z.normal) : 0;
    const target = this.primary(minZ);
    const tierPower = Math.max(1, tier);
    const mod = this.wheel.slots[slotIdx].mod;
    const scale = ART[art].kind === 'manual' ? sealScale(art, tierPower) :
      art === 'sword' ? [1.28, 1.15, 1.36][tierPower - 1] : art === 'fire' ? 1 : .8 + tierPower * .26;
    let power = ART[art].power * scale;
    if (this.wheel.slots[slotIdx].honed) power *= 1.25;
    if (castKind === 'projection') power *= 0.65;
    const breaker = Number(mod === 'breaker');
    if (breaker) power *= 1.35;
    const zoneBp = event.zoneBp ?? 0;
    const attack: Attack = {
      originCausalId: event.originCausalId, chainDepth: event.chainDepth, src: art, power, castKind, slotIdx, zoneBp,
      armorBreak: Number(tier === 3) + breaker, minZ, statusBp: this.wheel.passiveBuffs().statusBp,
    };
    const projectileKind = !castKind ? 'echo' : castKind === 'projection' ? 'projection' : 'main';
    // 任意阶红封都能打断精英读条；首领读条要 BOSS_BREAK_TIER 阶（上限只有 1 阶的红封 1 阶即可）。
    const bossBreak = tier >= Math.min(COMBAT_RULES.bossBreakTier, this.wheel.slots[slotIdx].maxTier ?? 3);
    if (castKind === 'player_manual' && !bossBreak) attack.noBossBreak = true;
    // 定风珠在全屏控制命中时逐个破招，避免先行眩晕截短冰封。
    const interrupted = castKind === 'player_manual' && tier >= 1 && art !== 'pearl' ?
      this.interrupt(slotIdx, target, attack) : undefined;
    switch (art) {
      case 'sword':
        for (let i = 0; i < tierPower; i++) {
          this.launch(target, attack, projectileKind, tier === 3);
        }
        if (this.wheel.slots[slotIdx].honed && castKind === 'auto_base' && this.wheel.slots[slotIdx].autoPulses % 6 === 0) {
          this.launch(target, { ...attack, chainDepth: attack.chainDepth + 1 });
        }
        break;
      case 'fire': {
        // 远处有敌人时也在其前方铺火，命中与开锋余焰仍受同一射程限制。
        const aim = target ?? this.primary();
        if (!aim) break;
        const center = aim.lane;
        const lanes = tierPower === 1 ? [center] : tierPower === 2 ? [center, (center + 1) % 3] : [0, 1, 2];
        const fire = { ...attack, slowMs: 900 };
        this.events.push({ type: 'fireField', lanes });
        this.sweep(fire, enemy => lanes.includes(enemy.lane));
        if (this.wheel.slots[slotIdx].honed) this.zones.push({
          ...fire, power: power * 0.6, knock: 0.03, lane: center,
          untilMs: this.elapsedMs + 500, nextMs: this.elapsedMs + 500,
        });
        break;
      }
      case 'bell':
        if (tier >= 2 && ++this.bellCasts[slotIdx] % 2 === 0 && this.bellShields < 2 && this.addShield(1)) {
          this.bellShields++;
        }
        this.sweep({ ...attack, knock: tier === 3 ? .19 : .1 });
        if (tier === 3) this.clearShots(shot => shot.kind === 'normal' && shot.z >= .55);
        break;
      case 'greatsword':
        if ((interrupted || !this.hitCloud(attack)) && target) this.hit(target, { ...attack, armorBreak: 2 + breaker, knock: .16 });
        break;
      case 'thunder':
        this.thunder({ ...attack, armorBreak: 2 + breaker }, tierPower * 3, { chain: true, interrupted });
        break;
      case 'pearl': {
        const ccMs = [800, 1200, 1500][tierPower - 1];
        for (const enemy of this.targetList()) this.hit(enemy, { ...attack, ccMs });
        this.hitCloud(attack);
        this.clearShots(shot => tier >= 2 || shot.z >= .4);
        break;
      }
      case 'stamp':
        this.sweep({ ...attack, knock: .14, minZ: .4 });
        if (castKind !== 'projection') {
          if (STAMP_MEND.shield[tierPower - 1]) this.addShield(STAMP_MEND.shield[tierPower - 1]);
          this.restoreGateHp(STAMP_MEND.heal[tierPower - 1]);
          this.fury(2000 + tierPower * 1000, [2000, 2800, 3500][tierPower - 1], 2000);
        }
        break;
      case 'pipe':
        if (power) this.launch(target, { ...attack, armorBreak: 2 + breaker }, projectileKind);
        break;
      case 'ladle':
        if (castKind !== 'projection') this.addShield(1);
        break;
      case 'censer':
        break;
    }
    if (castKind === 'auto_base' && this.wheel.stacks('splitSword') && ART[art].power) {
      for (let i = 0; i < this.wheel.stacks('splitSword'); i++) {
        this.launch(this.primary(), { ...attack, minZ: 0, src: 'splitSword', power: power * 0.45, chainDepth: attack.chainDepth + 1 });
      }
    }
    if (this.guestSword && (castKind === 'auto_base' || castKind === 'player_manual') &&
        ART[art].power && (this.enemies.length || this.cloudTarget() !== null)) {
      this.guestSword = false;
      this.launch(this.primary(), { ...attack, minZ: 0, src: 'sword', power: 80, armorBreak: 2, chainDepth: attack.chainDepth + 1 });
    }
  }

  private interrupt(slotIdx: SlotIndex, target: Enemy | undefined, attack: Attack) {
    const open = (candidate: Enemy) => candidate.breakUntil > this.elapsedMs && !(attack.noBossBreak && isBoss(candidate.kind));
    const enemy = (target && open(target) ? target : undefined) ??
      this.enemies.find(candidate => candidate.z >= (attack.minZ ?? 0) && open(candidate));
    if (!enemy) return;
    this.completeBreak(enemy, slotIdx, attack.src === 'greatsword' ? 1200 : 750);
    // 符盾挡下打断的额外破甲伤害，不能让一记重斩拆掉两层。
    if (!enemy.hitShield) {
      const breaker = this.wheel.slots[slotIdx].mod === 'breaker';
      this.hit(enemy, { ...attack, armorBreak: breaker ? 3 : 2, power: breaker ? 55 * 1.35 : 55 });
    }
    return enemy;
  }

  private completeBreak(enemy: Enemy, slotIdx?: SlotIndex, stunMs = 750) {
    if (enemy.breakUntil <= this.elapsedMs) return;
    enemy.breakUntil = 0;
    enemy.castSkill = null;
    enemy.telegraphedArt = null;
    this.stats.interrupts++;
    this.events.push({ type: 'break', uid: enemy.uid, ...(slotIdx === undefined ? {} : { slotIdx }) });
    if (isBoss(enemy.kind)) {
      // 破招不受普通硬控免疫影响。
      enemy.controlledUntil = Math.max(enemy.controlledUntil, this.elapsedMs + 1200);
      if (enemy.immuneUntil <= enemy.controlledUntil) enemy.immuneUntil = enemy.controlledUntil + P.CC_IMMUNITY_AFTER_MS;
      enemy.vulnerableUntil = Math.max(enemy.vulnerableUntil, this.elapsedMs + 4000);
      const dantianMilli = this.wheel.grantInterruptReward(this.resolvingCast);
      if (!this.resolvingCast) this.recordIndependentLedger();
      this.events.push({ type: 'interruptReward', uid: enemy.uid, dantianMilli });
    } else this.hardControl(enemy, stunMs);
    if (this.puzzleProgress?.condition === 'firstBreak' && this.puzzleProgress.targetUid === enemy.uid) this.unlockPuzzle();
  }

  private recordIndependentLedger() {
    assertLedger(this.wheel.ledger);
    this.lastLedger = this.wheel.ledger;
    this.ledgers.push(this.wheel.ledger);
    this.trackPearl();
  }

  private castEffect(event: Extract<BusEvent, { effect: EffectId }>) {
    const { effect, count, amountMilli, slotIdx } = event;
    const buffs = this.wheel.passiveBuffs();
    const attack: Attack = { ...event, src: effect, power: 26, slotIdx };
    const zone = { zoneBp: buffs.allBp + buffs.statusBp, statusBp: buffs.statusBp };
    switch (effect) {
      case 'lightning':
        this.thunder({ ...attack, power: 64, armorBreak: 1, ...zone }, count, { lane: slotIdx % 3 });
        break;
      case 'zixiao': {
        // 雷骨按层数定身（满十五层 1.2 秒），零敲碎打换不来长定身。
        this.timeStopUntil = this.elapsedMs + (this.wheel.usesMomentum ? P.LEIGU_STOP_MS_PER_LAYER * count : 2500);
        this.events.push({ type: 'dantianDomain', ult: effect, untilMs: this.timeStopUntil });
        // 雷骨每层一道连锁雷：先劈读条和逼近阵门的，再轮到其余。
        if (this.wheel.usesMomentum) {
          this.thunder({ ...attack, power: P.LEIGU_STRIKE_POWER, armorBreak: 2, ...zone }, count, { chain: true });
          break;
        }
        let target: Enemy | undefined;
        for (let i = 0; i < count; i++) {
          if (!target || target.hp <= 0) {
            target = this.enemies.find(enemy => isBoss(enemy.kind)) ??
              this.enemies.find(enemy => enemy.breakUntil > this.elapsedMs) ?? this.primary();
          }
          if (!target) break;
          this.hit(target, { ...attack, thunder: true, power: 95, armorBreak: 2, ...zone });
        }
        break;
      }
      case 'qinglian': {
        this.invincibleUntil = this.elapsedMs + 4000;
        this.events.push({ type: 'dantianDomain', ult: effect, untilMs: this.invincibleUntil });
        for (const shot of this.enemyProjectiles) {
          const target = this.enemies.find(enemy => enemy.uid === shot.casterUid) ??
            this.enemies.find(enemy => isBoss(enemy.kind)) ?? this.primary();
          if (target) this.launch(target, { ...attack, power: 95, armorBreak: 2 }, 'echo', false, shot);
        }
        this.clearShots();
        this.restoreGateHp(12);
        this.sweep({ ...attack, power: 0, knock: .15 });
        break;
      }
      case 'ward':
        this.addShield(1);
        this.sweep({ ...attack, power: 0, knock: .14, minZ: .45 });
        break;
      case 'wanfa':
        this.omniChargeUntil = this.elapsedMs + 5000;
        this.events.push({ type: 'dantianDomain', ult: effect, untilMs: this.omniChargeUntil });
        this.fury(5000, 4000, 0, 2);
        break;
      case 'arcRing':
        this.sweep({ ...attack, power: (amountMilli ?? 0) / 1000 * 3, armorBreak: 2, thunder: true, ...zone });
        break;
      case 'swordGleam':
      case 'swordShard': {
        const stele = this.wheel.passiveOf('swordStele');
        const shard = effect === 'swordShard';
        this.launch(this.primary(), { ...attack, power: shard ? 16 : 18, armorBreak: shard ? 1 : 0, ...zone,
          extraPierce: shard && stele && stele.tier >= 8 ? 1 : 0 });
        break;
      }
      case 'swordRain': {
        const honed = this.wheel.passiveOf('swordStele')?.honed ?? false;
        const targets = this.targetList();
        // 分落不同目标，继承穿云灵翎。
        for (let i = 0; i < count; i++) {
          this.launch(targets[i % Math.max(1, targets.length)], { ...attack, power: 36, armorBreak: honed ? 2 : 1, ...zone });
        }
        break;
      }
      case 'dragBolt':
        this.thunder({ ...attack, power: 30, armorBreak: 1, ...zone }, 1, { lane: slotIdx % 3 });
        break;
      case 'heavenBolt': {
        const banner = this.wheel.passiveOf('thunderBanner');
        const honed = banner?.honed ?? false;
        const focus = honed ? this.lockId ?? this.enemies.find(enemy => enemy.breakUntil > this.elapsedMs)?.uid : undefined;
        const bolt = { ...attack, power: 36, armorBreak: honed ? 2 : 1, ...zone };
        const struck = this.thunder(bolt, 1, { onlyUid: focus });
        const first = this.enemies.find(enemy => struck.has(enemy.uid));
        if (banner && banner.tier >= 8 && first) {
          // 五雷正法：连雷再跳到 1 个其他路的目标（×0.5）。
          const next = this.targetList().find(enemy => enemy.lane !== first.lane && !struck.has(enemy.uid));
          if (next) this.hit(next, { ...bolt, power: bolt.power * 0.5, thunder: true });
        }
        break;
      }
      case 'thunderPool':
        this.sweep({ ...attack, power: 24, armorBreak: 2, thunder: true, ...zone });
        break;
      case 'sealQuake':
        this.sweep({ ...attack, power: 30, knock: 0.05, armorBreak: 1, ...zone });
        break;
      case 'sealCrush':
        for (const enemy of this.targetList()) {
          this.hit(enemy, { ...attack, power: 0, ccMs: isBoss(enemy.kind) ? 300 : 600 });
        }
        break;
      case 'turtleShield':
        if (this.turtleShields < TURTLE_SHIELD_MAX && this.addShield(1)) this.turtleShields++;
        break;
      case 'turtleRecoil': {
        const lane = Math.round((amountMilli ?? 0) / 1000);
        const all = this.wheel.passiveTier(slotIdx) >= 8;
        this.clearShots(shot => all || shot.lane === lane);
        this.sweep({ ...attack, power: 50, knock: 0.1, armorBreak: 1, ...zone }, enemy => all || enemy.lane === lane);
        break;
      }
      case 'turtleMend':
      case 'vaseReturn':
        this.restoreGateHp(count);
        break;
      case 'sealRefill':
      case 'vaseFloor':
      case 'vaseFlow':
        break;
      case 'quakeDrum':
        for (let i = 0; i < count; i++) {
          this.sweep({ ...attack, power: 0, knock: 0.02 + (amountMilli ?? 0) / 100_000 });
        }
        break;
      case 'wenPill':
        this.sweep({ ...attack, power: 33 * count, knock: 0.1 });
        break;
      case 'wuPill':
      case 'ladle':
        this.sweep({ ...attack, power: 30 * count, armorBreak: 2 }, enemy => enemy.lane === slotIdx % 3);
        break;
      case 'chimeJade':
      case 'triBell':
        this.sweep({ ...attack, power: count * 25, armorBreak: 2 });
        break;
      case 'guiyuan':
        this.swordDomainUntil = this.elapsedMs + 4000;
        this.events.push({ type: 'dantianDomain', ult: effect, untilMs: this.swordDomainUntil });
        this.sweep({ ...attack, power: count * 45, armorBreak: 1 });
        break;
      case 'swordManual':
      case 'twinChannel':
      case 'bridge':
      case 'abacus':
        for (let i = 0; i < count; i++) {
          const targets = this.targetList();
          this.launch(targets[i % targets.length], { ...attack, chainDepth: attack.chainDepth + 1 });
        }
        break;
      case 'jiuzhuan': {
        const victims = this.enemies.filter(enemy => !isBoss(enemy.kind) && !enemy.hidden && enemy.uid !== this.dao?.steleUid)
          .sort((a, b) => a.hp - b.hp || a.uid - b.uid).slice(0, 3);
        for (const victim of victims) this.hit(victim, { ...attack, power: victim.hp });
        // 开炉只结一层护盾：药童的灵珠照常聚满，一炉三层会让阵门打不穿。
        if (victims.length) this.addShield(1);
        break;
      }
      case 'thunderArc':
        break;
    }
  }

  private thunder(attack: Attack, count: number, { chain, lane, onlyUid, interrupted }: {
    chain?: boolean; lane?: number; onlyUid?: number; interrupted?: Enemy;
  }) {
    const struck = new Set<number>();
    const threat = (enemy: Enemy) => enemy === interrupted || enemy.breakUntil > this.elapsedMs ? 2 :
      enemy.z >= P.DANTIAN_DANGER_Z || enemy.dashUntil > this.elapsedMs ? 1 : 0;
    const visitedLanes = new Set<number>();
    this.hitCloud(attack);
    for (let i = 0; i < count; i++) {
      const targets = onlyUid === undefined ? this.targetList() : this.enemies.filter(enemy => enemy.uid === onlyUid);
      const locked = i === 0 ? targets.find(enemy => enemy.uid === this.lockId) : undefined;
      // 雷印先跨路击中各幡主，再集中余雷收掉残血，避免被前排杂兵分摊。
      const casters = chain ? targets.filter(enemy => enemy.kind === 'banner' || threat(enemy) === 2) : [];
      const ordered = casters.length ? casters : targets;
      if (chain) ordered.sort((a, b) => threat(b) - threat(a) ||
        Number(visitedLanes.has(a.lane)) - Number(visitedLanes.has(b.lane)) ||
        (casters.length ? a.hp - b.hp : b.hp - a.hp) || a.uid - b.uid);
      else ordered.sort((a, b) => Number(b.lane === lane) - Number(a.lane === lane));
      const enemy = locked ?? ordered.find(item => !struck.has(item.uid)) ?? ordered[0];
      if (!enemy) break;
      struck.add(enemy.uid);
      visitedLanes.add(enemy.lane);
      this.hit(enemy, { ...attack, thunder: true });
    }
    return struck;
  }

  private sweep(attack: Attack, filter: (target: Enemy) => boolean = () => true) {
    for (const enemy of this.targetList(!!attack.knock)) if (filter(enemy)) this.hit(enemy, attack);
    this.hitCloud(attack);
  }

  private launch(target: Enemy | undefined, attack: Attack, projectileKind: ProjectileKind = 'echo', returning = false, reflected?: EnemyProjectile) {
    if (attack.chainDepth > P.MAX_CHAIN_DEPTH) return;
    const cloudIndex = reflected || attack.src === 'guiyuan' ? null : this.cloudTarget(PROJECTILE_MS);
    if (!target && cloudIndex === null) return;
    const count = this.projectileCounts.get(attack.originCausalId) ?? 0;
    if (attack.chainDepth && count >= P.MAX_PROJECTILES_PER_CAUSAL) {
      const main = this.projectiles.find(projectile => projectile.originCausalId === attack.originCausalId);
      if (main) main.power += attack.power;
      return;
    }
    this.projectileCounts.set(attack.originCausalId, count + 1);
    const uid = this.nextId++;
    const lane = cloudIndex !== null ? cloudIndex % 3 : target?.lane ?? 1;
    const targetUid = cloudIndex === null ? target?.uid ?? null : null;
    this.projectiles.push({
      ...attack, uid, projectileKind, targetUid, cloudIndex,
      lane: reflected?.lane ?? lane, z: reflected?.z ?? 1, fromLane: reflected?.lane ?? 1, toLane: lane,
      fromZ: reflected?.z ?? 1,
      bornMs: this.elapsedMs, arriveMs: this.elapsedMs + PROJECTILE_MS,
      bounces: this.wheel.stacks('prism'), pierce: this.wheel.stacks('pierceFeather') + (attack.extraPierce ?? 0),
      returning: returning && this.wheel.stacks('whirlTassel') > 0,
    });
    this.events.push({ type: 'shot', uid, src: attack.src, targetUid,
      originCausalId: attack.originCausalId, projectileKind });
    this.events.push({
      type: 'onProjectileFire', projectileUid: uid, targetUid,
      originCausalId: attack.originCausalId, chainDepth: attack.chainDepth, projectileKind,
      castKind: attack.castKind, slotIdx: attack.slotIdx,
    });
    if (projectileKind === 'main' && attack.slotIdx !== undefined) {
      const effect = this.wheel.recordMainProjectile(attack.slotIdx, attack);
      if (effect) {
        this.events.push(effect);
        this.castEffect(effect);
      }
    }
  }

  private advanceProjectiles() {
    const flying: Projectile[] = [];
    for (const projectile of this.projectiles) {
      const target = this.enemies.find(enemy => enemy.uid === projectile.targetUid);
      const progress = Math.min(1, (this.elapsedMs - projectile.bornMs) / (projectile.arriveMs - projectile.bornMs));
      const targetDepth = projectile.cloudIndex !== null ? 0 : target?.z ?? projectile.z;
      projectile.z = trajectory(projectile.fromZ, projectile.viaZ, targetDepth, progress);
      projectile.lane = trajectory(projectile.fromLane, projectile.viaLane, projectile.toLane, progress);
      if (projectile.wallContactPending && progress >= 0.5) {
        projectile.bounces--;
        projectile.wallContactPending = false;
      }
      if (progress < 1) { flying.push(projectile); continue; }
      const cloudHit = projectile.cloudIndex !== null && this.hitCloud(projectile, projectile.cloudIndex);
      // 齐射途中目标已死，余剑只顺势刺向同路。折射和回旋仍可跨路。
      const retargetLane = projectile.src === 'sword' ? projectile.toLane : undefined;
      const victim = cloudHit ? undefined : target ?? (retargetLane === undefined ? this.primary() :
        this.targetList().find(enemy => enemy.lane === retargetLane));
      if (!victim && !cloudHit && retargetLane !== undefined) continue;
      if (victim) {
        this.hit(victim, projectile);
        const behind = this.targetList().filter(enemy => enemy.lane === victim.lane && enemy.z < victim.z);
        for (const enemy of behind.slice(0, projectile.pierce)) this.hit(enemy, { ...projectile, power: projectile.power * 0.65 });
      }
      const incomingLane = projectile.viaLane ?? projectile.fromLane;
      const incomingZ = projectile.viaZ ?? projectile.fromZ;
      const dx = projectile.lane - incomingLane;
      const wall = dx < 0 ? LEFT_WALL_LANE : RIGHT_WALL_LANE;
      const wallZ = projectile.z + (wall - projectile.lane) * (projectile.z - incomingZ) / dx;
      const bounces = projectile.bounces > 0 && dx !== 0 && wallZ >= 0 && wallZ <= 1;
      if (bounces || projectile.returning) {
        const next = this.targetList().find(enemy => enemy.uid !== victim?.uid) ?? this.primary();
        if (!next) continue;
        flying.push({
          ...projectile, targetUid: next.uid, cloudIndex: null, fromLane: projectile.lane,
          fromZ: projectile.z, toLane: next.lane, bornMs: this.elapsedMs,
          viaLane: bounces ? wall : projectile.lane, viaZ: bounces ? wallZ : 0, arriveMs: this.elapsedMs + 230,
          wallContactPending: bounces, returning: bounces && projectile.returning,
          power: projectile.power * 0.67,
        });
      }
    }
    this.projectiles = flying;
  }

  private advanceZones() {
    for (const zone of this.zones) {
      if (zone.nextMs > this.elapsedMs || zone.untilMs < this.elapsedMs) continue;
      zone.nextMs += 250;
      this.sweep(zone, enemy => enemy.lane === zone.lane);
    }
    this.zones = this.zones.filter(zone => zone.untilMs > this.elapsedMs);
  }

  private damageMultiplier() {
    return this.elapsedMs < this.buffs.furyUntil ? (10_000 + this.buffs.dmgBp) / 10_000 : 1;
  }

  private hitCloud(attack: Attack, index = this.cloudTarget()) {
    if (index === null || attack.minZ) return false;
    const cloud = this.clouds[index];
    if (!cloud || cloud.status !== 'gathering') return false;
    if (attack.src === 'greatsword') this.events.push({ type: 'cloudSlash', index });
    cloud.hp = Math.max(0, cloud.hp - attack.power * this.damageMultiplier());
    if (!cloud.hp) {
      cloud.status = 'severed';
      if (this.cloudLock === index) this.cloudLock = null;
      this.events.push({ type: 'cloud', index, status: cloud.status });
      // 天劫妖王与劫云相连：斩断一朵，妖王露出破绽。
      const lord = this.spec.tribulation ? this.enemies.find(enemy => enemy.kind === this.spec.boss) : undefined;
      if (lord) lord.vulnerableUntil = Math.max(lord.vulnerableUntil, this.elapsedMs + TRIBULATION_SEVER_MS);
    }
    return true;
  }

  private hit(enemy: Enemy, attack: Attack) {
    if (enemy.z < (attack.minZ ?? 0) || !this.enemies.includes(enemy)) return;
    if (enemy.shiftUntil > this.elapsedMs) return;
    if (isAloft(enemy) && GROUND_SOURCES.includes(attack.src)) return;
    if (enemy.hidden) {
      if (!attack.knock) return;
      this.surface(enemy, true);
    }
    // 雷旗在命中前读取目标状态，同一击新附加的异常只作用于后续攻击。
    const abnormal = enemy.burnUntil > this.elapsedMs || enemy.slowUntil > this.elapsedMs ||
      enemy.weakenUntil > this.elapsedMs || enemy.shockUntil > this.elapsedMs ||
      enemy.vulnerableUntil > this.elapsedMs || enemy.controlledUntil > this.elapsedMs;
    const zixiao = enemy.zixiaoUntil > this.elapsedMs;
    if (attack.knock) enemy.z = Math.max(0, enemy.z - attack.knock);
    if (attack.slowMs) enemy.slowUntil = Math.max(enemy.slowUntil, this.elapsedMs + attack.slowMs);
    if (enemy.kind === 'fox' && (attack.knock || attack.slowMs)) {
      this.cancelDash(enemy, Math.max(this.elapsedMs, enemy.slowUntil));
    }
    const vulnerable = attack.src !== 'puzzleTap' && enemy.vulnerableUntil > this.elapsedMs;
    const weakened = enemy.weakenUntil > this.elapsedMs;
    const shocked = enemy.shockUntil > this.elapsedMs;
    if (attack.ccMs) {
      this.hardControl(enemy, attack.ccMs);
      if (attack.src === 'pearl') {
        enemy.vulnerableUntil = Math.max(enemy.vulnerableUntil, this.elapsedMs + 3000);
      }
    }
    if ((attack.ccMs && !(attack.noBossBreak && isBoss(enemy.kind))) || attack.src === 'guiyuan' || attack.src === 'zixiao') {
      this.completeBreak(enemy, attack.slotIdx, 0);
    }
    if (attack.src === 'zixiao') enemy.vulnerableUntil = enemy.zixiaoUntil = this.elapsedMs + 4000;
    if (attack.src === 'heavenBolt') enemy.shockUntil = this.elapsedMs + 2000;
    if (attack.src === 'bell') enemy.weakenUntil = this.elapsedMs + 2200;
    if ((attack.src === 'fire' || attack.src === 'furnace') && !attack.burnTick) {
      if (enemy.burnUntil <= this.elapsedMs) enemy.burnNextMs = this.elapsedMs + 500;
      enemy.burnUntil = Math.max(enemy.burnUntil, this.elapsedMs + (attack.src === 'furnace' ? 3000 : 2500));
      enemy.burnSource = { slotIdx: attack.slotIdx, zoneBp: attack.zoneBp, statusBp: attack.statusBp };
    }
    if (attack.power <= 0) return;
    const shielded = enemy.hitShield > 0;
    if (shielded && !attack.burnTick) enemy.hitShield--;
    const armorBroken = !shielded && enemy.armor > 0 && (attack.armorBreak ?? 0) >= enemy.armor;
    const puzzle = this.wheel.puzzleLockActive && this.puzzleProgress?.targetUid === enemy.uid ? this.puzzleProgress : null;
    if (puzzle?.condition === 'firstBreak' && enemy.breakUntil > this.elapsedMs) {
      if (puzzle.windowUntil !== enemy.breakUntil) {
        puzzle.windowUntil = enemy.breakUntil;
        puzzle.hits = 0;
      }
      // 同帧齐射只计一次，避免三剑一落就跳过心魔的首次点破窗口。
      if (puzzle.lastHitMs !== this.elapsedMs) {
        puzzle.lastHitMs = this.elapsedMs;
        if (++puzzle.hits >= PUZZLE_BREAK_HITS) this.completeBreak(enemy, attack.slotIdx ?? this.wheel.top);
      }
    }
    const status = abnormal ? attack.statusBp ?? 0 : 0;
    const combined = Math.min(Math.max(PP.ZONE_CAP_BP, status * 2), (attack.zoneBp ?? 0) + status);
    const zone = isBoss(enemy.kind) ? Math.floor(combined * PP.BOSS_ZONE_PERMILLE / 1000) : combined;
    const base = zone ? attack.power * (10_000 + zone) / 10_000 : attack.power;
    const marked = this.lockSource === 'manual' && this.lockId === enemy.uid && attack.src !== 'puzzleTap';
    const power = attack.src === 'jiuzhuan' ? enemy.hp : base * this.damageMultiplier() * (marked ? COMBAT_RULES.manualMarkBonus : 1) * (weakened ? 1.15 : 1) * (shocked ? 1.2 : 1) *
      (vulnerable ? (zixiao ? 1.4 : VULNERABLE_FACTOR) : 1) * (shielded ? SHIELD_CHIP : 1) * (armorBroken || !enemy.armor ? 1 : ARMOR_CHIP) *
      (this.guarded(enemy) ? 1 - AFFIX.guard.reduce : 1);
    // Preserve a heart demon at one HP until its break can be completed.
    const damage = puzzle?.condition === 'firstBreak' && this.wheel.puzzleLockActive ?
      Math.min(power, Math.max(0, enemy.hp - 1)) : power;
    if (armorBroken) enemy.armor = 0;
    if (this.dao) this.daoHit(enemy, damage);
    const dealt = enemy.uid === this.dao?.steleUid ? damage : Math.min(damage, Math.max(0, enemy.hp));
    if (dealt > 0) this.stats.damage[attack.src] = (this.stats.damage[attack.src] ?? 0) + dealt;
    enemy.hp -= damage;
    if (enemy.uid === this.dao?.steleUid) enemy.hp = enemy.maxHp;
    this.events.push({ type: 'hit', uid: enemy.uid, src: attack.src, damage, lane: enemy.lane, z: enemy.z, armorBroken,
      ...(shielded ? { shieldRemaining: enemy.hitShield } : {}), ...(marked ? { marked: true as const } : {}) });
    this.events.push({ type: 'onEnemyHit', originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
      enemyUid: enemy.uid, slotIdx: attack.slotIdx, castKind: attack.castKind, amount: damage });
    if (puzzle && puzzle.condition !== 'firstBreak' && (++puzzle.hits >= PUZZLE_BREAK_HITS || enemy.hp <= 0)) {
      this.unlockPuzzle();
    }
    if (enemy.hp > 0 && enemy.phase === 1 && isBoss(enemy.kind) && !this.dao && enemy.hp <= enemy.maxHp * BOSS_PHASE.at) {
      this.enterRage(enemy);
    }
    if (enemy.hp <= 0) {
      if (enemy.kind === this.spec.boss && this.bossSlain === null) this.bossSlain = enemy.uid;
      this.events.push({ type: 'kill', uid: enemy.uid, kind: enemy.kind, src: attack.src, lane: enemy.lane, z: enemy.z });
      this.events.push({ type: 'onEnemyKill', originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
        enemyUid: enemy.uid, slotIdx: attack.slotIdx, castKind: attack.castKind });
      const inDomain = this.elapsedMs < this.swordDomainUntil;
      const gathered = this.wheel.recordKill(enemy.uid,
        { originCausalId: attack.originCausalId, chainDepth: attack.chainDepth },
        !!attack.thunder && attack.src !== 'arcRing', this.resolvingCast, inDomain);
      if (gathered) this.events.push(gathered);
      if (!this.resolvingCast) this.recordIndependentLedger();
      if (enemy.carry.stones) {
        this.stonesEarned += enemy.carry.stones;
        this.events.push({ originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
          type: 'onEconomyOrHp', resource: 'stones', amount: enemy.carry.stones });
        enemy.carry.stones = 0;
      }
      this.removeEnemy(enemy);
      this.deathRattle(enemy);
      if (enemy.kind === 'furnace') {
        const { uid, lane, z } = enemy;
        const fizzled = enemy.controlledUntil > this.elapsedMs;
        this.events.push({ type: 'furnaceBlast', uid, lane, z, friendlyFire: !fizzled, fizzled });
        if (!fizzled) {
          // 只波及附近妖物。连爆会修改敌群，且不能像法宝横扫一样命中锁定的劫云。
          const blast: Attack = { ...this.wheel.cause(), src: 'furnace', power: 140, armorBreak: 1 };
          for (const other of [...this.enemies]) {
            if (Math.abs(other.z - z) <= .24 && Math.abs(other.lane - lane) <= 1) this.hit(other, blast);
          }
        }
      }
      if (inDomain && this.enemies.length) {
        const targets = this.targetList();
        const pursuit: Attack = { ...this.wheel.cause(), src: 'guiyuan', power: 42, armorBreak: 1 };
        this.launch(targets[0], pursuit);
        this.launch(targets[1] ?? targets[0], pursuit);
      }
    }
    this.setOnHit(enemy, attack, enemy.hp <= 0);
    const stacks = attack.thunder ? this.wheel.stacks('thunderCore') : 0;
    if (!stacks || attack.chainDepth >= P.MAX_CHAIN_DEPTH) return;
    const visited = this.arcHits.get(attack.originCausalId) ?? new Set<number>();
    this.arcHits.set(attack.originCausalId, visited);
    if (visited.has(enemy.uid)) return;
    visited.add(enemy.uid);
    const targets = this.targetList().filter(next => next.lane !== enemy.lane && !visited.has(next.uid));
    for (const next of targets.slice(0, stacks)) {
      if (!visited.has(next.uid)) this.hit(next, {
        ...attack, src: 'thunderArc', power: attack.power * 0.4, chainDepth: attack.chainDepth + 1,
      });
    }
  }

  /** 新怪与词缀的身后事：回灵、爆灯、分裂、回春。 */
  private deathRattle(enemy: Enemy) {
    const { uid, lane, z } = enemy;
    if (enemy.kind === 'spiritboy') {
      this.spiritReturnUntil = this.elapsedMs + SIPHON.refundMs;
      this.syncStatuses();
      this.events.push({ type: 'status', target: 'player', kind: 'spiritReturn', untilMs: this.spiritReturnUntil });
    }
    if (enemy.kind === 'lanternGhost') {
      this.events.push({ type: 'lanternBurst', uid, lane, z, gate: false });
      // 灯火砸向身下：只烧同一路、纵深相近的妖物。
      const blast: Attack = { ...this.wheel.cause(), src: 'furnace', power: LANTERN.blast };
      for (const other of [...this.enemies]) {
        if (other.lane === lane && Math.abs(other.z - z) <= LANTERN.blastZ) this.hit(other, blast);
      }
    }
    if (enemy.affix === 'split') {
      for (let i = 0; i < AFFIX.split.count; i++) {
        this.spawn(enemy.kind, (lane + 1 + i) % 3, Math.max(0, z - .03 * i), Math.max(1, Math.round(enemy.maxHp * AFFIX.split.hp)),
          { stones: 0 }, 0, { source: 'split', summonerUid: uid });
      }
    }
    if (enemy.affix === 'mend') {
      const healed: number[] = [];
      for (const other of this.enemies) {
        if (isBoss(other.kind) || other.hp <= 0 || other.hp >= other.maxHp) continue;
        other.hp = Math.min(other.maxHp, other.hp + other.maxHp * AFFIX.mend.heal);
        healed.push(other.uid);
      }
      this.events.push({ type: 'affixMend', uid, lane, z, healed });
    }
  }

  // ---------- 成套效果（套路表见 sets.ts） ----------

  private setProc(set: SetId, tier: 2 | 3) {
    const key = set + tier;
    if (this.setProcs.includes(key)) return;
    this.setProcs.push(key);
    this.events.push({ type: 'setProc', set, tier });
  }

  private setOnHit(enemy: Enemy, attack: Attack, killed: boolean) {
    const { sets } = this;
    const cause = { originCausalId: attack.originCausalId, chainDepth: attack.chainDepth + 1 };
    if (attack.chainDepth >= P.MAX_CHAIN_DEPTH) return;
    if (sets.sword && SWORD_SOURCES.has(attack.src)) {
      // 万剑流 2 件「追影」：剑系击杀，向下一只追出一剑。
      const next = killed ? this.primary() : undefined;
      if (next) {
        this.setProc('sword', 2);
        this.launch(next, { ...cause, src: 'setSword', power: SET_RULES.swordPursuit, armorBreak: 1 });
      }
      // 3 件「归宗」：每 12 次剑系命中，三柄剑雨分落。
      if (sets.sword >= 3 && attack.src !== 'setSword' && ++this.setTally.swordHits % SET_RULES.swordRainEvery === 0) {
        const targets = this.targetList();
        if (targets.length) this.setProc('sword', 3);
        for (let i = 0; i < 3 && targets.length; i++) {
          this.launch(targets[i % targets.length], { ...cause, src: 'setSword', power: SET_RULES.swordRain, armorBreak: 1 });
        }
      }
    }
    if (sets.thunder && attack.thunder) {
      // 连雷流 2 件「感电」：挨雷的敌人 2 秒内受伤 +20%。
      if (!killed) enemy.shockUntil = Math.max(enemy.shockUntil, this.elapsedMs + SET_RULES.shockMs);
      this.setProc('thunder', 2);
      // 3 件「连雷」：每道雷再跳向一个别的目标。
      if (sets.thunder >= 3 && attack.src !== 'setThunder' && attack.src !== 'thunderArc') {
        const others = this.targetList().filter(other => other !== enemy);
        const next = others.find(other => other.lane !== enemy.lane) ?? others[0];
        if (next) {
          this.setProc('thunder', 3);
          this.hit(next, { ...attack, ...cause, src: 'setThunder', power: attack.power * SET_RULES.thunderJump });
        }
      }
    }
    if (sets.seal && attack.castKind && attack.castKind !== 'projection' && attack.src in ART &&
        ART[attack.src as ArtId].kind === 'manual') {
      // 重击流 2 件「破绽」：红封打中的敌人易伤 3 秒。
      if (!killed) enemy.vulnerableUntil = Math.max(enemy.vulnerableUntil, this.elapsedMs + SET_RULES.sealVulnerableMs);
      this.setProc('seal', 2);
      // 3 件「余波」：红封击杀震出一圈余波（每次出手一圈）。
      if (killed && sets.seal >= 3 && this.setTally.sealWave !== attack.originCausalId && this.enemies.length) {
        this.setTally.sealWave = attack.originCausalId;
        this.setProc('seal', 3);
        this.sweep({ ...cause, src: 'setSeal', power: SET_RULES.sealWave, knock: .08, armorBreak: 1 });
      }
    }
  }

  private setOnOverflow() {
    // 流转流 2 件「不漏」在拨盘内核里生效；3 件「灵潮」：每 6 次溢渡冲刷全场。
    this.setProc('flow', 2);
    if (this.sets.flow < 3 || ++this.setTally.overflows % SET_RULES.flowTideEvery || !this.enemies.length) return;
    this.setProc('flow', 3);
    this.sweep({ ...this.wheel.cause(), chainDepth: 1, src: 'setFlow', power: SET_RULES.flowTide, knock: .05 });
  }

  private setOnBlock(lane: number) {
    if (!this.sets.guard) return;
    // 守御流 2 件「反震」：护盾碎时震退并打伤这一路；3 件「回春」：每挡 3 次回 3 点门血。
    this.setProc('guard', 2);
    this.sweep({ ...this.wheel.cause(), chainDepth: 1, src: 'setGuard', power: SET_RULES.guardRecoil, knock: .1, armorBreak: 1 },
      enemy => enemy.lane === lane);
    if (this.sets.guard < 3 || ++this.setTally.blocks % SET_RULES.guardMendEvery) return;
    this.setProc('guard', 3);
    this.restoreGateHp(SET_RULES.guardMend);
  }

  private removeEnemy(enemy: Enemy) {
    const index = this.enemies.indexOf(enemy);
    if (index < 0) return;
    this.enemies.splice(index, 1);
    this.syncAutoLock();
  }

  protected unlockPuzzle() {
    if (!this.wheel.puzzleLockActive || !this.spec.puzzle) return;
    this.wheel.puzzleLockActive = false;
    this.events.push({ type: 'puzzleUnlocked', puzzle: this.spec.puzzle });
  }

  private checkExit() {
    if (this.dao) {
      if (this.elapsedMs >= DAO_MS) this.finish('won');
      return;
    }
    if (this.gateHp <= 0) this.finish('lost');
    else if (this.bossSlain !== null) this.rout();
    else if (this.elapsedMs >= (this.spec.minMs ?? FRAME_MS) && !this.spawns.length &&
        !this.enemies.length && !this.enemyProjectiles.length && !this.cloudsRemaining) this.finish('won');
    else if (this.gateFloor && this.elapsedMs >= (this.spec.maxMs ?? FIRST_FIGHT_MAX_MS)) {
      // 保底场不判负：拖到时限，残敌散去，按过关结算。
      this.stats.gateFloorHit = true;
      this.enemies.length = this.enemyProjectiles.length = this.zones.length = this.spawns.length = 0;
      this.lockId = null;
      this.lockSource = null;
      this.finish('won');
    } else if (this.elapsedMs >= (this.spec.maxMs ?? (this.spec.puzzle === 'treasure' ? 25_000 : 90_000))) {
      this.finish('timeout');
    }
  }

  /** The boss has fallen: its retinue scatters, the tribulation clouds disperse, the battle is won. */
  private rout() {
    const cleared = this.enemies.length;
    this.enemies.length = this.enemyProjectiles.length = this.zones.length = this.spawns.length = 0;
    this.lockId = this.cloudLock = null;
    this.lockSource = null;
    for (const cloud of this.clouds) {
      if (cloud.status !== 'gathering') continue;
      cloud.status = 'severed';
      this.events.push({ type: 'cloud', index: cloud.index, status: cloud.status });
    }
    this.events.push({ type: 'bossRout', uid: this.bossSlain!, cleared });
    this.syncTargeting();
    this.finish('won');
  }

  protected finish(outcome: Exit) {
    if (this.outcome) return;
    this.outcome = outcome;
    this.wheel.puzzleLockActive = false;
    this.refundedStones = this.preStakedStones;
    this.preStakedStones = 0;
    this.events.push({ type: 'finished', outcome });
  }

  snapshot() {
    // Frame accumulation and drained output are outside the authoritative 10 ms simulation.
    const { events, lastLedger, ledgers, clock, wheel, projectileCounts, arcHits, ...rest } = this;
    const { events: wheelEvents, ledger, ...wheelState } = wheel;
    return { ...rest, wheel: wheelState, projectileCounts: [...projectileCounts],
      arcHits: [...arcHits].map(([id, targets]) => [id, [...targets]]) };
  }
}

function trajectory(from: number, via: number | undefined, to: number, progress: number) {
  if (via === undefined) return from + (to - from) * progress;
  if (progress < 0.5) return from + (via - from) * progress * 2;
  return via + (to - via) * (progress * 2 - 1);
}
