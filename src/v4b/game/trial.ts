// Only the Web workbench imports this module. Trials have their own profile, RNG and command log.
import { Battle, type BattleSetup, type BattleSpec, type Enemy } from '../core/battle.js';
import type { RelicStacks } from '../core/bus.js';
import { isPassiveArt, PASSIVE_FORBIDDEN_MODS, RELIC } from '../core/content.js';
import { RELIC_IDS, type ArtId, type BodyId, type ModId, type NodeId, type RealmId, type RelicId, type UltId } from '../core/ids.js';
import { createMap, isFight } from '../core/map.js';
import { createStreams } from '../core/rng.js';
import { Run, runChargeCap } from '../core/run.js';
import { DAO_SPEC, daoSetup } from '../core/dao-run.js';
import {
  ALL_GRACE_ARMED, createSlots, isPassiveSlot, passiveCum, passiveMaxTier, type MaxTier, WHEEL_PHYSICS as P,
} from '../core/slots.js';

export const FIGHTS = createMap(true, createStreams(0)).filter(isFight);
export type Scenario = NodeId | 'training' | 'dao';
export const TRIAL_TIERS = [3, 5, 8, 10] as const;
export const SPAWNS = ['crow', 'fox', 'golem', 'banner', 'boss'] as const;

export function trialSlot(art: ArtId | null, mod: ModId | null = null, honed = false, maxTier: MaxTier = 3) {
  if (isPassiveArt(art) && mod && PASSIVE_FORBIDDEN_MODS.includes(mod)) mod = null;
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
export const PRESETS: (Loadout & { name: string; hint: string })[] = [
  {
    name: '剑碑·雷旗双被动体验', hint: '飞剑坐顶，来回拨盘引雷，点雷印收尾。', bodyId: 'leigu', realm: 'jindan',
    slots: [slot('sword', 'twin', true), slot('swordStele', 'gourd'), slot('greatsword', 'abyss'),
      slot('thunderBanner', 'gourd', true), slot('thunder', 'backflow')],
    relics: { splitSword: 2, thunderBell: 1, thunderCore: 1, arcRing: 1 },
  },
  {
    name: '玉壶溢流·高频飞剑', hint: '飞剑坐顶蓄满浅口窍，让溢灵沿邻槽传递。', bodyId: 'sanxiu', realm: 'jindan',
    slots: [slot('sword', 'shallow', true), slot('fire', 'twin'), slot('riverVase', 'gourd', true),
      slot('ladle', 'backflow'), slot('swordStele', 'gourd')],
    relics: { splitSword: 3, pierceFeather: 2, swordManual: 1, twinChannel: 2, chainClasp: 3 },
  },
  {
    name: '镇碑红封·爆发破甲', hint: '等重甲露出破绽，亲点重剑，观察镇碑回灌。', bodyId: 'sanxiu', realm: 'zhuji',
    slots: [slot('greatsword', 'abyss', true), slot('sealStele', 'gourd', true), slot('stamp', 'hover'),
      slot('bell'), slot('fire', 'lock')],
    relics: { quakeDrum: 2, triBell: 1, bridge: 1 },
  },
  {
    name: '龟甲反震·稳健守阵', hint: '玉钟护阵，放妖兽近身，留意破盾反震。', bodyId: 'yaotong', realm: 'zhuji',
    slots: [slot('bell', 'twin', true), slot('turtleShell', 'gourd', true), slot('pearl', 'hover'),
      slot('fire'), slot('greatsword', 'backflow')],
    relics: { stoneLion: 3, chainClasp: 1, quakeDrum: 1 },
  },
  {
    name: '三红封齐射·极致核爆', hint: '三枚红封蓄满后，亲点任意一枚同时释放。', bodyId: 'sanxiu', realm: 'jindan',
    slots: [slot('greatsword', 'abyss', true), slot('thunder', 'abyss', true), slot('sealStele', 'gourd', true),
      slot('sword', 'twin'), slot('stamp', 'abyss', true)],
    relics: { volley: 1, quakeDrum: 2, thunderCore: 2, arcRing: 1, bridge: 1 },
  },
  {
    name: '青莲铜印·稳抗首领远攻', hint: '铜印打断读条，弹幕逼近时用青莲护盾清弹回血。',
    bodyId: 'sanxiu', ultId: 'qinglian', realm: 'zhuji',
    slots: [slot('bell', 'twin', true), slot('stamp', 'hover', true), slot('turtleShell', 'gourd'),
      slot('sword'), slot('greatsword', 'backflow')],
    relics: { stoneLion: 2, quakeDrum: 1, chainClasp: 1 },
  },
  {
    name: '万法归元·全盘双倍爆发', hint: '先开万法归元，让飞剑与离火阵加速，再点重剑破甲。',
    bodyId: 'sanxiu', ultId: 'wanfa', realm: 'jindan',
    slots: [slot('sword', 'twin', true), slot('fire', 'gourd', true), slot('swordStele', 'gourd'),
      slot('bell'), slot('greatsword', 'abyss', true)],
    relics: { splitSword: 3, pierceFeather: 2, twinChannel: 2, swordManual: 1 },
  },
];

type Injection = 'dantian' | 'seals' | typeof TRIAL_TIERS[number];

export class TrialBattle extends Battle {
  gateLocked = false;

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
    // Pointer events run between synchronous frames. Resolve auto-bursts, kills and pearl guard as in a real cast.
    this.consumeWheelEvents(wheel.rebaseCharges());
    this.syncBreakWindow();
  }

  healGate() { this.gateHp = this.gateMaxHp; }

  clearField() {
    if (this.enemies.some(enemy => enemy.kind === 'heartDemon')) this.unlockPuzzle();
    this.enemies.length = this.projectiles.length = this.enemyProjectiles.length = this.zones.length = 0;
    this.cloudLock = this.lockId = null;
    this.syncBreakWindow();
  }

  summon(kind: typeof SPAWNS[number]) {
    if (kind === 'crow') {
      for (let i = 0; i < 6; i++) this.spawn(kind, i % 3, i < 3 ? .38 : .15);
    } else this.spawn(kind, 1, kind === 'banner' ? .2 : .35);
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
    const node = scenario === 'training' ? 'n2a_crowTide' : scenario === 'dao' ? 'n12_tribulation' : scenario;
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
    return this.scenario === 'training' ?
      new TrainingBattle({ title: '自由木桩', groups: [], minMs: Infinity, maxMs: Infinity }, setup, streams) :
      new TrialBattle(spec, setup, streams);
  }
}
