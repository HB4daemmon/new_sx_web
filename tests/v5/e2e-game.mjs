// npm run dev:v5:game 后，PLAYWRIGHT_MODULE=... SHOTS_DIR=... npm run test:v5:game
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const local = '/tmp/v4check/node_modules/playwright';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || (existsSync(local) ? local : 'playwright'));
const browser = await chromium.launch();
const url = process.env.V5_URL || 'http://localhost:4207/';
const directory = process.env.SHOTS_DIR;
if (directory) await mkdir(directory, { recursive: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 659 }, deviceScaleFactor: Number(process.env.V5_DPR || 1) });
  page.on('pageerror', error => { errors.push(String(error)); console.error(error); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text()); } });
  page.setDefaultTimeout(20000);
  const shot = async name => {
    if (directory) await page.screenshot({ path: directory + '/' + name + '.png', scale: 'css' });
  };
  const wait = async part => page.waitForFunction(s => document.querySelector('main').dataset.status?.includes(s), part);
  const status = async () => (await page.locator('main').getAttribute('data-status')).split('/');
  const drag = async dx => {
    await page.mouse.move(196, 507); await page.mouse.down();
    await page.mouse.move(196 + dx, 375, { steps: 4 });
    await page.waitForTimeout(100);
  };
  const play = async (n, angle) => {
    await drag(angle);
    if (n === 0) await shot('04-aim');
    await page.mouse.up();
    if (n === 0 && directory) { await page.waitForTimeout(125); await shot('04-flight'); }
    await wait('/ready/' + (n + 1) + '/');
  };

  await page.goto(url);
  await wait('title/'); await page.evaluate(() => document.fonts.ready); await shot('01-title');
  await page.click('#begin'); await wait('map/'); await shot('02-map');
  await page.click('#level-1'); await wait('play/1/ready'); await shot('03-bridge');
  await drag(-10); await page.mouse.move(196, 557); await page.mouse.up();
  assert.equal((await status())[3], '0', '取消拖动不消耗掷数');
  const first = await page.textContent('#item');
  await page.click('#swap');
  assert.notEqual(await page.textContent('#item'), first);
  await drag(-86);
  await shot('03-cut');
  await page.mouse.move(196, 557); await page.mouse.up();
  await page.click('#swap');
  assert.equal(await page.textContent('#item'), first);
  await play(0, -12);
  assert.ok(Number((await status())[4]) > 0, '首掷有妖坠崖');
  await shot('05-after');
  console.log('首掷', await status());
  await page.click('#ult'); assert.equal(await page.getAttribute('#ult', 'aria-pressed'), 'true');
  for (let n = 1; n <= 18 && (await status())[0] === 'play'; n++) await play(n, [26, -22, 9, -8, 0][n % 5]);
  assert.equal((await status())[5], 'win');
  await shot('06-win');
  console.log('首关', await status());
  await page.click('#continue'); await wait('play/2/ready'); await shot('07-mixed');
  await page.click('#pause'); await page.click('#mode'); await page.click('#resume');
  await page.click('#pause'); await page.click('#exit'); await page.click('#level-1');
  await page.mouse.move(157, 306); await page.mouse.down(); await page.mouse.move(183, 306);
  assert.match(await page.textContent('#hint'), /右切/);
  await page.mouse.up(); await wait('play/1/ready/1');
  await page.click('#pause'); await page.click('#exit'); await wait('map/');
  await page.click('#level-3'); await wait('play/3/ready'); await shot('08-cliff');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.click('#pause'); await page.click('#restart'); await wait('play/3/ready');
  assert.deepEqual(errors, []);
  console.log('通过：标题、地图、取消、交换、点妖右切、软吸首掷坠崖、绝技、首关胜利、第二关、第三关、窄屏重开。');
} finally { await browser.close(); }
