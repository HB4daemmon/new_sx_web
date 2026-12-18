// 平台冒烟场景：只用 PlatformV5 + Pixi + 图集，不依赖游戏界面。
// 用途：① 微信包在 U 组 startGame 合入前的占位入口；② wx-shim / 网页 smoke.html 验证平台层
// （画布与 DPR、安全区/胶囊、触摸坐标换算、同步存档、前后台暂停、音频解锁、震动、图集、JSON、Worker）。
import { Application, extensions, Sprite, Text, TickerPlugin } from 'pixi.js';
import 'pixi.js/text';
import { loadAtlas } from '../render/atlas.js';
import type { Viewport } from './types.js';
import type { GameHandle, PlatformV5 } from './types-v5.js';

extensions.add(TickerPlugin);

const WIDTH = 393;
export const SMOKE_SAVE = 'yizhi5.smoke';
const TAP = 'assets/tap.wav';
const CAST = ['mon/crow', 'mon/fox', 'mon/golem'] as const;

export function startSmokeScene(platform: PlatformV5): GameHandle {
  const app = new Application();
  let taps = Number(platform.storage.get(SMOKE_SAVE)) || 0;
  let paused = false, visible = true, ready = false;
  let lastPoint: { x: number; y: number } | null = null;
  let chapter = '';
  let pause = () => { paused = true; };
  // 先订阅生命周期，避免资源加载期间切后台丢存档。
  platform.onHide(() => {
    visible = false;
    pause();
    platform.storage.set(SMOKE_SAVE, String(taps));
  });
  platform.onShow(() => {
    visible = true;
    pause();
  });

  const height = (viewport: Viewport) => Math.round(WIDTH * viewport.height / viewport.width);
  const resolution = () => Math.min(platform.lowEnd ? 2 : 3, platform.devicePixelRatio);
  const debug = {
    get scene() { return ready ? 'smoke' : 'boot'; },
    get paused() { return paused; },
    get inputReady() { return ready; },
    get layout() {
      const { width, height: h } = app.renderer ? app.screen : { width: WIDTH, height: 0 };
      return { width, height: h, safe: { x: 0, y: 0, w: width, h }, buttons: [] };
    },
    get state() {
      return { taps, lastPoint, visible, paused, chapter, query: platform.launchQuery(), resolution: app.renderer?.resolution };
    },
  };

  const init = (async () => {
    await app.init({
      canvas: platform.canvas, preference: 'webgl', preferWebGLVersion: platform.kind === 'wechat' ? 1 : 2,
      skipExtensionImports: true, failIfMajorPerformanceCaveat: false,
      width: WIDTH, height: height(platform.viewport()), resolution: resolution(),
      backgroundColor: 0x163c41, autoStart: false,
    });
    await platform.audio.preloadSfx(TAP).catch(() => { /* 声音缺失不阻塞 */ });
    chapter = (await platform.readJson<{ name?: string }>('chapter.json').catch(() => ({ name: '' }))).name ?? '';
    const atlas = await loadAtlas(platform.atlasDir, new Set(['bg/sky', 'gate', 'hero', ...CAST]));
    const sprite = (id: string, size: number) => {
      const item = new Sprite(atlas.textures.get(id)!);
      item.scale.set(size / Math.max(item.texture.orig.width, item.texture.orig.height));
      return app.stage.addChild(item);
    };
    const sky = sprite('bg/sky', 1);
    const gate = sprite('gate', 250), hero = sprite('hero', 110);
    const cast = CAST.map(id => sprite(id, 92));
    const title = new Text({ text: '一掷下山', style: {
      fontFamily: 'serif', fontSize: 30, fontWeight: 'bold', fill: 0xfff2ce, stroke: { color: 0x153c3b, width: 5 },
    } });
    const action = new Text({ text: '', style: {
      fontFamily: 'sans-serif', fontSize: 18, fill: 0xfff2ce, stroke: { color: 0x153c3b, width: 4 },
    } });
    action.anchor.set(0.5, 1);
    app.stage.addChild(title, action);
    const label = () => { action.text = paused ? '轻触继续' : `轻触 ${taps} 次`; };

    let phase = 0;
    app.ticker.add(ticker => {
      phase += ticker.deltaMS;
      cast.forEach((mon, i) => { mon.y = app.screen.height * (0.38 + i * 0.1) + Math.sin(phase / 300 + i) * 4; });
    });
    function resize(viewport: Viewport) {
      if (!(viewport.width > 0 && viewport.height > 0)) return;
      app.renderer.resize(WIDTH, height(viewport), resolution());
      const h = app.screen.height, sx = WIDTH / viewport.width, sy = h / viewport.height;
      sky.anchor.set(0.5);
      sky.position.set(WIDTH / 2, h / 2);
      sky.scale.set(Math.max(WIDTH / sky.texture.orig.width, h / sky.texture.orig.height));
      gate.position.set(WIDTH / 2, h * 0.86);
      hero.position.set(WIDTH / 2, h * 0.76);
      cast.forEach((mon, i) => mon.position.set(90 + i * 106, h * (0.38 + i * 0.1)));
      const top = Math.max(viewport.safeArea.top, viewport.capsule?.bottom ?? 0) * sy;
      title.position.set(Math.max(16, viewport.safeArea.left * sx + 12), top + 12);
      action.position.set(WIDTH / 2, h - Math.max(0, viewport.height - viewport.safeArea.bottom) * sy - 20);
      if (visible) app.render();
    }
    pause = () => {
      paused = true;
      app.stop();
      label();
      if (visible) app.render();
    };
    resize(platform.viewport());
    platform.onViewportChange(resize);
    platform.onPointer(() => app.screen, pointer => {
      if (pointer.phase !== 'down' || !visible) return;
      platform.audio.unlock();
      lastPoint = { x: pointer.x, y: pointer.y };
      if (paused) {
        paused = false;
        app.start();
      } else {
        taps += 1;
        platform.audio.playSfx(`${TAP}#t=0,0.095`);
        platform.vibrate('light');
      }
      label();
    });
    label();
    if (paused) pause();
    else app.start();
    ready = true;
  })();
  return { init, debug };
}
