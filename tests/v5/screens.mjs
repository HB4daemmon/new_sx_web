// npm run build:v5 后运行 node tests/v5/screens.mjs。加 --perf 检查连续拖动的 4× 节流帧时间。
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { assertSafe, makeDriver, serveGame } from './e2e-driver.mjs';

const served = process.env.V5_URL ? null : await serveGame();
const base = process.env.V5_URL || served.base;
const browser = await launch();
try {
  for (const [width, height] of [[320, 568], [393, 659], [430, 932], [768, 1024]]) {
    const { page, read, press, wait, load, errors } = await makeDriver(browser, { base, width, height });
    await load();
    for (const [scene, id] of [['title','settings'], ['settings','resume'], ['title','begin'], ['map','collection'],
      ['collection','back'], ['map','daily'], ['prepare','back'], ['map','level-1'], ['prepare','launch'],
      ['play','pause'], ['pause','resume']]) {
      const { layout } = await wait(scene);
      assertSafe(layout, scene);
      for (const b of layout.buttons) {
        const overlaps = layout.buttons.filter(r => Math.abs((r.x + r.w / 2) - (b.x + b.w / 2)) < r.w / 2 &&
          Math.abs((r.y + r.h / 2) - (b.y + b.h / 2)) < r.h / 2);
        assert.equal(overlaps.length, 1, scene + ' ' + b.id + ' center reachable');
      }
      await press(id);
    }
    await wait('play');
    if (width === 393 && process.argv.includes('--perf')) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.waitForTimeout(400);
      await page.mouse.move(196, 507);
      await page.mouse.down();
      await page.mouse.move(187, 360);
      // 真实指针按下并捕获后，每帧改变角度，避免把 Playwright 的进程间通信时间当成帧时间。
      const report = await page.evaluate(async () => {
        const canvas = document.querySelector('#game');
        const frames = [], angles = new Set();
        let last;
        for (let i = 0; i < 151; i++) {
          const now = await new Promise(resolve => requestAnimationFrame(resolve));
          if (i) frames.push(now - last);
          last = now;
          angles.add(window.__v5.state.aim);
          canvas.dispatchEvent(new PointerEvent('pointermove', {
            pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 196 + 124 * Math.sin(i * .081), clientY: 340,
          }));
        }
        frames.sort((a, b) => a - b);
        const p = q => +frames[Math.ceil(q * frames.length) - 1].toFixed(2);
        return { width: innerWidth, height: innerHeight, cpu: 4, frames: frames.length, angles: angles.size, p50: p(.5), p95: p(.95) };
      });
      console.log('V5 drag (ms)', report);
      assert.ok(report.angles > 120, 'ink follows changing angles');
      assert.ok(report.p95 <= 20, 'drag p95 ≤ 20 ms');
      await page.mouse.move(196, 558);
      await page.mouse.up();
      assert.equal((await read()).status.split('/')[3], '0');
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log('V5 screen OK', width, height);
  }
} finally {
  await browser.close();
  await served?.close();
}
