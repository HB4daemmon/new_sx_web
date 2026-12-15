import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launch } from '../v3/pw.mjs';
import { actionPixels, assertIcyFox } from './web-pixi-pixels.mjs';
import { CLAY_ACTIVE_MONSTER_FRAMES, clayPoseFrame } from '../../build/v4b/game/clay-motion.js';

const dist = fileURLToPath(new URL('../../dist-wxgame/', import.meta.url));
const game = await readFile(path.join(dist, 'game.js'), 'utf8');
const { outputFiles: [demo] } = await build({
  entryPoints: [fileURLToPath(new URL('../../src/v4b/render/wx-entry.ts', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020',
});
const { outputFiles: [fixture] } = await build({
  entryPoints: [fileURLToPath(new URL('./wx-regressions.mjs', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020',
});
const index = JSON.parse(await readFile(path.join(dist, 'atlas/index.json'), 'utf8'));
const jsonFiles = Object.fromEntries(await Promise.all(['index.json', ...index.pages].map(async file => [
  `atlas/${file}`, await readFile(path.join(dist, 'atlas', file), 'utf8'),
])));
const frames = Object.assign({}, ...index.pages.map(file => JSON.parse(jsonFiles['atlas/' + file]).frames));
// WeChat packs exactly the 22 live monster frames, bounded by display size; the old loops and bases stay out.
const monsters = Object.keys(frames).filter(id => id.startsWith('en-')).sort();
assert.deepEqual(monsters, [...CLAY_ACTIVE_MONSTER_FRAMES].sort());
for (const id of monsters) {
  const size = id === 'en-bat' ? 224 : /^en-(boss|caveking|heartdemon)-pose-/.test(id) ? 160 : 128;
  assert.equal(frames[id]?.frame.w, size, id);
  if (id !== 'en-bat') assert.equal(frames[id].frame.h, size, id + ' keeps the square pose canvas');
}
for (const id of ['en-furnace', 'en-furnace-r1', 'en-furnace-h0', 'en-boss', 'en-boss-w1', 'en-fox', clayPoseFrame('fox', 'smash')]) {
  assert.equal(frames[id], undefined, id + ' is not packed for WeChat');
}
const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><link rel="icon" href="data:,"><style>body { margin: 0 }</style>');
    return;
  }
  const filename = new URL(req.url, 'http://localhost').pathname.slice(1);
  const type = filename === 'assets/tap.wav' ? 'audio/wav' :
    /^atlas\/page-\d+\.png$/.test(filename) ? 'image/png' : null;
  if (type) {
    try {
      const bytes = await readFile(path.join(dist, filename));
      res.writeHead(200, { 'Content-Type': type });
      res.end(bytes);
      return;
    } catch { /* report the missing package file */ }
  }
  res.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

let browser;
try {
  browser = await launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const address = `http://127.0.0.1:${server.address().port}/`;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

  async function load({ missingIntl = false, legacyWindow = false, realGame = false, dpr = 2, width = 390, benchmark } = {}) {
    await page.goto(address);
    const intl = await page.evaluate(({ source, jsonFiles, missingIntl, legacyWindow, dpr, width, benchmark }) => {
      const hooks = new Map();
      const calls = {
        resume: 0, suspend: 0, webContexts: 0, webPlays: 0, decodes: 0, audioReads: 0,
        innerContexts: 0, innerPlays: 0, innerStops: 0, windowReads: 0, legacyReads: 0,
        vibration: null, options: null,
      };
      const subscribe = name => listener => {
        if (!hooks.has(name)) hooks.set(name, new Set());
        hooks.get(name).add(listener);
      };
      const unsubscribe = name => listener => hooks.get(name)?.delete(listener);
      const emit = (name, event) => { for (const listener of hooks.get(name) ?? []) listener(event); };
      let main;
      let audioState = 'suspended';
      const originalIntl = globalThis.Intl;
      if (missingIntl) delete globalThis.Intl;
      const intlAbsent = typeof Intl === 'undefined' && !('Intl' in globalThis);
      const fakeGlobal = {
        performance, requestAnimationFrame, cancelAnimationFrame,
        // The bundle's globalThis shim and bare Intl must use the same global binding.
        get Intl() { return globalThis.Intl; },
        set Intl(value) { globalThis.Intl = value; },
      };
      let viewport = {
        windowWidth: width, windowHeight: 844, pixelRatio: dpr,
        safeArea: { left: 0, top: 38, right: width, bottom: 810 },
      };
      const wx = {
        createCanvas() {
          const canvas = document.createElement('canvas');
          const getContext = canvas.getContext.bind(canvas);
          canvas.getContext = (type, options) => {
            if (type === 'webgl2') throw new Error('The wx shim exposes WebGL 1');
            const context = getContext(type, options);
            if (context && type === '2d') {
              const measure = context.measureText.bind(context);
              context.measureText = text => ({ width: measure(text).width });
            }
            return context;
          };
          if (!main) {
            main = canvas;
            canvas.id = 'screen';
            canvas.style.cssText = 'width:390px;height:844px;display:block';
            canvas.addEventListener = undefined;
            canvas.removeEventListener = undefined;
            document.body.append(canvas);
          }
          return canvas;
        },
        createImage: () => new Image(),
        getWindowInfo: legacyWindow ? undefined : () => { calls.windowReads++; return viewport; },
        getSystemInfoSync: () => { calls.legacyReads++; return viewport; },
        getDeviceInfo: () => ({ benchmarkLevel: benchmark }),
        getMenuButtonBoundingClientRect: () => ({ left: 303, top: 44, right: 381, bottom: 76 }),
        getLaunchOptionsSync: () => ({ query: { seed: 'first' } }),
        setInnerAudioOption: options => { calls.options = options; },
        createWebAudioContext() {
          calls.webContexts++;
          return {
            get state() { return audioState; },
            resume() { calls.resume++; audioState = 'running'; },
            suspend() { calls.suspend++; audioState = 'suspended'; },
            decodeAudioData(bytes, success, failure) {
              calls.decodes++;
              if (calls.decodes === 1) {
                queueMicrotask(() => failure(new Error('transient decoder failure')));
                return;
              }
              if (calls.decodes === 2) {
                queueMicrotask(() => success(bytes));
                return { then: true };
              }
              return Promise.resolve(bytes);
            },
            createBufferSource: () => ({ connect() {}, start() { calls.webPlays++; } }),
          };
        },
        createInnerAudioContext() {
          calls.innerContexts++;
          return { stop() { calls.innerStops++; }, play() { calls.innerPlays++; } };
        },
        onAudioInterruptionEnd: subscribe('audio'),
        getStorageSync: key => localStorage.getItem(key) ?? '',
        setStorageSync: (key, value) => localStorage.setItem(key, value),
        removeStorageSync: key => localStorage.removeItem(key),
        getFileSystemManager: () => ({
          readFileSync(file) {
            if (!(file in jsonFiles)) throw new Error(`Missing packaged file: ${file}`);
            return jsonFiles[file];
          },
          readFile({ filePath, success, fail }) {
            calls.audioReads++;
            fetch(filePath).then(response => {
              if (!response.ok) throw new Error(`Missing packaged file: ${filePath}`);
              return response.arrayBuffer();
            }).then(data => success({ data }), fail);
          },
        }),
        vibrateShort: ({ type }) => { calls.vibration = type; },
        onShow: subscribe('show'),
        onHide: subscribe('hide'),
        onWindowResize: subscribe('resize'),
        onTouchStart: subscribe('down'),
        onTouchMove: subscribe('move'),
        onTouchEnd: subscribe('up'),
        onTouchCancel: subscribe('cancel'),
        offTouchStart: unsubscribe('down'),
        offTouchMove: unsubscribe('move'),
        offTouchEnd: unsubscribe('up'),
        offTouchCancel: unsubscribe('cancel'),
      };

      // Execute the actual IIFE with native canvas/image objects but without DOM
      // globals or dynamic code generation, as in a WeChat game runtime.
      const noEval = () => { throw new Error('Dynamic code generation in wx bundle'); };
      const run = script => new Function('wx', 'GameGlobal', 'globalThis', 'window', 'document',
        'navigator', 'WebGLRenderingContext', 'HTMLCanvasElement', 'HTMLImageElement', 'Image',
        'fetch', 'Function', script)(wx, fakeGlobal, fakeGlobal, undefined, undefined, undefined, undefined,
        undefined, undefined, undefined, undefined, noEval);
      run(source);
      window.wxTest = {
        state: () => fakeGlobal.__v4bPixi?.() ?? fakeGlobal.__v4b?.scene,
        game: () => fakeGlobal.__v4b,
        tap: (x, y) => {
          const game = fakeGlobal.__v4b;
          const point = { identifier: 7, clientX: x * viewport.windowWidth / game.layout.width,
            clientY: y * viewport.windowHeight / game.layout.height };
          emit('down', { changedTouches: [point] });
          emit('up', { changedTouches: [point] });
        },
        touch: (x = 195, y = 422) => emit('down', { changedTouches: [{ identifier: 7, pageX: x, pageY: y }] }),
        resize: () => {
          viewport = {
            windowWidth: 320, windowHeight: 640, pixelRatio: 1.5,
            safeArea: { left: 0, top: 30, right: 320, bottom: 620 },
          };
          const { windowWidth, windowHeight } = viewport;
          main.style.width = `${windowWidth}px`;
          main.style.height = `${windowHeight}px`;
          emit('resize', { windowWidth, windowHeight });
        },
        hide: () => emit('hide'),
        show: () => emit('show', { query: { seed: 'share' } }),
        run,
        globals: fakeGlobal,
        calls,
      };
      return { intlAbsent, intlPresent: typeof Intl === 'object', intlPreserved: Intl === originalIntl };
    }, { source: realGame ? game : demo.text, jsonFiles, missingIntl, legacyWindow, dpr, width, benchmark });
    assert.deepEqual(intl, { intlAbsent: missingIntl, intlPresent: true, intlPreserved: !missingIntl });
    await page.waitForFunction(() => window.wxTest.state(), null, { timeout: 10000 });
  }

  const pixels = () => page.locator('#screen').screenshot({ scale: 'css' });

  await load({ missingIntl: true, legacyWindow: true });
  assert.equal(await page.evaluate(() => window.wxTest.state().query.seed), 'first');
  assert.deepEqual(await page.evaluate(() => window.wxTest.calls.options), {
    obeyMuteSwitch: false, mixWithOther: true,
  });
  assert.equal(await page.locator('#screen').evaluate(element => element.width), 720, 'DPR applied');
  const playing = await pixels();
  await assertIcyFox(playing);
  await page.evaluate(() => window.wxTest.touch());
  const tapped = await page.evaluate(() => window.wxTest.state());
  assert.equal(tapped.taps, 1);
  assert.deepEqual(tapped.lastPoint, { x: 180, y: 389.5 });
  assert.equal(await page.evaluate(() => window.wxTest.calls.vibration), 'light');
  await page.evaluate(() => { for (let i = 0; i < 5; i++) window.wxTest.touch(); });
  assert.deepEqual(await page.evaluate(() => {
    const { innerContexts, innerPlays, webContexts, webPlays, audioReads } = window.wxTest.calls;
    return { innerContexts, innerPlays, webContexts, webPlays, audioReads };
  }), { innerContexts: 4, innerPlays: 6, webContexts: 0, webPlays: 0, audioReads: 0 });

  const saved = await page.evaluate(() => {
    window.wxTest.hide();
    return localStorage.getItem('v4b.pixi-demo');
  });
  assert.equal(saved, 'v4b:6', 'node value saved synchronously during wx.onHide');
  await page.evaluate(() => window.wxTest.show());
  assert.deepEqual(await page.evaluate(() => {
    const { paused, visible, taps, query } = window.wxTest.state();
    return { paused, visible, taps, query };
  }), {
    paused: true, visible: true, taps: 6, query: { seed: 'share' },
  });
  assert.ok(await page.evaluate(() => window.wxTest.calls.innerStops >= 10));
  const paused = await pixels();
  await assertIcyFox(paused);
  assert.notDeepEqual(await actionPixels(paused, 34), await actionPixels(playing, 34), 'pause prompt is rendered');
  assert.deepEqual(paused, await pixels(), 'paused screen stops animating');

  await page.evaluate(() => {
    window.wxTest.resize();
    window.wxTest.touch(80, 480);
  });
  assert.deepEqual(await page.locator('#screen').evaluate(({ width, height }) => ({ width, height })), {
    width: 540, height: 1080,
  }, 'resize updates the logical stage and DPR');
  assert.deepEqual(await page.evaluate(() => window.wxTest.state().lastPoint), { x: 90, y: 540 });
  assert.deepEqual(await page.evaluate(() => {
    const { windowReads, legacyReads } = window.wxTest.calls;
    return { windowReads, legacyReads };
  }), { windowReads: 0, legacyReads: 2 }, 'cached geometry is used on touch');
  assert.equal(await page.evaluate(() => window.wxTest.state().paused), false);

  await load();
  assert.equal(await page.evaluate(() => window.wxTest.state().taps), 6, 'reload reads saved value');
  assert.equal(await page.evaluate(() => window.wxTest.calls.windowReads), 1, 'modern window API is used when available');
  await page.evaluate(source => window.wxTest.run(source), fixture.text);
  const paths = ['assets/tap.wav', 'assets/tap.wav?promise'];
  await page.evaluate(paths => window.wxTest.globals.openWebAudio(paths), paths);
  const playWebAudio = path => page.evaluate(path => window.wxTest.globals.playWebAudio(path), path);
  await playWebAudio(paths[0]);
  await page.waitForFunction(() => window.wxTest.calls.innerPlays === 1);
  await playWebAudio(paths[0]);
  await page.waitForFunction(() => window.wxTest.calls.webPlays === 1);
  await playWebAudio(paths[0]);
  await playWebAudio(paths[1]);
  await page.waitForFunction(() => window.wxTest.calls.webPlays === 3);
  assert.deepEqual(await page.evaluate(() => {
    const { webContexts, decodes, innerPlays } = window.wxTest.calls;
    return { webContexts, decodes, innerPlays };
  }), { webContexts: 1, decodes: 3, innerPlays: 1 }, 'opt-in WebAudio recovers, caches success and accepts both decode APIs');
  const { renderingToScreen, records } = await page.evaluate(() => window.wxTest.globals.cycleAtlases());
  assert.equal(renderingToScreen, false, 'Pixi uses its native canvas path');
  assert.deepEqual(records, Array.from({ length: 4 }, () => ({
    uploaded: index.pages.length, released: index.pages.length, framesReleased: true, sourcesReleased: true,
  })), 'each scene releases every atlas page, frame and GPU texture');
  await load({ realGame: true, missingIntl: true, dpr: 3, benchmark: 20 });
  const wait = scene => page.waitForFunction(scene => window.wxTest.game()?.scene === scene, scene);
  // Presses inside the post-scene-change grace window are ignored by design; wait it out like a player would.
  const ready = () => page.waitForFunction(() => window.wxTest.game()?.inputReady !== false);
  const press = async id => { await ready(); return page.evaluate(id => {
    const t = window.wxTest;
    const r = t.game().layout.buttons.find(button => button.id === id);
    if (!r) throw new Error(`Missing game button ${id}`);
    t.tap(r.x + r.w / 2, r.y + r.h / 2);
  }, id); };
  await wait('title');
  const clay = !!frames['ui-clay-wheel'];
  assert.equal(await page.evaluate(() => window.wxTest.game().theme), clay ? 'clay' : 'cartoon');
  const hasSwitch = () => page.evaluate(() => window.wxTest.game().layout.buttons.some(b => b.id === 'theme'));
  assert.equal(await hasSwitch(), false, 'single-atlas title hides theme switch');
  await press('settings');
  assert.equal(await hasSwitch(), false, 'single-atlas settings hide theme switch');
  await press('back');
  assert.equal(await page.evaluate(() => window.wxTest.game().layout.resolution), 3);
  await press('start');
  await wait('starter');
  await press('starter-confirm');
  await wait('map');
  assert.ok(await page.evaluate(() => window.wxTest.game().layout.safe.y >= 76 * 360 / 390));
  await page.waitForFunction(() => window.wxTest.game().layout.nodes.some(node => node.open && node.visible));
  await ready();
  await page.evaluate(() => {
    const t = window.wxTest;
    const node = t.game().layout.nodes.find(node => node.open && node.visible);
    t.tap(node.x, node.y);
  });
  await wait('battle');
  const hidden = await page.evaluate(() => {
    const t = window.wxTest;
    t.hide();
    return { paused: t.game().paused, save: JSON.parse(localStorage.getItem('v4b.expedition').slice(4)).run };
  });
  assert.ok(hidden.paused);
  assert.equal(hidden.save.currentNodeId, 'n1_firstFight');
  assert.equal(hidden.save.phase, 'battle');
  await page.evaluate(() => window.wxTest.show());
  assert.deepEqual(await page.evaluate(() => {
    const { paused, visible } = window.wxTest.game();
    return { paused, visible };
  }), { paused: true, visible: true });
  await press('resume');
  await page.waitForFunction(() => window.wxTest.game().state.time > 180);
  assert.equal(await page.evaluate(() => window.wxTest.game().paused), false);
  await load({ realGame: true, dpr: 3, width: 800, benchmark: 8 });
  await wait('title');
  const wide = await page.evaluate(() => window.wxTest.game().layout);
  assert.equal(wide.resolution, 2, 'low benchmark caps HiDPI at 2×');
  assert.equal(wide.width, 800);
  assert.ok(wide.safe.x > 185 && wide.safe.x + wide.safe.w < 615, 'wide wx window centers the 430 px stage');
  assert.deepEqual(errors, [], 'wx runtime emitted no page or console errors');
  console.log('V4-B wx shim: title → starter → map → battle via touches, capsule-safe HUD, synchronous storage and pause, WebGL 1 pixels, audio and atlas release verified.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
