// Only the Web workbench imports this module. Trials have their own profile, RNG and command log.
import { Battle, type BattleSetup, type BattleSpec, type Enemy } from '../core/battle.js';
import type { RelicStacks } from '../core/bus.js';
import { BANNER_CAST, BOSS_CAST, BURROW, isPassiveArt, LANTERN, RELIC } from '../core/content.js';
import { RELIC_IDS, type AffixId, type ArtId, type BodyId, type ModId, type NodeId, type RealmId, type RelicId, type UltId } from '../core/ids.js';
import { createMap, isFight } from '../core/map.js';
import { createStreams } from '../core/rng.js';
import { Run, runChargeCap } from '../core/run.js';
import { DAO_SPEC, daoSetup } from '../core/dao-run.js';
import {
  ALL_GRACE_ARMED, createSlots, isPassiveSlot, passiveCum, passiveMaxTier, type MaxTier, WHEEL_PHYSICS as P,
} from '../core/slots.js';

export const FIGHTS = createMap(true, createStreams(0)).filter(isFight);
export type Scenario = NodeId | 'training' | 'sandbox' | 'dao';
export const TRIAL_TIERS = [3, 5, 8, 10] as const;
export const SPAWNS = ['crow', 'bat', 'fox', 'golem', 'banner', 'furnace', 'spiritboy', 'lanternGhost', 'burrower',
  'boss', 'caveKing', 'heartDemon'] as const;
const ENEMY_STOP: Partial<Record<string, number>> = {
  banner: BANNER_CAST.stopZ, boss: BOSS_CAST.boss.stopZ, caveKing: BOSS_CAST.caveKing.stopZ, heartDemon: BOSS_CAST.heartDemon.stopZ,
};
const BOSSES: readonly string[] = ['boss', 'caveKing', 'heartDemon'];
const FAR_SPAWNS: readonly string[] = ['spiritboy', 'lanternGhost', 'burrower'];

export function trialSlot(art: ArtId | null, mod: ModId | null = null, honed = false, maxTier: MaxTier = 3) {
  if (!art || isPassiveArt(art)) maxTier = 3;
  return { art, mod, honed: !!art && honed, maxTier };
}

export function relicCount(id: RelicId, count: number) {
  return Number.isSafeInteger(count) ? Math.max(0, Math.min(count, RELIC[id].max ?? Infinity)) : 0;
}

export interface Loadout {
  bodyId: BodyId;
  ultId?: UltId;
  realm: RealmId;
  slots: readonly ReturnType<typeof trialSlot>[];
  relics: RelicStacks;
}

const slot = trialSlot;
export const PRESETS: (Loadout & { name: string; hint: string; scenario?: Scenario })[] = [
  {
    name: '剑碑·雷旗双被动体验', hint: '飞剑坐顶，来回拨盘引雷，点雷印收尾。', bodyId: 'leigu', realm: 'jindan',
    slots: [slot('sword', 'wellspring', true), slot('swordStele', 'retain'), slot('greatsword', 'breaker'),
      slot('thunderBanner', 'retain', true), slot('thunder', 'retain')],
    relics: { splitSword: 2, thunderBell: 1, thunderCore: 1, arcRing: 1 },
  },
  {
    name: '玉壶溢流·高频飞剑', hint: '飞剑坐顶借疾灵纹快速蓄满，让溢灵沿邻槽传递。', bodyId: 'sanxiu', realm: 'jindan',
    slots: [slot('sword', 'swift', true), slot('fire', 'wellspring'), slot('riverVase', 'retain', true),
      slot('ladle', 'retain'), slot('swordStele', 'retain')],
    relics: { splitSword: 3, pierceFeather: 2, swordManual: 1, twinChannel: 2, chainClasp: 3 },
  },
  {
    name: '镇碑红封·爆发破甲', hint: '等重甲露出破绽，亲点重剑，观察镇碑回灌。', bodyId: 'sanxiu', realm: 'zhuji',
    slots: [slot('greatsword', 'breaker', true), slot('sealStele', 'retain', true), slot('stamp', 'ward'),
      slot('bell'), slot('fire', 'ward')],
    relics: { quakeDrum: 2, triBell: 1, bridge: 1 },
  },
  {
    name: '龟甲反震·稳健守阵', hint: '玉钟护阵，放妖兽近身，留意破盾反震。', bodyId: 'yaotong', realm: 'zhuji',
    slots: [slot('bell', 'wellspring', true), slot('turtleShell', 'retain', true), slot('pearl', 'ward'),
      slot('fire'), slot('greatsword', 'retain')],
    relics: { stoneLion: 3, chainClasp: 1, quakeDrum: 1 },
  },
  {
    name: '三红封齐射·极致核爆', hint: '三枚红封蓄满后，亲点任意一枚同时释放。', bodyId: 'sanxiu', realm: 'jindan',
    slots: [slot('greatsword', 'breaker', true), slot('thunder', 'breaker', true), slot('sealStele', 'retain', true),
      slot('sword', 'wellspring'), slot('stamp', 'breaker', true)],
    relics: { volley: 1, quakeDrum: 2, thunderCore: 2, arcRing: 1, bridge: 1 },
  },
  {
    name: '青莲铜印·稳抗首领远攻', hint: '铜印打断读条，弹幕逼近时用青莲金身弹反回血。',
    bodyId: 'sanxiu', ultId: 'qinglian', realm: 'zhuji',
    slots: [slot('bell', 'wellspring', true), slot('stamp', 'ward', true), slot('turtleShell', 'retain'),
      slot('sword'), slot('greatsword', 'retain')],
    relics: { stoneLion: 2, quakeDrum: 1, chainClasp: 1 },
  },
  {
    name: '万法归元·全盘双倍爆发', hint: '先开万法归元，让飞剑与离火阵加速，再点重剑破甲。',
    bodyId: 'sanxiu', ultId: 'wanfa', realm: 'jindan',
    slots: [slot('sword', 'wellspring', true), slot('fire', 'retain', true), slot('swordStele', 'retain'),
      slot('bell'), slot('greatsword', 'breaker', true)],
    relics: { splitSword: 3, pierceFeather: 2, twinChannel: 2, swordManual: 1 },
  },
  {
    name: '全空观摩 · 看怪跑姿', hint: '五槽与奇珍全空，且默认进入空场不自动刷怪；点下方「召唤」自由放怪观摩。',
    bodyId: 'sanxiu', realm: 'lianqi', scenario: 'sandbox',
    slots: [slot(null), slot(null), slot(null), slot(null), slot(null)],
    relics: {},
  },
  {
    name: '黏土特效 · 重剑钟印冰火', hint: '空场不刷怪：点「满红封」「满丹田」，再自行召唤怪物验重剑、玉钟、铜印、明珠、离火与青莲的黏土冲击件。',
    bodyId: 'sanxiu', ultId: 'qinglian', realm: 'jindan', scenario: 'sandbox',
    slots: [slot('greatsword', null, true), slot('bell', null, true), slot('stamp', null, true),
      slot('pearl', null, true), slot('fire', null, true)],
    relics: {},
  },
  {
    name: '黏土特效 · 飞剑天雷万法', hint: '空场不刷怪：召唤怪物后点「满红封」「满丹田」，验飞剑玉斩、九天雷云与万法玄盘。',
    bodyId: 'leigu', ultId: 'wanfa', realm: 'jindan', scenario: 'sandbox',
    slots: [slot('sword', null, true), slot('thunder', null, true), slot('greatsword', null, true),
      slot('stamp', null, true), slot('fire', null, true)],
    relics: {},
  },
];

type Injection = 'dantian' | 'seals' | typeof TRIAL_TIERS[number];

export class TrialBattle extends Battle {
  gateLocked = false;
  private furnaceLane = 1;

  protected override damageGate(damage: number, lane: number) {
    // Let shields break normally so 龟甲反震 remains testable with the gate locked.
    if (!this.gateLocked || this.shield > 0) super.damageGate(damage, lane);
  }

  inject(action: Injection) {
    if (this.outcome) return;
    const wheel = this.wheel;
    if (action === 'dantian') {
      if (wheel.ultId === 'zixiao' && wheel.bodyId === 'leigu') wheel.leiguMomentum = P.LEIGU_MOMENTUM_CAP;
      else {
        wheel.dantianMilli = P.DANTIAN_CAP - wheel.pipeMilli;
        if (wheel.ultId === 'zixiao' && !wheel.puzzleLockActive && !wheel.canUseUltimate) {
          wheel.leiguMomentum = P.LEIGU_MOMENTUM_CAP;
        }
      }
    } else {
      for (const slot of wheel.slots) {
        if (action === 'seals') {
          if (wheel.kindOf(slot.index) === 'manual') slot.chargeMilli = runChargeCap(slot);
        } else if (isPassiveSlot(slot)) {
          // Start halfway through the tier so off-top decay (and the vase's own transfer)
          // can't undo the requested tier on the very next pulse.
          const max = passiveMaxTier(slot.mod);
          const tier = Math.min(action, max);
          const next = Math.min(tier + 1, max);
          slot.chargeMilli = (passiveCum(tier, slot.mod) + passiveCum(next, slot.mod)) / 2;
          slot.passiveGraceTicks = 0;
          slot.passiveGraceArmed = ALL_GRACE_ARMED;
        }
      }
    }
    // Pointer events run between synchronous frames. Rebase the ledger and update the pearl guard.
    this.consumeWheelEvents(wheel.rebaseCharges());
    this.syncTargeting();
  }

  healGate() { this.gateHp = this.gateMaxHp; }

  clearField() {
    if (this.enemies.some(enemy => enemy.kind === 'heartDemon')) this.unlockPuzzle();
    this.enemies.length = this.projectiles.length = this.enemyProjectiles.length = this.zones.length = 0;
    this.cloudLock = this.lockId = null;
    this.lockSource = null;
    this.syncTargeting();
  }

  /** `affix`：召出的每只都带这个精英词缀（首领忽略）。 */
  summon(kind: typeof SPAWNS[number], affix: AffixId | null = null) {
    const spawn = (lane: number, z: number) => this.spawn(kind, lane, z, undefined, undefined, undefined, undefined, affix);
    if (kind === 'crow') {
      for (let i = 0; i < 6; i++) spawn(i % 3, i < 3 ? .38 : .15);
    } else if (kind === 'bat') {
      for (let i = 0; i < 4; i++) spawn(i % 3, i < 3 ? .3 : .15);
    } else if (kind === 'furnace' || FAR_SPAWNS.includes(kind)) {
      // 新怪从远端入场，才看得到吸灵到位、高飞俯冲和潜行破土的全过程。
      spawn(this.furnaceLane, .12);
      this.furnaceLane = (this.furnaceLane + 1) % 3;
    } else spawn(1, kind === 'banner' ? .2 : BOSSES.includes(kind) ? .12 : .35);
  }

  /** 清场后在中路只刷一只，方便逐个检视。 */
  soloSummon(kind: typeof SPAWNS[number], affix: AffixId | null = null) {
    this.clearField();
    this.spawn(kind, 1, kind === 'banner' ? .2 : kind === 'furnace' || FAR_SPAWNS.includes(kind) || BOSSES.includes(kind) ? .12 : .3,
      undefined, undefined, undefined, undefined, affix);
  }

  private focus() {
    const locked = this.enemies.filter(e => e.uid === this.lockId);
    return locked.length ? locked : null;
  }

  /** 把锁定目标（无锁则所有首领，再无则全部敌人）压到半血，触发半血变身。返回受影响数量。 */
  halfHpTarget() {
    const targets = this.focus() ?? (this.enemies.some(e => BOSSES.includes(e.kind)) ?
      this.enemies.filter(e => BOSSES.includes(e.kind)) : this.enemies);
    for (const enemy of targets) {
      enemy.hp = Math.max(1, Math.min(enemy.hp, Math.floor(enemy.maxHp * .5)));
    }
    return targets.length;
  }

  /** 立即推进锁定目标（无锁则首领/幡主/赤狐/爆傀）的蓄力。返回触发数量。 */
  triggerCast() {
    const castable = (e: Enemy) => BOSSES.includes(e.kind) || ['banner', 'fox', 'furnace', 'lanternGhost', 'burrower'].includes(e.kind);
    let targets = this.focus()?.filter(castable) ?? [];
    if (!targets.length) targets = this.enemies.filter(castable);
    for (const enemy of targets) {
      if (enemy.kind === 'furnace') enemy.z = Math.max(enemy.z, .58);
      // 提灯鬼直接到俯冲点鼓灯，穿山妖直接到破土点。
      else if (enemy.kind === 'lanternGhost') enemy.z = Math.max(enemy.z, LANTERN.diveZ);
      else if (enemy.kind === 'burrower') enemy.z = Math.max(enemy.z, BURROW.surfaceZ);
      else {
        enemy.nextActionMs = this.elapsedMs + 50;
        enemy.controlledUntil = Math.min(enemy.controlledUntil, this.elapsedMs);
        if (enemy.kind !== 'fox') enemy.z = Math.max(enemy.z, ENEMY_STOP[enemy.kind] ?? enemy.z);
      }
    }
    return targets.length;
  }
}

class TrainingBattle extends TrialBattle {
  override gateLocked = true;
  private dummy?: Enemy;

  override advanceFrame() {
    if (!this.outcome && this.elapsedMs % 3000 === 0) {
      if (!this.dummy || !this.enemies.includes(this.dummy)) {
        this.dummy = this.spawn('golem', 1, .48);
        this.dummy.controlledUntil = this.dummy.immuneUntil = this.dummy.nextActionMs = Infinity;
      }
      if (this.enemies.length < 12) {
        const kind = this.elapsedMs % 9000 ? 'crow' : 'fox';
        for (const lane of [0, 2]) this.spawn(kind, lane, .31);
      }
    }
    super.advanceFrame();
    if (this.dummy) this.dummy.z = .48;
  }
}

export class TrialRun extends Run {
  declare battle: TrialBattle | null;
  private played: TrialBattle | null = null;
  /** 问道试剑 tallies, still readable after the battle ended. */
  get daoTally() { return this.played?.dao ?? null; }

  constructor(loadout: Loadout, readonly scenario: Scenario, warm = false) {
    // Fixed seed for comparable attempts. Never pass storage or an expedition profile.
    super(7, { bodyId: loadout.bodyId });
    const node = scenario === 'training' || scenario === 'sandbox' ? 'n2a_crowTide' : scenario === 'dao' ? 'n12_tribulation' : scenario;
    if (!FIGHTS.some(fight => fight.id === node)) throw new RangeError('请选择战斗节点');
    this.state.phase = 'map';
    this.state.ultId = loadout.ultId ?? this.state.ultId;
    this.state.realm = loadout.realm;
    this.state.slots = createSlots(loadout.slots.map(s => trialSlot(s.art, s.mod, s.honed, s.maxTier)));
    for (const s of this.state.slots) if (s.art) this.state.artTiers[s.art] = s.maxTier;
    for (const id of RELIC_IDS) {
      const n = relicCount(id, loadout.relics[id] ?? 0);
      if (n) this.state.relics[id] = n;
    }
    // 问道试剑：满丹田起手（试剑台成绩只在台内显示，不写入正式问道榜）。
    if (scenario === 'dao') this.state.carryOver.dantianChargeMilli = P.DANTIAN_CAP;
    this.state.visibleNodeIds = [node];
    this.apply({ op: 'choose_node', targetNodeId: node });
    if (warm && this.battle) {
      this.battle.inject(8);
      if (!this.battle.spec.puzzle) this.battle.inject('seals');
    }
  }

  protected override createBattle(spec: BattleSpec, setup: BattleSetup) {
    const streams = this.state.rngStreams;
    if (this.scenario === 'dao') return this.played = new TrialBattle(DAO_SPEC, daoSetup(setup), streams);
    if (this.scenario === 'sandbox') {
      const battle = new TrialBattle({ title: '空场观摩', groups: [], minMs: Infinity, maxMs: Infinity }, setup, streams);
      battle.gateLocked = true;
      return battle;
    }
    return this.scenario === 'training' ?
      new TrainingBattle({ title: '自由木桩', groups: [], minMs: Infinity, maxMs: Infinity }, setup, streams) :
      new TrialBattle(spec, setup, streams);
  }
}
