import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { clear, makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  const driver = await makeDriver(browser);
  const { page, read, load, wait, press, begin, errors } = driver;
  await load();
  await wait('title');
  await begin();
  const checkpoint = await clear(driver, 'n1_firstFight');
  assert.deepEqual(checkpoint.state.visited, ['n1_firstFight']);
  await load();
  await wait('title');
  await press('continue');
  const restored = await wait('map');
  assert.equal(restored.hash, checkpoint.hash);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal((await read()).paused, true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.phase), 'map');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal((await read()).paused, true);
  await press('resume');
  assert.equal((await read()).paused, false);
  assert.deepEqual(errors, []);
  console.log('V4-B node checkpoint restores the same hash; visibility hide saves and show awaits a resume gesture.');
} finally {
  await browser.close();
}
