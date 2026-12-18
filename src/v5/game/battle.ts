import {
  clampAngle, currentItem, DT, finishThrow, LAUNCH, MON, startThrow, stepShot, tapAngles,
  type Ball, type Fx, type GameState, type Shot,
} from '../core/index.js';
import { quickLine, shields, type AimRequest, type Line } from './aim.js';

export interface Point { x: number; y: number }
export type Mode = 'drag' | 'tap';

// 桥面单应投影。远端 (y=80) 宽度为原来的 72%，近端 (y=520) 约 108%。
const k = 0.00076, vertical = 0.6, center = LAUNCH.x;
export const depth = (y: number) => 0.72 / (1 - (y - 80) * k);
export const project = (x: number, y: number) => ({
  x: center + (x - center) * depth(y), y: 100 + (y - 80) * vertical * depth(y) / 0.72,
});
export function unproject(x: number, y: number) {
  const py = 80 + (y - 100) / (vertical + (y - 100) * k);
  return { x: center + (x - center) / depth(py), y: py };
}
export const rowHeight = (y: number, h: number) => project(center, y + h / 2).y - project(center, y - h / 2).y;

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
    this.cancel = dy > (this.target == null ? 8 : 50) || p.x < 0 || p.x > 393 || p.y > 580;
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

// 内核坐标向下为正。先用桥面投影求屏幕朝向，法器原图的朝向交给图集修正。
export function flight(o: Ball, at: Point = o) {
  const d = depth(at.y);
  const dx = o.shape === 'capsule' ? o.ux : o.vx, dy = o.shape === 'capsule' ? o.uy : o.vy;
  const heading = Math.atan2(dx + (at.x - center) * dy * k * d / 0.72, -dy * vertical * d / 0.72 ** 2);
  const spin = Number.isFinite(o.spin) ? o.spin : 0;
  if (o.shape === 'capsule') return { angle: heading, size: (o.hl + o.r) * 2.25 * d };
  if (o.shape === 'box') return { angle: 0, size: o.r * 2.8 * d };
  const angle = o.item === 'axe' ? spin : o.item === 'thorn' ? spin * 0.6
    : o.item === 'flag' || o.item === 'cone' ? heading : Math.sin(spin) * (o.item === 'bell' ? 0.17 : 0.45);
  return { angle, size: Math.max(39, o.r * 2.6) * d };
}

interface Stamp { event: Fx | (Point & { k: 'blocked' }); age: number }
const advanceTime = 0.32;

export class Battle {
  shot?: Shot;
  private elapsed = 0;
  private budget = 0;
  private freeze = 0;
  private seen = 0;
  private before = new Map<number, Point & { health: number; layers: number; last: number }>();
  private warned = false;
  lost: { ball: Ball; age: number }[] = [];
  private previousBalls = new Map<number, Point>();
  private walk = 0;
  private hits = new Map<number, number>();
  effects: Stamp[] = [];
  fading: { index: number; tile: number; age: number }[] = [];
  shake = 0;
  combo = 0;
  damage = 0;
  messageTime = 0;
  constructor(readonly state: GameState) { }

  get busy() { return !!this.shot || this.walk > 0; }
  get walking() { return this.walk > 0; }
  get fadeTime() { return advanceTime; }
  squash(id: number) { return this.hits.get(id) ?? 0; }

  position(o: Point & { id: number }, ball = false) {
    const from = (ball ? this.previousBalls : this.before).get(o.id);
    const t = this.walk ? 1 - (this.walk / advanceTime) ** 2 : Math.min(this.budget / DT, 1);
    if (!from) return this.walk ? { x: o.x, y: o.y - (1 - t) * 32 } : o;
    return { x: from.x + (o.x - from.x) * t, y: from.y + (o.y - from.y) * t };
  }

  fire(angle: number, ult: boolean) {
    if (this.busy || this.state.result !== 'play') return;
    this.warned = false;
    this.shot = startThrow(this.state, angle, ult);
    this.elapsed = this.budget = this.seen = this.freeze = 0;
    this.combo = this.damage = this.messageTime = 0;
  }

  private snapshot() {
    this.before.clear();
    for (const m of this.state.mons) this.before.set(m.id, { x: m.x, y: m.y, health: m.hp + m.armor, layers: shields(m), last: m.last });
  }

  private impacts() {
    for (const m of this.state.mons) {
      const prev = this.before.get(m.id);
      if (!prev) continue;
      if (prev.health > m.hp + m.armor) this.hits.set(m.id, 0.23);
      // 王破甲有内核事件。普通石傀的石皮损伤只有生命值变化。
      if (m.kind === 'golem' && !MON.golem.armor && prev.layers > shields(m)) {
        for (let i = shields(m); i < prev.layers; i++) {
          this.effects.push({ event: { k: 'armor', x: m.x, y: m.y, t: 0 }, age: -0.1 * (i - shields(m)) });
        }
      }
      if (!this.warned && prev.layers && prev.last !== 1 && m.last === 1 && !this.shot?.balls[0].heavy && prev.layers === shields(m)) {
        this.warned = true;
        this.effects.push({ event: { k: 'blocked', x: m.x, y: m.y }, age: 0 });
      }
    }
  }

  private collect(events: Fx[]) {
    for (const event of events) {
      this.effects.push({ event, age: 0 });
      if (['collapse', 'boom', 'smash', 'ring'].includes(event.k)) this.shake = 0.15;
    }
  }

  tick(dt: number) {
    this.shake = Math.max(0, this.shake - dt);
    this.messageTime = Math.max(0, this.messageTime - dt);
    for (const f of this.fading) f.age += dt;
    this.fading = this.fading.filter(f => f.age < advanceTime);
    for (const f of this.lost) f.age += dt;
    this.lost = this.lost.filter(f => f.age < 0.45);
    for (const f of this.effects) f.age += dt;
    this.effects = this.effects.filter(f => f.age < (f.event.k === 'blocked' ? 1.05 : 0.58));
    for (const [id, time] of this.hits) {
      if (time < dt) this.hits.delete(id);
      else this.hits.set(id, time - dt);
    }
    if (this.walk) {
      this.walk = Math.max(0, this.walk - dt);
      if (!this.walk) this.before.clear();
      return;
    }
    const sh = this.shot;
    if (!sh) return;
    const s = this.state;
    this.elapsed += dt;
    const hold = Math.min(dt, this.freeze);
    this.freeze -= hold;
    if (this.freeze > 0 && this.elapsed < 1.6) return;
    const rate = sh.t < s.tune.ffT ? 1 : s.tune.ffRate;
    this.budget += (dt - hold) * rate;
    // 长尾在 1.6s 后跑完剩余固定步，不丢弃碰撞或回合结束事件。
    while (this.budget >= DT || this.elapsed >= 1.6) {
      this.snapshot();
      for (const b of sh.balls) this.previousBalls.set(b.id, { x: b.x, y: b.y });
      const first = sh.ev.firstHitId;
      const lost = sh.ev.lostBalls;
      const alive = stepShot(sh);
      if (sh.ev.lostBalls > lost) this.lost.push({ ball: { ...sh.balls[0] }, age: 0 });
      this.budget -= DT;
      this.impacts();
      if (first < 0 && sh.ev.firstHitId >= 0) {
        this.hits.set(sh.ev.firstHitId, 0.23);
        this.freeze = 0.047;
        this.shake = 0.12;
      }
      if (!alive) {
        this.snapshot();
        const gate = s.gate, kills = s.kills - sh.ev.kills;
        const tiles = s.grid.t.slice();
        finishThrow(s, sh);
        tiles.forEach((tile, index) => {
          if (tile && !s.grid.t[index]) this.fading.push({ index, tile, age: 0 });
        });
        this.impacts();
        this.collect(sh.fx.slice(this.seen));
        if ('turnFx' in s && Array.isArray(s.turnFx)) this.collect(s.turnFx);
        this.combo = s.kills - kills;
        this.damage = gate - s.gate;
        this.messageTime = 0.95;
        this.walk = advanceTime;
        this.shot = undefined;
        this.previousBalls.clear();
        return;
      }
      if (sh.fx.length > this.seen) {
        this.collect(sh.fx.slice(this.seen));
        this.seen = sh.fx.length;
      }
      if (this.freeze && this.elapsed < 1.6) break;
    }
  }
}
