// End-to-end browser check for the V4 聚灵玉轮 demo (needs `npm run build:v4 && npm run dev:v4` and Playwright).
// Drives the canvas with real pointer input: drag the wheel, tap a red-seal slot, lock an enemy,
// pop the dantian, drag a bag item during the wave break, switch styles, and reach the result screen.
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:4174/';
const browser = await launch();
const problems = [];

async function check(viewport, label) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.waitForSelector('[data-act="go"]');
  await bounds(page, `${label} start`);
  await page.click('[data-act="go"]');
  await page.waitForTimeout(300);
  const v = (fn, arg) => page.evaluate(fn, arg);
  const client = p => v(p => window.__v4.toClient(p.x, p.y), p);

  // 1. 拖拽玉轮：沿外齿走一段 72° 弧，松手吸附且不触发施法
  const top0 = await v(() => window.__v4.game().top);
  const releases0 = await v(() => window.__v4.game().fx.filter(f => f.kind === 'release').length);
  const c = await v(() => window.__v4.wheel());
  const R = 86;
  const start = await client({ x: c.x + R, y: c.y });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k += 1) {
    const a = (k / 12) * (Math.PI * 2 / 5);
    const p = await client({ x: c.x + Math.cos(a) * R, y: c.y + Math.sin(a) * R });
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await v(() => { const g = window.__v4.game(); return { top: g.top, snapped: Math.abs(g.rot / (Math.PI * 2 / 5) - Math.round(g.rot / (Math.PI * 2 / 5))) < 1e-3, releases: g.fx.filter(f => f.kind === 'release').length }; });
  assert.equal(after.top, (top0 + 4) % 5, `${label}: clockwise drag brings the left seal to 12 o'clock`);
  assert.ok(after.snapped, `${label}: wheel snaps to 72°`);
  assert.equal(after.releases, releases0, `${label}: dragging never casts`);

  // 2. 轻点已蓄能的红封印 → 破封释放
  const heavy = await v(() => { const g = window.__v4.game(); const i = g.slots.findIndex(s => s.art === 'greatsword'); g.slots[i].charge = g.cap(i); return i; });
  await page.mouse.click(...Object.values(await client(await v(i => window.__v4.slotPos(i), heavy))));
  assert.ok(await v(i => window.__v4.game().slots[i].charge, heavy) < 0.5, `${label}: tapping a charged red seal releases it`);

  // 3. 点怪锁头
  await page.waitForFunction(() => window.__v4.game().enemies.some(e => e.d > 0.15 && e.hp > 0), null, { timeout: 15000 });
  const target = await v(() => { const g = window.__v4.game(); g.enemies.forEach(e => { e.frozen = 5; }); const e = g.enemies.filter(e => e.d > 0.15).sort((a, b) => b.d - a.d)[0]; return { id: e.id, at: window.__v4.enemyCenter(e.id) }; });
  await page.mouse.click(...Object.values(await client(target.at)));
  assert.equal(await v(() => window.__v4.game().lockId), target.id, `${label}: tapping an enemy locks it`);

  // 4. 丹田满三阶点击掀底牌
  await v(() => { window.__v4.game().dantian = 12; });
  await page.mouse.click(...Object.values(await client(c)));
  assert.equal(await v(() => window.__v4.game().dantian), 0, `${label}: tapping a full dantian fires the ultimate`);

  // 5. 波间：原盘上移，拖行囊法宝到玉印上，再拖玉印互换，点「迎下一波」
  await v(() => { const g = window.__v4.game(); g.queue = []; g.enemies = []; });
  await page.waitForFunction(() => window.__v4.game().phase === 'break' && window.__v4.view.lift >= 1, null, { timeout: 5000 });
  await v(() => { window.__v4.game().bag = [{ kind: 'artifact', id: 'pearl' }, { kind: 'mod', id: 'abyss' }, { kind: 'art', id: 'volley' }]; });
  const cell = await client(await v(() => window.__v4.trayCell(0)));
  const slot2 = await client(await v(() => window.__v4.slotPos(2)));
  await page.mouse.move(cell.x, cell.y); await page.mouse.down();
  for (let k = 1; k <= 10; k += 1) await page.mouse.move(cell.x + (slot2.x - cell.x) * k / 10, cell.y + (slot2.y - cell.y) * k / 10);
  await page.mouse.up();
  const placed = await v(() => { const g = window.__v4.game(); return { art: g.slots[2].art, taken: g.taken, stash: g.bag[0] }; });
  assert.equal(placed.art, 'pearl', `${label}: dragging a bag artifact onto a seal installs it`);
  assert.ok(placed.taken && placed.stash?.stash, `${label}: replaced artifact goes back to the bag`);
  const s0 = await client(await v(() => window.__v4.slotPos(0)));
  const s1 = await client(await v(() => window.__v4.slotPos(1)));
  const before = await v(() => window.__v4.game().slots.map(s => s.art));
  await page.mouse.move(s0.x, s0.y); await page.mouse.down();
  for (let k = 1; k <= 8; k += 1) await page.mouse.move(s0.x + (s1.x - s0.x) * k / 8, s0.y + (s1.y - s0.y) * k / 8);
  await page.mouse.up();
  const swapped = await v(() => window.__v4.game().slots.map(s => s.art));
  assert.deepEqual([swapped[0], swapped[1]], [before[1], before[0]], `${label}: dragging one seal onto another swaps them`);
  await bounds(page, `${label} break`);
  await page.mouse.click(...Object.values(await client(await v(() => window.__v4.nextButton()))));
  assert.deepEqual(await v(() => [window.__v4.game().phase, window.__v4.game().wave]), ['battle', 1], `${label}: next wave starts`);

  // 6. 暂停面板换画风
  await page.waitForTimeout(600);
  const gear = await v(() => window.__v4.hud.settings);
  await page.mouse.click(...Object.values(await client(gear)));
  await page.waitForSelector('.ov-settings');
  await bounds(page, `${label} settings`);
  await page.click('[data-style="qinglv"]');
  await page.waitForFunction(() => document.documentElement.dataset.style === 'qinglv');
  await page.click('[data-key="manualGate"][data-val="full"]');
  assert.equal(await v(() => window.__v4.game().settings.manualGate), 'full', `${label}: tuning toggle applies to the run`);
  await page.click('[data-act="resume"]');

  // 7. 失守 → 结算 → 再来一局
  await v(() => { window.__v4.game().gateHp = 0; });
  await page.waitForSelector('.ov-result', { timeout: 5000 });
  await bounds(page, `${label} result`);
  await page.click('[data-act="again"]');
  assert.deepEqual(await v(() => [window.__v4.game().phase, window.__v4.game().wave]), ['battle', 0], `${label}: restart`);
  if (errors.length) problems.push(`${label}: page errors → ${errors.join(' | ')}`);
  await page.close();
}

async function bounds(page, label) {
  const out = await page.evaluate(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const bad = [];
    if (stage.left < -1 || stage.top < -1 || stage.right > innerWidth + 1 || stage.bottom > innerHeight + 1) bad.push('stage outside viewport');
    for (const el of document.querySelectorAll('#overlay button')) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('details:not([open])')) continue;
      if (r.left < stage.left - 1 || r.right > stage.right + 1) bad.push(`${el.textContent.trim()} x-overflow`);
    }
    return { bad, scrollW: document.documentElement.scrollWidth, w: innerWidth };
  });
  if (out.bad.length) problems.push(`${label}: ${out.bad.join(', ')}`);
  if (out.scrollW > out.w) problems.push(`${label}: page scrolls horizontally`);
}

for (const [label, viewport] of [['phone 390×844', { width: 390, height: 844 }], ['small 360×640', { width: 360, height: 640 }], ['desktop 1280×800', { width: 1280, height: 800 }]]) {
  try { await check(viewport, label); } catch (e) { problems.push(`${label}: ${e.message}`); }
}
await browser.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('V4 browser check OK (phone, small, desktop)');
