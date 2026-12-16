// The clay look is the only theme: no switch is offered, a stale ?theme= or stored choice is ignored, and opening the
// pause menu and its settings page never disturbs a draft, a battle clock or a selected reward card.
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { fight, makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  const driver = await makeDriver(browser);
  const { page, press, load, wait, read, tap, speed, advance, open, begin, errors } = driver;
  const theme = () => page.evaluate(() => window.__v4b.theme);
  const snapshot = () => page.evaluate(() => {
    const game = window.__v4b;
    const { tuneSelected, tuneRows, buttons } = game.layout;
    return { scene: game.scene, hash: game.hash(), commands: game.state?.commandCount, time: game.state?.time,
      tuneSelected, draft: tuneRows.map(r => r.art), buttons: buttons.map(b => b.id),
      save: localStorage.getItem('v4b.expedition') };
  });
  /** Pause → settings → back → resume, with nothing changed underneath. */
  async function settings() {
    const before = await snapshot();
    await press('pause');
    await press('settings');
    const ids = (await read()).layout.buttons.map(b => b.id);
    assert.ok(ids.includes('effects') && !ids.includes('theme'), `settings offers no theme switch: ${ids}`);
    assert.equal(await theme(), 'clay');
    await press('back');
    await press('resume');
    assert.deepEqual(await snapshot(), before);
  }
  await page.addInitScript(() => localStorage.setItem('v4b:theme', 'cartoon'));
  for (const style of [undefined, 'cartoon', 'clay']) {
    await load(style);
    await wait('title');
    assert.equal(await theme(), 'clay', `launch with theme=${style}`);
    assert.ok(!(await read()).layout.buttons.some(b => b.id === 'theme'));
    assert.match(await page.evaluate(() => document.body.style.getPropertyValue('--scene-image')), /url\(/);
  }
  await press('settings');
  assert.ok(!(await read()).layout.buttons.some(b => b.id === 'theme'));
  await press('back');
  await begin();
  await press('tune');
  const { layout } = await wait('tune');
  for (const row of layout.tuneRows.slice(0, 3)) await tap({ x: row.x + 16, y: row.y + 20 });
  await page.waitForFunction(() => !window.__v4b.layout.tuneMoving);
  assert.equal((await read()).layout.tuneSelected, layout.tuneRows[2].index);
  await settings();
  await press('restore');
  await press('confirm');
  await wait('map');
  await speed(0);
  await open('n1_firstFight');
  await wait('battle');
  await advance(1850);
  await settings();
  await advance(650);
  assert.ok((await read()).state.time >= 2500);
  await fight(driver, {});
  // Every fight, the opening one included, ends on three reward cards.
  await wait('offer');
  await speed(1);
  await press('skip');
  await wait('map');
  await open('n2a_crowTide');
  await wait('battle');
  await fight(driver, {});
  await wait('offer');
  const card = (await read()).layout.cards[0];
  const center = { x: card.x + card.w / 2, y: card.y + card.h / 2 };
  await tap(center);
  await settings();
  await tap((await read()).layout.slots[0]);
  assert.equal((await wait('map')).state.lastCommand.op, 'choose_offer', 'the selected card survived redrawing');
  assert.deepEqual(errors, []);
  console.log('V4-B theme: clay only (URL and stored overrides ignored, no switch); settings round trips keep the draft, battle clock and selected reward card.');
} finally {
  await browser.close();
}
