// npm run build:v5 后，PLAYWRIGHT_MODULE=... SHOTS_DIR=... npm run test:v5:game
import { makeDriver, assertSafe, serveGame } from './e2e-driver.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createProfile, encodeProfile, PROFILE_KEY, decodeProfile } from '../../build/v5/meta/profile.js';
import { project } from '../../build/v5/game/battle.js';
import { LAUNCH } from '../../build/v5/core/index.js';
import { ARTIFACT_IDS } from '../../build/v5/meta/catalog.js';
const local = '/tmp/v4check/node_modules/playwright';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || (existsSync(local) ? local : 'playwright'));
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const served = process.env.V5_URL ? null : await serveGame();
const url = process.env.V5_URL ?? served.base;
const directory = process.env.SHOTS_DIR;
if (directory) await mkdir(directory, { recursive: true });
try {
  const { page, press, read, hide, show, errors } = await makeDriver(browser, {
    base: url, width: 393, height: 659, dpr: Number(process.env.V5_DPR || 1),
  });
  const buttons = async () => (await read()).layout.buttons;
  const control = async id => {
    const c = (await buttons()).find(b => b.id === id);
    assert.ok(c, id + ' exists');
    return c;
  };
  const state = async () => (await read()).state;
  const click = async id => {
    await page.waitForFunction(() => window.__v5?.inputReady);
    const current = await read();
    assertSafe(current.layout, current.scene);
    await press(id);
  };
  page.setDefaultTimeout(20000);
  const shot = async name => {
    if (directory) {
      await page.waitForTimeout(65);
      await page.screenshot({ path: directory + '/' + name + '.png', scale: 'css' });
    }
  };
  const wait = async part => page.waitForFunction(s => window.__v5?.inputReady && window.__v5.status.includes(s), part);
  const status = async () => (await read()).status.split('/');
  const drag = async dx => {
    await page.mouse.move(196, 507); await page.mouse.down();
    // 夹具指定的是桥面向量。把它投影成手势，再在真实画布上拖动。
    const start = project(LAUNCH.x, LAUNCH.y), end = project(LAUNCH.x + dx, LAUNCH.y - 132);
    await page.mouse.move(196 + end.x - start.x, 507 + end.y - start.y, { steps: 4 });
    await page.waitForTimeout(70);
  };
  const play = async (n, dx, capture = false) => {
    await drag(dx);
    if (capture) await shot('05-aim');
    await page.mouse.up();
    if (capture && directory) { await page.waitForTimeout(130); await shot('06-flight'); }
    await wait('/ready/' + (n + 1) + '/');
  };
  const profile = async () => {
    const r = decodeProfile(await page.evaluate(k => localStorage.getItem(k), PROFILE_KEY));
    assert.ok(r.ok);
    return r.profile;
  };
  const launch = async n => { await click('launch'); await wait('play/' + n + '/ready/0'); };
  const leave = async () => { await click('pause'); await click('exit'); await wait('map/'); };
  await page.goto(url);
  await wait('title/'); await page.waitForTimeout(400); await shot('01-title');
  await click('begin'); await wait('map/'); await shot('02-map');
  assert.equal((await buttons()).filter(b => b.id.startsWith('level-')).length, 11);
  assert.ok((await control('level-2')).disabled && (await control('trial')).disabled);
  await click('level-1'); await wait('prepare/'); await shot('03-prepare');
  await launch(1); await shot('04-bridge');
  await click('speed'); assert.equal((await state()).speed, 1.5);
  await click('speed'); assert.equal((await state()).speed, 1);
  await hide(); await show(); await wait('pause/'); await shot('04b-pause'); await click('resume');
  await drag(-10); await page.mouse.move(196, 557); await page.mouse.up();
  assert.equal((await status())[3], '0', '取消拖动不消耗掷数');
  assert.equal((await state()).item, '风火葫芦');
  await play(0, -12, true);
  assert.ok(Number((await status())[4]) > 0, '首掷有妖坠崖');
  for (let n = 1; n <= 10 && (await status())[0] === 'play'; n++) await play(n, [0, 20, -20][n % 3]);
  assert.equal((await status())[5], 'win');
  await shot('07-win');
  const p1 = await profile();
  assert.ok(p1.levels['c1-01'].stars && p1.jade);
  assert.equal((await state()).stars, p1.levels['c1-01'].stars);
  await click('continue'); await launch(2); await shot('08-sword');
  assert.equal((await state()).item, '飞剑');
  await click('ult'); assert.equal((await control('ult')).pressed, true);
  for (let n = 0; n < 16 && (await status())[0] === 'play'; n++) {
    if (n && !(await control('ult')).disabled) await click('ult');
    await play(n, [44,38,-4,-13,-25,-19,-22,-31,56][n % 9]);
  }
  assert.equal((await status())[5], 'win');
  await click('continue'); await wait('prepare/3'); await shot('09-loadout');
  await launch(3); await shot('10-third');
  assert.match((await state()).hint, /鸦.*石傀.*破甲/);
  await drag(26);
  await wait('/armor');
  assert.match((await state()).hint, /能破甲/);
  await shot('10b-armor');
  await page.mouse.move(196, 557); await page.mouse.up();
  assert.equal((await status())[3], '0');
  await click('pause');
  assert.equal((await control('snap')).pressed, false);
  await click('snap'); assert.equal((await control('snap')).pressed, true);
  await click('snap'); await click('resume');
  if (!(await control('swap')).disabled) {
    const item = (await state()).item;
    await click('swap'); assert.notEqual((await state()).item, item);
  }
  await click('pause'); await click('mode'); await click('resume');
  await leave();
  await click('level-1'); await launch(1);
  const crow = project(158, 298);
  await page.mouse.move(crow.x, crow.y); await page.mouse.down(); await page.mouse.move(crow.x + 27, crow.y);
  await page.waitForFunction(() => window.__v5.state.hint.includes('右切'));
  assert.match((await state()).hint, /右切/);
  await page.mouse.move(190, 410); await page.mouse.up();
  await click('pause'); await click('mode'); await click('exit');
  await page.reload(); await click('begin'); await wait('map/'); await shot('11-progress');
  assert.ok(!(await control('level-3')).disabled);
  await click('collection'); await wait('collection/'); await shot('12-collection');
  const before = await profile();
  await click('artifact-gourd'); await click('upgrade');
  const after = await profile();
  assert.equal(after.artifacts.gourd, before.artifacts.gourd + 1);
  assert.ok(after.jade < before.jade);
  await click('back'); await click('daily'); await wait('prepare/'); await shot('13-daily');
  await launch(0); await shot('14-daily-play');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForFunction(() => window.__v5.layout.width === 320);
  await click('pause'); await click('restart'); await wait('play/0/ready/0');
  await leave(); await page.setViewportSize({ width: 393, height: 659 });
  await page.waitForFunction(() => window.__v5.layout.width === 393);

  // 独立的通章存档夹具，仅解锁入口。试炼实际出手、三选一、跨关和结算都走正式界面。
  const p = createProfile();
  for (let i = 1; i <= 11; i++) p.levels['c1-' + String(i).padStart(2, '0')] = { stars: 3, clears: 1, tries: 1, bestSpare: 1, bestGate: 5 };
  p.artifacts = Object.fromEntries(ARTIFACT_IDS.map(id => [id, 1]));
  p.loadout = ['gourd', 'sword', 'axe'];
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [PROFILE_KEY, encodeProfile(p)]);
  await page.reload(); await click('begin'); await wait('map/'); await shot('15-unlocked');
  await click('level-10'); await wait('prepare/10');
  await shot('15b-select');
  const picks = async pressed => (await buttons()).filter(b => b.id.startsWith('pick-') && b.pressed === pressed);
  const initialPicks = (await picks(true)).length;
  assert.ok(initialPicks >= 2);
  for (let i = 0; i < initialPicks - 1; i++) await click((await picks(true))[0].id);
  assert.ok((await control('launch')).disabled);
  await click((await picks(false))[0].id);
  await launch(10); await shot('15c-holes');
  await leave();
  await click('level-4'); await launch(4); await shot('15d-cracked');
  await play(0, 69); await shot('15e-broken');
  await leave();
  await click('level-7'); await launch(7); await shot('15f-rocks');
  await leave();
  await click('trial'); await wait('prepare/'); await shot('16-trial');
  await page.evaluate(() => { const real = Date.now; Date.now = () => 1010; window.restoreClock = () => { Date.now = real; }; });
  await click('launch');
  await page.evaluate(() => window.restoreClock());
  await wait('play/1/ready/0'); await shot('17-trial-play');
  for (let i = 0; i < 30 && (await status())[0] === 'play'; i++) {
    if (!(await control('ult')).disabled) await click('ult');
    await play(i, [0, 22, -24, 7, -8, 32, -32][i % 7]);
    if (i === 1) await shot('18-terrain');
  }
  console.log('试炼首关', await status());
  assert.equal((await status())[0], 'draft');
  await shot('19-draft');
  assert.equal((await buttons()).filter(b => b.id.startsWith('offer-')).length, 3);
  const gate = (await state()).hp;
  await click('offer-0'); await wait('play/2/ready/0');
  assert.equal((await state()).hp, gate);
  await click('pause'); await click('exit'); await wait('result/'); await shot('20-settlement');
  await click('continue'); await wait('map/');
  const record = Object.values((await profile()).trials)[0];
  assert.equal(record.runs, 1); assert.equal(record.bestDepth, 1);
  assert.deepEqual(errors, []);
  console.log('通过：首掷坠崖、前两关过关、第三关、星级与奖励、存档、升阶、每日、窄屏、试炼选带/实战/三选一/继承/放弃结算。');
} finally { await browser.close(); await served?.close(); }
