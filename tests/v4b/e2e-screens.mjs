import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import { launch } from '../v3/pw.mjs';
import { assertSafe, journey, makeDriver } from './e2e-driver.mjs';

const directory = new URL('../../build/v4b-shots/', import.meta.url);
const cartoonViewports = [[375, 667], [393, 659], [393, 852], [402, 874], [430, 932]];
await mkdir(directory, { recursive: true });
const browser = await launch();

async function captureTheme(clay) {
  const prefix = clay ? 'clay-' : '';
  const viewports = clay ? [[393, 659], [393, 852]] : cartoonViewports;
  const driver = await makeDriver(browser, { theme: clay ? 'clay' : undefined });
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
    assert.equal(await page.evaluate(() => window.__v4b.theme), clay ? 'clay' : 'cartoon');
    // Sample settled pages, but never sleep through a held input or a combat keyframe.
    if (!display && !['battle', 'heart-demon', 'tribulation', 'loading'].includes(scene)) {
      await page.waitForFunction(() => window.__v4b.inputReady);
      await page.waitForTimeout(300);
    }
    for (const [width, height] of viewports) {
      await resize(width, height);
      assertSafe((await driver.read()).layout, `${scene} at ${width}×${height}`);
      if (width === 393) {
        const save = () => page.screenshot({ path: new URL(`${prefix}${width}x${height}-${scene}.png`, directory).pathname });
        if (display) await display(save);
        else await save();
      }
    }
    await resize(393, 852);
    captured.add(scene);
  };

  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const pattern = clay ? '**/atlas-clay/page-*.webp' : '**/atlas/page-*.webp';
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
  await journey(driver, { banner: false, escort: true, capture, captureEffects: true, captureBosses: clay });
  assert.deepEqual([...captured].sort(), [
    'art-book', 'battle', 'greatsword', 'heart-demon', 'kill-orbs', 'loading', 'lot', 'lot-reveal', 'map', 'offer', 'offer-detail',
    'omen', 'pause', 'realm-jindan', 'realm-zhuji', 'rest', 'settings', 'settlement', 'slot-detail', 'sword-rain', 'teahouse',
    'title', 'tribulation', 'tune',
    ...(clay ? ['boss', 'caveKing'] : []),
  ].sort());
  assert.deepEqual(driver.errors, []);
  for (const [width, height] of viewports) {
    console.log(`V4-B ${clay ? 'clay' : 'cartoon'} ${width}×${height}: ${captured.size} screens and safe-stage geometry verified.`);
  }

  await page.close();
  if (clay) {
    const order = ['title', 'map', 'tune', 'battle', 'heart-demon', 'tribulation',
      'greatsword', 'sword-rain', 'kill-orbs', 'slot-detail', 'offer', 'offer-detail', 'teahouse', 'omen',
      'rest', 'realm-zhuji', 'realm-jindan', 'settlement', 'lot', 'lot-reveal', 'pause', 'settings', 'art-book', 'loading'];
    for (const height of [852, 659]) {
      // Two large boss screenshots beside the first eight cells. The rest fill two full rows.
      const w = 236, h = Math.round(height * w / 393), gap = 6;
      const tile = async (id, x, y, size = 1) => ({
        input: await sharp(new URL(`clay-393x${height}-${id}.png`, directory).pathname)
          .resize((w + gap) * size - gap, (h + gap) * size - gap).toBuffer(),
        left: x * (w + gap), top: y * (h + gap),
      });
      const tiles = await Promise.all([
        tile('boss', 0, 0, 2), tile('caveKing', 2, 0, 2),
        ...order.map((id, i) => i < 8 ? tile(id, 4 + i % 4, Math.floor(i / 4)) :
          tile(id, i % 8, 1 + Math.floor(i / 8))),
      ]);
      await sharp({ create: { width: 8 * (w + gap) - gap, height: 4 * (h + gap) - gap,
        channels: 3, background: '#163b40' } }).composite(tiles).png().toFile(new URL(`clay-review-${height}.png`, directory).pathname);
    }
  }
}

try {
  await captureTheme(true);
  await captureTheme(false);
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
  await legacy.close();
} finally {
  await browser.close();
}
