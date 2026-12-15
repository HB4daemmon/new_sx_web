import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { CLAY_MONSTER_POSES, CLAY_PHASE_BOSSES, CLAY_POSES, CLAY_ROSTER, clayTextureId } from '../../build/v4b/game/clay-motion.js';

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
        // Pruned poses resolve to the walk frame of the same form, exactly as in live combat.
        await page.waitForFunction(id => document.querySelector('canvas').dataset.sprite === id, clayTextureId(kind, pose, ascended));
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
  // Without reduced motion, 1-, 2- and 4-pose monsters all keep moving on their walk frame.
  const live = await browser.newPage({ viewport: { width: 393, height: 659 }, hasTouch: true, isMobile: true });
  live.on('pageerror', error => errors.push(error.message));
  await live.goto(new URL('monster-motion.html', base).href);
  for (const kind of ['crow', 'caveKing', 'boss']) {
    await live.selectOption('#monster', kind);
    await live.locator('#clips button').nth(1).click();
    await live.waitForFunction(id => document.querySelector('canvas').dataset.sprite === id, clayTextureId(kind, 'walk'));
    const snap = () => live.locator('#stage').evaluate(canvas => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum += data[i] * (i % 997);
      return sum;
    });
    const frames = [];
    for (let i = 0; i < 4; i++) { frames.push(await snap()); await live.waitForTimeout(90); }
    assert.ok(new Set(frames).size > 1, kind + ' (' + CLAY_MONSTER_POSES[kind].length + ' poses) animates live');
  }
  assert.deepEqual(errors, []);
  console.log('V4-B 393×659 monster motion: 11 monsters, 3 second forms, all 56 canvases painted without errors; ' +
    '1-, 2- and 4-pose monsters animate live.');
} finally {
  await browser.close();
}
