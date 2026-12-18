import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { currentItem, cx, cy, H, LAUNCH, MON, nextItem, W, type Preview } from '../core/index.js';
import { Battle, depth, flight, project, type Gesture } from '../game/battle.js';
import { Atlas, box, cream, ink, paper } from './art.js';
import { bridge, intactHp, tile, tileNames, vista } from './landscape.js';

export class View {
  private background = new Sprite();
  private world = new Container();
  private objects = new Container();
  private lines = new Graphics();
  readonly atlas = new Atlas();
  private pool: Sprite[] = [];
  private used = 0;
  private stamps = new Map<string, Texture>();
  private key = '';

  async init(canvas: HTMLCanvasElement, draw: (dt: number) => void) {
    await this.atlas.load();
    const app = new Application();
    await app.init({ canvas, width: W, height: H, resolution: Math.min(2, window.devicePixelRatio || 1), preference: 'webgl', antialias: false, background: 0x163c41 });
    app.stage.addChild(this.world);
    this.world.addChild(this.background, this.objects, this.lines);
    app.ticker.add(t => draw(t.elapsedMS / 1000));
  }

  private backdrop(key: string, make: () => Texture) {
    if (this.key === key) return;
    if (this.key) this.background.texture.destroy(true);
    this.key = key;
    this.background.texture = make();
    this.background.width = W; this.background.height = H;
  }

  private put(frame: string | Texture, x: number, y: number, size: number, angle = 0, alpha = 1) {
    const i = this.used++;
    const sprite = this.pool[i] ??= this.objects.addChild(new Sprite());
    sprite.visible = true;
    sprite.texture = typeof frame === 'string' ? this.atlas.get(frame) : frame;
    const art = typeof frame === 'string' ? this.atlas.info(frame) : undefined;
    const pawn = typeof frame === 'string' && frame.startsWith('mon/');
    sprite.anchor.set(art?.anchor?.x ?? 0.5, art?.anchor?.y ?? (pawn ? 2 / 3 : 0.5));
    sprite.position.set(x, y);
    const { width, height } = sprite.texture;
    sprite.scale.set(size / Math.max(width, height));
    if (art?.facing === 'right') angle -= Math.PI / 2;
    sprite.rotation = angle; sprite.alpha = alpha;
    return sprite;
  }

  private mark(word: string, x: number, y: number, alpha = 1) {
    let frame = this.stamps.get(word);
    if (!frame) {
      frame = paper(40, 40, g => {
        box(g, 3, 3, 34, 34, 8, word === '坠' ? ink : '#ab3a1f');
        g.fillStyle = cream; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, 20, 21);
      });
      this.stamps.set(word, frame);
    }
    this.put(frame, Math.max(17, Math.min(W - 17, x)), Math.max(82, y), 29, -0.1, alpha);
  }

  private aim(p: Preview) {
    const stroke = (list: number[], color: number, dash: boolean) => {
      if (list.length < 4) return;
      let prev = project(list[0], list[1]);
      let distance = dash ? 28 : 0;
      for (let i = 2; i < list.length; i += 2) {
        const q = project(list[i], list[i + 1]);
        const dx = q.x - prev.x, dy = q.y - prev.y, len = Math.hypot(dx, dy);
        if (dash) {
          while (distance < len) {
            this.lines.circle(prev.x + dx * distance / len, prev.y + dy * distance / len, 2.6).fill(color);
            distance += 10;
          }
          distance -= len;
        } else this.lines.moveTo(prev.x, prev.y).lineTo(q.x, q.y);
        prev = q;
      }
      if (!dash) this.lines.stroke({ color, width: 3, cap: 'round' });
      else this.lines.circle(prev.x, prev.y, 5).fill(color);
    };
    stroke(p.ball, 0x16393d, true); stroke(p.hit, 0xb4311f, false);
    const n = p.hit.length;
    if (n && p.fate !== 'stay') {
      const end = project(p.hit[n - 2], p.hit[n - 1]);
      if (p.fate === 'fall') {
        // 缺口旁侧标注，避免把字贴在上一段完好的岩壁上。桥心空洞留出轨迹终点。
        const side = end.x < 105 ? -1 : end.x > W - 105 ? 1 : 0;
        this.mark('坠', end.x + side * 26, end.y - (side ? 0 : 20));
      } else this.mark('碎', end.x, end.y - 41);
    }
  }

  private ttl(value: number, x: number, y: number) {
    if (!(value > 0 && value < 100)) return;
    const key = 'ttl' + value;
    let tex = this.stamps.get(key);
    if (!tex) {
      tex = paper(16, 16, g => {
        box(g, 0, 0, 16, 16, 6, value === 1 ? '#913321' : '#1a403e');
        g.fillStyle = cream; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.fillText(String(value), 8, 12);
      });
      this.stamps.set(key, tex);
    }
    this.put(tex, x, y, 14);
  }

  private ground(b: Battle, time: number) {
    const s = b.state, grid = s.grid;
    const paint = (type: number, i: number, fade = 1) => {
      const y = cy(s, Math.floor(i / grid.cols)), p = project(cx(s, i % grid.cols), y);
      const name = 'tile/' + tileNames[type];
      let frame = this.stamps.get(name);
      if (!frame) {
        frame = this.atlas.has(name) ? this.atlas.get(name) : paper(36, 36, g => tile(g, type));
        this.stamps.set(name, frame);
      }
      const w = grid.cw * depth(y), h = grid.ch * 0.96;
      const sprite = this.put(frame, p.x, p.y, w, 0, fade);
      sprite.width = w;
      sprite.height = h * (type === 3 ? 1.17 + 0.08 * Math.sin(time * 12 + i) : 1.03);
      if (fade === 1) this.ttl(grid.ttl[i], p.x + w * 0.32, p.y + h * 0.3);
    };
    grid.t.forEach((type, i) => { if (type) paint(type, i); });
    for (const f of b.fading) paint(f.tile, f.index, Math.max(0, 1 - f.age / b.fadeTime));
    for (const prop of s.props) {
      if (prop.ttl <= 0) continue;
      const p = project(prop.x, prop.y);
      this.put('shadow', p.x, p.y + 7, prop.r * 3);
      const size = Math.max(prop.kind === 'flag' ? 47 : 36, prop.r * 2.65) * depth(prop.y);
      const key = 'prop/' + prop.kind;
      this.put(key, p.x, p.y - (this.atlas.has(key) ? 0 : size * 0.23), size);
      this.ttl(prop.ttl, p.x + 12, p.y + 5);
    }
  }

  private field(b: Battle, time: number, gesture?: Gesture) {
    const s = b.state;
    this.backdrop(JSON.stringify([s.bridge, s.grid.cols, s.walls, intactHp(s)]), () => bridge(s, this.atlas));
    if (b.shake > 0) this.world.position.set(13 * b.shake * Math.sin(time * 111), 10 * b.shake * Math.cos(time * 83));
    this.ground(b, time);
    this.put('hero', 106, this.atlas.has('hero') ? 558 : 540, 61);
    for (const m of s.mons.filter(m => !m.dead).sort((a, c) => a.y - c.y)) {
      const at = b.position(m), p = project(at.x, at.y), r = depth(at.y) * m.r;
      const fly = MON[m.kind].air, under = 'under' in m && m.under;
      this.put('shadow', p.x + 2, p.y + 5, r * 2.9);
      const hit = b.squash(m.id);
      const squish = hit * Math.cos((0.23 - hit) * 32);
      const key = 'mon/' + m.kind;
      if (under && this.atlas.has('mon/mole-under')) {
        this.put('mon/mole-under', p.x, p.y, r * 2.4);
        continue;
      }
      const base = this.atlas.info(key)?.base;
      const texture = this.atlas.get(key);
      const size = base ? Math.min(3.9, 2 * Math.max(1, texture.height / texture.width) / base) : 3.38;
      const sprite = this.put(key, p.x, p.y - (fly ? 8 + 2 * Math.sin(time * 5 + m.id) : 0), r * size);
      sprite.scale.y *= under ? 0.58 : 1 - squish;
      sprite.scale.x *= 1 + squish * 0.55;
      if (under) {
        this.put('earth', p.x, p.y + 4, r * 2.8);
        continue;
      }
      const hp = m.kind === 'boss' ? m.armor : m.hp;
      for (let i = 0; i < hp; i++) this.lines.circle(p.x + 6 * (i - (hp - 1) / 2), p.y + r * 0.64, 2.2).fill(0xd34d2d).stroke({ color: 0x693126, width: 0.8 });
    }
    if (gesture?.line) this.aim(gesture.line);
    const sh = b.shot;
    if (sh) {
      for (const o of sh.balls) {
        if (!o.alive) continue;
        const pos = b.position(o, true), q = project(pos.x, pos.y);
        const { size, angle } = flight(o);
        this.put('shadow', q.x + 3, q.y + 10, size * 0.86);
        this.put('item/' + o.item, q.x, q.y, size, angle);
      }
    } else {
      const p = project(LAUNCH.x, LAUNCH.y);
      this.put('item/' + currentItem(s), p.x, p.y - 4 + 1.4 * Math.sin(time * 4), 61, gesture?.line ? gesture.line.angle * Math.PI / 180 : -0.14);
    }
    const next = nextItem(s);
    if (next) this.put('item/' + next, 43, 612, 49, 0.23);
    for (const { event: f, age } of b.effects) {
      const p = project(f.x, f.y), t = age / 0.58, k: string = f.k;
      if (k === 'fall' || k === 'slip' || k === 'hole') {
        const side = k === 'hole' || (k === 'slip' && f.x > s.bridge.x0 + 35 && f.x < s.bridge.x1 - 35) ? 0 : (p.x < W / 2 ? -1 : 1);
        const x = p.x + side * (12 + 24 * t);
        if (f.kind) this.put('mon/' + f.kind, x, p.y + t * t * (side ? 78 : 14), MON[f.kind].r * 3 * (1 - t), t * side, 1 - t * t);
        this.mark('坠', x, p.y - 20 - t * 25, 1 - t * t);
      } else if (k === 'zap') {
        const end = project(f.x2 ?? f.x, f.y2 ?? (f.y - 90));
        this.lines.moveTo(p.x, p.y - 14).lineTo((p.x + end.x) / 2 + 9, (p.y + end.y) / 2 - 20).lineTo(end.x, end.y)
          .stroke({ width: 3, color: 0x714296, alpha: 1 - t });
        this.lines.moveTo(end.x - 4, end.y - 83).lineTo(end.x + 8, end.y - 48)
          .lineTo(end.x - 8, end.y - 45).lineTo(end.x, end.y)
          .stroke({ width: 5, color: 0xffb128, alpha: 1 - t })
          .stroke({ width: 2, color: 0xffffd0, alpha: 1 - t });
      } else {
        const fire = k === 'boom' || k === 'burn', rockfall = k === 'collapse';
        const word = ({ burn: '灼', thorn: '缠', smash: '碎', fill: '土', drill: '洞', ring: '震' } as Record<string, string>)[k];
        if (word) this.mark(word, p.x, p.y - 15 - 26 * t, 1 - t * t);
        const radius = rockfall ? s.tune.rockfallR * s.grid.cw : k === 'boom' ? s.tune.blastR : k === 'ring' ? s.tune.bellR : 33;
        for (let i = 0; i < (k === 'boom' ? 18 : 8); i++) {
          const a = i * 2.4, d = radius * (1 - (1 - t) ** 3) * (0.6 + (i % 5) * 0.1);
          const x = p.x + (rockfall ? (p.x < W / 2 ? 1 : -1) * Math.abs(Math.sin(a)) : Math.sin(a)) * d;
          const y = p.y + d * Math.cos(a) + (rockfall ? 96 * t * t - 63 : k === 'burn' ? -65 * t : -12 + t * t * 45);
          this.put('chip/' + (fire ? 'fire' : k === 'thorn' ? 'thorn' : f.kind ?? 'rock'), x, y, (rockfall ? 22 : 13) - 7 * t, a + t * 4, 1 - t * t);
        }
        if (k === 'collapse' || k === 'armor' || k === 'crack') this.mark(k === 'collapse' ? '崩' : k === 'crack' ? '裂' : '破', p.x, p.y - 28 * t, 1 - t);
      }
    }
  }

  draw(scene: string, time: number, b: Battle, gesture?: Gesture) {
    this.used = 0; this.lines.clear(); this.world.position.set(0, 0);
    if (['title', 'map', 'prepare', 'collection'].includes(scene)) {
      this.backdrop(scene === 'title' ? 'title' : 'map', () => vista(scene !== 'title', this.atlas));
      if (scene === 'title') {
        for (const [id, x, y, size] of [['crow', 87, 390, 136], ['fox', 288, 401, 150], ['crow', 207, 441, 174]] as const) {
          this.put('shadow', x, y + 11, size * 0.81); this.put('mon/' + id, x, y, size);
        }
        this.put('item/gourd', 191, 254 + 4 * Math.sin(time * 2.6), this.atlas.has('item/gourd') ? 107 : 124, -0.24 + 0.08 * Math.sin(time * 2.6));
      }
      for (let i = 0; i < 10; i++) this.put('leaf', (i * 113 + time * 22) % 430 - 14, (i * 79 + time * 31) % 690 - 14, 12 + i % 4 * 3, i + time, 0.85);
    } else this.field(b, time, gesture);
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false;
  }
}
