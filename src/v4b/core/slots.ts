import type { ArtId, ModId, RealmId } from './ids.js';

export type SlotIndex = 0 | 1 | 2 | 3 | 4;
export type Tier = 0 | 1 | 2 | 3;
export type BonusEchoSource = 'incense' | 'sword_echo';
export const SLOT_INDICES = [0, 1, 2, 3, 4] as const;

export const WHEEL_PHYSICS = {
  MILLI_PER_POINT: 1000,
  PULSE_INTERVAL_MS: 250,
  DEFAULT_TIER_STEP: 12_000,
  SHALLOW_TIER_STEP: 6_000,
  ABYSS_TIER_STEP: 18_000,
  BASE_INFLOW_PER_PULSE: { lianqi: 3_000, zhuji: 3_500, jindan: 4_500 },
  MAX_NEW_SPIRIT_RATIO_NUM: 3,
  MAX_NEW_SPIRIT_RATIO_DEN: 2,
  AUTO_FIRE_INTERVAL_PULSES: 2,
  // At four pulses per second a default tier lasts 2.5 s off the top (6 s with gourd).
  AUTO_DECAY_PER_PULSE: 1_200,
  GOURD_DECAY_PER_PULSE: 500,
  MAX_HARD_CC_MS: 1500,
  CC_IMMUNITY_AFTER_MS: 1000,
  MAX_CHAIN_DEPTH: 4,
  MAX_PROJECTILES_PER_CAUSAL: 24,
  MAX_AFFAIRS: 3,
  CLOUDS_BASE: 3,
  CLOUDS_MAX: 9,
  DRAG_TAKEOVER_PX: 8,
  SANXIU_OVERFLOW_RECLAIM_PERCENT: 10,
  LEIGU_RESIDUAL_MILLI_PER_LAYER: 1000,
  LONG_PRESS_MS: 400,
  LONG_PRESS_COST_STONES: 25,
  DANTIAN_CAP: 36_000,
  DANTIAN_INFLOW_PERCENT: 20,
  DANTIAN_KILL_MILLI: 500,
  DANTIAN_GUARD_MS: 4000,
  DANTIAN_DANGER_Z: .72,
  EMBER_CAP: 36_000,
} as const;

export const redLine = (realm: RealmId) => WHEEL_PHYSICS.BASE_INFLOW_PER_PULSE[realm] * 6;
export const wrapSlot = (index: number): SlotIndex => ((index % 5 + 5) % 5) as SlotIndex;
export const neighbours = (index: SlotIndex) => [wrapSlot(index - 1), wrapSlot(index + 1)] as const;
export const isSlot = (index: number): index is SlotIndex => Number.isInteger(index) && index >= 0 && index < 5;
export const isFar = (index: SlotIndex, target: SlotIndex) =>
  target === wrapSlot(index + 2) || target === wrapSlot(index + 3);

export interface WheelSlot {
  index: SlotIndex;
  art: ArtId | null;
  mod: ModId | null;
  chargeMilli: number;
  boundTargetSlotIdx: SlotIndex;
  inflowSplitSlotIdx?: SlotIndex;
  honed: boolean;
  wenPills: number;
  wuPills: number;
  pillProgressMilli: number;
  bonusEchoQueue: BonusEchoSource[];
  siphonPulseCount: number;
  incense: number;
  autoPulses: number;
}

export type SlotSetup = Partial<Omit<WheelSlot, 'index'>>;
export type Slots = [WheelSlot, WheelSlot, WheelSlot, WheelSlot, WheelSlot];

export function createSlots(setup: readonly SlotSetup[] = []): Slots {
  const make = (index: SlotIndex): WheelSlot => {
    const config = setup[index];
    return {
      index, art: null, mod: null, chargeMilli: 0, boundTargetSlotIdx: wrapSlot(index + 2),
      honed: false, wenPills: 0, wuPills: 0, pillProgressMilli: 0, siphonPulseCount: 0,
      incense: 0, autoPulses: 0, ...config, bonusEchoQueue: config?.bonusEchoQueue?.slice(0, 3) ?? [],
    };
  };
  return [make(0), make(1), make(2), make(3), make(4)];
}

export function tierStep(slot: Pick<WheelSlot, 'mod'>): number {
  if (slot.mod === 'shallow') return WHEEL_PHYSICS.SHALLOW_TIER_STEP;
  if (slot.mod === 'abyss') return WHEEL_PHYSICS.ABYSS_TIER_STEP;
  return WHEEL_PHYSICS.DEFAULT_TIER_STEP;
}

export const slotCap = (slot: Pick<WheelSlot, 'mod'>) => 3 * tierStep(slot);
export const tierOf = (slot: WheelSlot): Tier => Math.floor(slot.chargeMilli / tierStep(slot)) as Tier;

export function splitMilli(amount: number, shares: readonly (readonly [SlotIndex, number])[]) {
  const result = shares.map(([index, percent]) => ({ index, amount: Math.floor(amount * percent / 100) }))
    .sort((a, b) => a.index - b.index);
  result[0].amount += amount - result.reduce((sum, share) => sum + share.amount, 0);
  return result;
}
