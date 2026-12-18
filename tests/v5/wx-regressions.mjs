// 由 wx-shim.mjs 打包，在与 game.js 相同的模拟原生环境中运行（无 window/document/fetch）。
import 'pixi.js/unsafe-eval';
import { Application, Sprite } from 'pixi.js';
import { installWxDOMAdapter } from '../../src/v5/render/wx-dom.ts';
import { loadAtlas } from '../../src/v5/render/atlas.ts';
import { createGame, LEVELS } from '../../src/v5/core/index.ts';
import { createWxPlatform } from '../../src/v5/platform/wxgame.ts';
import { profileStorage } from '../../src/v5/platform/storage.ts';
import { loadProfile, saveProfile } from '../../src/v5/meta/profile.ts';

// 后台线程：wx.createWorker('workers/preview.js') 跑真实的预演计算并回传。
GameGlobal.previewOnWorker = () => new Promise((resolve, reject) => {
  const platform = createWxPlatform(wx);
  const worker = platform.createWorker('preview');
  if (!worker) { reject(new Error('createWorker returned null')); return; }
  const state = createGame({ level: LEVELS.first, seed: 1 });
  const timer = setTimeout(() => reject(new Error('worker did not answer')), 8000);
  worker.onMessage(data => {
    clearTimeout(timer);
    worker.terminate();
    resolve({ id: data.id, fate: data.line?.fate, ball: Array.isArray(data.line?.ball), hitId: data.line?.hitId });
  });
  worker.postMessage({ id: 41, state, raw: 0, ult: false, tap: false, snap: false });
});

// 存档：meta/profile 的 load/save 经平台存储写入 v5: 前缀值，读回一致。
GameGlobal.profileRoundTrip = () => {
  const storage = profileStorage(createWxPlatform(wx));
  const first = loadProfile(storage);
  first.profile.jade = 37;
  const saved = saveProfile(storage, first.profile);
  const again = loadProfile(storage);
  return { saved, source: again.source, jade: again.profile.jade };
};

// 资源与字体：JSON 走文件系统同步读，woff2 字体在微信不可用时返回 null。
GameGlobal.assetChecks = async () => {
  const platform = createWxPlatform(wx);
  const chapter = await platform.readJson('chapter.json');
  return {
    kind: platform.kind, atlasDir: platform.atlasDir, clayAtlasDir: platform.clayAtlasDir, ink: platform.ink ?? null,
    levels: chapter.levels.length, font: await platform.loadFont('Brush', 'brush.woff2'),
  };
};

// 两套图集（V5 PNG 与复用的黏土 PNG）都能经 wx-dom 读入、上传 GPU、整页释放。
GameGlobal.cycleAtlases = async () => {
  const canvas = wx.createCanvas();
  installWxDOMAdapter(wx, canvas);
  const app = new Application();
  await app.init({ canvas, preference: 'webgl', preferWebGLVersion: 1, skipExtensionImports: true, autoStart: false, width: 64, height: 64 });
  const { gl, texture: gpu } = app.renderer;
  const records = {};
  for (const dir of ['atlas', 'clay']) {
    const atlas = await loadAtlas(dir);
    const frames = Array.from(atlas.textures.values());
    const sources = [...new Set(frames.map(frame => frame.source))];
    for (const texture of frames) app.stage.addChild(Object.assign(new Sprite(texture), { width: 4, height: 4 }));
    app.render();
    const handles = sources.map(source => gpu.getGlSource(source).texture);
    const uploaded = handles.filter(handle => gl.isTexture(handle)).length;
    const info = atlas.info(frames.length ? [...atlas.textures.keys()][0] : '');
    for (const child of app.stage.removeChildren()) child.destroy();
    atlas.unload();
    atlas.unload();
    records[dir] = {
      format: atlas.format, frames: frames.length, pages: sources.length, uploaded, hasInfo: !!info?.anchor,
      released: handles.filter(handle => !gl.isTexture(handle)).length,
      framesReleased: frames.every(frame => frame.destroyed) && atlas.textures.size === 0,
    };
  }
  app.destroy();
  return records;
};
