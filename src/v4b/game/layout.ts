import type { Viewport } from '../platform/types.js';
import { slotAngle, type Layout } from '../ui/layout.js';
import { M } from '../ui/theme.js';
import type { Box, Point } from './components/index.js';

const DESIGN_WIDTH = 393;

/** Author scene geometry once at the 393 px reference; the root scales it uniformly to the logical viewport. */
export function makeStage(view: Viewport) {
  const logicalWidth = Math.min(430, Math.max(375, view.width));
  const u = logicalWidth / DESIGN_WIDTH;
  const stretch = Math.max(1, logicalWidth / view.width);
  const logicalHeight = view.height * stretch;
  const height = logicalHeight / u;
  const inset = Math.max(0, (view.width - logicalWidth) / 2);
  const left = Math.max(0, (view.safeArea.left - inset) * stretch / u) + M.gutter;
  const right = Math.min(DESIGN_WIDTH, (view.safeArea.right - inset) * stretch / u) - M.gutter;
  const top = Math.max(0, view.safeArea.top, view.capsule?.bottom ?? 0) * stretch / u + M.gutter;
  const bottom = Math.min(height, view.safeArea.bottom * stretch / u) - M.gutter;
  const safe: Box = { x: left, y: top, w: right - left, h: bottom - top };
  const wheelY = bottom - 112;
  const layout: Layout = {
    H: height, cx: (left + right) / 2, wheelY, gearR: 56, toothR: 61, ringR: 79, slotR: 36, danR: 30,
    lineY: wheelY - 183, horizonY: top + Math.max(142, (bottom - top) * .255), s0: .41, laneGap: 118,
    heroX: left + 55, heroY: wheelY - 113, bg: { x: 0, y: 0, w: DESIGN_WIDTH, h: height },
  };
  return { width: DESIGN_WIDTH, height, safe, bottom, layout, u, logicalWidth, logicalHeight, inset };
}

export type Stage = ReturnType<typeof makeStage>;
export function pointOnWheel(stage: Stage, rotation: number, index: number, lift: number): Point {
  const a = slotAngle(rotation, index);
  return { x: stage.layout.cx + stage.layout.ringR * Math.cos(a),
    y: stage.layout.wheelY - lift + stage.layout.ringR * Math.sin(a) };
}
