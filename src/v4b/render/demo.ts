import { Application, extensions, Sprite, Text, TickerPlugin } from 'pixi.js';
import 'pixi.js/filters';
import 'pixi.js/text';
import type { PlatformAdapter, Viewport } from '../platform/types.js';
import { loadAtlas } from './atlas.js';
import { spriteEffect } from './effects.js';
import { clayBaseFrame } from '../game/clay-motion.js';

extensions.add(TickerPlugin);

const WIDTH = 360;
const SAVE = 'v4b.pixi-demo';
const TAP = 'assets/tap.wav';

export async function startPixiDemo(platform: PlatformAdapter, wechat = false) {
  const app = new Application();
  let taps = Number(platform.storage.get(SAVE)) || 0;
  let paused = false;
  let visible = true;
  let scene: { pause(): void } | undefined;
  // Subscribe before loading assets so a lifecycle event cannot race startup.
  const offHide = platform.onHide(() => {
    visible = false;
    paused = true;
    scene?.pause();
    platform.storage.set(SAVE, String(taps));
  });
  const offShow = platform.onShow(() => {
    visible = true;
    paused = true;
    scene?.pause();
  });

  const height = (viewport: Viewport) => Math.round(WIDTH * viewport.height / viewport.width);
  const resolution = () => Math.min(2, platform.devicePixelRatio);

  await app.init({
    canvas: platform.canvas,
    preference: 'webgl',
    preferWebGLVersion: wechat ? 1 : 2,
    skipExtensionImports: true,
    failIfMajorPerformanceCaveat: false,
    width: WIDTH, height: height(platform.viewport()), resolution: resolution(),
    backgroundColor: 0x14111d, autoStart: false,
  });
  await platform.audio.preloadSfx(TAP);
  const atlas = await loadAtlas('atlas');
  const sprite = (id: string) => {
    const texture = atlas.textures.get(id);
    if (!texture) throw new Error(`Atlas frame missing: ${id}`);
    const item = new Sprite(texture);
    app.stage.addChild(item);
    return item;
  };

  const background = sprite('bg-dusk');
  background.anchor.set(0.5);
  const crow = sprite(clayBaseFrame('crow'));
  const fox = sprite(clayBaseFrame('fox'));
  const golem = sprite(clayBaseFrame('golem'));
  const enemies = [crow, fox, golem];
  enemies.forEach((enemy, index) => {
    // Clay pose canvases stand on a padded foot line.
    enemy.anchor.set(0.5, 0.958);
    enemy.scale.set([90, 125, 112][index] / enemy.texture.orig.width);
  });
  const hit = spriteEffect();
  crow.filters = [hit.filter];
  const ice = spriteEffect({ ice: 0.85 });
  const grey = spriteEffect({ grey: 1 });
  fox.filters = [ice.filter];
  golem.filters = [grey.filter];

  const title = new Text({ text: '墨焰聚灵', style: {
    fontFamily: 'serif', fontSize: 26, fontWeight: 'bold', fill: 0xffe9b8,
    stroke: { color: 0x14111d, width: 4 },
  } });
  const action = new Text({ text: '轻触击中墨鸦', style: {
    fontFamily: 'sans-serif', fontSize: 18, fill: 0xfff3dc, stroke: { color: 0x14111d, width: 4 },
  } });
  action.anchor.set(0.5, 1);
  app.stage.addChild(title, action);

  let phase = 0;
  let flash = 0;
  let lastPoint: { x: number; y: number } | null = null;
  app.ticker.add(ticker => {
    phase += ticker.deltaMS;
    flash = Math.max(0, flash - ticker.deltaMS / 170);
    hit.flash(Math.max(flash, 1 - (phase % 1800) / 155));
    crow.y = app.screen.height * 0.48 + Math.sin(phase / 300) * 5;
  });

  function resize(viewport: Viewport) {
    if (!(viewport.width > 0 && viewport.height > 0)) return;
    app.renderer.resize(WIDTH, height(viewport), resolution());
    const screenHeight = app.screen.height;
    const sx = WIDTH / viewport.width;
    const sy = screenHeight / viewport.height;
    background.position.set(WIDTH / 2, screenHeight / 2);
    background.scale.set(Math.max(WIDTH / background.texture.width, screenHeight / background.texture.height));
    crow.position.set(82, screenHeight * 0.48);
    fox.position.set(174, screenHeight * 0.63);
    golem.position.set(278, screenHeight * 0.75);
    title.position.set(Math.max(18, viewport.safeArea.left * sx + 12),
      Math.max(viewport.safeArea.top, viewport.capsule?.bottom ?? 0) * sy + 14);
    const safeBottom = Math.max(0, viewport.height - viewport.safeArea.bottom) * sy;
    action.position.set(WIDTH / 2, screenHeight - safeBottom - 24);
    if (visible) app.render();
  }
  scene = {
    pause() {
      app.stop();
      action.text = '轻触继续';
      if (visible) app.render();
    },
  };
  resize(platform.viewport());
  const offResize = platform.onViewportChange(resize);
  const offPointer = platform.onPointer(() => app.screen, pointer => {
    if (pointer.phase !== 'down' || !visible) return;
    platform.audio.unlock();
    lastPoint = { x: pointer.x, y: pointer.y };
    if (paused) {
      paused = false;
      action.text = '轻触击中墨鸦';
      app.start();
      return;
    }
    taps += 1;
    flash = 1;
    platform.audio.playSfx(`${TAP}#t=0,0.095`);
    platform.vibrate('light');
  });
  if (paused) scene.pause();
  else app.start();

  return {
    destroy() {
      if (!scene) return;
      scene = undefined;
      offPointer();
      offResize();
      offShow();
      offHide();
      app.stop();
      for (const child of app.stage.removeChildren()) child.destroy();
      for (const effect of [hit, ice, grey]) effect.filter.destroy();
      atlas.unload();
      app.destroy();
    },
    state: () => ({ paused, visible, taps, lastPoint, query: platform.launchQuery() }),
  };
}
