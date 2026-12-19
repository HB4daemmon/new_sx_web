import { COPY } from '../content/copy.js';
import { Screen, useMaterials, text } from '../game/components/index.js';
import { C } from '../game/components/theme.js';
import { makeStage } from '../game/layout.js';
import type { PlatformV5 } from '../platform/types-v5.js';
import type { Viewport } from '../platform/types.js';
import { ImpactField, type ImpactKind } from './effects.js';
import { CLAY_IMPACTS, clayImpactPose } from './clay-impact.js';
import { Lights } from './lights.js';
import { Application, extensions, TickerPlugin, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { currentItem, cx, cy, H, T_FIRE, T_HOLE, T_THORN, W, type MonKind } from '../core/index.js';
import { Battle, depth, flight, project, rowHeight, type Contact, type Gesture } from '../game/battle.js';
import { Atlas, box, canvas2d, cream, ink, paper, path, wash } from './art.js';
import { shields } from '../game/aim.js';
import { Ink } from './ink.js';
import { bridge, intactHp, tile, tileNames } from './landscape.js';

import 'pixi.js/text';
import 'pixi.js/graphics';

extensions.add(TickerPlugin);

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
  private dirty = false;
  readonly warning = new Container();

  invalidate() { this.dirty = true; }

  private glow = new Graphics();
  private lights!: Lights;
  private impacts = new ImpactField();
  private inkSprite?: Sprite;
  private simple = false;
  readonly screen = new Screen();
  shakeStrength = 1;

  async init(platform: PlatformV5, draw: (dt: number) => void) {
    this.simple = !!platform.lowEnd;
    const app = new Application(), stage = new Container();
    const resolution = () => Math.min(this.simple ? 1 : 2, platform.devicePixelRatio || 1);
    await app.init({ canvas: platform.canvas, resolution: resolution(), preference: 'webgl',
      antialias: false, background: 0x163c41, preferWebGLVersion: platform.kind === 'wechat' ? 1 : 2,
      skipExtensionImports: true, autoStart: false });
    const area = platform.viewport();
    app.renderer.resize(area.width, area.height, resolution());
    const loading = text(app.stage, COPY.ui.loading, area.width / 2, area.height / 2, 20, C.gold);
    app.render();
    try {
      await this.atlas.load(platform.atlasDir, platform.clayAtlasDir);
    } catch (error) {
      loading.text = COPY.ui.error;
      loading.scale.set(Math.min(1, (area.width - 20) / loading.width));
      app.render();
      throw error;
    }
    loading.destroy();
    useMaterials(this.atlas.optional);
    this.lights = new Lights(this.atlas, this.simple ? 4 : 12);
    const border = app.stage.addChild(new Sprite(this.atlas.get('bg/sky')));
    border.anchor.set(.5);
    border.tint = 0x568588;
    app.stage.addChild(stage);
    stage.addChild(this.world, this.screen.root, this.warning);
    this.warning.addChild(new Graphics().roundRect(91, 1, 211, 25, 10).fill(C.cinnabarDeep));
    text(this.warning, COPY.ui.unsaved, W / 2, 13, 14);
    this.warning.visible = false;
    this.world.addChild(this.background, this.objects, this.lights.root, this.glow, this.lines);
    if (!platform.ink) {
      const canvas = canvas2d(W, H);
      this.overlay = new Ink(canvas, 1);
      const texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
      this.inkSprite = stage.addChild(new Sprite(texture));
      this.inkSprite.visible = false;
    }
    const resize = (viewport: Viewport) => {
      const layout = makeStage(viewport);
      border.position.set(viewport.width / 2, viewport.height / 2);
      border.scale.set(Math.max(viewport.width / border.texture.width, viewport.height / border.texture.height));
      stage.position.set(layout.safe.x, layout.safe.y);
      stage.scale.set(layout.scale);
      app.renderer.resize(viewport.width, viewport.height, resolution());
      // 仅限制每帧重画的透明瞄准层，棋盘和立绘保留完整设备采样。
      if (platform.ink) this.overlay = new Ink(platform.ink, Math.min(1.5, resolution()), layout);
      this.frozen = false;
    };
    resize(platform.viewport());
    platform.onViewportChange(resize);
    app.ticker.remove(app.render, app);
    app.ticker.add(t => {
      const wasFrozen = this.frozen;
      draw(Math.min(.25, t.elapsedMS / 1000));
      if (!this.frozen || !wasFrozen || this.dirty || this.inkSprite) app.render();
      this.dirty = false;
    });
    app.start();
  }

  reset() {
    this.impacts = new ImpactField();
    this.frozen = false;
  }

  impact(f: Contact, sword: boolean) {
    const kind: ImpactKind | undefined = f.k === 'boom' || f.k === 'burn' ? 'fire'
      : f.k === 'zap' ? 'lightning' : f.k === 'ring' ? 'bell' : f.k === 'hit' && sword ? 'slash'
      : ['armor', 'hit', 'smash', 'gate', 'blocked'].includes(f.k) ? 'ring' : undefined;
    if (!kind) return;
    const big = f.k === 'boom' || f.k === 'gate';
    const point = kind === 'lightning' ? project(f.x2 ?? f.x, f.y2 ?? f.y) : project(f.x, f.y);
    const size = (big ? 64 : f.k === 'burn' ? 28 : kind === 'ring' ? 32 : 55) * depth(f.y);
    this.impacts.burst(point, size, kind, kind === 'fire' ? '#ff7a3a' : sword ? C.jadeShield : C.gold, big, this.simple);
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
        box(g, 3, 3, width - 6, 34, 8, word === COPY.marks.fall ? ink : '#ab3a1f');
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
    this.put(tex, x, y, 11, 0, .85);
  }

  private ground(b: Battle, time: number) {
    const s = b.state, grid = s.grid;
    const paint = (type: number, i: number, fade = 1) => {
      const y = cy(s, Math.floor(i / grid.cols)), p = project(cx(s, i % grid.cols), y);
      const w = grid.cw * depth(y), h = rowHeight(y, grid.ch);
      const name = type === T_THORN ? 'item/thorn' : 'tile/' + tileNames[type];
      let frame = this.stamps.get(name);
      if (!frame) {
        frame = this.atlas.has(name) ? this.atlas.get(name) : paper(36, 36, g => tile(g, type));
        this.stamps.set(name, frame);
      }
      if (type === T_HOLE) {
        let cracks = this.stamps.get('cracks');
        if (!cracks) {
          cracks = paper(60, 60, g => {
            const d = 'M22 24L13 15L11 9L6 6M13 15L6 16M40 32L49 32L54 36L60 34M21 37L12 43L13 46L6 51M39 21L46 14L51 14L56 8M34 38L39 50L45 54';
            path(g, d, null, '#f4ceb3', 2.2);
            path(g, d, null, '#694232', 1.2);
          });
          this.stamps.set('cracks', cracks);
        }
        this.put(cracks, p.x, p.y, w * 1.77, i % 2 * Math.PI, fade);
      }
      const fire = type === T_FIRE, vine = type === T_THORN;
      if (vine) this.put('shadow', p.x, p.y + w * .14, w, 0, fade * .6);
      const sprite = this.put(frame, p.x, p.y, w, 0, fade);
      sprite.width = w * (fire ? 1.73 : vine ? 1.16 : 1.43);
      sprite.height = fire ? w * (1.78 + .08 * Math.sin(time * 12 + i)) : vine ? w * .66 : h * 1.54;
      if (fire) sprite.anchor.y = .73;
      // 同排、同类、同剩余回合的连续地形共享末端一枚标记。
      const continues = (i + 1) % grid.cols !== 0 && grid.t[i + 1] === type && grid.ttl[i + 1] === grid.ttl[i];
      if (fade === 1 && !continues) {
        this.ttl(grid.ttl[i], p.x + w * .36, p.y + h * .29);
      }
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
    const w = grid.cw * depth(y);
    const large = kind === 'boss' ? 1.95 : kind === 'golem' ? 1.36 : 1;
    // 限制密集阵列中的遮挡。底座锚点随物理中心移动，立绘独立放大。
    const scale = large * Math.min(w * .99 / (base * tex.width), w * 1.64 / tex.height,
      rowHeight(y, grid.ch) * 1.94 / tex.height);
    return scale * Math.max(tex.width, tex.height);
  }

  private field(b: Battle, time: number, gesture?: Gesture) {
    const s = b.state;
    this.backdrop(JSON.stringify([s.bridge, s.grid.cols, s.walls, intactHp(s)]), () => bridge(s, this.atlas));
    if (b.shake > 0) this.world.position.set(this.shakeStrength * 15 * b.shake * Math.sin(time * 111), this.shakeStrength * 11 * b.shake * Math.cos(time * 83));
    this.ground(b, time);
    const objects: { y: number; draw: () => void }[] = [];
    const badges: { count: number; x: number; y: number }[] = [];
    for (const prop of s.props) {
      if (prop.ttl <= 0) continue;
      const p = project(prop.x, prop.y), w = s.grid.cw * depth(prop.y);
      this.shadow(p.x, p.y, w * 0.85);
      objects.push({ y: prop.y, draw: () => {
        const size = w * (prop.kind === 'flag' ? 1.85 : prop.kind === 'bell' ? 1.48 : 1.15);
        const key = 'prop/' + prop.kind;
        this.put(key, p.x, p.y - (this.atlas.has(key) ? 0 : size * 0.23), size);
        this.ttl(prop.ttl, p.x + w * 0.35, p.y + 5);
      } });
    }
    for (const m of s.mons) {
      if (m.dead) continue;
      const at = b.position(m), p = project(at.x, at.y), w = depth(at.y) * s.grid.cw;
      this.shadow(p.x, p.y, w * (m.kind === 'boss' ? 1.5 : m.kind === 'golem' ? 1.12 : .81));
      objects.push({ y: at.y, draw: () => {
        if (m.under && this.atlas.has('mon/mole-under')) {
          this.put('mon/mole-under', p.x, p.y, w * 0.94);
          return;
        }
        const hit = b.squash(m.id), squish = hit * Math.cos((0.23 - hit) * 32);
        const sprite = this.put('mon/' + m.kind, p.x, p.y, this.pawnSize(b, m.kind, at.y));
        sprite.scale.y *= m.under ? 0.58 : 1 - squish;
        sprite.scale.x *= 1 + squish * 0.55;
        if (m.under) this.put('earth', p.x, p.y + 4, w);
        else if (shields(m)) badges.push({ count: shields(m), x: p.x + w * .68, y: p.y - w * .45 });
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
        if (o.item === 'sword') {
          const shade = this.put('shadow', q.x + 3, q.y + 13, size, angle - Math.PI / 2, .48);
          shade.height = size * .42;
        } else this.shadow(q.x, q.y + size * .15, size * .58);
        objects.push({ y: pos.y, draw: () => {
          const from = project(pos.x - o.vx * .095, pos.y - o.vy * .095);
          const len = Math.min(size * 1.35, Math.hypot(q.x - from.x, q.y - from.y));
          if (len > 4) {
            const tail = this.put('trail', q.x, q.y, len, Math.atan2(q.y - from.y, q.x - from.x));
            tail.anchor.x = 1.12;
            tail.height = size * .75;
          }
          this.put('item/' + o.item, q.x, q.y, size, angle);
        } });
      }
    }
    for (const object of objects.sort((a, b) => a.y - b.y)) object.draw();
    for (const { ball, age } of b.lost) {
      const p = project(ball.x, ball.y), t = age / 0.45, { size, angle } = flight(ball);
      this.put('item/' + ball.item, p.x + Math.sign(ball.vx) * t * 30, p.y + t * t * 72, size * (1 - t), angle + t, 1 - t);
    }
    for (const { count, x, y } of badges) this.shield(count, x, y);
    if (!b.shot && !gesture?.line) {
      this.shadow(320, 531, 25);
      this.put('item/' + currentItem(s), 320, 501 + 1.4 * Math.sin(time * 4), 61, .32);
    }
    for (const { event: f, age } of b.effects) {
      if (age < 0) continue;
      const p = project(f.x, f.y);
      if (f.k === 'blocked') {
        this.mark(COPY.hints.blocked, p.x, p.y - 39 - age * 21, Math.min(1, (1.05 - age) * 4));
        continue;
      }
      const t = age / 0.58, k: string = f.k;
      if (k === 'fall' || k === 'slip' || k === 'hole') {
        const side = k === 'hole' || (k === 'slip' && f.x > s.bridge.x0 + 35 && f.x < s.bridge.x1 - 35) ? 0 : (p.x < W / 2 ? -1 : 1);
        const x = p.x + side * (12 + 24 * t);
        if (f.kind) this.put('mon/' + f.kind, x, p.y + t * t * (side ? 78 : 14), this.pawnSize(b, f.kind, f.y) * (1 - t), t * side, 1 - t * t);
        this.mark(COPY.marks.fall, x, p.y - 20 - t * 25, 1 - t * t);
      } else if (k === 'armor') {
        const burst = Math.min(1, t * 4);
        this.lines.circle(p.x, p.y - 9, 4 + 23 * burst).stroke({ color: 0xffea91, width: 4 - 3 * burst, alpha: 1 - burst });
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4, r = 8 + 38 * t;
          const shard = this.put('chip/shield', p.x + Math.sin(a) * r, p.y - 12 + Math.cos(a) * r - 90 * t + 112 * t * t, 14 - 8 * t, a + t * 5, 1 - t * t);
          shard.tint = i % 2 ? 0xffcc65 : 0x387875;
        }
        this.mark(COPY.marks.armor, p.x, p.y - 29 - 27 * t, 1 - t ** 3);
      } else if (k === 'zap') {
        const end = project(f.x2 ?? f.x, f.y2 ?? (f.y - 90));
        this.lines.moveTo(p.x, p.y - 14).lineTo((p.x + end.x) / 2 + 9, (p.y + end.y) / 2 - 20).lineTo(end.x, end.y)
          .stroke({ width: 3, color: 0x714296, alpha: 1 - t });
      } else {
        const rockfall = k === 'collapse';
        const word = COPY.marks[k as keyof typeof COPY.marks];
        if (word) this.mark(word, p.x, p.y - 15 - 26 * t, 1 - t * t);
        if (k === 'boom' || k === 'ring' || k === 'burn') continue;
        const radius = rockfall ? s.tune.rockfallR * s.grid.cw : 33;
        for (let i = 0; i < 8; i++) {
          const a = i * 2.4, d = radius * (1 - (1 - t) ** 3) * (0.6 + (i % 5) * 0.1);
          const x = p.x + (rockfall ? (p.x < W / 2 ? -1 : 1) * (i % 3 ? 1 : -.65) * Math.abs(Math.sin(a)) : Math.sin(a)) * d;
          const y = p.y + d * Math.cos(a) + (rockfall ? 122 * t * t - 92 * t - 12 : -12 + t * t * 45);
          if (rockfall) this.put('rubble/' + (i % 3), x, y, 10 + (i % 3) * 5, a + t * 4, 1 - t * t);
          else this.put('chip/' + (k === 'thorn' ? 'thorn' : f.kind ?? 'rock'), x, y, 13 - 7 * t, a + t * 4, 1 - t * t);
        }
      }
    }
  }

  draw(scene: string, time: number, dt: number, b: Battle, gesture?: Gesture) {
    const changed = this.overlay.draw(gesture?.line, this.atlas, b.state);
    if (changed && this.inkSprite) {
      this.inkSprite.visible = !!gesture?.line;
      this.inkSprite.texture.source.update();
    }
    const still = !!gesture?.line;
    if (still && this.frozen) return;
    this.frozen = still;
    this.world.visible = scene === 'play' || scene === 'pause';
    if (!this.world.visible) return;
    this.used = 0;
    this.lines.clear(); this.glow.clear(); this.lights.clear(); this.world.position.set(0, 0);
    this.field(b, time, gesture);
    this.impacts.draw(this.lines, this.glow, dt, 100, this.simple, this.lights, (effect, t) => {
      const { kind, x, y, size, seed } = effect;
      const pose = clayImpactPose(kind, size, t, seed, this.simple);
      const top = Math.max(84, y - pose.lift);
      const sprite = this.put(CLAY_IMPACTS[kind].id, x, top, pose.width, pose.rotation, pose.alpha);
      sprite.anchor.set(.5, pose.anchorY);
      sprite.scale.x *= pose.scaleX; sprite.scale.y *= pose.scaleY;
      return { y: top };
    });
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false;
  }
}
