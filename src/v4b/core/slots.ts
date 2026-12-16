import { ART } from './content.js';
import type { ArtId, ModId, RealmId } from './ids.js';

export type SlotIndex = 0 | 1 | 2 | 3 | 4;
export type Tier = 0 | 1 | 2 | 3;
export type MaxTier = 1 | 2 | 3;
export type BonusEchoSource = 'incense' | 'sword_echo';
export const SLOT_INDICES = [0, 1, 2, 3, 4] as const;

export const WHEEL_PHYSICS = {
  MILLI_PER_POINT: 1000,
  PULSE_INTERVAL_MS: 250,
  DEFAULT_TIER_STEP: 12_000,
  SWIFT_TIER_STEP: 8_000,
  BASE_INFLOW_PER_PULSE: { lianqi: 3_000, zhuji: 3_500, jindan: 4_500 },
  MAX_NEW_SPIRIT_RATIO_NUM: 3,
  MAX_NEW_SPIRIT_RATIO_DEN: 2,
  AUTO_FIRE_INTERVAL_PULSES: 2,
  // At four pulses per second a default tier lasts 7.5 s off the top (15 s with retain):
  // long enough to spin one artifact up and go feed the next.
  AUTO_DECAY_PER_PULSE: 400,
  /** 顶位满后的溢渡只有这一成到两邻，余量作废；想快充就把盘拨过去。 */
  OVERFLOW_EFFICIENCY_PERCENT: 50,
  /** 双渠 / 连环玉扣 / 灵桥每层提高的溢渡效率（百分点），合计封顶 100。 */
  OVERFLOW_EFFICIENCY_PER_RELIC: 15,
  MAX_HARD_CC_MS: 1500,
  CC_IMMUNITY_AFTER_MS: 1000,
  MAX_CHAIN_DEPTH: 4,
  MAX_PROJECTILES_PER_CAUSAL: 24,
  MAX_AFFAIRS: 3,
  CLOUDS_BASE: 3,
  CLOUDS_MAX: 9,
  DRAG_TAKEOVER_PX: 8,
  SANXIU_OVERFLOW_RECLAIM_PERCENT: 10,
  /** 药童邻槽每收这么多溢渡灵气结一枚丹。 */
  PILL_MILLI: 6_000,
  YAOTONG_GATHER_PERCENT: 90,
  LEIGU_RESIDUAL_MILLI_PER_LAYER: 1000,
  LEIGU_MOMENTUM_CAP: 15,
  /** 雷骨每层雷劲劈出一道连锁雷的威力（换来的紫霄满珠七道各 95）。 */
  LEIGU_STRIKE_POWER: 60,
  /** 每层雷劲的定身毫秒数：零敲碎打换不来长定身。 */
  LEIGU_STOP_MS_PER_LAYER: 80,
  /** 雷劲攒到这么多层盘心才亮：可以点，险情下也会自动护主。 */
  LEIGU_MIN_MOMENTUM: 5,
  /** 雷劲每这么多拍自生一层（一秒一层，十五秒攒满，与灵珠同速）。 */
  LEIGU_PASSIVE_PULSES: 4,
  /** 拨盘攒劲的间隔：三秒内只算一次，连搓不多给。 */
  LEIGU_DRAG_COOLDOWN_PULSES: 12,
  LONG_PRESS_MS: 400,
  LONG_PRESS_COST_STONES: 25,
  DANTIAN_CAP: 36_000,
  DANTIAN_INFLOW_PERCENT: 20,
  DANTIAN_KILL_MILLI: 500,
  DANTIAN_GUARD_MS: 4000,
  DANTIAN_DANGER_Z: .72,
  EMBER_CAP: 36_000,
} as const;

/** 被动蓄势法宝（11_PASSIVE_ARTIFACT_DESIGN §二）。全部整数毫点。 */
export const PASSIVE_PHYSICS = {
  FIRST_STEP: 10_000, STEP_GROWTH: 2_000, TAIL_FROM_TIER: 8, TAIL_EXTRA: 2_000,
  HARD_MAX_TIER: 30,
  DECAY_BASE: 500, DECAY_RAMP: 150, DECAY_KNEE: 5, DECAY_MAX: 2_000,
  INTAKE_CAPS: [[10, 1_000], [8, 1_800], [5, 2_500]] as const, // [从第几阶起, 每拍上限]，按顺序匹配第一项
  MILESTONES: [3, 5, 8] as const,
  BEAD_MILLI: [2_000, 4_000, 6_000] as const,
  LEIGU_BEAD_MOMENTUM: [1, 2, 3] as const,
  GRACE_PULSES: 8,
  WARN_PULSES: 12,
  ZONE_CAP_BP: 6_000,
  BOSS_ZONE_PERMILLE: 500,
  /** 有效层 E(n)：1–5 阶每阶 1000‰，6–10 阶 600‰，11 阶起 300‰，总上限 9000‰。 */
  LAYER_STEPS: [[11, 300], [6, 600], [1, 1_000]] as const,
  LAYER_CAP: 9_000,
  BREAKER_GAIN_PERMILLE: 1_350,
} as const;
const PP = PASSIVE_PHYSICS;

export type PassiveTier = number; // 0..HARD_MAX_TIER；不复用 0..3 的 Tier
export const ALL_GRACE_ARMED = 0b111;

function cumTable() {
  const table = [0];
  for (let n = 1; n <= PP.HARD_MAX_TIER; n++) {
    const step = PP.FIRST_STEP + PP.STEP_GROWTH * (n - 1) +
      (n > PP.TAIL_FROM_TIER ? PP.TAIL_EXTRA * (n - PP.TAIL_FROM_TIER) : 0);
    table.push(table[n - 1] + step);
  }
  return table;
}
const CUM = cumTable();
const SWIFT_CUM = CUM.map(total => Math.floor(total * .75 / 1000) * 1000);
const cumOf = (mod: ModId | null) => mod === 'swift' ? SWIFT_CUM : CUM;

export const isPassiveSlot = (slot: Pick<WheelSlot, 'art'>) => !!slot.art && ART[slot.art].kind === 'passive';
/** 第 tier 阶的累计阶耗（毫点）。 */
export function passiveCum(tier: number, mod: ModId | null): number {
  return cumOf(mod)[Math.max(0, Math.min(PP.HARD_MAX_TIER, Math.floor(tier)))];
}
export const passiveMaxTier = (_mod: ModId | null) => PP.HARD_MAX_TIER;
export function passiveTierOf(slot: Pick<WheelSlot, 'chargeMilli' | 'mod'>): PassiveTier {
  const table = cumOf(slot.mod);
  let low = 0, high = passiveMaxTier(slot.mod);
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (table[mid] <= slot.chargeMilli) low = mid; else high = mid - 1;
  }
  return low;
}
/** 色阶：0 / 1–2→1 / 3–4→2 / ≥5→3。与三色共鸣铃、连环玉扣的判定一致。 */
export const passiveColorTier = (tier: PassiveTier): Tier => (tier >= 5 ? 3 : tier >= 3 ? 2 : tier >= 1 ? 1 : 0);
/** 每拍纳灵上限；返回 Infinity 表示不限。 */
export function passiveIntakeCap(tier: PassiveTier): number {
  for (const [from, cap] of PP.INTAKE_CAPS) if (tier >= from) return cap;
  return Infinity;
}
/** 离顶衰减（毫点/拍），已计入聚元纹 ×0.5。 */
export function passiveDecay(tier: PassiveTier, mod: ModId | null): number {
  const base = Math.min(PP.DECAY_MAX, PP.DECAY_BASE + PP.DECAY_RAMP * Math.max(0, tier - PP.DECAY_KNEE));
  return mod === 'retain' ? Math.floor(base / 2) : base;
}
export const passiveGracePulses = (mod: ModId | null) => PP.GRACE_PULSES * (mod === 'retain' ? 2 : 1);
export const passiveHardCap = (slot: Pick<WheelSlot, 'mod'>) => passiveCum(passiveMaxTier(slot.mod), slot.mod);
/** 外来灵承接上限：cum(5)，玉壶 3 阶起为 cum(7)；8 阶仍须坐顶。 */
export const PASSIVE_INTAKE_TIER = { base: 5, vase: 7 } as const;
export function passiveIntakeCeil(slot: Pick<WheelSlot, 'mod'>, vaseFloor: boolean): number {
  return Math.min(passiveHardCap(slot), passiveCum(vaseFloor ? PASSIVE_INTAKE_TIER.vase : PASSIVE_INTAKE_TIER.base, slot.mod));
}
const vaseFloorActive = (slot: Pick<WheelSlot, 'art' | 'mod' | 'chargeMilli'>) =>
  slot.art === 'riverVase' && passiveTierOf(slot) >= 3;
/** 有效层 E(n)（‰）。 */
export function effectiveLayersPermille(tier: PassiveTier): number {
  let total = 0;
  for (let n = 1; n <= tier; n++) {
    total += PP.LAYER_STEPS.find(([from]) => n >= from)![1];
    if (total >= PP.LAYER_CAP) return PP.LAYER_CAP;
  }
  return total;
}
/** 被动该件当前的线性增益（基点或毫点/拍），已计入破军纹 ×1.35 与自身上限。 */
export function passiveGain(slot: Pick<WheelSlot, 'art' | 'mod' | 'chargeMilli'>): number {
  const def = slot.art ? ART[slot.art].passive : undefined;
  if (!def) return 0;
  const scale = slot.mod === 'breaker' ? PP.BREAKER_GAIN_PERMILLE : 1000;
  const cap = Math.floor(def.cap * scale / 1000);
  return Math.min(cap, Math.floor(def.perLayer * effectiveLayersPermille(passiveTierOf(slot)) * scale / 1_000_000));
}
/** 下一里程碑（3/5/8）或 null。 */
export const nextPassiveMilestone = (tier: PassiveTier) => PP.MILESTONES.find(m => m > tier) ?? null;
/** 当前已达成的最高里程碑下标（-1 表示一个也没有）。 */
export const passiveMilestoneIndex = (tier: PassiveTier) => PP.MILESTONES.reduce((found, m, i) => tier >= m ? i : found, -1);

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
  /** 本槽非被动法宝已解锁的最高品阶（1=青瓷, 2=哑金, 3=朱砂）；升级法宝后逐步开放。 */
  maxTier: MaxTier;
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
  /** 剩余守境息拍数。 */
  passiveGraceTicks: number;
  /** 位掩码 bit0/1/2 = 3/5/8 阶门槛守境息可用。 */
  passiveGraceArmed: number;
  /** 位掩码：本场已经溅过珠的里程碑。 */
  passiveMilestonesHit: number;
  /** 每秒限流计数（按 tick/4 窗口清零）。 */
  passiveProcWindow: number;
  /** 剑雨、龟息、回复、玉壶转灵的周期计数。 */
  passiveTimer: number;
  /** 剑碑 3 阶的出手计数 / 雷旗 8 阶的天雷计数。 */
  passiveProcCount: number;
  /** 最近一次限流效果的拍号（雷旗天雷每 2 拍、镇碑回灌每 8 拍）。 */
  passiveLastProcTick: number;
}

export const PASSIVE_SLOT_DEFAULTS = {
  passiveGraceTicks: 0, passiveGraceArmed: ALL_GRACE_ARMED, passiveMilestonesHit: 0, passiveProcWindow: 0,
  passiveTimer: 0, passiveProcCount: 0, passiveLastProcTick: -1_000,
} as const satisfies Partial<WheelSlot>;

export type SlotSetup = Partial<Omit<WheelSlot, 'index'>>;
export type Slots = [WheelSlot, WheelSlot, WheelSlot, WheelSlot, WheelSlot];

export function createSlots(setup: readonly SlotSetup[] = []): Slots {
  const make = (index: SlotIndex): WheelSlot => {
    const config = setup[index];
    return {
      index, art: null, mod: null, chargeMilli: 0, maxTier: 3, boundTargetSlotIdx: wrapSlot(index + 2),
      honed: false, wenPills: 0, wuPills: 0, pillProgressMilli: 0, siphonPulseCount: 0,
      incense: 0, autoPulses: 0, ...PASSIVE_SLOT_DEFAULTS, ...config, bonusEchoQueue: config?.bonusEchoQueue?.slice(0, 3) ?? [],
    };
  };
  return [make(0), make(1), make(2), make(3), make(4)];
}

export function tierStep(slot: Pick<WheelSlot, 'mod'>): number {
  return slot.mod === 'swift' ? WHEEL_PHYSICS.SWIFT_TIER_STEP : WHEEL_PHYSICS.DEFAULT_TIER_STEP;
}

type CapView = Pick<WheelSlot, 'mod'> & Partial<Pick<WheelSlot, 'art' | 'chargeMilli' | 'maxTier'>>;
/** 普通槽按已解锁品阶封顶；被动槽为外来灵承接上限（坐顶纳灵另用 passiveHardCap）。 */
export const slotCap = (slot: CapView) => slot.art && ART[slot.art].kind === 'passive' ?
  passiveIntakeCeil(slot, vaseFloorActive({ art: slot.art, mod: slot.mod, chargeMilli: slot.chargeMilli ?? 0 })) :
  (slot.maxTier ?? 3) * tierStep(slot);
/** 存档与结构校验用的灵能上限。 */
export const chargeCap = (slot: CapView) => slot.art && ART[slot.art].kind === 'passive' ? passiveHardCap(slot) : slotCap(slot);
/** 被动槽返回色阶（0–3），三色共鸣和连环玉扣比较不用改。 */
export const tierOf = (slot: WheelSlot): Tier => isPassiveSlot(slot) ? passiveColorTier(passiveTierOf(slot)) :
  Math.floor(slot.chargeMilli / tierStep(slot)) as Tier;

export function splitMilli(amount: number, shares: readonly (readonly [SlotIndex, number])[]) {
  const result = shares.map(([index, percent]) => ({ index, amount: Math.floor(amount * percent / 100) }))
    .sort((a, b) => a.index - b.index);
  result[0].amount += amount - result.reduce((sum, share) => sum + share.amount, 0);
  return result;
}
