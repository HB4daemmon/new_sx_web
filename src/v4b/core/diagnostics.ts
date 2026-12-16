import { ART, RELIC_SETS } from './content.js';
import type { ArtId, DiagId, NodeId, RelicId } from './ids.js';

type DiagnosisParams = {
  gateLeak: { node: NodeId; hp: number };
  slowRed: { count: number; avgSec: number };
  nearSet: { have: number; need: number };
  unusedDantian: { sec: number };
  skippedLock: { enemy: 'banner'; sec: number };
  cloudsHeavy: { clouds: number };
  overflowWaste: { points: number };
  passiveLow: { art: ArtId; tier: number };
};

export type Diagnosis = { [K in DiagId]: { id: K; params: DiagnosisParams[K] } }[DiagId];

export interface BattleReport {
  node: NodeId;
  elapsedMs: number;
  wallLost: number;
  voidedMilli: number;
  timeFullDantianMs: number;
  /** Number of completed fills, used as the sample size for average fill time. */
  redCount: number;
  redSealSlots?: number;
  redTotalMs: number;
  missedLockMs: number;
  clouds: number;
  /** Sum of the equipped passive's tier over every pulse, and the pulse count (passive battles only). */
  passiveTierTotal?: number;
  passivePulses?: number;
  /** 首局首场保底生效过（界面可据此提示）。 */
  gateFloorHit?: boolean;
}

const round = (n: number) => Math.round(n * 10) / 10;

export function settlementHint(battles: readonly BattleReport[]) {
  return {
    battleCount: battles.length,
    hpLost: round(battles.reduce((total, battle) => total + battle.wallLost, 0)),
  };
}

export function diagnose(
  battles: readonly BattleReport[], arts: readonly ArtId[], relics: readonly RelicId[],
  unlockedRelics: readonly RelicId[] = [],
  redSealSlots = battles[battles.length - 1]?.redSealSlots ?? arts.filter(art => ART[art].kind === 'manual').length,
): Diagnosis[] {
  const candidates: { score: number; item: Diagnosis }[] = [];
  const add = (item: Diagnosis, score: number) => {
    if (Object.values(item.params).every(value => value !== 0)) candidates.push({ item, score });
  };
  const worst = battles.reduce<BattleReport | undefined>((a, b) => !a || b.wallLost > a.wallLost ? b : a, undefined);
  const sum = (key: 'redCount' | 'redTotalMs' | 'voidedMilli' | 'timeFullDantianMs' | 'missedLockMs') =>
    battles.reduce((total, battle) => total + battle[key], 0);
  if (worst && worst.wallLost > 0) {
    add({ id: 'gateLeak', params: { node: worst.node, hp: round(worst.wallLost) } }, worst.wallLost);
  }
  const wasted = sum('voidedMilli') / 1000;
  if (wasted > 0) add({ id: 'overflowWaste', params: { points: round(wasted) } }, Math.min(32, wasted / 4));
  const full = sum('timeFullDantianMs') / 1000;
  if (full > 0) add({ id: 'unusedDantian', params: { sec: round(full) } }, Math.min(36, full * 2));
  const fills = sum('redCount');
  if (fills && redSealSlots) {
    const avgSec = round(sum('redTotalMs') / fills / 1000);
    add({ id: 'slowRed', params: { count: redSealSlots, avgSec } }, Math.max(1, avgSec * 1.5));
  }
  const missed = sum('missedLockMs');
  if (missed > 0) add({ id: 'skippedLock', params: { enemy: 'banner', sec: round(missed / 1000) } }, Math.min(38, missed / 500));
  const clouds = battles.reduce((most, battle) => Math.max(most, battle.clouds), 0);
  if (clouds) add({ id: 'cloudsHeavy', params: { clouds } }, clouds * 4);
  const near = RELIC_SETS.find(set => {
    if (!arts.includes(set.art)) return false;
    const missing = set.relics.filter(id => !relics.includes(id));
    return missing.length === 1 && unlockedRelics.includes(missing[0]);
  });
  const passiveArt = arts.find(art => ART[art].kind === 'passive');
  const pulses = battles.reduce((total, battle) => total + (battle.passivePulses ?? 0), 0);
  if (passiveArt && pulses >= 40) {
    const avg = round(battles.reduce((total, battle) => total + (battle.passiveTierTotal ?? 0), 0) / pulses);
    if (avg < 3) add({ id: 'passiveLow', params: { art: passiveArt, tier: Math.max(0.1, avg) } }, (3 - avg) * 8);
  }
  if (near) add({ id: 'nearSet', params: { have: near.relics.length, need: 1 } }, 4);
  return candidates.sort((a, b) => b.score - a.score).slice(0, 3).map(entry => entry.item);
}
