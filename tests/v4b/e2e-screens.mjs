import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../v3/pw.mjs';
import { assertSafe, journey, makeDriver } from './e2e-driver.mjs';

const directory = new URL('../../build/v4b-shots/', import.meta.url);
const viewports = [[360, 780], [390, 844], [430, 932]];
await mkdir(directory, { recursive: true });
const browser = await launch();

try {
  const driver = await makeDriver(browser);
  const { page } = driver;
  const captured = new Set();
  const capture = async scene => {
    assertSafe((await driver.read()).layout, scene);
    if (captured.has(scene)) return;
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(height => window.__v4b.layout.height === height, Math.round(360 * height / width));
      assertSafe((await driver.read()).layout, `${scene} at ${width}×${height}`);
      await page.screenshot({ path: new URL(`${width}x${height}-${scene}.png`, directory).pathname });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => window.__v4b.layout.height === Math.round(360 * 844 / 390));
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

  // Exercise the other branch choices from the standalone pointer journey.
  await journey(driver, { banner: false, escort: true, capture });
  assert.deepEqual([...captured].sort(), [
    'battle', 'heart-demon', 'loading', 'lot', 'lot-reveal', 'map', 'offer', 'omen', 'pause',
    'realm-jindan', 'realm-zhuji', 'rest', 'settlement', 'teahouse', 'title', 'tribulation', 'tune',
  ]);
  assert.deepEqual(driver.errors, []);
  for (const [width, height] of viewports) {
    console.log(`V4-B ${width}×${height}: ${captured.size} screens and safe-stage geometry verified.`);
  }
} finally {
  await browser.close();
}
