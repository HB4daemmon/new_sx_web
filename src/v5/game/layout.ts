import { W, H } from '../core/index.js';
import type { Viewport } from '../platform/types.js';

// 场景、战场投影和墨线共用 393 × 659 的逻辑坐标，胶囊下方等比居中。
export function makeStage(view: Viewport) {
  const { left, right, bottom, top } = view.safeArea;
  const y = Math.max(top, view.capsule?.bottom ?? 0);
  const scale = Math.max(.01, Math.min((right - left) / W, (bottom - y) / H));
  const safe = { x: (left + right - W * scale) / 2, y: (y + bottom - H * scale) / 2, w: W * scale, h: H * scale };
  return { width: view.width, height: view.height, safe, scale };
}
export type Stage = ReturnType<typeof makeStage>;
