// Regression guards for the UI review fixes: loading retry, gestures across a battle end,
// confirm before discarding a run in progress, and a read-only (newer) profile.
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { fight, makeDriver } from './e2e-driver.mjs';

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
    // A viewport change while the retry is shown must rebuild it, not strand the player on the loading screen.
    const before = (await read()).layout.height;
    await page.setViewportSize({ width: 412, height: 700 });
    await page.waitForFunction(h => window.__v4b.layout.height !== h, before, { timeout: 5000 });
    assert.ok((await read()).layout.buttons.some(b => b.id === 'retry'), 'retry survives a viewport change');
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
  // 5. Long session: repeated scene rebuilds keep GL buffers flat (Pixi "auto" graphics leaked ~18 per route-map build).
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, tap } = d;
    await page.addInitScript(() => {
      window.__gl = { buf: 0 };
      for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        const proto = C.prototype, make = proto.createBuffer, drop = proto.deleteBuffer;
        proto.createBuffer = function (...a) { window.__gl.buf++; return make.apply(this, a); };
        proto.deleteBuffer = function (...a) { window.__gl.buf--; return drop.apply(this, a); };
      }
    });
    await load(); await wait('title');
    await press('start'); await wait('map');
    const start = await page.evaluate(() => window.__gl.buf);
    for (let i = 0; i < 12; i++) { await press('tune'); await wait('tune'); await press('confirm'); await wait('map'); }
    for (let i = 0; i < 12; i++) { const { layout } = await read(); await tap(layout.nodes.find(n => n.open && n.visible)); }
    const end = await page.evaluate(() => window.__gl.buf);
    assert.ok(end - start <= 4, `GL buffers grew from ${start} to ${end} over 24 map rebuilds/selections`);
    await page.close();
  }
  // 6. A storage write that throws (quota) must not wedge the reward screen.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open, speed } = d;
    await load(); await wait('title'); await press('start'); await wait('map');
    await open('n1_firstFight'); await wait('battle'); await speed(24); await wait('map'); await speed(1);
    await open('n2a_crowTide'); await wait('battle'); await fight(d, {}); await wait('offer'); await speed(1);
    await page.evaluate(() => { window.__orig = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press('skip');
    await page.waitForFunction(() => window.__v4b.scene !== 'offer', null, { timeout: 5000 });
    await page.evaluate(() => { Storage.prototype.setItem = window.__orig; });
    assert.equal((await read()).state.phase, 'map');
    await page.close();
  }
  // 7. The very first checkpoint failing (quota on a fresh install) must still let the run begin.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load } = d;
    await load(); await wait('title');
    await page.evaluate(() => { localStorage.clear(); Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press('start');
    await page.waitForFunction(() => !['loading', 'title'].includes(window.__v4b.scene), null, { timeout: 5000 });
    assert.equal((await read()).state.phase, 'map');
    assert.deepEqual(d.errors, []);
    await page.close();
  }
  // 8. Corrupt presentation stats never stall a valid saved battle.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open, speed } = d;
    await load(); await wait('title'); await press('start'); await wait('map');
    await open('n1_firstFight'); await wait('battle');
    const runId = await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.runId);
    await page.evaluate(id => {
      const save = JSON.parse(localStorage.getItem('v4b.expedition'));
      save.presentation = { kills: 'many' };
      localStorage.setItem('v4b.expedition', JSON.stringify(save));
      localStorage.setItem('v4b.presentation-stats', JSON.stringify({ runId: id, boundary: `${id}:0`, stats: null }));
    }, runId);
    await load(); await wait('title'); await press('continue'); await wait('battle');
    await speed(24); await wait('map'); await speed(1);
    assert.ok((await read()).state.stats.kills > 0, 'kills counted from a fresh stats record');
    assert.deepEqual(d.errors, []);
    await page.close();
  }
  // 9. Same wall time, different render cadence ⇒ same battle frame and hash, hit-stops included.
  {
    const results = [];
    const cadences = [Array(490).fill(10), Array(49).fill(100), [...Array(16).fill(250), 7, 33, ...Array(86).fill(10)],
      // a 1.5 s frame is caught up over the next zero-length frames, never truncated
      [1500, ...Array(12).fill(0), ...Array(34).fill(100), ...Array(10).fill(0)],
      // fractional milliseconds round cumulatively like core/clock.ts
      [...Array(490).fill(0).flatMap(() => [1.81, 8.19])]];
    for (const deltas of cadences) {
      assert.ok(Math.abs(deltas.reduce((a, b) => a + b) - 4900) < 1e-6);
      const d = await makeDriver(browser, { seed: 7 });
      const { page, wait, press, load, open, speed } = d;
      await load(); await wait('title'); await press('start'); await wait('map');
      await speed(0); await open('n1_firstFight'); await wait('battle');
      results.push(await page.evaluate(list => window.__v4b.drive(list), deltas));
      assert.deepEqual(d.errors, []);
      await page.close();
    }
    assert.ok(results[0].frame > 400, `battle advanced ${results[0].frame} frames`);
    assert.ok(results[0].frame < 490, 'hit-stops took place in the sample window');
    assert.deepEqual(results[1], results[0], '10 ms vs 100 ms frames');
    assert.deepEqual(results[2], results[0], 'long and uneven frames');
    assert.deepEqual(results[3], results[0], 'a 1.5 s stall is caught up, not dropped');
    assert.deepEqual(results[4], results[0], 'fractional millisecond frames');
  }
  // 10. Storage quota errors on presentation stats or over an old save never wedge play.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open, speed } = d;
    await load(); await wait('title'); await press('start'); await wait('map');
    await open('n1_firstFight'); await wait('battle');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'v4b.presentation-stats') throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    });
    await speed(24); await wait('map'); await speed(1);
    assert.equal((await read()).state.phase, 'map');
    // The main save failing on the battle-ending frame must still hand over to the next scene.
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'v4b.expedition' && window.__v4b.scene === 'battle') throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    });
    await open('n2a_crowTide'); await wait('battle'); await fight(d, {}); await wait('offer'); await speed(1);
    assert.equal((await read()).state.phase, 'offer');
    await load(); await wait('title');
    await page.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
    await press('start'); await page.waitForTimeout(150); await press('start');
    await page.waitForFunction(() => !['loading', 'title'].includes(window.__v4b.scene), null, { timeout: 5000 });
    assert.equal((await read()).state.phase, 'map');
    await page.close();
  }
  // 11. Storage that becomes unreadable mid-battle (SecurityError on read and write) still hands over after the fight,
  // and gestures during the post-battle slow motion never reach the map.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open, speed } = d;
    await load(); await wait('title'); await press('start'); await wait('map');
    await open('n1_firstFight'); await wait('battle');
    await page.evaluate(() => {
      const deny = () => { throw new DOMException('denied', 'SecurityError'); };
      Storage.prototype.getItem = deny;
      Storage.prototype.setItem = deny;
    });
    await speed(24);
    await page.waitForFunction(() => window.__v4b.state.phase !== 'battle', null, { timeout: 90000, polling: 'raf' });
    await speed(1);
    const commands = (await read()).state.commandCount;
    const c = (await read()).layout.dantian;
    if ((await read()).scene === 'battle' && c) await d.tap(c);
    assert.equal((await read()).state.commandCount, commands, 'no command lands during the outro');
    await wait('map');
    assert.equal((await read()).state.phase, 'map');
    await page.close();
  }
  // 12. A title that failed to read the save once never lets Start silently replace the run in progress; and a fresh
  // run with the same fixed seed never inherits the previous run's stats.
  {
    const d = await makeDriver(browser, { seed: 7 });
    const { page, read, wait, press, load, open, speed } = d;
    await load(); await wait('title'); await press('start'); await wait('map');
    await open('n1_firstFight'); await wait('battle'); await speed(24); await wait('map'); await speed(1);
    assert.ok((await read()).state.stats.kills > 0);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('flakyOnce')) return;
      sessionStorage.setItem('flakyOnce', '1');
      const get = Storage.prototype.getItem;
      let first = true;
      Storage.prototype.getItem = function (key) {
        if (key === 'v4b.expedition' && first) { first = false; throw new DOMException('denied', 'SecurityError'); }
        return get.call(this, key);
      };
    });
    await load(); await wait('title');
    assert.ok(!(await read()).layout.buttons.some(b => b.id === 'continue'), 'the first read failed');
    await press('start');
    await page.waitForTimeout(150);
    assert.equal((await read()).scene, 'title', 'Start re-reads the disk instead of replacing the run');
    assert.ok((await read()).layout.buttons.some(b => b.id === 'continue'), 'continue is offered once the save is readable');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.battleReports.length), 1);
    await press('start'); await page.waitForTimeout(150); await press('start'); await wait('map');
    await load(); await wait('title'); await press('continue'); await wait('map');
    assert.equal((await read()).state.stats.kills, 0, 'the new run (same seed, same runId) starts from zero stats');
    assert.deepEqual(d.errors, []);
    await page.close();
  }
  console.log('V4-B UI guards: loading retry (also across resize), battle-end gesture, start confirmation, read-only profile, flat GL buffers, storage-failure recovery (reward, first checkpoint, stats, old save), corrupt stats, render-cadence-independent battle time with hit-stops, title read failure and fresh-run stats verified.');
} finally {
  await browser.close();
}
