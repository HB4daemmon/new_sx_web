// 灰盒页截图（393×659）。先 npm run dev:v5（端口 4205，可用 PORT 改），再：
// PLAYWRIGHT_MODULE=<playwright 路径> SHOTS_DIR=<输出目录> V5_URL=http://localhost:4205/ node tests/v5/shots.mjs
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
const mon = async kind => page.evaluate(k => { const s = window.__v5.state; const ms = s.mons.filter(m => !m.under && (!k || m.kind === k)).sort((a, b) => b.y - a.y); return ms[0] && { x: ms[0].x, y: ms[0].y }; }, kind);
const idle = () => page.waitForFunction(() => !window.__v5.busy(), null, { timeout: 15000 }).then(() => page.waitForTimeout(300));
/** 直接朝 (x,y) 出手（不经拖动），等演出与回合推进结束。 */
const fireAt = async (x, y, waitMid = 0, name = '') => {
  await page.evaluate(([x, y]) => window.__v5.fire(Math.atan2(x - 196.5, 548 - y) * 180 / Math.PI), [x, y]);
  if (waitMid) { await page.waitForTimeout(waitMid); if (name) await shot(name); }
  await idle();
};
async function dragAim(tx, ty, hold = true) {
  const sx = 196, sy = 470, ang = Math.atan2(tx - 196.5, 548 - ty), L = 110;
  await page.mouse.move(sx, sy); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(sx + Math.sin(ang) * L * i / 8, sy - Math.cos(ang) * L * i / 8);
  await page.waitForTimeout(150);
  if (!hold) await page.mouse.up();
}

// 首关：预摆阵 + 葫芦
await open('level=first&mode=A%2B2&seed=1');
await shot('01-first-open');
const c = await mon('crow'); await dragAim(c.x, c.y); await shot('02-first-aim-A+2');
await page.mouse.up(); await page.waitForTimeout(300); await shot('03-first-gourd-flying');
await idle(); await shot('04-first-after-fire');

// 落星锥开洞
await open('level=melee&mode=A%2B2&seed=4&items=cone');
const m1 = await mon(); await fireAt(m1.x, m1.y, 400, '05-cone-drill'); await shot('06-cone-holes-after-turn');

// 开山斧劈壁（瞄左壁第 9 行）
await open('level=melee&mode=A&seed=5&items=axe');
await fireAt(52, 80 + 9.5 * 440 / 14, 350, '07-axe-collapse');
await shot('08-axe-wall-gap');

// 飞剑飞行（胶囊）与开裂
await open('level=std&mode=A&seed=6&items=sword');
await fireAt(341, 80 + 7.5 * 440 / 14, 120, '09-sword-flying'); await shot('10-sword-crack');

// 荆棘藤 + 引雷旗 + 铜钟
await open('level=mixed&mode=A%2B2&seed=7&items=thorn,flag,bell&pouch=cycle');
const tq = await page.evaluate(() => window.__v5.state.pouch.queue.slice(0, 1));
for (let k = 0; k < 3; k++) { const t = await mon(); await fireAt(t ? t.x : 196, t ? t.y : 200); }
await shot('11-thorn-flag-bell');
console.log('queue at start', tq);

// 镇岳印砸洞 + 重傀关
await open('level=golems&mode=A%2B2&seed=8&items=seal');
const g1 = await mon('golem'); await fireAt(g1.x, g1.y); await shot('12-golems-seal-hole');

// 首领
await open('level=boss&mode=A%2B2&seed=1&items=seal,axe,cone,gourd');
const bs = await mon('boss'); await dragAim(bs.x, bs.y); await shot('13-boss-aim');
await page.mouse.up(); await idle();
await page.click('#gear'); await page.waitForTimeout(200); await shot('14-settings-panel');

console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
if (errors.length) process.exit(1);
