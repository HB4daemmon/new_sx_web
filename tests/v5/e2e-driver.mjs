// V5 网页端 e2e 驱动（对齐 tests/v4b/e2e-driver.mjs）。
// 读 `window.__v5`（V5Debug：scene / layout.buttons / status / state）并用 CDP 触摸点按画布；
// 画布版游戏合入前，旧 DOM 页没有 __v5，驱动自动退回 main[data-status] 与 #id 点击。
// 直接运行时做平台层自检（需先 npm run build:v5）：
//   PLAYWRIGHT_MODULE=/tmp/v4check/node_modules/playwright node tests/v5/e2e-driver.mjs
// 默认自起静态服务指向 dist-v5/game；设置 BASE_URL 则改测该地址。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toCenter = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export async function makeDriver(browser, { base, width = 393, height = 852, dpr = 1 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: dpr });
  const session = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

  /** 当前场景快照。画布版：__v5；旧 DOM 版：main[data-status] 第一段即场景。 */
  const read = () => page.evaluate(() => {
    const debug = window.__v5;
    if (debug) {
      const { scene, paused, inputReady, layout, status, state } = debug;
      return { canvas: true, scene, paused, inputReady, layout, status: status ?? '', state };
    }
    const status = document.querySelector('main')?.dataset.status ?? '';
    return { canvas: false, scene: status.split('/')[0] || 'boot', status, layout: null, state: null };
  });
  const wait = async (scene, timeout = 15000) => {
    await page.waitForFunction(scene => {
      const now = window.__v5?.scene ?? document.querySelector('main')?.dataset.status?.split('/')[0];
      return now === scene;
    }, scene, { timeout });
    return read();
  };
  const waitStatus = (part, timeout = 15000) => page.waitForFunction(part => {
    const status = window.__v5?.status ?? document.querySelector('main')?.dataset.status ?? '';
    return status.includes(part);
  }, part, { timeout });
  const load = (file = 'index.html', query = '') => page.goto(new URL(file + query, base).href);
  const canvasBox = () => page.locator('#game, main canvas').first().boundingBox();

  /** 在画布上按逻辑坐标拖动（layout 宽高换算到画布 CSS 盒）。 */
  const drag = async (points, whilePressed) => {
    await page.waitForFunction(() => window.__v5?.inputReady !== false, null, { timeout: 5000 });
    const { layout } = await read();
    const box = await canvasBox();
    const sx = layout ? box.width / layout.width : 1, sy = layout ? box.height / layout.height : 1;
    for (const [i, p] of points.entries()) {
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: box.x + p.x * sx, y: box.y + p.y * sy, id: 1 }],
      });
    }
    try { await whilePressed?.(); } finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  const tap = p => drag([p]);
  /** 按钮：画布版按 layout.buttons 的 id 点中心；旧 DOM 版点击 #id。 */
  const press = async id => {
    const snapshot = await read();
    if (!snapshot.canvas) { await page.click('#' + id); return; }
    const r = snapshot.layout.buttons.find(button => button.id === id);
    assert.ok(r, `Button ${id} exists (available: ${snapshot.layout.buttons.map(b => b.id)})`);
    assert.ok(!r.disabled, `Button ${id} is enabled`);
    await tap(toCenter(r));
  };
  /** 模拟切后台/回前台（web-mock 监听 visibilitychange 与 pagehide/pageshow）。 */
  const hide = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  const show = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  return { page, read, wait, waitStatus, load, drag, tap, press, hide, show, errors };
}

/** 画布版：所有按钮在安全区内、触控目标不小于 44 逻辑像素（按 393 宽换算）。 */
export function assertSafe(layout, scene) {
  const { safe, width, height } = layout;
  const u = Math.min(430, width) / 393;
  for (const r of layout.buttons) {
    assert.ok(r.h >= 44 * u - .1 || r.w >= 44 * u - .1, `${scene} ${r.id} has a 44 px touch target`);
    assert.ok(r.x >= safe.x - .1 && r.y >= safe.y - .1 && r.x + r.w <= safe.x + safe.w + .1 &&
      r.y + r.h <= safe.y + safe.h + .1 && r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height,
    `${scene} ${r.id} stays inside the safe area: ${JSON.stringify({ safe, r })}`);
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webp': 'image/webp', '.png': 'image/png', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

/** 静态服务 dist-v5/game（与 scripts/serve.mjs 相同的 MIME），返回 { base, close }。 */
export async function serveGame(dir = fileURLToPath(new URL('../../dist-v5/game/', import.meta.url))) {
  const server = createServer(async (req, res) => {
    try {
      const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = path.resolve(dir, '.' + name + (name.endsWith('/') ? 'index.html' : ''));
      if (!file.startsWith(path.resolve(dir) + path.sep)) throw new Error('Forbidden');
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { base: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function selfTest() {
  const { launch } = await import('../v3/pw.mjs');
  const { createGame, LEVELS } = await import('../../build/v5/core/index.js');
  const served = process.env.BASE_URL ? null : await serveGame();
  const base = process.env.BASE_URL || served.base;
  const browser = await launch();
  try {
    // 1) 网页平台层：smoke.html 用 web-mock 跑冒烟场景。
    const driver = await makeDriver(browser, { base });
    const { page, load, wait, read, tap, hide, show, errors } = driver;
    await load('chapter.json'); // 同源空白页清存档，避免中断尚在加载的场景
    await page.evaluate(() => localStorage.clear());
    await load('smoke.html');
    await page.waitForFunction(() => window.__v5?.inputReady, null, { timeout: 15000 });
    let snap = await wait('smoke');
    assert.ok(snap.state.chapter, 'chapter.json read through platform.readJson');
    await tap({ x: 196, y: 400 });
    await tap({ x: 120, y: 300 });
    snap = await read();
    assert.equal(snap.state.taps, 2, 'canvas touches reach the platform pointer stream');
    assert.ok(Math.abs(snap.state.lastPoint.x - 120 * snap.layout.width / 393) < 1.5, 'touch maps into logical coordinates');
    await hide();
    assert.equal(await page.evaluate(() => localStorage.getItem('yizhi5.smoke')), '2', 'synchronous save on pagehide');
    await show();
    assert.equal((await read()).paused, true, 'returning to the page pauses the scene');
    const ink = await page.evaluate(() => {
      const ink = window.__v5platform.ink, game = document.querySelector('#game');
      const a = ink.getBoundingClientRect(), b = game.getBoundingClientRect();
      return { pointer: getComputedStyle(ink).pointerEvents, same: ['x', 'y', 'width', 'height'].every(k => Math.abs(a[k] - b[k]) < 0.5),
        after: game.nextElementSibling === ink };
    });
    assert.deepEqual(ink, { pointer: 'none', same: true, after: true }, 'ink overlay covers the canvas without taking input');
    const platform = await page.evaluate(async request => {
      const p = window.__v5platform;
      const worker = p.createWorker('preview');
      const answer = await new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('worker timeout')), 8000);
        worker.onMessage(resolve);
        worker.postMessage(request);
      });
      worker.terminate();
      const clay = await p.readJson(p.clayAtlasDir + '/index.json');
      return { kind: p.kind, id: answer.id, fate: answer.line.fate, font: await p.loadFont('Brush', 'brush.woff2'),
        clay: Object.keys(clay.frames).length, format: clay.format };
    }, { id: 9, state: createGame({ level: LEVELS.first, seed: 1 }), raw: 0, ult: false, tap: false, snap: false });
    assert.equal(platform.kind, 'web');
    assert.equal(platform.id, 9, 'module worker answers through platform.createWorker');
    assert.ok(['stay', 'fall', 'die'].includes(platform.fate));
    assert.equal(platform.font, 'Brush', 'FontFace loads the bundled brush font');
    assert.deepEqual([platform.clay, platform.format], [17, 'webp'], 'clay atlas shipped with the web build');
    for (const file of ['assets/v4b/clay/mat-teal.webp', 'assets/tap.wav', 'music/battle.mp3', 'atlas/index.json']) {
      assert.equal((await page.request.get(new URL(file, base).href)).status(), 200, file);
    }
    await load('smoke.html');
    await page.waitForFunction(() => window.__v5?.inputReady, null, { timeout: 15000 });
    assert.equal((await read()).state.taps, 2, 'reload restores the saved value');
    assert.deepEqual(errors, [], 'smoke page emitted no errors');
    await page.close();

    // 2) 正式入口：标题 → 地图（画布版用 __v5 按钮，旧 DOM 版用 #begin）。
    const game = await makeDriver(browser, { base });
    await game.load();
    const title = await game.wait('title', 20000);
    if (title.canvas) assertSafe(title.layout, 'title');
    await game.press(title.canvas ? (title.layout.buttons.find(b => /start|begin/.test(b.id))?.id ?? 'start') : 'begin');
    await game.wait('map');
    assert.deepEqual(game.errors, [], 'game page emitted no errors');
    console.log(`V5 web e2e driver OK (${title.canvas ? 'canvas __v5' : 'legacy DOM'} entry): smoke taps/save/pause, ink overlay, ` +
      'module worker, FontFace, clay atlas and audio assets; title → map.');
  } finally {
    await browser.close();
    await served?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await selfTest();
