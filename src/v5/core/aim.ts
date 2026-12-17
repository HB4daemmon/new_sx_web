// 出手：三种模式共用的瞄准工具。
//  A  拖动瞄准：墨线画到首撞 + 被撞妖的去向线（直到停下，落崖标「坠」）。
//  A+ 同上 + 软吸：在手指角 ±w 内取模拟最优角，线即显示吸附后的角。
//  B  点妖选碰点：点妖默认正撞，横滑切左切/正撞/右切；按住显示受击妖随后 250ms 轨迹。
import { LAUNCH, ITEMS, type ItemId } from './defs.js';
import { cloneState, evalShot } from './game.js';
import { runShot } from './shot.js';
import type { GameState } from './types.js';

export type AimMode = 'A' | 'A+2' | 'A+3.5' | 'B';
export const AIM_MODES: AimMode[] = ['A', 'A+2', 'A+3.5', 'B'];
export const MAX_ANGLE = 78;
export const assistWidth = (mode: AimMode) => mode === 'A+2' ? 2 : mode === 'A+3.5' ? 3.5 : 0;

export const clampAngle = (a: number) => Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, a));
export const angleTo = (x: number, y: number) => Math.atan2(x - LAUNCH.x, LAUNCH.y - y) * 180 / Math.PI;

export interface Preview {
  angle: number;
  ball: number[];      // 球到首撞的折线
  hitId: number;       // 首撞妖 id（-1 = 打空）
  hit: number[];       // 被撞妖的去向
  fate: 'stay' | 'fall' | 'die';
  kills: number;
}

/** 预览：在克隆上完整模拟（所见即所得），只把首撞路径与被撞妖去向交给界面。window=0.25 为 B 模式的 250ms 轨迹。 */
export function preview(s: GameState, item: ItemId, angle: number, ult = false, window?: number): Preview {
  const c = cloneState(s);
  const { ev, shot } = runShot(c, item, angle, { ult, track: true, trackWindow: window });
  const t = shot.track!;
  if (t.hitId < 0) { const b = shot.balls[0]; t.ball.push(b.x, b.y); }
  return { angle, ball: t.ball, hitId: t.hitId, hit: t.hit, fate: t.hitFate, kills: ev.kills };
}

/** 软吸：手指角 a 附近 ±w（0.5° 一档）取模拟价值最高的角；同价取离手指最近。 */
export function assist(s: GameState, item: ItemId, a: number, w: number, ult = false) {
  if (!w) return clampAngle(a);
  let best = a, bv = -1e9;
  for (let d = -w; d <= w + 1e-9; d += 0.5) {
    const ang = clampAngle(a + d);
    const v = evalShot(s, item, ang, ult).v - Math.abs(d) * 0.01;
    if (v > bv) { bv = v; best = ang; }
  }
  return best;
}

export interface TapOption { monId: number; side: -1 | 0 | 1; angle: number }
/** B 模式：某只妖的左切/正撞/右切三个出手角（碰点在妖身左/中/右）。 */
export function tapAngles(s: GameState, item: ItemId, monId: number): TapOption[] {
  const m = s.mons.find(o => o.id === monId); if (!m) return [];
  const sum = m.r + ITEMS[item].r, d = Math.hypot(m.x - LAUNCH.x, m.y - LAUNCH.y), base = angleTo(m.x, m.y);
  const off = Math.asin(Math.min(0.95, 0.65 * sum / d)) * 180 / Math.PI;
  return ([-1, 0, 1] as const).map(side => ({ monId, side, angle: clampAngle(base + side * off) }));
}
export function tapOptions(s: GameState, item: ItemId): TapOption[] {
  const out: TapOption[] = [];
  for (const m of s.mons) out.push(...tapAngles(s, item, m.id));
  return out;
}
