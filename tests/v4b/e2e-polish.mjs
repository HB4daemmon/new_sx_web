import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { assertSafe, makeDriver } from './e2e-driver.mjs';

const center = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const browser = await launch();
try {
  const d = await makeDriver(browser, { width: 393, height: 659, dpr: 3 });
  const { page, read, wait, load, press, tap, drag, rotate, advance, speed, open, begin } = d;
  // Exercise the native-label path with real touch events. A browser test cannot verify a physical tick.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'vibrate', { value: undefined });
    Object.defineProperty(HTMLInputElement.prototype, 'switch', { value: true });
    window.switchTaps = 0;
    document.addEventListener('change', e => {
      if (e.isTrusted && e.target.matches('input[switch]')) window.switchTaps++;
    });
  });
  await load();
  await wait('title');
  assert.equal((await read()).layout.resolution, 3);
  assert.equal(await page.locator('canvas').evaluate(canvas => canvas.width), 1179);
  await press('settings');
  await press('effects');
  assert.equal((await read()).layout.resolution, 2);
  assert.equal(await page.locator('canvas').evaluate(canvas => canvas.width), 786);
  await press('back');
  await begin();

  // Tune uses one staged order across the list and wheel. Restore discards changes.
  await press('tune');
  const original = await wait('tune');
  assertSafe(original.layout, 'tune');
  const order = layout => layout.tuneRows.map(row => row.art);
  const [a, b, c] = original.layout.tuneRows;
  await tap(center(a));
  assert.equal((await read()).layout.tuneSelected, a.index);
  await tap(center(b)); // the loadout page lists the five slots as rows; the wheel is not drawn there
  let next = await read();
  assert.deepEqual(order(next.layout).slice(0, 2), [b.art, a.art]);
  assert.equal(next.state.commandCount, original.state.commandCount, 'preview never checkpoints');
  await page.waitForFunction(() => !window.__v4b.layout.tuneMoving);
  await press('restore');
  assert.deepEqual(order((await read()).layout), order(original.layout));
  await drag([center(a), center(c)]);
  next = await read();
  assert.deepEqual(order(next.layout).slice(0, 3), [c.art, b.art, a.art]);
  await press('confirm');
  await wait('map');
  assert.equal((await read()).state.commandCount, original.state.commandCount + 1);
  assert.deepEqual((await read()).state.lastCommand, { op: 'swap_slots', left: a.index, right: c.index });
  await press('tune');
  await wait('tune');
  assert.deepEqual(order((await read()).layout).slice(0, 3), [c.art, b.art, a.art]);
  await press('confirm');
  await wait('map');

  // A held, full red seal opens a card without releasing or rotating.
  await open('n1_firstFight');
  await wait('battle');
  await speed(0);
  let battle = await read();
  const red = battle.layout.slots.find(slot => slot.art === 'greatsword');
  await rotate(red.index, battle.state.top, battle.layout.dantian);
  for (let i = 0; i < 8; i++) {
    battle = await read();
    if (battle.layout.slots.find(slot => slot.index === red.index).ready) break;
    await advance(750);
  }
  await page.waitForTimeout(220); // visual wheel finishes snapping to the ready seal
  battle = await read();
  const ready = battle.layout.slots.find(slot => slot.index === red.index);
  assert.ok(ready.ready, 'fixture has a genuinely releasable seal');
  const hash = await page.evaluate(() => window.__v4b.hash());
  await drag([ready], async () => {
    assert.equal((await read()).inspecting, false);
    await page.waitForFunction(() => window.__v4b.inspecting);
    assert.equal(await page.evaluate(() => window.__v4b.hash()), hash);
    const frozenSlots = (await read()).layout.slots;
    await speed(1);
    await page.waitForFunction(frame => window.__v4b.state.frame > frame + 10, battle.state.frame);
    await speed(0);
    assert.equal((await read()).state.commandCount, battle.state.commandCount);
    assert.deepEqual((await read()).layout.slots, frozenSlots, 'only the rendered wheel is held');
  });
  next = await read();
  assert.equal(next.inspecting, false, 'card disappears on release');
  assert.equal(next.state.commandCount, battle.state.commandCount);
  assert.equal(next.state.top, battle.state.top);
  assert.equal(next.state.stats.casts, battle.state.stats.casts);
  assert.equal(await page.evaluate(() => window.switchTaps), 0, 'drag and inspect never toggle a switch');
  await tap(ready);
  await page.waitForFunction(() => window.switchTaps === 1, null, { timeout: 2000 });
  assert.equal((await read()).state.stats.casts, battle.state.stats.casts + 1, 'short tap still releases');
  const empty = (await read()).layout.slots.find(slot => !slot.art);
  await drag([empty], () => page.waitForFunction(() => window.__v4b.inspecting));
  assert.equal((await read()).inspecting, false);

  // A charged seal takes priority over rotation. The same seal becomes a direct turn when spent.
  const beforeTurns = await read();
  const centerWheel = beforeTurns.layout.dantian;
  const swipe = async (y, dx) => drag([{ x: centerWheel.x - dx / 2, y: centerWheel.y + y },
    { x: centerWheel.x + dx / 2, y: centerWheel.y + y }]);
  for (const y of [68, -68]) {
    const before = (await read()).state.top;
    await swipe(y, 78);
    assert.equal((await read()).state.top, (before + 4) % 5, 'right swipe always rotates clockwise');
  }
  await page.waitForTimeout(350);
  const spent = (await read()).layout.slots.find(slot => slot.art === 'greatsword');
  assert.equal(spent.ready, false);
  await tap(spent);
  assert.equal((await read()).state.top, spent.index, 'unready seal turns to twelve');
  assert.equal((await read()).state.lastCommand.op, 'drag');
  await page.waitForTimeout(350);
  const automatic = (await read()).layout.slots.find(slot => slot.art === 'sword');
  await tap(automatic);
  assert.equal((await read()).state.top, automatic.index, 'automatic art also turns directly');
  assert.equal((await read()).state.stats.casts, beforeTurns.state.stats.casts);
  await page.waitForTimeout(350);
  await tap((await read()).layout.slots.find(slot => !slot.art));
  assert.equal((await read()).state.lastCommand.op, 'drag');
  assert.equal((await read()).state.commandCount, beforeTurns.state.commandCount + 5);

  // The book is an in-pause page with all sections reachable even in Safari's short viewport.
  await press('pause');
  await press('art-book');
  next = await read();
  assert.equal(next.pausePage, 'book');
  assert.equal(next.layout.bookSections, 4);
  assertSafe(next.layout, 'book');
  const pausedHash = await page.evaluate(() => window.__v4b.hash());
  await press('book-3');
  assert.ok((await read()).layout.bookOffset > 0);
  await press('book-0');
  assert.equal((await read()).layout.bookOffset, 0);
  await drag([{ x: 200, y: 420 }, { x: 200, y: 170 }]);
  assert.ok((await read()).layout.bookOffset >= 240, 'book scrolls on touch');
  await press('back');
  await press('resume');
  assert.equal(await page.evaluate(() => window.__v4b.hash()), pausedHash);
  assert.equal(await page.evaluate(() => window.switchTaps), 1, 'only a successful release arms one trusted click');
  assert.deepEqual(d.errors, []);
  console.log('V4-B polish: HiDPI setting, staged tap/drag swap and restore, held red seal, and scrollable pause codex verified.');
} finally {
  await browser.close();
}
