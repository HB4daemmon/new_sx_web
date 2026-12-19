import type { Graphics } from 'pixi.js';
import { COPY } from '../content/copy.js';
import { GONGFA, LAUNCH, type GameState } from '../core/index.js';
import { shields } from './aim.js';
import { project, type Gesture, type Mode } from './battle.js';
import { C } from './components/theme.js';

export type Lesson = 'throw' | 'armor' | undefined;
export function lessonFor(id: string, cleared: boolean): Lesson {
  if (!cleared) return id === 'c1-01' ? 'throw' : id === 'c1-03' ? 'armor' : undefined;
}

// 单条提示，手指操作优先于教学。第三关直到真正碎甲才撤下借妖撞的提示。
export function battleHelp(s: GameState, lesson: Lesson, mode: Mode, armed: boolean, gesture?: Gesture) {
  const h = COPY.hints;
  if (gesture?.cancel) return h.cancel;
  if (gesture?.target != null) return h.cuts[gesture.cut + 1] + ' · ' + h.down;
  if (gesture) {
    if (lesson === 'armor' && gesture.line?.brokenShields?.length) return h.confirm;
    if (lesson === 'armor' && !s.throws) return h.aim;
    return h.release + ' · ' + h.down;
  }
  if (armed) return GONGFA[s.gongfa].ultDesc;
  if (lesson === 'throw') {
    if (!s.throws) return mode === 'tap' ? h.tap : h.drag;
    if (!s.falls) return h.cliff;
  }
  if (lesson === 'armor') {
    const golem = s.mons.find(m => m.kind === 'golem' && shields(m) && !m.dead);
    if (golem && golem.hp < golem.maxHp) return h.impact;
    if (golem && s.mons.some(m => m.kind === 'crow' && !m.dead)) return h.armor;
  }
  return '';
}

// V4 首局的按下、滑动、抬起示意。方向取自首关坠崖和第三关破甲夹具。
export function swipeDemo(g: Graphics, s: GameState, lesson: Lesson, mode: Mode, clock: number) {
  const start = project(LAUNCH.x, LAUNCH.y), end = project(LAUNCH.x + (lesson === 'armor' ? 26 : -12), LAUNCH.y - 132);
  const crow = s.mons.find(m => m.kind === 'crow' && !m.under);
  const tap = mode === 'tap' && crow ? project(crow.x, crow.y) : undefined;
  const at = (t: number) => tap ? { x: tap.x + t * 30, y: tap.y - 6 }
    : { x: start.x + (end.x - start.x) * t, y: 409 + (end.y - start.y) * t * .67 };
  const phase = clock % 1.5 / 1.5;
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
