import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { currentItem, cx, cy, H, LAUNCH, MON, nextItem, W, type MonKind } from '../core/index.js';
import { Battle, depth, flight, project, rowHeight, type Gesture } from '../game/battle.js';
import { Atlas, box, cream, ink, paper, path, wash } from './art.js';
import { shields } from '../game/aim.js';
import { Ink } from './ink.js';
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
  private overlay!: Ink;
  private frozen = false;

  async init(canvas: HTMLCanvasElement, draw: (dt: number) => void) {
    await this.atlas.load();
    const app = new Application();
    await app.init({ canvas, width: W, height: H, resolution: Math.min(2, window.devicePixelRatio || 1), preference: 'webgl', antialias: false, background: 0x163c41 });
    app.stage.addChild(this.world);
    this.world.addChild(this.background, this.objects, this.lines);
    this.overlay = new Ink(document.querySelector<HTMLCanvasElement>('#ink')!, app.renderer.resolution);
    app.ticker.remove(app.render, app);
    app.ticker.add(t => {
      const wasFrozen = this.frozen;
      draw(t.elapsedMS / 1000);
      if (!this.frozen || !wasFrozen) app.render();
    });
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
    sprite.visible = true; sprite.tint = 0xffffff;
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
    const width = 16 + word.length * 24, size = width * 0.75;
    let frame = this.stamps.get(word);
    if (!frame) {
      frame = paper(width, 40, g => {
        box(g, 3, 3, width - 6, 34, 8, word === '坠' ? ink : '#ab3a1f');
        g.fillStyle = cream; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, width / 2, 21);
      });
      this.stamps.set(word, frame);
    }
    this.put(frame, Math.max(size / 2, Math.min(W - size / 2, x)), Math.max(83, y), size, -0.06, alpha);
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
      const w = grid.cw * depth(y), h = rowHeight(y, grid.ch);
      const sprite = this.put(frame, p.x, p.y, w, 0, fade);
      sprite.width = w;
      sprite.height = h * (type === 3 ? 1.17 + 0.08 * Math.sin(time * 12 + i) : 1.03);
      if (fade === 1) this.ttl(grid.ttl[i], p.x + w * 0.32, p.y + h * 0.3);
    };
    grid.t.forEach((type, i) => { if (type) paint(type, i); });
    for (const f of b.fading) paint(f.tile, f.index, Math.max(0, 1 - f.age / b.fadeTime));
  }

  private shadow(x: number, y: number, width: number) {
    this.put('shadow', x + width * 0.06, y + width * 0.09, width * 1.65);
  }

  private shield(count: number, x: number, y: number) {
    const key = 'shield' + count;
    let icon = this.stamps.get(key);
    if (!icon) {
      icon = paper(24, 24, g => {
        const shape = 'M2 5L12 1L22 5Q22 18 12 23Q2 18 2 5Z';
        path(g, shape, wash(g, 1, 23, '#ffe8a3', '#cd8133', '#935129'), '#613623', 1.4);
        path(g, 'M4 6L12 3L20 6Q20 17 12 20Q4 17 4 6Z', wash(g, 3, 20, '#487978', '#153a42'), '#fff1b1');
        g.fillStyle = '#fff5cb'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center';
        g.fillText(String(count), 12, 17);
      });
      this.stamps.set(key, icon);
    }
    this.put(icon, x, y, 21);
  }

  private pawnSize(b: Battle, kind: MonKind, y: number) {
    const grid = b.state.grid, key = 'mon/' + kind;
    const base = this.atlas.info(key)?.base ?? 0.58, tex = this.atlas.get(key);
    const scale = Math.min(grid.cw * depth(y) * 0.8 / (base * tex.width), rowHeight(y, grid.ch) * 1.6 / tex.height);
    return scale * Math.max(tex.width, tex.height);
  }

  private field(b: Battle, time: number, gesture?: Gesture) {
    const s = b.state;
    this.backdrop(JSON.stringify([s.bridge, s.grid.cols, s.walls, intactHp(s)]), () => bridge(s, this.atlas));
    if (b.shake > 0) this.world.position.set(13 * b.shake * Math.sin(time * 111), 10 * b.shake * Math.cos(time * 83));
    this.ground(b, time);
    const objects: { y: number; draw: () => void }[] = [];
    for (const prop of s.props) {
      if (prop.ttl <= 0) continue;
      const p = project(prop.x, prop.y), w = s.grid.cw * depth(prop.y);
      this.shadow(p.x, p.y, w * 0.85);
      objects.push({ y: prop.y, draw: () => {
        const size = Math.min(w * (prop.kind === 'flag' ? 1.3 : 1.05), rowHeight(prop.y, s.grid.ch) * 1.6);
        const key = 'prop/' + prop.kind;
        this.put(key, p.x, p.y - (this.atlas.has(key) ? 0 : size * 0.23), size);
        this.ttl(prop.ttl, p.x + w * 0.35, p.y + 5);
      } });
    }
    for (const m of s.mons) {
      if (m.dead) continue;
      const at = b.position(m), p = project(at.x, at.y), w = depth(at.y) * s.grid.cw;
      this.shadow(p.x, p.y, w * 0.85);
      objects.push({ y: at.y, draw: () => {
        if (m.under && this.atlas.has('mon/mole-under')) {
          this.put('mon/mole-under', p.x, p.y, w * 0.94);
          return;
        }
        const hit = b.squash(m.id), squish = hit * Math.cos((0.23 - hit) * 32);
        const fly = MON[m.kind].air ? 3 + 1.5 * Math.sin(time * 5 + m.id) : 0;
        const sprite = this.put('mon/' + m.kind, p.x, p.y - fly, this.pawnSize(b, m.kind, at.y));
        sprite.scale.y *= m.under ? 0.58 : 1 - squish;
        sprite.scale.x *= 1 + squish * 0.55;
        if (m.under) this.put('earth', p.x, p.y + 4, w);
        else if (shields(m)) this.shield(shields(m), p.x + w * 0.34, p.y + 2);
        else if (m.hp < m.maxHp) {
          for (let i = 0; i < m.hp; i++) this.lines.circle(p.x + 6 * (i - (m.hp - 1) / 2), p.y + w * 0.21, 2.2).fill(0xd34d2d).stroke({ color: 0x693126, width: 0.8 });
        }
      } });
    }
    if (b.shot) {
      for (const o of b.shot.balls) {
        if (!o.alive) continue;
        const pos = b.position(o, true), q = project(pos.x, pos.y);
        const { size, angle } = flight(o, pos);
        this.shadow(q.x, q.y + size * 0.15, size * 0.72);
        objects.push({ y: pos.y, draw: () => this.put('item/' + o.item, q.x, q.y, size, angle) });
      }
    }
    for (const object of objects.sort((a, b) => a.y - b.y)) object.draw();
    for (const { ball, age } of b.lost) {
      const p = project(ball.x, ball.y), t = age / 0.45, { size, angle } = flight(ball);
      this.put('item/' + ball.item, p.x + Math.sign(ball.vx) * t * 30, p.y + t * t * 72, size * (1 - t), angle + t, 1 - t);
    }
    this.shadow(87, 550, 32);
    this.put('hero', 87, this.atlas.has('hero') ? 550 : 538, 56);
    if (!b.shot && !gesture?.line) {
      const p = project(LAUNCH.x, LAUNCH.y);
      this.put('item/' + currentItem(s), p.x, p.y + 1.4 * Math.sin(time * 4), 53, -0.14);
    }
    const next = nextItem(s);
    if (next) this.put('item/' + next, 43, 612, 49, 0.23);
    for (const { event: f, age } of b.effects) {
      if (age < 0) continue;
      const p = project(f.x, f.y);
      if (f.k === 'blocked') {
        this.mark('推不动，借妖撞！', p.x, p.y - 39 - age * 21, Math.min(1, (1.05 - age) * 4));
        continue;
      }
      const t = age / 0.58, k: string = f.k;
      if (k === 'fall' || k === 'slip' || k === 'hole') {
        const side = k === 'hole' || (k === 'slip' && f.x > s.bridge.x0 + 35 && f.x < s.bridge.x1 - 35) ? 0 : (p.x < W / 2 ? -1 : 1);
        const x = p.x + side * (12 + 24 * t);
        if (f.kind) this.put('mon/' + f.kind, x, p.y + t * t * (side ? 78 : 14), this.pawnSize(b, f.kind, f.y) * (1 - t), t * side, 1 - t * t);
        this.mark('坠', x, p.y - 20 - t * 25, 1 - t * t);
      } else if (k === 'armor') {
        const burst = Math.min(1, t * 4);
        this.lines.circle(p.x, p.y - 9, 4 + 23 * burst).stroke({ color: 0xffea91, width: 4 - 3 * burst, alpha: 1 - burst });
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4, r = 8 + 38 * t;
          const shard = this.put('chip/shield', p.x + Math.sin(a) * r, p.y - 12 + Math.cos(a) * r - 90 * t + 112 * t * t, 14 - 8 * t, a + t * 5, 1 - t * t);
          shard.tint = i % 2 ? 0xffcc65 : 0x387875;
        }
        this.mark('破甲', p.x, p.y - 29 - 27 * t, 1 - t ** 3);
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
        if (k === 'collapse' || k === 'crack') this.mark(k === 'collapse' ? '崩' : '裂', p.x, p.y - 28 * t, 1 - t);
      }
    }
  }

  draw(scene: string, time: number, b: Battle, gesture?: Gesture) {
    this.overlay.draw(gesture?.line, this.atlas, b.state);
    const still = !!gesture?.line && !b.effects.length && !b.lost.length && !b.fading.length && !b.shake;
    if (still && this.frozen) return;
    this.frozen = still;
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
