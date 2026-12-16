import { wrapSlot, type SlotIndex } from '../core/slots.js';
import { SLOT_STEP } from '../ui/layout.js';
import type { Point } from './components/index.js';

/** Clockwise in screen space advances toward the previous slot in the core. */
function turn(top: SlotIndex, teeth: number, reversed = false) {
  return teeth ? { op: 'drag' as const, dir: teeth > 0 ? 1 as const : -1 as const, teethPassed: Math.abs(teeth),
    targetSlotIdx: wrapSlot(top + teeth), reversed } : null;
}

export function turnTo(top: SlotIndex, slot: SlotIndex) {
  return turn(top, wrapSlot(slot - top + 2) - 2);
}

/** A thumb swipe tracks the top edge, even when it crosses the hub. A curved trace follows the rim. */
export class WheelGesture {
  readonly kind = 'wheel';
  angle = 0;
  private arc = 0;
  get detent() { return Math.sign(this.angle) * Math.round(Math.abs(this.angle) / SLOT_STEP); }
  private mode: 'swipe' | 'rim' | undefined;
  private direction = 0;
  private reversed = false;
  private previous: Point;
  private samples: { angle: number; time: number }[];
  private readonly radius: number;

  constructor(private top: SlotIndex, private center: Point, private start: Point, time: number) {
    this.previous = start;
    this.radius = Math.hypot(start.x - center.x, start.y - center.y);
    this.samples = [{ angle: 0, time }];
  }

  move(p: Point, time: number) {
    const dx = p.x - this.start.x, dy = p.y - this.start.y;
    const x = p.x - this.center.x, y = p.y - this.center.y;
    const a = this.previous.x - this.center.x, b = this.previous.y - this.center.y;
    this.previous = p;
    const before = this.angle, previousTooth = this.detent;
    const arcStep = Math.atan2(a * y - b * x, a * x + b * y);
    this.arc += arcStep;
    if (!this.mode) this.mode = this.radius < 34 || Math.abs(dx) > Math.abs(dy) * 1.35 ? 'swipe' : 'rim';
    // A genuine arc starting at twelve or six initially looks horizontal. Switch only
    // once it bends around the hub, never on a chord through the middle.
    // A lower-rim trace bends the opposite way to a straight thumb swipe. Recognize
    // a sustained curve before it crosses the first detent, even across six o’clock.
    const followsRim = Math.abs(this.arc) > .32 && Math.abs(Math.hypot(x, y) - this.radius) < 3 &&
      Math.abs(dy) > 3 && Math.abs(arcStep) < .3;
    const curved = this.mode === 'swipe' && this.radius >= 34 && (followsRim || (Math.abs(dy) > 15 &&
      Math.abs(dy) > Math.abs(dx) * .29 && Math.abs(Math.hypot(x, y) - this.radius) < 14 && Math.abs(this.arc) < 1.75));
    if (curved) {
      this.mode = 'rim';
      this.direction = 0;
      this.samples = [];
    }
    this.angle = this.mode === 'swipe' ? dx / 76 : this.arc;
    const delta = this.angle - before;
    if (Math.abs(delta) > .045) {
      if (this.direction && this.direction !== Math.sign(delta)) this.reversed = true;
      this.direction = Math.sign(delta);
    }
    this.samples.push({ angle: this.angle, time });
    while (this.samples.length > 2 && this.samples[1].time < time - 85) this.samples.shift();
    return previousTooth !== this.detent;
  }

  release(time: number) {
    let teeth = this.detent;
    if (!teeth) {
      // Include time spent stationary before lifting, to cancel a flick after a pause.
      const first = this.samples.find(sample => sample.time >= time - 100);
      const velocity = first ? (this.angle - first.angle) / Math.max(16, time - first.time) : 0;
      if (Math.abs(this.angle) >= .16 && Math.abs(velocity) >= .0045 &&
          Math.sign(velocity) === Math.sign(this.angle)) teeth = Math.sign(velocity);
    }
    return turn(this.top, -teeth, this.reversed);
  }
}
