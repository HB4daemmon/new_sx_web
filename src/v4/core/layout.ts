// Shared 9:16 logical layout (360×640). Both the simulation (for targeting order) and the
// renderer/input (for drawing and hit tests) use these mappings.

export const W = 360;
export const H = 640;

export const PATH_TOP = 72;     // 远端出怪处
export const LINE_Y = 430;      // 防线
export const HERO = { x: 58, y: 424 };

export const WHEEL = { x: 180, y: 548, r: 90, teeth: 8, orbit: 57, slot: 23, core: 25 };
export const BREAK_LIFT = 82;   // 波间原盘整体上移（约 13% 屏高，给行囊条让位）
export const SLOT_COUNT = 5;
export const STEP = (Math.PI * 2) / SLOT_COUNT;

/** 纵深 d∈[0,1]（0=远处山门，1=防线）→ 屏幕 y。近处推进更快，制造逼近感。 */
export function depthY(d: number): number {
  const c = Math.max(-0.1, Math.min(1.05, d));
  return PATH_TOP + (LINE_Y - PATH_TOP) * (0.32 * c + 0.68 * c * c);
}

export function laneX(lane: number, d: number): number {
  return W / 2 + (lane - 1) * (30 + 50 * Math.max(0, d));
}

export function depthScale(d: number): number {
  return 0.42 + 0.58 * Math.max(0, Math.min(1, d));
}

/** 第 i 枚外窍在转角 rot 下的极角（12 点为 -π/2，顺时针递增）。 */
export function slotAngle(i: number, rot: number): number {
  return -Math.PI / 2 + i * STEP + rot;
}

export function slotPos(i: number, rot: number, lift = 0): { x: number; y: number } {
  const a = slotAngle(i, rot);
  return { x: WHEEL.x + Math.cos(a) * WHEEL.orbit, y: WHEEL.y - lift + Math.sin(a) * WHEEL.orbit };
}

/** 当前离 12 点最近的槽位。 */
export function topIndex(rot: number): number {
  const k = Math.round(-rot / STEP);
  return ((k % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
}
