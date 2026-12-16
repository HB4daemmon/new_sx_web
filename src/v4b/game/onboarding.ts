// 首局上手：战斗操作提示的选择顺序，以及第 1 步的拇指滑动示意。
import type { Container, Graphics } from 'pixi.js';
import type { Run } from '../core/run.js';
import { WHEEL_PHYSICS } from '../core/slots.js';
import type { Layout } from '../ui/layout.js';
import { C } from '../ui/theme.js';
import { ink, type Point } from './components/index.js';
import { COPY } from './copy.js';

/** Seconds the opening banner owns the hint line. */
const HELP_DELAY = 2.3;

/** The very first fight of the very first run: the only place the wheel itself is taught. */
export const isOpeningLesson = (run: Run) => run.state.isFirstRunCurated && run.currentNode?.step === 1;

/** Any turn of the wheel (drag or tap-to-turn) is logged as a `drag` command. */
export const hasRotated = (run: Run) => run.state.commandLog.some(entry => entry.command.op === 'drag');

/**
 * The one operation hint shown above the wheel.
 * 首局第 1 步按顺序解锁：先只教拨盘，拨过一次才放行红封，丹田满了再教丹田。
 * 第二趟起不再出现拨盘、聚灵这类入门提示。
 */
export function battleHelp(run: Run, clock: number): string {
  const battle = run.battle;
  if (!battle || clock < HELP_DELAY) return '';
  const { wheel } = battle;
  const hints = COPY.hints;
  const opening = isOpeningLesson(run);
  if (opening && !hasRotated(run)) return hints.rotate;
  if (battle.breakWindow) return wheel.puzzleLockActive ? hints.breakTap : hints.breakWindow;
  // 雷骨五层起随时能劈：只在头一战和攒满时提醒，不让这句话常驻。
  if (wheel.canUseUltimate && wheel.usesMomentum) {
    if (run.currentNode?.step === 1 || wheel.leiguMomentum >= WHEEL_PHYSICS.LEIGU_MOMENTUM_CAP) return hints.leiguStrike;
  } else if (wheel.canUseUltimate) return hints.dantian;
  if (wheel.pipePending && !wheel.puzzleLockActive) return hints.sanxiuPour;
  if (wheel.slots.some(slot => wheel.canRelease(slot.index))) return hints.manual;
  if (opening) return clock < 17 ? hints.sanxiuDraw : '';
  // 换了道体的那一趟，头一战先讲一句它怎么玩。
  if (run.currentNode?.step === 1 && clock < 14) return COPY.bodies[run.state.bodyId].hint;
  return run.currentNode?.id === 'n2b_bannerHunt' && clock < 11 ? hints.lock : '';
}

const demos = new WeakMap<Container, Graphics>();
const SWIPE_FROM = -.12 * Math.PI, SWIPE_TO = -.5 * Math.PI, SWIPE_SECONDS = 1.5;

/**
 * 首局第 1 步的拇指示意：一枚黏土小圆点沿玉轮外齿从右侧滑到顶位，循环播放，拨过一次即撤。
 * 只用实心圆点和轨迹点，不描边、不发光。前 6 秒完整显示，之后压淡。
 */
export function swipeDemo(layer: Container, show: boolean, center: Point, L: Layout, clock: number) {
  let g = demos.get(layer);
  if (!show) {
    if (g && !g.destroyed) g.destroy();
    demos.delete(layer);
    return;
  }
  if (!g || g.destroyed) {
    g = layer.addChild(ink());
    demos.set(layer, g);
  }
  // The rim of the slot ring: inside the wheel's touch area, clear of the art icons.
  const radius = L.ringR + L.slotR - 6;
  const at = (t: number) => {
    const a = SWIPE_FROM + (SWIPE_TO - SWIPE_FROM) * t;
    return { x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) };
  };
  const phase = clock % SWIPE_SECONDS / SWIPE_SECONDS;
  // Press, glide, lift: the finger rests at both ends so the direction reads at a glance.
  const glide = Math.min(1, Math.max(0, (phase - .12) / .6));
  const eased = glide * glide * (3 - 2 * glide);
  const fade = Math.min(1, phase / .1, (1 - phase) / .18) * (clock < 6 ? 1 : .6);
  g.clear();
  for (let i = 0; i <= 6; i++) {
    const p = at(i / 6);
    g.circle(p.x, p.y, i === 6 ? 4.5 : 2.6).fill({ color: C.paperHi, alpha: (i / 6 <= eased ? .2 : .5) * fade });
  }
  for (let i = 3; i >= 1; i--) {
    const p = at(Math.max(0, eased - i * .07));
    g.circle(p.x, p.y, 9 - i * 1.8).fill({ color: C.gold, alpha: (.5 - i * .12) * fade });
  }
  const thumb = at(eased);
  const press = phase < .12 ? 1 + .25 * (1 - phase / .12) : 1;
  g.circle(thumb.x + 1.5, thumb.y + 3, 11 * press).fill({ color: C.ink, alpha: .3 * fade })
    .circle(thumb.x, thumb.y, 11 * press).fill({ color: C.paper, alpha: fade })
    .circle(thumb.x - 3, thumb.y - 3.5, 4).fill({ color: C.paperHi, alpha: .9 * fade });
}
