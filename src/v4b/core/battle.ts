import { ART, BANNER_CAST, BELL_MIN_Z, BOSS_CAST, BOSS_WINDUP_MS, FIRE_MIN_Z, FOX_DASH } from './content.js';
import { ENEMIES as BASE_ENEMIES } from './data.js';
import { DAO_BREAK_DAMAGE, DAO_MS, DAO_STAGES, DAO_STELE, DAO_TIDE, daoTide, daoTideHp } from './dao.js';
import type { ArtId, BossSkillId, EnemyId } from './ids.js';
import {
  assertLedger, Wheel, type BusEvent, type CastKind, type EffectId, type ProjectileKind, type TickLedger,
  type WheelCommand, type WheelSetup,
} from './bus.js';
import { FRAME_MS, FrameClock } from './clock.js';
import { random, type RngStreams } from './rng.js';
import { PASSIVE_PHYSICS, WHEEL_PHYSICS, type SlotIndex } from './slots.js';

const P = WHEEL_PHYSICS;
const PP = PASSIVE_PHYSICS;
/** 三大首领：势区对它们减半。 */
export const BOSS_KINDS: readonly EnemyId[] = ['boss', 'caveKing', 'heartDemon'];
const isBoss = (kind: EnemyId): kind is keyof typeof BOSS_CAST => BOSS_KINDS.includes(kind);
/** 龟甲来源的护盾同时最多 2 层。 */
const TURTLE_SHIELD_MAX = 2;
const NO_FURY = { furyUntil: 0, dmgBp: 0, autoSpeedMult: 1, inflowBp: 0 };
export { FRAME_MS } from './clock.js';
type Cause = Pick<BusEvent, 'originCausalId' | 'chainDepth'>;
type CombatSource = ArtId | EffectId | 'splitSword' | 'puzzleTap';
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
export const PACE_STONES = 8;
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
}

export interface BattleSetup extends WheelSetup {
  gateHp?: number;
  gateMaxHp?: number;
  shield?: number;
  preStakedStones?: 0 | 25;
  lastBattleUsedArtifacts?: readonly ArtId[];
  suppressStones?: boolean;
  guestSword?: boolean;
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

// 推进速度上调：开战 1–2 秒内妖物便进入中场，攻防拉扯不再等远景慢走。
export const ENEMIES: Record<EnemyId, EnemyDef> = {
  crow: { ...BASE_ENEMIES.crow, hp: 56, speed: .11 },
  bat: { ...BASE_ENEMIES.bat, hp: 40, speed: .19 },
  fox: { ...BASE_ENEMIES.fox, hp: 180, speed: .14 },
  golem: { ...BASE_ENEMIES.golem, hp: 330, speed: .055 },
  banner: { ...BASE_ENEMIES.banner, hp: 270, armor: 0, hitShield: 3, speed: .08 },
  boss: { ...BASE_ENEMIES.boss, hp: 1700, speed: .11 },
  caveKing: { hp: 3000, speed: .10, armor: 2, dmg: 16, stays: true, elite: true },
  heartDemon: { hp: 3500, speed: .09, armor: 2, dmg: 18, stays: true, elite: true },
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
  nextActionMs: number;
  nextGateAttackMs: number;
  breakUntil: number;
  castSkill: BossSkillId | null;
  castStartMs: number;
  frenzyUntil: number;
  weakenUntil: number;
  burnUntil: number;
  burnNextMs: number;
  shockUntil: number;
  silhouetteIndex: number;
  telegraphedArt: ArtId | null;
  summons: number;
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
  rowImpact?: boolean;
  narrowLane?: number;
  /** 势区加成（基点），只在命中时乘一次；对首领减半。派生弹继承，不重复乘。 */
  zoneBp?: number;
  extraPierce?: number;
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
  targetUid?: number;
  untilMs: number;
  nextMs: number;
}

export interface InkCloud {
  index: number;
  hp: number;
  strikeMs: number;
  status: 'gathering' | 'struck' | 'severed';
}

export type BattleEvent =
  | BusEvent
  | { type: 'spawn'; uid: number; kind: EnemyId; lane: number }
  | { type: 'shot'; uid: number; src: CombatSource; targetUid: number | null; originCausalId: number;
      projectileKind: ProjectileKind }
  | { type: 'hit'; uid: number; src: CombatSource; damage: number; lane: number; z: number; armorBroken: boolean;
      shieldRemaining?: number }
  | { type: 'enemyImpact'; lane: number; z: number; blocked: boolean }
  | { type: 'fireField'; lanes: number[] }
  | { type: 'kill'; uid: number; kind: EnemyId; src: CombatSource; lane: number; z: number }
  | { type: 'telegraph'; uid: number; art: ArtId | null; untilMs: number }
  | { type: 'bossSkill'; uid: number; skill: BossSkillId }
  | { type: 'status'; target: 'player' | 'enemies'; kind: 'erode' | 'sealPulse' | 'fury' | 'bossFrenzy'; untilMs: number; slotIdx?: SlotIndex }
  | { type: 'interruptReward'; uid: number; dantianMilli: number }
  | { type: 'break'; uid: number; slotIdx?: SlotIndex }
  | { type: 'cloud'; index: number; status: InkCloud['status'] }
  | { type: 'wall'; damage: number; lane: number }
  | { type: 'shield'; remaining: number }
  | { type: 'puzzleUnlocked'; puzzle: Puzzle }
  | { type: 'waveAdvance'; wave: number; stones: number }
  | { type: 'bossRout'; uid: number; cleared: number }
  | { type: 'daoBreak'; stage: number; armor: number; hitShield: number }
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
  gateHp: number;
  shield: number;
  buffs = { ...NO_FURY };
  private activeBuffs: (typeof NO_FURY)[] = [];
  debuffs = { erodeUntil: 0, sealedSlot: null as SlotIndex | null, sealedUntil: 0 };
  lockId: number | null = null;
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
    idleMs: 0, pacedMs: 0,
  };

  constructor(spec: BattleSpec, setup: BattleSetup, readonly streams: RngStreams) {
    this.spec = spec;
    this.wheel = new Wheel(setup);
    this.trackPearl();
    this.stats.redSealSlots = this.wheel.slots.filter(slot => this.wheel.kindOf(slot.index) === 'manual').length;
    this.gateMaxHp = setup.gateMaxHp ?? 100;
    this.gateHp = setup.gateHp ?? this.gateMaxHp;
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
      for (let i = 0; i < group.count; i++) {
        this.spawns.push({
          atMs: group.atMs + i * group.gapMs, kind: group.kind,
          lane: group.lane ?? Math.floor(random(streams, 'combatStream') * 3), hp: group.hp ?? this.scaledHp(group.kind),
          hitShield: group.hitShield ?? (veteran ? 3 : undefined), wave: group.wave ?? 1,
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

  /** Current wave for the HUD: the newest spawned wave (1-based), never above the total. */
  get waveCurrent() { return Math.max(1, Math.min(this.waveTotal, this.waveSpawned)); }

  get breakWindow() { return this.enemies.some(enemy => enemy.breakUntil > this.elapsedMs); }
  get cloudsRemaining() { return this.clouds.filter(cloud => cloud.status === 'gathering').length; }

  private trackPearl() {
    if ((this.wheel.ultId === 'guiyuan' || (this.wheel.ultId === 'qinglian' && this.wheel.bodyId === 'sanxiu')) && this.wheel.dantianTotalMilli >= P.DANTIAN_CAP) {
      this.fullSinceMs ??= this.elapsedMs;
    } else this.fullSinceMs = null;
  }

  get guardRemainingMs() {
    return this.fullSinceMs === null || this.wheel.puzzleLockActive ? null :
      Math.max(0, P.DANTIAN_GUARD_MS - (this.elapsedMs - this.fullSinceMs));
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
    this.syncBreakWindow();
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
        if (command.enemyUid !== null && !target) return false;
        this.lockId = command.enemyUid;
        this.cloudLock = null;
        if (target) this.tapPuzzleTarget(target);
        return true;
      }
      case 'tap_cloud':
        if (command.cloud !== null && this.clouds[command.cloud]?.status !== 'gathering') return false;
        this.cloudLock = command.cloud;
        this.lockId = null;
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
        this.syncBreakWindow();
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
    this.syncBreakWindow();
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
    this.elapsedMs += FRAME_MS;
    this.syncStatuses();
    for (let spawn = this.spawns[0]; spawn && spawn.atMs <= this.elapsedMs; spawn = this.spawns[0]) {
      this.spawns.shift();
      this.waveSpawned = Math.max(this.waveSpawned, spawn.wave);
      this.spawn(spawn.kind, spawn.lane, 0, spawn.hp, undefined, spawn.hitShield);
    }
    if (this.dao) this.daoFrame();
    this.callBossAdds();
    this.pace();
    if (!this.enemies.length) this.stats.idleMs += FRAME_MS;
    this.guardGate();
    this.advanceEnemies();
    this.advanceEnemyProjectiles();
    this.advanceClouds();
    this.advanceProjectiles();
    this.advanceZones();
    const pulseDue = this.elapsedMs % P.PULSE_INTERVAL_MS === 0;
    if (!pulseDue) this.syncBreakWindow();
    this.checkExit();
    if (this.outcome) return;
    if (this.wheel.canUseUltimate && !this.wheel.usesMomentum) this.stats.timeFullDantianMs += FRAME_MS;
    if (this.enemies.some(enemy => enemy.kind === 'banner' && enemy.uid !== this.lockId)) this.stats.missedLockMs += FRAME_MS;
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
    (this.spec.bossCall ?? []).forEach((kind, i) => {
      this.spawn(kind, (boss.lane + i) % 3, Math.max(0, Math.min(boss.z, .55) - .06 * (i % 2)), this.scaledHp(kind), { stones: 0 });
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
          const enemy = this.spawn(kind, lane, Math.max(0, .12 - i * .03), undefined, { stones: 0 });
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
    wheel.inflowBp = this.buffs.inflowBp - (debuffs.erodeUntil ? 3500 : 0);
    wheel.autoSpeedMult = this.buffs.autoSpeedMult;
    if (wheel.sealedSlot !== debuffs.sealedSlot) {
      wheel.sealedSlot = debuffs.sealedSlot;
      wheel.breakWindow = this.breakWindow;
      const ledger = wheel.resolveExpiredBursts();
      if (ledger) this.consumeWheelEvents(ledger);
    }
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
    this.syncBreakWindow();
    return ledger;
  }

  protected syncBreakWindow() {
    const wasOpen = this.wheel.breakWindow;
    this.wheel.breakWindow = this.breakWindow;
    if (wasOpen && !this.wheel.breakWindow && this.gateHp > 0) {
      const ledger = this.wheel.resolveExpiredBursts();
      if (ledger) this.consumeWheelEvents(ledger);
    }
  }

  spawn(kind: EnemyId, lane: number, z = 0, hp?: number, carry?: Enemy['carry'], hitShield = ENEMIES[kind].hitShield ?? 0): Enemy {
    const def = ENEMIES[kind];
    const maxHp = hp ?? def.hp;
    if (kind === 'banner') z = Math.min(z, BANNER_CAST.stopZ);
    if (isBoss(kind)) z = Math.min(z, BOSS_CAST[kind].stopZ);
    const enemy: Enemy = {
      uid: this.nextId++, kind, lane, z, hp: maxHp, maxHp, armor: def.armor,
      hitShield: Math.max(0, Math.floor(hitShield)),
      carry: carry ?? { stones: this.suppressStones ? 0 : def.elite ? 12 : 2 },
      controlledUntil: 0, immuneUntil: 0, slowUntil: 0, dashUntil: 0, vulnerableUntil: 0,
      nextActionMs: this.elapsedMs + (kind === 'fox' ? FOX_DASH.intervalMs : kind === 'banner' ? 3400 : 4000),
      castSkill: null, castStartMs: 0, frenzyUntil: 0, weakenUntil: 0, burnUntil: 0, burnNextMs: 0, shockUntil: 0,
      breakUntil: 0, silhouetteIndex: 0, telegraphedArt: null, summons: 0, nextGateAttackMs: 0,
    };
    this.enemies.push(enemy);
    const puzzle = this.puzzleProgress;
    const puzzleTargetKind = this.spec.puzzle === 'heartDemon' ? 'heartDemon' : this.spec.puzzleTargetKind;
    if (puzzle && puzzle.targetUid === null && (!puzzleTargetKind || kind === puzzleTargetKind)) puzzle.targetUid = enemy.uid;
    this.events.push({ type: 'spawn', uid: enemy.uid, kind, lane });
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
    return this.enemies.find(enemy => enemy.z >= minZ && enemy.uid === this.lockId) ??
      this.enemies.find(enemy => enemy.z >= minZ && enemy.breakUntil > this.elapsedMs) ??
      this.targetList().find(enemy => enemy.z >= minZ);
  }

  private targetList() { return [...this.enemies].sort((a, b) => b.z - a.z || a.uid - b.uid); }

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
    debuff?: EnemyProjectile['debuff']) {
    this.enemyProjectiles.push({
      uid: this.nextId++, casterUid: enemy.uid, lane, kind, debuff, damage, fromZ: enemy.z, z: enemy.z,
      bornMs: this.elapsedMs, arriveMs: this.elapsedMs + BANNER_CAST.flightMs,
    });
  }

  private fireBanner(enemy: Enemy) {
    this.fireEnemyShot(enemy, 'normal', enemy.lane, ENEMIES.banner.dmg);
    // 召来的墨鸦与幡主共用一份灵石，不会靠拖延反复产出。
    if (enemy.summons < 8) {
      for (const offset of [1, 2]) this.spawn('crow', (enemy.lane + offset) % 3, enemy.z, undefined, enemy.carry);
      enemy.summons += 2;
    }
  }

  private castBossSkill(enemy: Enemy, skill: BossSkillId) {
    const summon = (...kinds: EnemyId[]) => kinds.forEach((kind, i) => {
      this.spawn(kind, (enemy.lane + i) % 3, Math.max(0, enemy.z - .04 * i), this.scaledHp(kind), { stones: 0 });
    });
    switch (skill) {
      case 'mountainWave':
        for (const lane of [0, 1, 2]) this.fireEnemyShot(enemy, 'bossWave', lane, 9);
        break;
      case 'rockFortify':
        enemy.armor = Math.max(enemy.armor, 2);
        enemy.hitShield = Math.max(enemy.hitShield, 3);
        summon('fox', 'crow', 'crow', 'crow', 'crow');
        break;
      case 'venomVolley':
        for (const lane of [0, 1, 2]) this.fireEnemyShot(enemy, 'venom', lane, 13, 'erode');
        break;
      case 'demonBanner': {
        summon('banner', 'fox', 'fox');
        const untilMs = this.elapsedMs + 4000;
        for (const other of this.enemies) if (!isBoss(other.kind)) other.frenzyUntil = untilMs;
        this.events.push({ type: 'status', target: 'enemies', kind: 'bossFrenzy', untilMs });
        break;
      }
      case 'soulRend':
        for (const offset of [1, 2]) this.fireEnemyShot(enemy, 'soulOrb', (enemy.lane + offset) % 3, 16, 'sealPulse');
        break;
      case 'tribulationOrb': {
        enemy.hitShield = Math.max(enemy.hitShield, 4);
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
      const candidates = this.wheel.slots.filter(slot => slot.art && slot.index !== this.wheel.top);
      if (!candidates.length) return;
      const untilMs = this.elapsedMs + 3500;
      if (this.debuffs.sealedUntil === untilMs) return; // 同轮双弹只抽一次槽。
      const slotIdx = candidates[Math.floor(random(this.streams, 'combatStream') * candidates.length)].index;
      this.debuffs.sealedSlot = slotIdx;
      this.debuffs.sealedUntil = untilMs;
      this.events.push({ type: 'status', target: 'player', kind, untilMs, slotIdx });
    }
    this.syncStatuses();
  }

  private clearShots(matches: (shot: EnemyProjectile) => boolean = () => true) {
    this.enemyProjectiles = this.enemyProjectiles.filter(shot => {
      if (!matches(shot)) return true;
      this.events.push({ type: 'enemyImpact', lane: shot.lane, z: shot.z, blocked: true });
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
      const blocked = this.shield > 0;
      this.events.push({ type: 'enemyImpact', lane: shot.lane, z: 1, blocked });
      this.damageGate(shot.damage, shot.lane);
      if (!blocked && shot.debuff && !this.dao) this.inflict(shot.debuff);
    }
  }

  private beginTelegraph(enemy: Enemy) {
    const { kind } = enemy;
    let duration = BANNER_CAST.windupMs;
    if (isBoss(kind)) {
      const group = this.spec.tribulation ? BOSS_CAST.heartDemon : BOSS_CAST[kind];
      const cycle = enemy.silhouetteIndex++;
      const skill = enemy.castSkill = group.skills[cycle % group.skills.length];
      duration = BOSS_WINDUP_MS[skill];
      if (kind === 'heartDemon') enemy.telegraphedArt = this.silhouettes[cycle % Math.max(1, this.silhouettes.length)] ?? null;
      this.events.push({ type: 'bossSkill', uid: enemy.uid, skill });
    }
    enemy.castStartMs = this.elapsedMs;
    enemy.breakUntil = this.elapsedMs + duration;
    enemy.nextActionMs = this.elapsedMs + (kind === 'banner' ? BANNER_CAST.intervalMs : 7000);
    this.events.push({ type: 'telegraph', uid: enemy.uid, art: enemy.telegraphedArt, untilMs: enemy.breakUntil });
  }

  private advanceEnemies() {
    for (const enemy of [...this.enemies]) {
      if (enemy.hp <= 0) continue; // Earlier gate recoil can clear this lane mid-frame.
      if (enemy.burnNextMs && enemy.burnNextMs <= this.elapsedMs && this.elapsedMs <= enemy.burnUntil) {
        enemy.burnNextMs += 500;
        this.hit(enemy, { ...this.wheel.cause(), src: 'fire', power: 12, burnTick: true });
        if (enemy.hp <= 0) continue;
      }
      const def = ENEMIES[enemy.kind];
      const controlled = enemy.controlledUntil > this.elapsedMs && this.spec.puzzle !== 'treasure';
      const banner = enemy.kind === 'banner';
      if (banner && controlled) {
        if (enemy.breakUntil) enemy.breakUntil += FRAME_MS;
        enemy.nextActionMs += FRAME_MS;
        continue;
      }
      if (enemy.breakUntil && enemy.breakUntil <= this.elapsedMs) {
        enemy.breakUntil = 0;
        if (banner) this.fireBanner(enemy);
        else if (enemy.castSkill) this.castBossSkill(enemy, enemy.castSkill);
        else if (!isBoss(enemy.kind) && this.inGateRange(enemy)) this.damageGate(def.dmg * .42, enemy.lane);
        enemy.castSkill = null;
        enemy.telegraphedArt = null;
      }
      if (def.elite && !enemy.breakUntil && enemy.nextActionMs <= this.elapsedMs) this.beginTelegraph(enemy);
      if (controlled) continue;
      const walk = def.speed * FRAME_MS / 1000 * (enemy.slowUntil > this.elapsedMs ? .4 : 1);
      const speed = (enemy.frenzyUntil > this.elapsedMs ? 1.35 : 1) * (enemy.weakenUntil > this.elapsedMs ? .55 : 1);
      const stopZ = banner ? BANNER_CAST.stopZ : isBoss(enemy.kind) ? BOSS_CAST[enemy.kind].stopZ : 1;
      enemy.z = Math.min(stopZ, enemy.z + speed * (enemy.kind === 'fox' ? this.foxMovement(enemy, walk) : walk));
      if (enemy.z < 1) continue;
      if (def.stays) {
        if (enemy.nextGateAttackMs <= this.elapsedMs) {
          enemy.nextGateAttackMs = this.elapsedMs + 1000;
          this.damageGate(def.dmg, enemy.lane);
        }
      } else {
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
    if (this.dao && this.shield <= 0) return; // 问道试剑：阵门无敌，护盾仍可被击碎以触发反震
    if (this.shield > 0) {
      this.shield--;
      if (this.bellShields) this.bellShields--;
      else if (this.turtleShields) this.turtleShields--;
      this.events.push({ type: 'shield', remaining: this.shield });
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
    const actual = Math.min(this.gateHp, damage);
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
    const scale = art === 'greatsword' ? [.72, 1.05, 1.45][tierPower - 1] :
      art === 'sword' ? [1.28, 1.15, 1.36][tierPower - 1] : art === 'fire' ? 1 : .8 + tierPower * .26;
    let power = ART[art].power * scale;
    if (this.wheel.slots[slotIdx].honed) power *= 1.25;
    if (castKind === 'projection') power *= 0.65;
    if (mod === 'abyss') power *= 1.45;
    const zoneBp = event.zoneBp ?? 0;
    const attack: Attack = {
      originCausalId: event.originCausalId, chainDepth: event.chainDepth, src: art, power, castKind, slotIdx, zoneBp,
      armorBreak: tier === 3 ? 1 : 0, rowImpact: mod === 'abyss', minZ,
      narrowLane: mod === 'shallow' && art === 'sword' ? target?.lane : undefined,
    };
    const inArea = mod === 'shallow' ? (enemy: Enemy) => enemy.uid === target?.uid :
      mod === 'abyss' ? (enemy: Enemy) => enemy.lane === target?.lane : undefined;
    const projectileKind = !castKind ? 'echo' : castKind === 'projection' ? 'projection' : 'main';
    const full = tier >= (this.wheel.slots[slotIdx].maxTier ?? 3);
    // 定风珠在全屏控制命中时逐个破招，避免先行眩晕截短冰封。
    const hover = mod === 'hover' && tier >= 2 && art === 'greatsword';
    const interrupted = castKind === 'player_manual' && (full || hover) && art !== 'pearl' ?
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
        const lanes = inArea || tierPower === 1 ? [center] : tierPower === 2 ? [center, (center + 1) % 3] : [0, 1, 2];
        const fire = { ...attack, slowMs: 900 };
        this.events.push({ type: 'fireField', lanes });
        this.sweep(fire, inArea ?? (enemy => lanes.includes(enemy.lane)));
        if (this.wheel.slots[slotIdx].honed) this.zones.push({
          ...fire, power: power * 0.6, knock: 0.03, lane: center,
          targetUid: mod === 'shallow' ? aim.uid : undefined,
          untilMs: this.elapsedMs + 500, nextMs: this.elapsedMs + 500,
        });
        break;
      }
      case 'bell':
        if (tier >= 2 && ++this.bellCasts[slotIdx] % 2 === 0 && this.bellShields < 2 && this.addShield(1)) {
          this.bellShields++;
        }
        this.sweep({ ...attack, knock: tier === 3 ? .19 : .1 }, inArea);
        if (tier === 3) this.clearShots(shot => shot.kind === 'normal' && shot.z >= .55);
        break;
      case 'greatsword':
        if (!this.hitCloud(attack) && target) this.hit(target, { ...attack, armorBreak: 2, knock: .16 });
        break;
      case 'thunder':
        this.thunder({ ...attack, armorBreak: 2 }, tierPower * 3, { chain: true, interrupted });
        break;
      case 'pearl': {
        const ccMs = [800, 1200, 1500][tierPower - 1];
        // 拓窍只收窄直伤，定身与消弹仍覆盖全场。
        for (const enemy of this.targetList()) {
          this.hit(enemy, { ...attack, ccMs, power: !inArea || inArea(enemy) ? power : 0 });
        }
        this.hitCloud(attack);
        this.clearShots(shot => tier >= 2 || shot.z >= .4);
        break;
      }
      case 'stamp':
        this.sweep({ ...attack, knock: .14, minZ: .4 });
        if (castKind === 'player_manual') {
          this.addShield(tier === 1 ? 1 : 2);
          this.restoreGateHp([5, 8, 12][tierPower - 1]);
          this.fury(2000 + tierPower * 1000, [2000, 2800, 3500][tierPower - 1], 2000);
        }
        break;
      case 'pipe':
        if (power) this.launch(target, { ...attack, armorBreak: 2 }, projectileKind);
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
        ART[art].power && (this.enemies.length || this.cloudLock !== null)) {
      this.guestSword = false;
      this.launch(this.primary(), { ...attack, minZ: 0, src: 'sword', power: 80, armorBreak: 2, chainDepth: attack.chainDepth + 1 });
    }
  }

  private interrupt(slotIdx: SlotIndex, target: Enemy | undefined, attack: Attack) {
    const enemy = (target && target.breakUntil > this.elapsedMs ? target : undefined) ??
      this.enemies.find(candidate => candidate.z >= (attack.minZ ?? 0) && candidate.breakUntil > this.elapsedMs);
    if (!enemy) return;
    this.completeBreak(enemy, slotIdx, attack.src === 'greatsword' ? 1200 : 750);
    // 符盾挡下打断的额外破甲伤害，不能让一记重斩拆掉两层。
    if (!enemy.hitShield) this.hit(enemy, { ...attack, armorBreak: 2, power: 55 });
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
    const attack: Attack = { ...event, src: effect, power: 26, slotIdx };
    const buffs = this.wheel.passiveBuffs();
    const thunderZone = Math.min(PP.ZONE_CAP_BP, buffs.thunderBp);
    const swordZone = Math.min(PP.ZONE_CAP_BP, buffs.swordBp);
    switch (effect) {
      case 'lightning':
        this.thunder({ ...attack, power: 64, armorBreak: 1, zoneBp: thunderZone }, count, { lane: slotIdx % 3 });
        break;
      case 'zixiao': {
        if (this.wheel.usesMomentum) {
          this.thunder({ ...attack, power: 85, armorBreak: 1, zoneBp: thunderZone }, count, { lane: slotIdx % 3 });
          break;
        }
        let target: Enemy | undefined;
        for (let i = 0; i < count; i++) {
          if (!target || target.hp <= 0) {
            target = this.enemies.find(enemy => isBoss(enemy.kind)) ??
              this.enemies.find(enemy => enemy.breakUntil > this.elapsedMs) ?? this.primary();
          }
          if (!target) break;
          this.hit(target, { ...attack, thunder: true, power: 95, armorBreak: 2, zoneBp: thunderZone });
        }
        break;
      }
      case 'qinglian':
        this.addShield(3);
        this.clearShots();
        this.restoreGateHp(14);
        this.sweep({ ...attack, power: 0, knock: .14 });
        break;
      case 'wanfa':
        this.fury(6000, 4000, 3500, 2);
        break;
      case 'arcRing':
        this.sweep({ ...attack, power: (amountMilli ?? 0) / 1000 * 3, armorBreak: 2, thunder: true, zoneBp: thunderZone });
        break;
      case 'swordGleam':
      case 'swordShard': {
        const stele = this.wheel.passiveOf('swordStele');
        const shard = effect === 'swordShard';
        this.launch(this.primary(), { ...attack, power: shard ? 16 : 18, armorBreak: shard ? 1 : 0, zoneBp: swordZone,
          extraPierce: shard && stele && stele.tier >= 8 ? 1 : 0 });
        break;
      }
      case 'swordRain': {
        const honed = this.wheel.passiveOf('swordStele')?.honed ?? false;
        const targets = this.targetList();
        // 剑雨不享受势区；分落不同目标，继承穿云灵翎。
        for (let i = 0; i < count; i++) {
          this.launch(targets[i % Math.max(1, targets.length)], { ...attack, power: 36, armorBreak: honed ? 2 : 1 });
        }
        break;
      }
      case 'dragBolt':
        this.thunder({ ...attack, power: 30, armorBreak: 1, zoneBp: thunderZone }, 1, { lane: slotIdx % 3 });
        break;
      case 'heavenBolt': {
        const banner = this.wheel.passiveOf('thunderBanner');
        const honed = banner?.honed ?? false;
        const focus = honed ? this.lockId ?? this.enemies.find(enemy => enemy.breakUntil > this.elapsedMs)?.uid : undefined;
        const bolt = { ...attack, power: 36, armorBreak: honed ? 2 : 1, zoneBp: thunderZone };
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
        this.sweep({ ...attack, power: 24, armorBreak: 2, thunder: true, zoneBp: thunderZone });
        break;
      case 'sealQuake':
        this.sweep({ ...attack, power: 30, knock: 0.05, armorBreak: 1 });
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
        this.sweep({ ...attack, power: 50, knock: 0.1, armorBreak: 1 }, enemy => all || enemy.lane === lane);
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
      case 'jiuzhuan':
        if (this.wheel.bodyId !== 'yaotong') {
          this.sweep({ ...attack, power: 90, armorBreak: 2, minZ: .55 });
        }
        break;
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
    if (this.cloudLock !== null) this.hitCloud(attack);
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
    for (const enemy of this.targetList()) if (filter(enemy)) this.hit(enemy, attack);
    this.hitCloud(attack);
  }

  private launch(target: Enemy | undefined, attack: Attack, projectileKind: ProjectileKind = 'echo', returning = false) {
    if (attack.chainDepth > P.MAX_CHAIN_DEPTH) return;
    const cloudIndex = this.cloudLock;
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
      lane, z: 1, fromLane: 1, toLane: lane, fromZ: 1,
      bornMs: this.elapsedMs, arriveMs: this.elapsedMs + 180,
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
      const narrowLane = projectile.narrowLane;
      // 齐射途中目标已死，余剑只顺势刺向同路。折射和回旋仍可跨路。
      const retargetLane = narrowLane ?? (projectile.src === 'sword' ? projectile.toLane : undefined);
      const victim = cloudHit ? undefined : target ?? (retargetLane === undefined ? this.primary() :
        this.targetList().find(enemy => enemy.lane === retargetLane));
      if (!victim && !cloudHit && retargetLane !== undefined) continue;
      if (victim) {
        if (projectile.rowImpact) {
          for (const enemy of this.targetList()) if (enemy.lane === victim.lane) this.hit(enemy, projectile);
        } else {
          this.hit(victim, projectile);
          const behind = this.targetList().filter(enemy => enemy.lane === victim.lane && enemy.z < victim.z);
          for (const enemy of behind.slice(0, projectile.pierce)) this.hit(enemy, { ...projectile, power: projectile.power * 0.65 });
        }
      }
      const incomingLane = projectile.viaLane ?? projectile.fromLane;
      const incomingZ = projectile.viaZ ?? projectile.fromZ;
      const dx = projectile.lane - incomingLane;
      const wall = dx < 0 ? LEFT_WALL_LANE : RIGHT_WALL_LANE;
      const wallZ = projectile.z + (wall - projectile.lane) * (projectile.z - incomingZ) / dx;
      const bounces = projectile.bounces > 0 && dx !== 0 && wallZ >= 0 && wallZ <= 1;
      if (bounces || projectile.returning) {
        const remaining = this.targetList().filter(enemy => narrowLane === undefined || enemy.lane === narrowLane);
        const next = remaining.find(enemy => enemy.uid !== victim?.uid) ??
          (narrowLane === undefined ? this.primary() : remaining[0]);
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
      this.sweep(zone, enemy => zone.targetUid === undefined ? enemy.lane === zone.lane : enemy.uid === zone.targetUid);
    }
    this.zones = this.zones.filter(zone => zone.untilMs > this.elapsedMs);
  }

  private damageMultiplier() {
    return this.elapsedMs < this.buffs.furyUntil ? (10_000 + this.buffs.dmgBp) / 10_000 : 1;
  }

  private hitCloud(attack: Attack, index = this.cloudLock) {
    if (index === null || attack.minZ) return false;
    const cloud = this.clouds[index];
    if (!cloud || cloud.status !== 'gathering') return false;
    cloud.hp = Math.max(0, cloud.hp - attack.power * this.damageMultiplier());
    if (!cloud.hp) {
      cloud.status = 'severed';
      if (this.cloudLock === index) this.cloudLock = null;
      this.events.push({ type: 'cloud', index, status: cloud.status });
    }
    return true;
  }

  private hit(enemy: Enemy, attack: Attack) {
    if (enemy.z < (attack.minZ ?? 0) || !this.enemies.includes(enemy)) return;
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
    if (attack.ccMs || attack.src === 'guiyuan' || attack.src === 'zixiao') {
      this.completeBreak(enemy, attack.slotIdx, 0);
    }
    if (attack.src === 'zixiao' && !this.wheel.usesMomentum) enemy.vulnerableUntil = this.elapsedMs + 4000;
    if (attack.src === 'heavenBolt') enemy.shockUntil = this.elapsedMs + 2000;
    if (attack.src === 'bell') enemy.weakenUntil = this.elapsedMs + 2200;
    if (attack.src === 'fire' && !attack.burnTick) {
      if (enemy.burnUntil <= this.elapsedMs) enemy.burnNextMs = this.elapsedMs + 500;
      enemy.burnUntil = this.elapsedMs + 2500;
    }
    if (attack.power <= 0) return;
    const shielded = enemy.hitShield > 0;
    if (shielded && !attack.burnTick) enemy.hitShield--;
    const armorBroken = !shielded && enemy.armor > 0 && (attack.rowImpact || (attack.armorBreak ?? 0) >= enemy.armor);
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
    const zone = attack.zoneBp ? (BOSS_KINDS.includes(enemy.kind) ?
      Math.floor(attack.zoneBp * PP.BOSS_ZONE_PERMILLE / 1000) : attack.zoneBp) : 0;
    const base = zone ? attack.power * (10_000 + zone) / 10_000 : attack.power;
    const power = base * this.damageMultiplier() * (weakened ? 1.15 : 1) * (shocked ? 1.2 : 1) *
      (vulnerable ? VULNERABLE_FACTOR : 1) * (shielded ? SHIELD_CHIP : 1) * (armorBroken || !enemy.armor ? 1 : ARMOR_CHIP);
    // Preserve a heart demon at one HP until its break can be completed.
    const damage = puzzle?.condition === 'firstBreak' && this.wheel.puzzleLockActive ?
      Math.min(power, Math.max(0, enemy.hp - 1)) : power;
    if (armorBroken) enemy.armor = 0;
    if (this.dao) this.daoHit(enemy, damage);
    enemy.hp -= damage;
    if (enemy.uid === this.dao?.steleUid) enemy.hp = enemy.maxHp;
    this.events.push({ type: 'hit', uid: enemy.uid, src: attack.src, damage, lane: enemy.lane, z: enemy.z, armorBroken,
      ...(shielded ? { shieldRemaining: enemy.hitShield } : {}) });
    this.events.push({ type: 'onEnemyHit', originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
      enemyUid: enemy.uid, slotIdx: attack.slotIdx, castKind: attack.castKind, amount: damage });
    if (puzzle && puzzle.condition !== 'firstBreak' && (++puzzle.hits >= PUZZLE_BREAK_HITS || enemy.hp <= 0)) {
      this.unlockPuzzle();
    }
    if (enemy.hp <= 0) {
      if (enemy.kind === this.spec.boss && this.bossSlain === null) this.bossSlain = enemy.uid;
      this.events.push({ type: 'kill', uid: enemy.uid, kind: enemy.kind, src: attack.src, lane: enemy.lane, z: enemy.z });
      this.events.push({ type: 'onEnemyKill', originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
        enemyUid: enemy.uid, slotIdx: attack.slotIdx, castKind: attack.castKind });
      const gathered = this.wheel.recordKill(enemy.uid,
        { originCausalId: attack.originCausalId, chainDepth: attack.chainDepth },
        !!attack.thunder && attack.src !== 'arcRing', this.resolvingCast);
      if (gathered) this.events.push(gathered);
      if (!this.resolvingCast) this.recordIndependentLedger();
      if (enemy.carry.stones) {
        this.stonesEarned += enemy.carry.stones;
        this.events.push({ originCausalId: attack.originCausalId, chainDepth: attack.chainDepth,
          type: 'onEconomyOrHp', resource: 'stones', amount: enemy.carry.stones });
        enemy.carry.stones = 0;
      }
      this.removeEnemy(enemy);
    }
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

  private removeEnemy(enemy: Enemy) {
    const index = this.enemies.indexOf(enemy);
    if (index < 0) return;
    this.enemies.splice(index, 1);
    if (this.lockId === enemy.uid) this.lockId = null;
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
    else if (this.elapsedMs >= (this.spec.maxMs ?? (this.spec.puzzle === 'treasure' ? 25_000 : 90_000))) {
      this.finish('timeout');
    }
  }

  /** The boss has fallen: its retinue scatters, the tribulation clouds disperse, the battle is won. */
  private rout() {
    const cleared = this.enemies.length;
    this.enemies.length = this.enemyProjectiles.length = this.zones.length = this.spawns.length = 0;
    this.lockId = this.cloudLock = null;
    for (const cloud of this.clouds) {
      if (cloud.status !== 'gathering') continue;
      cloud.status = 'severed';
      this.events.push({ type: 'cloud', index: cloud.index, status: cloud.status });
    }
    this.events.push({ type: 'bossRout', uid: this.bossSlain!, cleared });
    this.syncBreakWindow();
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
