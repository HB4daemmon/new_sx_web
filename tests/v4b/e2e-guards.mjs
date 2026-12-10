// Regression guards for the UI review fixes: loading retry, gestures across a battle end,
// confirm before discarding a run in progress, and a read-only (newer) profile.
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  // 1. Atlas load failure shows a retry button that actually works once the network is back.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, load, tap } = d;
    let fail = true;
    await page.route('**/atlas/page-*', route => fail ? route.abort() : route.continue());
    await load();
    await page.waitForFunction(() => window.__v4b?.layout.buttons.some(b => b.id === 'retry'), null, { timeout: 15000 });
    fail = false;
    const r = (await read()).layout.buttons.find(b => b.id === 'retry');
    await tap({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await page.waitForFunction(() => window.__v4b.scene === 'title', null, { timeout: 15000 });
    await page.close();
  }
  // 2. A wheel drag held across the end of a battle never commits a command afterwards.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open } = d;
    await load(); await wait('title');
    await press('start'); await wait('map');
    await open('n1_firstFight');
    const s = await wait('battle');
    const session = await page.context().newCDPSession(page);
    const box = await page.locator('#game').boundingBox();
    const k = box.width / s.layout.width;
    const c = s.layout.dantian;
    const pt = a => ({ x: box.x + (c.x + 82 * Math.cos(a)) * k, y: box.y + (c.y + 82 * Math.sin(a)) * k, id: 1 });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(-Math.PI / 2)] });
    for (let i = 1; i <= 8; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(-Math.PI / 2 + i * .16)] });
    await page.evaluate(() => window.__v4b.setTimeScale(24));
    await page.waitForFunction(() => window.__v4b.state.phase !== 'battle', null, { timeout: 90000, polling: 'raf' });
    await page.evaluate(() => window.__v4b.setTimeScale(1));
    const before = (await read()).state.commandCount;
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(100);
    assert.equal((await read()).state.commandCount, before, 'A gesture from the finished battle committed a command');
    // 3. With a run in progress, Start needs a confirming second tap.
    await load(); await wait('title');
    const ids = (await read()).layout.buttons.map(b => b.id);
    assert.ok(ids.includes('continue'), 'continue offered for the saved run');
    const runId = await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.runId);
    await press('start');
    await page.waitForTimeout(150);
    assert.equal((await read()).scene, 'title', 'first Start tap only asks for confirmation');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.runId), runId);
    await press('start');
    await page.waitForFunction(() => !['loading', 'title'].includes(window.__v4b.scene));
    await page.close();
  }
  // 4. A profile from a newer build is preserved byte-for-byte and no presentation stats are written.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, wait, press, load } = d;
    await load(); await wait('title');
    const future = JSON.stringify({ profile: { schemaVersion: 999, totalRuns: 42, secret: 'keep' } });
    await page.evaluate(v => { localStorage.clear(); localStorage.setItem('v4b.expedition', v); }, future);
    await load(); await wait('title');
    await press('start');
    await page.waitForFunction(() => !['loading', 'title'].includes(window.__v4b.scene));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => localStorage.getItem('v4b.expedition')), future);
    assert.equal(await page.evaluate(() => localStorage.getItem('v4b.presentation-stats')), null);
    assert.deepEqual(d.errors, []);
    await page.close();
  }
  console.log('V4-B UI guards: loading retry, battle-end gesture, start confirmation and read-only profile verified.');
} finally {
  await browser.close();
}
