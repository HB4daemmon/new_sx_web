// 灰盒页截图（393×659）。先 npm run dev:v5（端口 4205），再：
// PLAYWRIGHT_MODULE=<playwright 路径> SHOTS_DIR=<输出目录> node tests/v5/shots.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const BASE = process.env.V5_URL || 'http://localhost:4205/';
const OUT = process.env.SHOTS_DIR || 'verification/v5-shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 393, height: 659 }, deviceScaleFactor: 2, hasTouch: false });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async name => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('saved', `${OUT}/${name}.png`); };
const open = async q => { await page.goto(BASE + '?' + q); await page.waitForFunction(() => window.__v5 && window.__v5.state); await page.waitForTimeout(1600); };
const mon = async kind => page.evaluate(k => { const s = window.__v5.state; const ms = s.mons.filter(m => !k || m.kind === k).sort((a, b) => b.y - a.y); return ms[0] && { x: ms[0].x, y: ms[0].y }; }, kind);
async function dragAim(tx, ty, hold = true) {
  // A 模式：在下方按住，朝目标方向拖
  const sx = 196, sy = 470, ang = Math.atan2(tx - 196.5, 548 - ty), L = 110;
  await page.mouse.move(sx, sy); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(sx + Math.sin(ang) * L * i / 8, sy - Math.cos(ang) * L * i / 8);
  await page.waitForTimeout(150);
  if (!hold) await page.mouse.up();
}

await open('level=first&mode=A%2B2&seed=1');
await shot('01-first-open');
const c = await mon('crow'); await dragAim(c.x, c.y); await shot('02-first-aim-A+2');
await page.mouse.up(); await page.waitForTimeout(350); await shot('03-first-flying');
await page.waitForTimeout(2600); await shot('04-first-after');

await open('level=preset&mode=B&seed=2&items=stone,gourd,sword');
const t = await mon('crow'); await page.mouse.move(t.x, t.y); await page.mouse.down(); await page.waitForTimeout(120);
await shot('05-preset-B-hold'); await page.mouse.move(t.x + 30, t.y); await page.waitForTimeout(150); await shot('06-preset-B-rightcut');
await page.mouse.up(); await page.waitForTimeout(3200);

await open('level=trial&mode=A&seed=3&items=lei,split');
for (let k = 0; k < 2; k++) {
  if (await page.evaluate(() => window.__v5.state.pouch.queue[0] === 'lei')) break;
  const tr = await mon(); await dragAim(tr.x, tr.y, false); await page.waitForTimeout(3500);
}
const tl = await mon(); await dragAim(tl.x, tl.y, false); await page.waitForTimeout(3500); await shot('07-trial-lei-charged');

await open('level=boss&mode=A%2B3.5&seed=1&items=seal,stone,gourd');
const bs = await mon('boss'); await dragAim(bs.x, bs.y); await shot('08-boss-aim');
await page.mouse.up(); await page.waitForTimeout(3000);
await page.click('#gear'); await page.waitForTimeout(200); await shot('09-settings-panel');

console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
if (errors.length) process.exit(1);
