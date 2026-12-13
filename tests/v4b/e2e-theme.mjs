import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { fight, makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  const driver = await makeDriver(browser);
  const { page, press, load, wait, read, tap, speed, advance, errors } = driver;
  const theme = () => page.evaluate(() => window.__v4b.theme);
  const snapshot = () => page.evaluate(() => {
    const game = window.__v4b;
    const { tuneSelected, tuneRows, buttons } = game.layout;
    return { scene: game.scene, hash: game.hash(), commands: game.state?.commandCount, time: game.state?.time,
      page: game.pausePage, tuneSelected, draft: tuneRows.map(r => r.art), buttons: buttons.map(b => b.id),
      save: localStorage.getItem('v4b.expedition') };
  });
  async function change(expected) {
    const before = await snapshot();
    await press('theme');
    await page.waitForFunction(style => window.__v4b.theme === style && !window.__v4b.switching, expected);
    assert.deepEqual(await snapshot(), before);
    assert.equal(await page.evaluate(() => localStorage.getItem('v4b:theme')), expected);
    const bg = await page.evaluate(() => document.body.style.getPropertyValue('--scene-image'));
    assert.ok(bg.includes(expected === 'clay' ? '/clay/' : '/scenes/'), bg);
  }
  async function settings(expected) {
    await press('pause');
    await press('settings');
    await change(expected);
    await press('back');
    await press('resume');
  }
  await load();
  await wait('title');
  assert.equal(await theme(), 'cartoon');
  await change('clay');
  await load();
  await wait('title');
  assert.equal(await theme(), 'clay', 'survives reload without a URL override');
  await change('cartoon');
  for (const expected of ['clay', 'cartoon', 'clay']) {
    await load(expected);
    await wait('title');
    assert.equal(await theme(), expected, 'URL takes priority over storage');
  }
  await press('settings');
  await change('cartoon');
  await press('back');
  await press('start');
  await wait('map');
  await press('tune');
  const { layout } = await wait('tune');
  for (const row of layout.tuneRows.slice(0, 3)) await tap({ x: row.x + 16, y: row.y + 20 });
  await page.waitForFunction(() => !window.__v4b.layout.tuneMoving);
  assert.equal((await read()).layout.tuneSelected, layout.tuneRows[2].index);
  await settings('clay');
  await press('restore');
  await press('confirm');
  await wait('map');
  await page.waitForFunction(() => !window.__v4b.layout.mapScrolling);
  await tap((await read()).layout.nodes.find(n => n.open && n.visible));
  await settings('cartoon');
  await speed(0);
  await press('enter');
  await wait('battle');
  await advance(1850);
  await settings('clay');
  await settings('cartoon');
  await advance(650);
  assert.ok((await read()).state.time >= 2500);
  await fight(driver, {});
  // The curated opening fight grants its relic directly. The next one offers three cards.
  await wait('map');
  await driver.open('n2a_crowTide');
  await wait('battle');
  await fight(driver, {});
  await wait('offer');
  const card = (await read()).layout.cards[0];
  const center = { x: card.x + card.w / 2, y: card.y + card.h / 2 };
  await tap(center);
  await settings('clay');
  await tap((await read()).layout.slots[0]);
  assert.equal((await wait('map')).state.lastCommand.op, 'choose_offer', 'the selected card survived redrawing');
  await page.route('**/atlas-clay/index.json', route => route.fulfill({ json: { pages: [] } }));
  await load('clay');
  await wait('title');
  assert.equal(await theme(), 'cartoon', 'incomplete atlas falls back without a broken title');
  assert.ok(!(await read()).layout.buttons.some(b => b.id === 'theme'));
  await load('cartoon');
  await wait('title');
  await press('theme');
  await page.waitForFunction(() => !window.__v4b.switching);
  assert.equal(await theme(), 'cartoon');
  assert.ok((await read()).layout.buttons.some(b => b.id === 'continue'));
  assert.deepEqual(errors, []);
  console.log('V4-B theme: title, settings, launch URL, storage, draft, route, battle, reward and missing atlas verified.');
} finally {
  await browser.close();
}
