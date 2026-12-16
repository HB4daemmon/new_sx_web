import assert from 'node:assert/strict';
import { chromium } from '../v3/pw.mjs';
import { makeDriver } from './e2e-driver.mjs';

// Keep Chromium's normal autoplay policy for the first real touch.
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined });
try {
  const { page, wait, load, press, errors } = await makeDriver(browser);
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.track = this;
      return play.call(this);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (Math.abs(this.buffer?.duration - .155) < .001) window.heardSword = true;
      return start.apply(this, args);
    };
  });
  const playing = name => page.waitForFunction(name => window.track?.src.endsWith('/music/' + name + '.mp3')
    && window.track.loop && !window.track.paused && window.track.currentTime > 0, name, { timeout: 5000 });
  await load();
  await wait('title');
  assert.equal(await page.evaluate(() => !!window.track), false);
  await press('mute');
  assert.ok(await page.evaluate(() => localStorage['v4b.sound'] === '0' && (!window.track || window.track.paused)));
  await press('mute');
  await playing('roam');
  await press('start');
  await wait('starter');
  await press('starter-confirm');
  const map = await wait('map');
  await playing('roam');
  await press('node-' + map.state.available[0]);
  await wait('battle');
  await playing('battle');
  await page.waitForFunction(() => window.heardSword, null, { timeout: 12000 });
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.ok(await page.evaluate(() => window.track.paused));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await playing('battle');
  assert.deepEqual(errors, []);
  console.log('V4-B audio: mute, title → starter → map → battle, sword sample, hide and resume passed.');
} finally {
  await browser.close();
}
