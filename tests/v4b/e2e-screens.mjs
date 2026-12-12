import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../v3/pw.mjs';
import { assertSafe, journey, makeDriver } from './e2e-driver.mjs';

const directory = new URL('../../build/v4b-shots/', import.meta.url);
const viewports = [[375, 667], [393, 659], [393, 852], [402, 874], [430, 932]];
await mkdir(directory, { recursive: true });
const browser = await launch();

try {
  const driver = await makeDriver(browser);
  const { page } = driver;
  const captured = new Set();
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => window.__v4b.layout.width === w && window.__v4b.layout.height === h, [width, height]);
    const box = await page.locator('#game').boundingBox();
    assert.ok(Math.abs(box.width - width) < .1 && Math.abs(box.height - height) < .1 && box.x === 0 && box.y === 0,
      `Canvas fills ${width}×${height}: ${JSON.stringify(box)}`);
  };
  const capture = async (scene, display) => {
    assertSafe((await driver.read()).layout, scene);
    if (captured.has(scene)) return;
    // Sample settled pages, but never sleep through a held input or a combat keyframe.
    if (!display && !['battle', 'heart-demon', 'tribulation', 'loading'].includes(scene)) {
      await page.waitForFunction(() => window.__v4b.inputReady);
      await page.waitForTimeout(300);
    }
    for (const [width, height] of viewports) {
      await resize(width, height);
      assertSafe((await driver.read()).layout, `${scene} at ${width}×${height}`);
      if (width === 393) {
        const save = () => page.screenshot({ path: new URL(`${width}x${height}-${scene}.png`, directory).pathname });
        if (display) await display(save);
        else await save();
      }
    }
    await resize(393, 852);
    captured.add(scene);
  };

  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const pattern = '**/atlas/page-*.webp';
  await page.route(pattern, async route => { await blocked; await route.continue(); });
  try {
    await driver.load();
    await driver.wait('loading');
    await capture('loading');
  } finally {
    release();
    await page.unroute(pattern);
  }
  await driver.wait('title');

  // Safari toolbar change can report the new visual viewport before window.innerHeight changes.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 659 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => window.innerHeight === 852 && window.__v4b.layout.height === 659);
  assertSafe((await driver.read()).layout, 'toolbar expanded');
  await page.evaluate(() => {
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => window.__v4b.layout.height === 852);
  await page.setViewportSize({ width: 960, height: 800 });
  await page.waitForFunction(() => window.__v4b.layout.width === 430 && window.__v4b.layout.height === 800);
  assert.equal((await page.locator('#game').boundingBox()).x, 265);
  assert.match(await page.evaluate(() => getComputedStyle(document.body, '::before').filter), /blur/);
  await resize(393, 852);

  // Exercise the other branch choices from the standalone pointer journey.
  await journey(driver, { banner: false, escort: true, capture, captureEffects: true });
  assert.deepEqual([...captured].sort(), [
    'art-book', 'battle', 'greatsword', 'heart-demon', 'kill-orbs', 'loading', 'lot', 'lot-reveal', 'map', 'offer', 'offer-detail',
    'omen', 'pause', 'realm-jindan', 'realm-zhuji', 'rest', 'settings', 'settlement', 'slot-detail', 'sword-rain', 'teahouse',
    'title', 'tribulation', 'tune',
  ]);
  assert.deepEqual(driver.errors, []);
  for (const [width, height] of viewports) {
    console.log(`V4-B ${width}×${height}: ${captured.size} screens and safe-stage geometry verified.`);
  }

  // Capture the reference Canvas demo with the same phone viewports for side-by-side comparison.
  const legacy = await browser.newPage();
  const base = process.env.BASE_URL || 'http://localhost:4176/';
  for (const height of [852, 659]) {
    await legacy.setViewportSize({ width: 393, height });
    await legacy.goto(new URL('legacy.html', base).href);
    await legacy.waitForFunction(() => window.__v4b?.scene === 'title' && window.__v4b.buttons().length > 0);
    await legacy.screenshot({ path: new URL(`393x${height}-legacy-title.png`, directory).pathname });
    const p = await legacy.evaluate(() => {
      const game = window.__v4b;
      const b = game.buttons().find(button => button.id === 'start');
      const rect = document.querySelector('canvas').getBoundingClientRect();
      return { x: rect.x + rect.width * (b.x + b.w / 2) / 360, y: rect.y + rect.height * (b.y + b.h / 2) / game.L.H };
    });
    await legacy.mouse.click(p.x, p.y);
    await legacy.waitForFunction(() => window.__v4b.scene === 'play' && window.__v4b.game.enemies.length >= 2);
    await legacy.screenshot({ path: new URL(`393x${height}-legacy-battle.png`, directory).pathname });
  }
} finally {
  await browser.close();
}
