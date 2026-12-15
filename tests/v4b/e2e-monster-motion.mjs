import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { CLAY_PHASE_BOSSES, CLAY_POSES, CLAY_ROSTER, clayPoseFrame } from '../../build/v4b/game/clay-motion.js';

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 659 }, hasTouch: true,
    isMobile: true, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (!response.ok()) errors.push(response.url() + ': ' + response.status()); });
  const base = process.env.BASE_URL || 'http://localhost:4176/';
  await page.goto(new URL('monster-motion.html', base).href);
  assert.equal(await page.locator('#monster option').count(), 11);
  let rendered = 0;
  for (const kind of Object.keys(CLAY_ROSTER)) {
    await page.selectOption('#monster', kind);
    for (const ascended of CLAY_PHASE_BOSSES.includes(kind) ? [false, true] : [false]) {
      if (ascended) await page.locator('#ascended').click();
      for (const [i, pose] of CLAY_POSES.entries()) {
        await page.locator('#clips button').nth(i + 1).click();
        await page.waitForFunction(id => document.querySelector('canvas').dataset.sprite === id, clayPoseFrame(kind, pose, ascended));
        const visible = await page.locator('#stage').evaluate(canvas => {
          const data = canvas.getContext('2d').getImageData(70, 55, 372, 278).data;
          let count = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 220) count++;
          return count;
        });
        assert.ok(visible > 3000, kind + ' ' + pose + ' has painted sprite pixels');
        rendered++;
      }
    }
  }
  assert.equal(rendered, 56);
  assert.equal(await page.locator('#status').textContent(), '');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('V4-B 393×659 monster motion: 11 monsters, 3 second forms, all 56 canvases painted without errors.');
} finally {
  await browser.close();
}
