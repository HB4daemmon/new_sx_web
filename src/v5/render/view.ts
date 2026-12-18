import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { currentItem, H, LAUNCH, MON, nextItem, W, type Preview } from '../core/index.js';
import { Battle, depth, project, type Gesture } from '../game/battle.js';
import { Atlas, box, cream, ink, paper } from './art.js';
import { bridge, terrain, vista } from './landscape.js';

export class View {
  private background = new Sprite();
  private world = new Container();
  private objects = new Container();
  private lines = new Graphics();
  private atlas = new Atlas();
  private pool: Sprite[] = [];
  private used = 0;
  private stamps = new Map<string, Texture>();
  private key = '';

  async init(canvas: HTMLCanvasElement, draw: (dt: number) => void) {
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
    sprite.anchor.set(0.5, typeof frame === 'string' && frame.startsWith('pawn/') ? 2 / 3 : 0.5);
    sprite.position.set(x, y); sprite.width = sprite.height = size;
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

  private field(b: Battle, time: number, gesture?: Gesture) {
    const s = b.state, land = terrain(s);
    this.backdrop(JSON.stringify([s.bridge, land.grid.cols, land.grid.t, land.walls, land.gaps, land.ice]), () => bridge(s, land));
    if (b.shake > 0) this.world.position.set(13 * b.shake * Math.sin(time * 111), 10 * b.shake * Math.cos(time * 83));
    for (const prop of land.props) {
      if (prop.ttl <= 0) continue;
      const p = project(prop.x, prop.y);
      this.put('shadow', p.x, p.y + 7, prop.r * 3);
      this.put('item/' + prop.kind, p.x, p.y - 4, Math.max(36, prop.r * 2.8));
    }
    for (const m of s.mons.filter(m => !m.dead).sort((a, c) => a.y - c.y)) {
      const at = b.position(m), p = project(at.x, at.y), r = depth(at.y) * m.r;
      const fly = MON[m.kind].air, under = 'under' in m && m.under;
      this.put('shadow', p.x + 2, p.y + 5, r * 2.9);
      const hit = b.squash(m.id);
      const squish = hit * Math.cos((0.23 - hit) * 32);
      const sprite = this.put('pawn/' + m.kind, p.x, p.y - (fly ? 8 + 2 * Math.sin(time * 5 + m.id) : 0), r * 3.38, 0, under ? 0.56 : 1);
      sprite.scale.y *= under ? 0.58 : 1 - squish;
      sprite.scale.x *= 1 + squish * 0.55;
      const hp = m.kind === 'boss' ? m.armor : m.hp;
      for (let i = 0; i < hp; i++) this.lines.circle(p.x + 6 * (i - (hp - 1) / 2), p.y + r * 0.64, 2.1).fill(0xffdf84);
    }
    if (gesture?.line) this.aim(gesture.line);
    const sh = b.shot;
    if (sh) {
      for (const o of sh.balls) {
        if (!o.alive) continue;
        const pos = b.position(o, true), q = project(pos.x, pos.y);
        const id: string = o.item, a = Math.atan2(o.vx, -o.vy);
        const spin = 'spin' in o && typeof o.spin === 'number' ? o.spin : sh.t * 15;
        const rot = id === 'axe' ? spin : id === 'sword' || id === 'cone' ? a : id === 'seal' ? 0 : Math.sin(sh.t * 8) * 0.4;
        this.put('shadow', q.x + 3, q.y + 10, 45);
        this.put('item/' + id, q.x, q.y, Math.max(id === 'sword' ? 52 : 43, o.r * 2.65) * depth(pos.y), rot);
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
        const side = k === 'hole' ? 0 : (p.x < W / 2 ? -1 : 1);
        const x = p.x + side * (12 + 24 * t);
        if (f.kind) this.put('pawn/' + f.kind, x, p.y + t * t * 78, MON[f.kind].r * 3 * (1 - t), t * side, 1 - t * t);
        this.mark('坠', x, p.y - 20 - t * 25, 1 - t * t);
      } else if (k === 'zap') {
        const end = project(f.x2 ?? f.x, f.y2 ?? (f.y - 90));
        this.lines.moveTo(p.x, p.y).lineTo((p.x + end.x) / 2 + 9, (p.y + end.y) / 2).lineTo(end.x, end.y)
          .stroke({ width: 4, color: 0xffc83d, alpha: 1 - t });
      } else {
        const fire = k === 'boom' || k === 'burn';
        for (let i = 0; i < (fire ? 18 : 8); i++) {
          const a = i * 2.4, d = (fire ? 95 : 50) * (1 - (1 - t) ** 3) * (0.6 + (i % 5) * 0.1);
          this.put('chip/' + (fire ? 'fire' : f.kind ?? 'rock'), p.x + d * Math.sin(a), p.y + d * Math.cos(a) - 12 + t * t * 45, 13 - 7 * t, a + t * 4, 1 - t * t);
        }
        if (k === 'collapse' || k === 'armor' || k === 'crack') this.mark(k === 'collapse' ? '崩' : k === 'crack' ? '裂' : '破', p.x, p.y - 28 * t, 1 - t);
      }
    }
  }

  draw(scene: string, time: number, b: Battle, gesture?: Gesture) {
    this.used = 0; this.lines.clear(); this.world.position.set(0, 0);
    if (scene === 'title' || scene === 'map') {
      this.backdrop(scene, () => vista(scene === 'map'));
      if (scene === 'title') {
        for (const [id, x, y, size] of [['crow', 87, 390, 136], ['fox', 288, 401, 150], ['crow', 207, 441, 174]] as const) {
          this.put('shadow', x, y + 11, size * 0.81); this.put('pawn/' + id, x, y, size);
        }
        this.put('item/gourd', 183, 269 + 5 * Math.sin(time * 2.6), 148, -0.45 + 0.08 * Math.sin(time * 2.6));
      }
      for (let i = 0; i < 10; i++) this.put('leaf', (i * 113 + time * 22) % 430 - 14, (i * 79 + time * 31) % 690 - 14, 12 + i % 4 * 3, i + time, 0.85);
    } else this.field(b, time, gesture);
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false;
  }
}
