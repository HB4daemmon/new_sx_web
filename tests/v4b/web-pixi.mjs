import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { actionPixels, assertIcyFox } from './web-pixi-pixels.mjs';

const base = process.env.BASE_URL || 'http://localhost:4176/';
const browser = await launch();

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const initial = await page.goto(new URL('index.html', base).href);
  assert.ok(initial.ok(), 'Pixi game is the default build');
  await page.waitForFunction(() => window.__v4b?.scene === 'title');
  await page.goto(new URL('legacy.html', base).href);
  await page.waitForFunction(() => window.__v4b?.scene === 'title');
  const pixi = await page.goto(new URL('pixi.html?seed=demo', base).href);
  assert.ok(pixi.ok());
  await page.waitForFunction(() => window.__v4bPixi);
  const canvas = page.locator('#game');
  const playing = await canvas.screenshot({ scale: 'css' });
  await assertIcyFox(playing);
  await canvas.click();
  const state = await page.evaluate(() => window.__v4bPixi());
  assert.equal(state.taps, 1);
  assert.equal(state.query.seed, 'demo');
  assert.ok(Math.abs(state.lastPoint.x - 180) < 1, 'CSS pointer position maps to the logical stage');

  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
  });
  assert.equal(await page.evaluate(() => window.__v4bPixi().paused), true);
  const paused = await canvas.screenshot({ scale: 'css' });
  await assertIcyFox(paused);
  assert.notDeepEqual(await actionPixels(paused), await actionPixels(playing), 'pause prompt is rendered');
  assert.deepEqual(paused, await canvas.screenshot({ scale: 'css' }), 'paused screen stops animating');

  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForFunction(() => document.querySelector('#game').height === 720);
  await canvas.click({ position: { x: 80, y: 480 } });
  const resumed = await page.evaluate(() => window.__v4bPixi());
  assert.equal(resumed.paused, false);
  assert.deepEqual(resumed.lastPoint, { x: 90, y: 540 }, 'pointer and stage use the resized viewport');
  assert.deepEqual(errors, [], 'both demo routes start without browser errors');
  console.log('V4-B web: Canvas2D and Pixi load, sprite and pause pixels render, resize and input verified.');
} finally {
  await browser.close();
}
