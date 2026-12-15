// Bundled by wx-shim.mjs and run in the same simulated native environment as game.js.
import 'pixi.js/unsafe-eval';
import { Application, Sprite } from 'pixi.js';
import { createWxPlatform } from '../../src/v4b/platform/wxgame.ts';
import { loadAtlas } from '../../src/v4b/render/atlas.ts';
import { installWxDOMAdapter } from '../../src/v4b/render/wx-dom.ts';
import { clayBaseFrame } from '../../src/v4b/game/clay-motion.ts';

GameGlobal.openWebAudio = async paths => {
  const { audio } = createWxPlatform(wx, { webAudio: true });
  await Promise.all(paths.map(path => audio.preloadSfx(path)));
  audio.unlock();
  GameGlobal.playWebAudio = audio.playSfx;
};

GameGlobal.cycleAtlases = async () => {
  const canvas = wx.createCanvas();
  installWxDOMAdapter(wx, canvas);
  const app = new Application();
  await app.init({
    canvas, preference: 'webgl', preferWebGLVersion: 1, skipExtensionImports: true,
    autoStart: false, width: 360, height: 160,
  });
  const { gl, texture: gpuTextures, renderTarget } = app.renderer;
  const records = [];
  try {
    for (const id of ['bg-dusk', clayBaseFrame('fox'), clayBaseFrame('golem'), 'bg-dusk']) {
      const atlas = await loadAtlas('atlas');
      const frames = Array.from(atlas.textures.values());
      const pages = new Map(frames.map(texture => [texture.source, texture]));
      const sceneFrame = atlas.textures.get(id);
      pages.set(sceneFrame.source, sceneFrame);
      try {
        for (const texture of pages.values()) {
          const sprite = new Sprite(texture);
          sprite.width = sprite.height = 16;
          sprite.x = app.stage.children.length * 16;
          app.stage.addChild(sprite);
        }
        app.render();
        const handles = [...pages.keys()].map(source => {
          if (!gpuTextures.managedTextures.includes(source)) throw new Error('Atlas page never uploaded');
          return gpuTextures.getGlSource(source).texture;
        });
        const uploaded = handles.filter(handle => gl.isTexture(handle)).length;
        for (const child of app.stage.removeChildren()) child.destroy();
        atlas.unload();
        atlas.unload();
        records.push({
          uploaded,
          released: handles.filter(handle => !gl.isTexture(handle)).length,
          framesReleased: frames.every(frame => frame.destroyed) && atlas.textures.size === 0,
          sourcesReleased: [...pages.keys()].every(source =>
            source.destroyed && source.resource === null && !gpuTextures.managedTextures.includes(source)),
        });
      } finally {
        atlas.unload();
      }
    }
    return { records, renderingToScreen: Boolean(renderTarget.renderingToScreen) };
  } finally {
    app.destroy();
  }
};
