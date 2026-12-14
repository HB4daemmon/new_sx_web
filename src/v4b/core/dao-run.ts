// 问道试剑：携通关配置进入 60 秒限时输出试炼。独立的内存 Run，不写存档；成绩由原 Run 写入问道榜。
import { Battle, type BattleSetup, type BattleSpec } from './battle.js';
import { DAO_MS, daoRank, type DaoEntry } from './dao.js';
import { Run } from './run.js';
import { createSlots, WHEEL_PHYSICS as P } from './slots.js';

export const DAO_SPEC: BattleSpec = { title: '问道试剑', groups: [], dao: true };
const DAO_NODE = 'n12_tribulation';

type Loadout = Pick<Run['state'], 'seed' | 'bodyId' | 'ultId' | 'realm' | 'slots' | 'relics' | 'emberPoolMilli' | 'activeSlotIndex' |
  'bridgeTarget' | 'gateMaxHp'>;

/** Battle setup shared by the expedition trial and the workbench scene: invincible gate, no stones. */
export function daoSetup(setup: BattleSetup): BattleSetup {
  const gateMaxHp = setup.gateMaxHp ?? 100;
  return { ...setup, gateHp: gateMaxHp, gateMaxHp, suppressStones: true, preStakedStones: 0, shield: 0 };
}

export class DaoRun extends Run {
  /** Kept after the battle ends so the report can read its tallies. */
  daoBattle: Battle | null = null;

  constructor(source: Loadout) {
    // Never pass storage or the expedition profile: the trial lives in memory only.
    super((source.seed ^ 0x5eed_da0) >>> 0, { bodyId: source.bodyId });
    const s = this.state;
    s.phase = 'map';
    s.ultId = source.ultId ?? s.ultId;
    s.realm = source.realm;
    s.slots = createSlots(JSON.parse(JSON.stringify(source.slots)));
    for (const slot of s.slots) if (slot.art) s.artTiers[slot.art] = slot.maxTier;
    s.relics = { ...source.relics };
    s.emberPoolMilli = source.emberPoolMilli;
    s.activeSlotIndex = source.activeSlotIndex;
    s.bridgeTarget = source.bridgeTarget;
    s.gateMaxHp = source.gateMaxHp;
    s.gateHp = source.gateMaxHp;
    // 满丹田起手。
    s.carryOver.dantianChargeMilli = P.DANTIAN_CAP;
    s.carryOver.pipeMilli = 0;
    s.visibleNodeIds = [DAO_NODE];
    if (!this.apply({ op: 'choose_node', targetNodeId: DAO_NODE })) throw new Error('问道试剑无法开场');
  }

  protected override createBattle(_spec: BattleSpec, setup: BattleSetup) {
    this.daoBattle = new Battle(DAO_SPEC, daoSetup(setup), this.state.rngStreams);
    return this.daoBattle;
  }

  get remainingMs() { return Math.max(0, DAO_MS - (this.daoBattle?.elapsedMs ?? 0)); }

  /** The scoreboard line for this attempt (wall-clock timestamp for the board only). */
  entry(at = Date.now()): DaoEntry {
    const dao = this.daoBattle?.dao;
    const damage = Math.round(dao?.damage ?? 0);
    return { damage, peakDps: Math.round(dao?.peakDps ?? 0), rank: daoRank(damage), bodyId: this.state.bodyId,
      arts: this.state.slots.flatMap(slot => slot.art ? [slot.art] : []), at };
  }
}
