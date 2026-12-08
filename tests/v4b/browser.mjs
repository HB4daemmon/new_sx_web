// End-to-end check for the V4-B「墨焰聚灵」demo with real pointer input (needs `node scripts/build-v4b.mjs --serve`
// and Playwright via PLAYWRIGHT_MODULE). Drags the wheel, taps a red seal, locks an enemy, pops the dantian,
// drags a wave-break card onto a slot, reaches the result screen, and checks layout at several viewports.
import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:4176/';
const browser = await launch();

async function open(viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => window.__v4b?.scene === 'title', null, { timeout: 15000 });
  const v = (fn, arg) => page.evaluate(fn, arg);
  const toClient = (x, y) => v(([x, y]) => {
    const r = document.getElementById('game').getBoundingClientRect();
    return { x: r.left + x / 360 * r.width, y: r.top + y / window.__v4b.L.H * r.height };
  }, [x, y]);
  const tap = async (x, y) => { const p = await toClient(x, y); await page.mouse.click(p.x, p.y); };
  const button = async id => {
    const b = await v(id => window.__v4b.buttons().find(b => b.id === id), id);
    assert.ok(b, `button ${id} visible`);
    await tap(b.x + b.w / 2, b.y + b.h / 2);
  };
  return { page, errors, v, toClient, tap, button };
}

async function layout(viewport, label) {
  const { page, errors, v, button } = await open(viewport);
  const check = async stage => {
    const r = await v(() => {
      const c = document.getElementById('game').getBoundingClientRect();
      return { c: { l: c.left, t: c.top, r: c.right, b: c.bottom }, w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth, buttons: window.__v4b.buttons(), H: window.__v4b.L.H };
    });
    assert.ok(r.c.l >= -1 && r.c.t >= -1 && r.c.r <= r.w + 1 && r.c.b <= r.h + 1, `${label} ${stage}: canvas inside viewport`);
    assert.ok(r.sw <= r.w + 1, `${label} ${stage}: no horizontal overflow`);
    for (const b of r.buttons) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 360 && b.y + b.h <= r.H + 0.5, `${label} ${stage}: button ${b.id} reachable`);
  };
  await check('title');
  await button('start');
  await page.waitForTimeout(200);
  await check('battle');
  await v(() => { const g = window.__v4b.game; g.spawnQ = []; for (const e of g.enemies) e.dead = true; });
  await page.waitForFunction(() => window.__v4b.breakReady, null, { timeout: 8000 });
  await page.waitForTimeout(700);
  await check('break');
  assert.deepEqual(errors, [], `${label}: no page errors`);
  await page.close();
}

async function journey() {
  const { page, errors, v, toClient, tap, button } = await open({ width: 390, height: 844 });
  await button('start');
  await page.waitForTimeout(400);

  // 1. 拖拽玉轮 72°：顶位换人，松手吸附，不触发施法
  const L = await v(() => window.__v4b.L);
  const casts0 = await v(() => window.__v4b.game.stats.casts);
  const top0 = await v(() => window.__v4b.game.top);
  const R = 96, steps = 12;
  const a0 = 0.1, a1 = a0 + (Math.PI * 2) / 5;
  let p = await toClient(L.cx + Math.cos(a0) * R, L.wheelY + Math.sin(a0) * R);
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  for (let k = 1; k <= steps; k += 1) {
    const a = a0 + (a1 - a0) * k / steps;
    p = await toClient(L.cx + Math.cos(a) * R, L.wheelY + Math.sin(a) * R);
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await v(() => ({ top: window.__v4b.game.top, rot: window.__v4b.ui.rot, casts: window.__v4b.game.stats.casts }));
  assert.equal(after.top, (top0 + 4) % 5, 'clockwise drag of one notch brings the previous slot to 12 o\'clock');
  assert.equal(after.casts, casts0, 'dragging never casts');
  assert.ok(Math.abs(after.rot - Math.round(after.rot / (Math.PI * 2 / 5)) * (Math.PI * 2 / 5)) < 0.02, 'wheel snapped to a notch');

  // 2. 点红封手动印释放（破岳重剑）
  await v(() => { const g = window.__v4b.game; g.spawn('golem', 1, 0.5); g.slots[4].charge = 3 * g.capOf(4); });
  await page.waitForTimeout(100);
  let s = await v(() => window.__v4b.slotScreen(4));
  await tap(s.x, s.y);
  await page.waitForTimeout(150);
  assert.equal(await v(() => window.__v4b.game.stats.casts), casts0 + 1, 'tapping the ready seal releases it');
  assert.ok(await v(() => window.__v4b.game.slots[4].charge) < 30, 'release empties the slot (it refills on top)');

  // 3. 点怪锁头
  await page.waitForTimeout(700);
  const target = await v(() => { const g = window.__v4b.game; const e = g.spawn('fox', 2, 0.25); e.hp = e.maxHp = 1e6; return e.id; });
  await page.waitForTimeout(80);
  const es = await v(id => window.__v4b.enemyScreen(id), target);
  await tap(es.x, es.cy);
  assert.equal(await v(() => window.__v4b.game.lockId), target, 'tapping an enemy locks it');

  // 4. 丹田底牌
  await v(() => { const g = window.__v4b.game; g.dantian = 300; for (let k = 0; k < 4; k += 1) g.spawn('crow', k % 3, 0.5); });
  await tap(L.cx, L.wheelY);
  await page.waitForTimeout(100);
  assert.equal(await v(() => window.__v4b.game.stats.dantian), 1, 'tapping the full dantian fires the finisher');
  await page.waitForTimeout(2500);

  // 5. 清波 → 拖卡到玉印 → 迎下一波
  await v(() => { const g = window.__v4b.game; g.spawnQ = []; for (const e of g.enemies) e.dead = true; });
  await page.waitForFunction(() => window.__v4b.breakReady, null, { timeout: 8000 });
  await page.waitForTimeout(700);
  const offers = await v(() => window.__v4b.game.offers.map(o => o.kind));
  const idx = offers.findIndex(k => k === 'art' || k === 'mod');
  assert.ok(idx >= 0, 'a slot card is offered');
  const H = L.H;
  const card = await toClient(10 + idx * 78 + 36, H - 80 + 33);
  s = await v(() => window.__v4b.slotScreen(2));
  const slotP = await toClient(s.x, s.y);
  await page.mouse.move(card.x, card.y); await page.mouse.down();
  await page.mouse.move((card.x + slotP.x) / 2, (card.y + slotP.y) / 2, { steps: 5 });
  await page.mouse.move(slotP.x, slotP.y, { steps: 5 });
  await page.mouse.up();
  const picked = await v(() => window.__v4b.game.picked);
  assert.ok(picked, 'dragging a card onto a slot applies it');
  await button('next');
  await page.waitForTimeout(300);
  assert.equal(await v(() => window.__v4b.game.phase), 'fight');
  assert.equal(await v(() => window.__v4b.game.waveIdx), 1);

  // 6. 暂停面板开关
  await button('pause');
  await page.waitForTimeout(100);
  assert.equal(await v(() => window.__v4b.paused), true);
  await button('gate');
  assert.equal(await v(() => window.__v4b.game.settings.manualGate), 'full');
  await page.waitForTimeout(50);
  await button('gate');
  await page.waitForTimeout(50);
  await button('resume');

  // 7. 失守 → 结算 → 再战
  await v(() => { const g = window.__v4b.game; g.wall = 0.5; g.spawn('crow', 1, 0.995); });
  await page.waitForFunction(() => window.__v4b.scene === 'result', null, { timeout: 8000 });
  await page.waitForTimeout(100);
  await button('again');
  await page.waitForTimeout(200);
  assert.equal(await v(() => window.__v4b.scene), 'play');
  assert.deepEqual(errors, [], 'no page errors during the journey');
  await page.close();
}

try {
  await journey();
  for (const [vp, label] of [[{ width: 390, height: 844 }, 'phone 390x844'], [{ width: 360, height: 640 }, 'phone 360x640'], [{ width: 1280, height: 800 }, 'desktop 1280x800']]) await layout(vp, label);
  console.log('V4-B browser checks passed');
} finally {
  await browser.close();
}
