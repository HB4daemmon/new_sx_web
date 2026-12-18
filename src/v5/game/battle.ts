import {
  assist, clampAngle, currentItem, DT, finishThrow, preview, startThrow, stepShot, tapAngles,
  type Ball, type Fx, type GameState, type Preview, type Shot,
} from '../core/index.js';

export interface Point { x: number; y: number }
export type Mode = 'drag' | 'tap';

// 刚体、墨线、点击判定都共用同一投影。桥头收窄，山门处接近原宽。
export const depth = (y: number) => 0.79 + (y - 80) * 0.00052;
export const project = (x: number, y: number) => ({ x: 196.5 + (x - 196.5) * depth(y), y: 18 + y * 0.96 });

export class Gesture {
  private samples: { time: number; raw: number }[] = [];
  line?: Preview;
  cancel = false;
  cut = 0;

  constructor(readonly pointer: number, readonly start: Point, readonly target?: number) { }

  move(s: GameState, p: Point, ult: boolean, time: number) {
    const dx = p.x - this.start.x, dy = p.y - this.start.y;
    const item = currentItem(s);
    this.cancel = dy > (this.target == null ? 8 : 50) || p.x < 0 || p.x > 393 || p.y > 580;
    if (this.cancel || (this.target == null && Math.hypot(dx, dy) < 12)) {
      this.samples.length = 0;
      this.line = undefined;
      return;
    }
    if (this.target != null) {
      this.cut = dx < -18 ? -1 : dx > 18 ? 1 : 0;
      const option = tapAngles(s, item, this.target)[1 + this.cut];
      if (option) this.line = preview(s, item, option.angle, ult, 0.25);
      return;
    }
    const raw = clampAngle(Math.atan2(dx, -dy) * 180 / Math.PI);
    // 在预览前滤除 80ms 内的微小抖动，快速改向即时响应，松手角始终与屏幕一致。
    this.samples.push({ time, raw });
    while (this.samples.length > 1 && this.samples[1].time <= time - 80) this.samples.shift();
    const older = this.samples[0].raw;
    const angle = assist(s, item, Math.abs(older - raw) < 0.8 ? older : raw, 2, ult);
    this.line = preview(s, item, angle, ult);
  }

  release() {
    return this.cancel ? undefined : this.line?.angle;
  }
}

// 内核坐标向下为正。先用桥面投影求屏幕朝向，法器原图的朝向交给图集修正。
export function flight(o: Ball) {
  const d = depth(o.y);
  const dx = o.shape === 'capsule' ? o.ux : o.vx, dy = o.shape === 'capsule' ? o.uy : o.vy;
  const heading = Math.atan2(dx * d + (o.x - 196.5) * dy * 0.00052, -dy * 0.96);
  const spin = Number.isFinite(o.spin) ? o.spin : 0;
  if (o.shape === 'capsule') return { angle: heading, size: (o.hl + o.r) * 2.25 * d };
  if (o.shape === 'box') return { angle: 0, size: o.r * 2.8 * d };
  const angle = o.item === 'axe' ? spin : o.item === 'thorn' ? spin * 0.6
    : o.item === 'flag' || o.item === 'cone' ? heading : Math.sin(spin) * (o.item === 'bell' ? 0.17 : 0.45);
  return { angle, size: Math.max(39, o.r * 2.6) * d };
}

interface Stamp { event: Fx; age: number }
const advanceTime = 0.32;

export class Battle {
  shot?: Shot;
  private elapsed = 0;
  private budget = 0;
  private freeze = 0;
  private seen = 0;
  private before = new Map<number, Point & { health: number }>();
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
    this.shot = startThrow(this.state, angle, ult);
    this.elapsed = this.budget = this.seen = this.freeze = 0;
    this.combo = this.damage = this.messageTime = 0;
  }

  private snapshot() {
    this.before.clear();
    for (const m of this.state.mons) this.before.set(m.id, { x: m.x, y: m.y, health: m.hp + m.armor });
  }

  private impacts() {
    for (const m of this.state.mons) {
      if ((this.before.get(m.id)?.health ?? 0) > m.hp + m.armor) this.hits.set(m.id, 0.23);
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
    for (const f of this.effects) f.age += dt;
    this.effects = this.effects.filter(f => f.age < 0.58);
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
      const alive = stepShot(sh);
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
