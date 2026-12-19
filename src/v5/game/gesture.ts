import { clampAngle, currentItem, LAUNCH, tapAngles, type GameState } from '../core/index.js';
import { quickLine, type AimRequest, type Line } from './aim.js';
import { project, unproject, type Point } from './battle.js';

export class Gesture {
  private point: Point;
  private dirty = true;
  private changed = 0;
  private requested = false;
  private raw?: number;
  line?: Line;
  cancel = false;
  cut = 0;

  constructor(readonly pointer: number, readonly start: Point, readonly target?: number) {
    this.point = start;
  }

  move(p: Point) {
    if (this.point.x === p.x && this.point.y === p.y) return;
    this.point = p;
    this.dirty = true;
  }

  private direction(s: GameState) {
    const p = this.point, dx = p.x - this.start.x, dy = p.y - this.start.y;
    this.cancel = dy > (this.target == null ? 8 : 50) || p.x < 0 || p.x > 393 || p.y > Math.max(580, this.start.y);
    if (this.cancel || (this.target == null && Math.hypot(dx, dy) < 12)) return;
    if (this.target != null) {
      this.cut = dx < -18 ? -1 : dx > 18 ? 1 : 0;
      return tapAngles(s, currentItem(s), this.target)[1 + this.cut]?.angle;
    }
    // 拖动可以从任意位置起手，先把屏幕位移平移到发射点，再反投影。
    const from = project(LAUNCH.x, LAUNCH.y);
    const to = unproject(from.x + dx, from.y + dy);
    return clampAngle(Math.atan2(to.x - LAUNCH.x, LAUNCH.y - to.y) * 180 / Math.PI);
  }

  frame(s: GameState, now: number, ult: boolean, snap: boolean, request: (q: AimRequest, line: Line) => void) {
    if (this.dirty) {
      this.dirty = false;
      const raw = this.direction(s);
      if (this.raw !== raw) {
        this.raw = raw;
        this.changed = now;
        this.requested = false;
        this.line = raw == null ? undefined : quickLine(s, raw);
      }
    }
    if (!this.requested && this.line && this.raw != null && now - this.changed >= 80) {
      this.requested = true;
      request({ state: s, raw: this.raw, ult, tap: this.target != null, snap }, this.line);
    }
  }

  release(s: GameState) {
    const angle = this.dirty ? this.direction(s) : this.raw;
    return this.cancel ? undefined : angle === this.raw ? this.line?.angle : angle;
  }
}
