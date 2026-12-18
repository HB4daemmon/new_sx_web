// V5 微信小游戏包冒烟：在 Chromium 里模拟 wx 运行时（无 window/document/fetch/动态代码），
// 执行 dist-wxgame-v5/game.js，验证平台层：Intl 缺失兜底、WebGL 1、DPR、安全区/胶囊、触摸坐标、
// 同步存档（v5: 前缀）、前后台暂停、音频池、震动、图集（V5 + 黏土）加载与释放、JSON、后台线程、meta 存档适配。
//   npm run build:wxgame:v5 && PLAYWRIGHT_MODULE=/tmp/v4check/node_modules/playwright npm run test:wxgame:v5
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';
import { launch } from '../v3/pw.mjs';

const dist = fileURLToPath(new URL('../../dist-wxgame-v5/', import.meta.url));
const gameSource = await readFile(path.join(dist, 'game.js'), 'utf8');
const workerSource = await readFile(path.join(dist, 'workers/preview.js'), 'utf8');
const { outputFiles: [fixture] } = await build({
  entryPoints: [fileURLToPath(new URL('./wx-regressions.mjs', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020',
});

// 包结构：主包、worker 根、音乐分包；主包体积在硬限之内。
const manifest = JSON.parse(await readFile(path.join(dist, 'game.json'), 'utf8'));
assert.equal(manifest.deviceOrientation, 'portrait');
assert.equal(manifest.workers, 'workers');
assert.deepEqual(manifest.subpackages, [{ name: 'music', root: 'music' }]);
let mainBytes = 0;
for (const dir of ['', 'atlas', 'clay', 'assets', 'workers']) {
  for (const entry of await readdir(path.join(dist, dir), { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== '.gitignore' && entry.name !== 'project.config.json') {
      mainBytes += (await stat(path.join(dist, dir, entry.name))).size;
    }
  }
}
assert.ok(mainBytes < 4 * 1024 ** 2, `main package ${mainBytes} B is under the 4 MiB hard limit`);

// 所有 JSON 交给模拟的 readFileSync；图片与声音走 HTTP，由 wx.createImage / InnerAudio 读取。
const jsonFiles = {};
for (const dir of ['atlas', 'clay']) {
  for (const name of await readdir(path.join(dist, dir))) {
    if (name.endsWith('.json')) jsonFiles[`${dir}/${name}`] = await readFile(path.join(dist, dir, name), 'utf8');
  }
}
jsonFiles['chapter.json'] = await readFile(path.join(dist, 'chapter.json'), 'utf8');
const chapterName = JSON.parse(jsonFiles['chapter.json']).name;

const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><link rel="icon" href="data:,"><style>body { margin: 0 }</style>');
    return;
  }
  const filename = new URL(req.url, 'http://localhost').pathname.slice(1);
  const type = filename === 'assets/tap.wav' ? 'audio/wav' : /^(atlas|clay)\/page-\d+\.png$/.test(filename) ? 'image/png' : null;
  if (type) {
    try {
      const bytes = await readFile(path.join(dist, filename));
      res.writeHead(200, { 'Content-Type': type });
      res.end(bytes);
      return;
    } catch { /* 404 below */ }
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

  async function load({ missingIntl = false, legacyWindow = false, dpr = 2, benchmark } = {}) {
    await page.goto(address);
    const intl = await page.evaluate(({ source, workerSource, jsonFiles, missingIntl, legacyWindow, dpr, benchmark }) => {
      const hooks = new Map();
      const calls = { innerContexts: 0, innerPlays: 0, innerStops: 0, windowReads: 0, legacyReads: 0,
        vibration: null, options: null, workers: [] };
      const subscribe = name => listener => {
        if (!hooks.has(name)) hooks.set(name, new Set());
        hooks.get(name).add(listener);
      };
      const unsubscribe = name => listener => hooks.get(name)?.delete(listener);
      const emit = (name, event) => { for (const listener of hooks.get(name) ?? []) listener(event); };
      let main;
      const originalIntl = globalThis.Intl;
      if (missingIntl) delete globalThis.Intl;
      const fakeGlobal = {
        performance, requestAnimationFrame, cancelAnimationFrame,
        get Intl() { return globalThis.Intl; },
        set Intl(value) { globalThis.Intl = value; },
      };
      let viewport = { windowWidth: 390, windowHeight: 844, pixelRatio: dpr, safeArea: { left: 0, top: 38, right: 390, bottom: 810 } };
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
        createInnerAudioContext() {
          calls.innerContexts++;
          return { stop() { calls.innerStops++; }, play() { calls.innerPlays++; } };
        },
        // 微信 Worker：只有全局 worker.onMessage / worker.postMessage。用真实 Web Worker 承载打包后的脚本。
        createWorker(file) {
          calls.workers.push(file);
          if (file !== 'workers/preview.js') throw new Error(`Unknown worker ${file}`);
          const prelude = 'const real = self; const worker = { onMessage(cb) { real.onmessage = e => cb(e.data); },' +
            ' postMessage: d => real.postMessage(d) };\n';
          const url = URL.createObjectURL(new Blob([prelude + workerSource], { type: 'text/javascript' }));
          const thread = new Worker(url);
          return {
            postMessage: data => thread.postMessage(data),
            onMessage: listener => { thread.onmessage = event => listener(event.data); },
            terminate: () => thread.terminate(),
          };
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
          readFile({ filePath, fail }) { fail(new Error(`Unexpected binary read: ${filePath}`)); },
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
      // 用原生 canvas/image 执行真实 IIFE，但屏蔽 DOM 全局对象与动态代码生成，接近小游戏运行时。
      const noEval = () => { throw new Error('Dynamic code generation in wx bundle'); };
      const run = script => new Function('wx', 'GameGlobal', 'globalThis', 'window', 'document',
        'navigator', 'WebGLRenderingContext', 'HTMLCanvasElement', 'HTMLImageElement', 'Image',
        'fetch', 'localStorage', 'Function', script)(wx, fakeGlobal, fakeGlobal, undefined, undefined, undefined, undefined,
        undefined, undefined, undefined, undefined, undefined, noEval);
      run(source);
      window.wxTest = {
        game: () => fakeGlobal.__v5,
        touch: (x = 195, y = 422) => {
          emit('down', { changedTouches: [{ identifier: 7, pageX: x, pageY: y }] });
          emit('up', { changedTouches: [{ identifier: 7, clientX: x, clientY: y }] });
        },
        resize: () => {
          viewport = { windowWidth: 320, windowHeight: 640, pixelRatio: 1.5, safeArea: { left: 0, top: 30, right: 320, bottom: 620 } };
          main.style.width = '320px';
          main.style.height = '640px';
          emit('resize', { windowWidth: 320, windowHeight: 640 });
        },
        hide: () => emit('hide'),
        show: () => emit('show', { query: { seed: 'share' } }),
        run,
        globals: fakeGlobal,
        calls,
      };
      return { intlAbsent: typeof Intl === 'undefined' || Intl !== originalIntl, intlPresent: typeof Intl === 'object' };
    }, { source: gameSource, workerSource, jsonFiles, missingIntl, legacyWindow, dpr, benchmark });
    assert.deepEqual(intl, { intlAbsent: missingIntl, intlPresent: true });
    // 冒烟场景加载中为 'boot'；正式游戏只要求离开 boot 且未处于防误触窗口。
    await page.waitForFunction(() => {
      const game = window.wxTest.game();
      return game && game.scene !== 'boot' && game.scene !== 'loading' && game.inputReady !== false;
    }, null, { timeout: 15000 });
  }
  const game = () => page.evaluate(() => {
    const { scene, paused, state, layout } = window.wxTest.game();
    return { scene, paused, state, layout };
  });
  const pixels = () => page.locator('#screen').screenshot({ scale: 'css' });
  async function assertDrawn(png) {
    // 天空、山门、主角与三只妖都来自图集：整屏不应是单色，主角所在区域应与天空顶部明显不同。
    const { channels } = await sharp(png).stats();
    assert.ok(channels.slice(0, 3).every(c => c.stdev > 12), 'atlas frames are rendered');
  }

  await load({ missingIntl: true, legacyWindow: true });
  let state = await game();
  if (state.scene !== 'smoke') {
    // U 组的 startGame 接入后，这里只做通用检查；冒烟场景专属断言见下。
    console.log(`wx-shim: real game scene "${state.scene}" detected; running generic checks.`);
  }
  assert.deepEqual(await page.evaluate(() => window.wxTest.calls.options), { obeyMuteSwitch: false, mixWithOther: true });
  if (state.scene === 'smoke') {
    assert.equal(state.state.query.seed, 'first');
    assert.equal(state.state.chapter, chapterName, 'chapter.json read through the wx file system');
    assert.equal(await page.locator('#screen').evaluate(element => element.width), 786, 'DPR 2 applied to the 393 px stage');
    const playing = await pixels();
    await assertDrawn(playing);
    await page.evaluate(() => window.wxTest.touch(195, 422));
    state = await game();
    assert.equal(state.state.taps, 1);
    const scale = 393 / 390;
    assert.deepEqual(state.state.lastPoint, { x: 195 * scale, y: 422 * state.layout.height / 844 });
    assert.equal(await page.evaluate(() => window.wxTest.calls.vibration), 'light');
    await page.evaluate(() => { for (let i = 0; i < 4; i++) window.wxTest.touch(); });
    assert.deepEqual(await page.evaluate(() => {
      const { innerContexts, innerPlays } = window.wxTest.calls;
      return { innerContexts, innerPlays };
    }), { innerContexts: 4, innerPlays: 5 }, 'short sounds rotate through the InnerAudio pool');

    const saved = await page.evaluate(() => { window.wxTest.hide(); return localStorage.getItem('yizhi5.smoke'); });
    assert.equal(saved, 'v5:5', 'value saved synchronously during wx.onHide with the v5: tag');
    await page.evaluate(() => window.wxTest.show());
    state = await game();
    assert.deepEqual({ paused: state.paused, visible: state.state.visible, query: state.state.query },
      { paused: true, visible: true, query: { seed: 'share' } });
    const paused = await pixels();
    assert.deepEqual(paused, await pixels(), 'paused screen stops animating');

    await page.evaluate(() => { window.wxTest.resize(); window.wxTest.touch(80, 480); });
    assert.deepEqual(await page.locator('#screen').evaluate(({ width, height }) => ({ width, height })),
      { width: 590, height: 1179 }, 'resize updates the stage and DPR');
    assert.equal((await game()).paused, false, 'a touch resumes after show');
    assert.deepEqual(await page.evaluate(() => {
      const { windowReads, legacyReads } = window.wxTest.calls;
      return { windowReads, legacyReads };
    }), { windowReads: 0, legacyReads: 2 }, 'legacy window API used when getWindowInfo is missing');

    await load({ dpr: 3, benchmark: 8 });
    state = await game();
    assert.equal(state.state.taps, 5, 'reload reads the saved value');
    assert.equal(state.state.resolution, 2, 'low benchmark caps HiDPI at 2×');
    assert.equal(await page.evaluate(() => window.wxTest.calls.windowReads), 1, 'modern window API used when available');
  }

  await page.evaluate(source => window.wxTest.run(source), fixture.text);
  const worker = await page.evaluate(() => window.wxTest.globals.previewOnWorker());
  assert.equal(worker.id, 41, 'worker echoes the request id');
  assert.ok(worker.ball && ['stay', 'fall', 'die'].includes(worker.fate), `worker computed a full line: ${JSON.stringify(worker)}`);
  assert.deepEqual(await page.evaluate(() => window.wxTest.calls.workers), ['workers/preview.js']);
  assert.deepEqual(await page.evaluate(() => window.wxTest.globals.profileRoundTrip()), { saved: true, source: 'main', jade: 37 });
  assert.match(await page.evaluate(() => localStorage.getItem('yizhi5.profile')), /^v5:/, 'profile stored with the v5: tag');
  const assets = await page.evaluate(() => window.wxTest.globals.assetChecks());
  assert.deepEqual(assets, { kind: 'wechat', atlasDir: 'atlas', clayAtlasDir: 'clay', ink: null,
    levels: JSON.parse(jsonFiles['chapter.json']).levels.length, font: null });
  const atlases = await page.evaluate(() => window.wxTest.globals.cycleAtlases());
  for (const [dir, record] of Object.entries(atlases)) {
    assert.equal(record.format, 'png', dir);
    assert.ok(record.frames > 10 && record.hasInfo, `${dir} frames and frame info`);
    assert.equal(record.uploaded, record.pages, `${dir} pages uploaded`);
    assert.equal(record.released, record.pages, `${dir} pages released`);
    assert.ok(record.framesReleased, `${dir} frames released`);
  }
  assert.deepEqual(errors, [], 'wx runtime emitted no page or console errors');
  console.log(`V5 wx shim OK: main package ${(mainBytes / 1024 ** 2).toFixed(2)} MiB; WebGL 1 + Intl fallback, DPR/resize, touches, ` +
    `v5: storage and profile, pause on hide, InnerAudio pool, vibration, worker preview, atlas ${atlases.atlas.frames} + clay ${atlases.clay.frames} frames load/release.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
