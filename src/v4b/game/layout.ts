import type { Viewport } from '../platform/types.js';
import { makeLayout, slotAngle, W } from '../ui/layout.js';
import { M } from '../ui/theme.js';
import type { Box, Point } from './components/index.js';

export function makeStage(view: Viewport) {
  const scale = W / view.width;
  const height = Math.round(view.height * scale);
  const sy = height / view.height;
  const left = Math.max(0, view.safeArea.left * scale) + M.gutter;
  const right = Math.min(W, view.safeArea.right * scale) - M.gutter;
  const top = Math.max(0, view.safeArea.top, view.capsule?.bottom ?? 0) * sy + M.gutter;
  const bottom = Math.min(height, view.safeArea.bottom * sy) - M.gutter;
  const safe: Box = { x: left, y: top, w: right - left, h: bottom - top };
  const layout = makeLayout(height);
  const wheelY = bottom - 104;
  const s = Math.min(1, safe.w / 320, safe.h / 560);
  Object.assign(layout, {
    cx: (left + right) / 2, wheelY, gearR: 95 * s, toothR: 104 * s,
    ringR: 61 * s, slotR: 25 * s, danR: 23 * s,
    lineY: wheelY - 115 * s, horizonY: top + (bottom - top) * .17,
    heroX: left + 53 * s, heroY: wheelY - 48 * s,
  });
  return { width: W, height, safe, bottom, layout };
}

export type Stage = ReturnType<typeof makeStage>;
export function pointOnWheel(stage: Stage, rotation: number, index: number, lift: number): Point {
  const a = slotAngle(rotation, index);
  return { x: stage.layout.cx + stage.layout.ringR * Math.cos(a),
    y: stage.layout.wheelY - lift + stage.layout.ringR * Math.sin(a) };
}
