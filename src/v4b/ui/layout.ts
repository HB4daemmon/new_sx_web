// Screen geometry for the 9:16+ portrait stage: perspective projection of the 3-lane mountain path and wheel placement.
export const W = 360;

export interface Layout {
  H: number; cx: number;
  wheelY: number; gearR: number; toothR: number; ringR: number; slotR: number; danR: number;
  lineY: number; horizonY: number; s0: number; laneGap: number;
  heroX: number; heroY: number;
  bg: { x: number; y: number; w: number; h: number };
}

export function makeLayout(H: number): Layout {
  const wheelY = H - 106;
  const bgScale = Math.max(W / 720, H / 1080);
  const bw = 720 * bgScale, bh = 1080 * bgScale;
  return {
    H, cx: W / 2,
    wheelY, gearR: 95, toothR: 104, ringR: 60, slotR: 25, danR: 23,
    lineY: wheelY - 112, horizonY: bh * .31, s0: .67, laneGap: 108,
    heroX: 52, heroY: wheelY - 56,
    bg: { x: (W - bw) / 2, y: 0, w: bw, h: bh },
  };
}

/** World (lane 0..2, z 0 far → 1 gate) to screen. A distant step spans fewer pixels.
 *  Sprite scale stays linear in screen y, matching the painted ground perspective. */
const DEPTH_POW = 1.06;
export function project(L: Layout, lane: number, z: number) {
  const t = Math.pow(Math.max(0, Math.min(1, z)), DEPTH_POW);
  const s = L.s0 + (1 - L.s0) * t;
  // Keep the three lanes a full body apart even at the painted arch: only a light gather remains.
  const spread = s - .04 * (1 - t) ** 2;
  return { x: L.cx + (lane - 1) * L.laneGap * spread, y: L.horizonY + (L.lineY - L.horizonY) * t, s };
}

/** Inverse of project's y for hit-testing taps on the battlefield. */
export function unprojectZ(L: Layout, y: number) {
  const t = Math.max(0, Math.min(1, (y - L.horizonY) / (L.lineY - L.horizonY)));
  return Math.pow(t, 1 / DEPTH_POW);
}

export const SLOT_STEP = (Math.PI * 2) / 5;
/** Screen angle of slot i for wheel rotation `rot` (radians, clockwise). Slot at -PI/2 is the 12 o'clock gold frame. */
export const slotAngle = (rot: number, i: number) => rot + i * SLOT_STEP - Math.PI / 2;
export const topIndexOf = (rot: number) => ((Math.round(-rot / SLOT_STEP) % 5) + 5) % 5;
