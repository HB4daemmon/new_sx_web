import {
  assist, cloneState, currentItem, ITEMS, LAUNCH, MON, runShot,
  type GameState, type Mon, type Preview,
} from '../core/index.js';

export interface Line extends Preview { brokenShields?: number[] }
export interface AimRequest { state: GameState; raw: number; ult: boolean; tap: boolean; snap: boolean }

// 石傀的石皮是固定减伤，显示还能承受几次撞击。王的甲则是独立的层数。
export function shields(m: Mon) {
  return m.kind === 'golem' && !MON.golem.armor ? Math.max(0, m.hp) : m.armor;
}

// 移动期间只求第一段射线。不克隆局面、不跑固定步长；反弹、连撞和结局由停手后的内核补齐。
export function quickLine(s: GameState, angle: number): Line {
  const item = ITEMS[currentItem(s)], a = angle * Math.PI / 180;
  const ux = Math.sin(a), uy = -Math.cos(a), { x, y } = LAUNCH, { x0, x1, y0 } = s.bridge;
  const half = item.hl ?? 0;
  let distance = Math.min((y - y0 - item.r) / -uy,
    ((ux < 0 ? x - x0 : x1 - x) - item.r) / Math.abs(ux)) - half;
  let target: Mon | undefined;
  function contact(p: { x: number; y: number; r: number }, m?: Mon) {
    const dx = p.x - x, dy = p.y - y, along = dx * ux + dy * uy;
    const offset = dx * uy - dy * ux, radius = p.r + item.r;
    if (along < 0 || Math.abs(offset) >= radius) return;
    const d = Math.max(0, along - Math.sqrt(radius * radius - offset * offset) - half);
    if (d < distance) { distance = d; target = m; }
  }
  for (const p of s.props) if (p.ttl > 0 && p.kind !== 'flag') contact(p);
  for (const m of s.mons) if (!m.under && !m.dead) contact(m, m);
  const bx = x + ux * distance, by = y + uy * distance;
  const hit: number[] = [];
  if (target && !MON[target.kind].air && (!item.trigger || item.trigger === 'blast')) {
    let dx = target.x - bx, dy = target.y - by;
    if (item.pierce) {
      const sign = dx * -uy + dy * ux >= 0 ? 1 : -1;
      dx = -uy * sign; dy = ux * sign;
    }
    const length = (shields(target) ? 8 : 40) / (Math.hypot(dx, dy) || 1);
    hit.push(target.x, target.y, target.x + dx * length, target.y + dy * length);
  }
  return { angle, ball: [x, y, bx, by], hitId: target?.id ?? -1, hit, fate: 'stay', kills: 0 };
}

export function fullLine({ state, raw, ult, tap, snap }: AimRequest): Line {
  const item = currentItem(state);
  const angle = snap && !tap ? assist(state, item, raw, 2, ult) : raw;
  const copy = cloneState(state);
  // 保留引用，以便 endShot 清除阵亡棋子后仍能区分石皮被打碎和整只坠崖。
  const armored = copy.mons.filter(shields).map(m => ({ m, count: shields(m) }));
  const { ev, shot } = runShot(copy, item, angle, { ult, track: true, trackWindow: tap ? 0.25 : undefined });
  const t = shot.track!;
  if (t.hitId < 0) t.ball.push(shot.balls[0].x, shot.balls[0].y);
  return {
    angle, ball: t.ball, hitId: t.hitId, hit: t.hit, fate: t.hitFate, kills: ev.kills,
    brokenShields: armored.filter(({ m, count }) => shields(m) < count).map(({ m }) => m.id),
  };
}
