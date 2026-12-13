import assert from 'node:assert/strict';

const base = process.env.BASE_URL || 'http://localhost:4176/';
const eliteKinds = new Set(['banner', 'golem', 'boss', 'caveKing', 'heartDemon']);
const mod5 = value => ((value % 5) + 5) % 5;
const step = Math.PI * 2 / 5;
const toCenter = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export async function makeDriver(browser, { width = 393, height = 852, seed = 7, dpr = 1, theme } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true,
    deviceScaleFactor: dpr });
  const session = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const read = () => page.evaluate(() => {
    const { scene, state, layout, paused } = window.__v4b;
    return { scene, state, layout, paused, pausePage: window.__v4b.pausePage, inspecting: window.__v4b.inspecting, hash: state && scene !== 'battle' ? window.__v4b.hash() : null };
  });
  const speed = value => page.evaluate(value => window.__v4b.setTimeScale(value), value);
  const wait = async name => {
    await page.waitForFunction(scene => window.__v4b?.scene === scene, name, { timeout: 12000 });
    return read();
  };
  const load = (style = theme) => {
    // Enable the simulation clock controls while keeping the expedition canvas interactive on launch.
    const url = new URL(`index.html?seed=${seed}&debug=1&workbench=0`, base);
    if (style) url.searchParams.set('theme', style);
    return page.goto(url.href);
  };
  const drag = async (points, whilePressed) => {
    // Presses inside the post-scene-change grace window are ignored by design; wait it out like a player would.
    await page.waitForFunction(() => window.__v4b.inputReady !== false, null, { timeout: 5000 });
    const { layout } = await read();
    const { x, y, width, height } = await page.locator('#game').boundingBox();
    for (const [i, p] of points.entries()) {
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + p.x * width / layout.width, y: y + p.y * height / layout.height, id: 1 }],
      });
    }
    try { await whilePressed?.(); } finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  const tap = p => drag([p]);
  const press = async id => {
    const { layout } = await read();
    const r = layout.buttons.find(button => button.id === id);
    assert.ok(r, `Button ${id} exists (available: ${layout.buttons.map(b => b.id)})`);
    await tap(toCenter(r));
  };
  const open = async id => {
    await page.waitForFunction(id => !window.__v4b.layout.mapScrolling &&
      window.__v4b.layout.nodes.some(node => node.id === id && node.visible && node.open), id, { timeout: 5000 })
      .catch(async error => {
        const { scene, state, layout } = await read();
        throw new Error(`Cannot reach ${id} from ${scene}: ${JSON.stringify({ visited: state?.visited, nodes: layout.nodes })}`,
          { cause: error });
      });
    const { layout } = await read();
    await tap(layout.nodes.find(node => node.id === id));
    await page.waitForFunction(() => window.__v4b.layout.buttons.some(button => button.id === 'enter'), null, { timeout: 2000 })
      .catch(error => { throw new Error(`Tapping ${id} did not open its route panel`, { cause: error }); });
    await press('enter');
  };
  const advance = async (ms = 500) => {
    // Pause at simulation boundaries so Chromium scheduling cannot skip a tactical choice.
    await page.evaluate(ms => new Promise((resolve, reject) => {
      const game = window.__v4b;
      const until = game.state.time + ms;
      game.setTimeScale(game.state.currentNode === 'n1_firstFight' && game.state.time < 2100 ? 3 : 14);
      const deadline = performance.now() + 5000;
      const sample = () => {
        if (game.scene !== 'battle' || game.state?.phase !== 'battle' || game.state.time >= until) {
          game.setTimeScale(0);
          resolve();
        } else if (performance.now() > deadline) {
          game.setTimeScale(0);
          reject(new Error(`Battle clock did not advance to ${until} ms`));
        } else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }), ms);
  };
  const rotate = async (next, current, center) => {
    const distance = mod5(next - current);
    if (!distance) return;
    const turn = (distance > 2 ? 5 - distance : -distance) * step;
    const points = Array.from({ length: Math.ceil(Math.abs(turn) / .22) + 1 });
    const radius = 87 * (await read()).layout.width / 393;
    await drag(points.map((_, i) => {
      const angle = -Math.PI / 2 + turn * i / (points.length - 1);
      return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
    }));
  };
  return { page, read, speed, wait, load, drag, tap, press, open, advance, rotate, errors };
}

export function assertSafe(layout, scene) {
  const { safe, width, height } = layout;
  const u = Math.min(430, width) / 393;
  const inStage = (r, name) => {
    assert.ok(r.x >= safe.x - .1 && r.y >= safe.y - .1 && r.x + r.w <= safe.x + safe.w + .1 &&
      r.y + r.h <= safe.y + safe.h + .1 && r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height,
    `${scene} ${name} stays inside safe area: ${JSON.stringify({ safe, r })}`);
  };
  for (const button of layout.buttons) {
    assert.ok(button.h >= 44 * u - .1, `${button.id} has a 44 px touch target`);
    inStage(button, button.id);
  }
  for (const row of layout.tuneRows ?? []) {
    inStage(row, 'tune list row');
    for (const slot of layout.slots) {
      assert.ok(slot.y - slot.radius >= row.y + row.h, 'tune preview slots clear the list');
    }
  }
  for (const card of layout.cards) inStage(card, 'reward card');
  for (const slot of layout.slots) inStage({ x: slot.x - slot.radius, y: slot.y - slot.radius, w: 2 * slot.radius, h: 2 * slot.radius }, 'wheel slot');
  for (const node of layout.nodes.filter(n => n.visible)) {
    inStage({ x: node.x - node.radius, y: node.y - node.radius, w: node.radius * 2, h: node.radius * 2 }, node.id);
  }
}

export async function fight(driver, tracking, onFrame, onCast) {
  const { read, speed, tap, rotate, advance, page } = driver;
  await speed(0);
  for (let i = 0; i < 300; i++) {
    const { scene, state, layout } = await read();
    if (scene !== 'battle' || state.phase !== 'battle') {
      await speed(14);
      await page.waitForFunction(() => !['loading', 'battle'].includes(window.__v4b.scene));
      await speed(0);
      return;
    }
    if (!layout.dantian) continue;
    if (onFrame) await onFrame(state);
    if (state.currentNode === 'n9_harvest' && state.time < 200) {
      const empty = layout.slots.find(slot => !slot.art);
      if (empty) {
        await rotate(empty.index, state.top, layout.dantian);
        await advance(5000);
        continue;
      }
    }
    const red = layout.slots.find(slot => slot.art === 'greatsword');
    const elite = state.enemies.find(enemy => eliteKinds.has(enemy.kind));
    const cloud = state.clouds.find(cloud => cloud.status === 'gathering' &&
      cloud.strikeMs - state.time < 3100 && cloud.strikeMs > state.time);
    if (cloud && !state.breakWindow) {
      const hit = layout.clouds.find(target => target.index === cloud.index);
      if (hit && state.cloudLock !== cloud.index) await tap(toCenter(hit));
    } else if (elite && (state.lock !== elite.uid || (state.puzzleLock && elite.breakUntil > state.time))) {
      const hit = layout.enemies.find(target => target.uid === elite.uid);
      if (hit) await tap(toCenter(hit));
    }
    if (state.ultimate && state.enemies.length >= (tracking.dantian ? 2 : 1)) {
      await tap(layout.dantian);
      const cast = (await read()).state.stats.dantian > state.stats.dantian;
      if (cast) { tracking.dantian = true; await onCast?.('sword-rain'); }
    }
    if (red?.ready && !state.pipePending && (state.breakWindow ||
        (!elite && state.enemies.length >= 4) ||
        (elite && !elite.breakUntil && elite.nextActionMs - state.time > 1900))) {
      const before = (await read()).state.stats.casts;
      await tap(red);
      const cast = (await read()).state.stats.casts > before;
      if (cast) { tracking.red = true; await onCast?.('greatsword'); }
    }
    const hold = red && !red.ready && (elite || ['n4_mountainLord', 'n7_eliteBreak', 'n8_caveKing',
      'n10_heartDemon', 'n12_tribulation'].includes(state.currentNode)) && !cloud;
    const nextArt = hold && (!state.enemies.some(e => e.z > .83 && !e.armor) || elite?.z > .8) ? 'greatsword' :
      state.enemies.filter(e => e.z > .28).length >= 4 ? 'fire' : 'sword';
    if (state.pipePending && !state.puzzleLock && red && red.charge < 36000) await tap(red);
    const next = layout.slots.find(slot => slot.art === nextArt);
    if (next && next.index !== state.top) await rotate(next.index, state.top, layout.dantian);
    await advance(elite || state.enemies.length >= 5 ? 430 : 740);
  }
  assert.fail(`Battle did not finish: ${JSON.stringify((await read()).state)}`);
}

export async function journey(driver, { banner = true, escort = false, failFinalSave = false, retryBy = 'visibility', capture = async () => {}, captureEffects = false, captureBosses = false } = {}) {
  const { page, wait, read, press, load, open, drag, tap, speed } = driver;
  const tracking = { red: false, dantian: false, skipped: false, dragged: false };
  await load();
  await wait('title');
  await capture('title');
  await press('start');
  let lastStep = 0;
  const screenshotBattles = new Set();
  const frozenCapture = async name => {
    await page.evaluate(() => window.__v4b.holdPresentation(true));
    try { await capture(name); } finally { await page.evaluate(() => window.__v4b.holdPresentation(false)); }
  };
  for (let visits = 0; visits < 80; visits++) {
    const { scene, state, layout } = await read();
    if (scene === 'loading') {
      await page.waitForFunction(() => window.__v4b.scene !== 'loading');
      continue;
    }
    if (scene === 'settlement') {
      await capture('settlement');
      assert.equal(state.visited.length, 12, `Reached all 12 nodes with ${state.hp} HP`);
      assert.equal(state.won, true);
      assert.ok(state.visited.includes(banner ? 'n2b_bannerHunt' : 'n2a_crowTide'));
      assert.ok(state.visited.includes(escort ? 'n6b_escort' : 'n6a_fawn'));
      assert.ok(state.diagnoses.length >= 2 && state.diagnoses.length <= 3);
      assert.equal(state.unlocks.length, 18);
      assert.ok(tracking.red && tracking.dantian && tracking.skipped && tracking.dragged, JSON.stringify(tracking));
      assert.ok(state.busyDrawCalls > 0, 'Measured an actual frame with six or more enemies');
      if (failFinalSave) {
        // The settlement never reached storage: the title must not offer the stale tribulation save, and the
        // next run must start from the in-memory profile (run two draws a lot).
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.currentNodeId), 'n12_tribulation');
        await press('title');
        await wait('title');
        assert.ok(!(await read()).layout.buttons.some(b => b.id === 'continue'), 'no continue into the stale save');
        await page.evaluate(() => { Storage.prototype.setItem = window.__realSetItem; });
        if (retryBy === 'start') {
          // Storage recovers and the player starts straight away: the held settlement seeds run two; the stale
          // tribulation save must never come back as "continue".
          await press('start');
          await wait('lot');
          assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.currentNodeId), 'n12_tribulation');
          await load();
          await wait('title');
          await press('continue');
          await wait('lot');
          return state;
        }
        // Storage recovers while the title is shown: a hide/show round trip retries the held settlement.
        for (const hidden of [true, false]) await page.evaluate(value => {
          Object.defineProperty(document, 'hidden', { configurable: true, value });
          document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.phase), 'settlement');
        await load();
        await wait('title');
        assert.ok(!(await read()).layout.buttons.some(b => b.id === 'continue'), 'the reload sees the settled run');
      } else {
        await load();
        await wait('title');
      }
      const settledSave = await page.evaluate(() => localStorage.getItem('v4b.expedition'));
      await press('start');
      await wait('lot');
      await capture('lot');
      await page.waitForFunction(() => window.__v4b.inputReady);
      await page.evaluate(() => window.__v4b.holdPresentation(true));
      try {
        await press('draw');
        assert.ok((await read()).state.lot);
        // Pin the reveal clock so worker scheduling can't turn this into a delayed second tap.
        await press('carry');
        assert.equal((await read()).scene, 'lot', 'An immediate second tap must not skip the revealed lot');
      } finally {
        await page.evaluate(() => window.__v4b.holdPresentation(false));
      }
      await capture('lot-reveal');
      await page.waitForTimeout(450);
      await press('carry');
      await wait('map');
      if (!failFinalSave) {
        // Two tabs: this one sits at the title over the settled save while another starts run two. One Start tap
        // must surface that run (continue + confirm), never overwrite it.
        const runTwo = await page.evaluate(() => localStorage.getItem('v4b.expedition'));
        await page.evaluate(v => localStorage.setItem('v4b.expedition', v), settledSave);
        await load();
        await wait('title');
        await page.evaluate(v => localStorage.setItem('v4b.expedition', v), runTwo);
        await press('start');
        await page.waitForTimeout(150);
        assert.equal((await read()).scene, 'title', 'Start re-reads the disk and finds the other tab\'s run');
        assert.ok((await read()).layout.buttons.some(b => b.id === 'continue'));
        assert.equal(await page.evaluate(() => localStorage.getItem('v4b.expedition')), runTwo);
      }
      return state;
    }
    if (scene === 'map') {
      const target = state.available.find(id => id === (banner ? 'n2b_bannerHunt' : 'n2a_crowTide') ||
        id === (escort ? 'n6b_escort' : 'n6a_fawn')) ?? state.available[0];
      assert.ok(target);
      const index = Number(target.match(/^n(\d+)/)[1]);
      if (failFinalSave && index === 12) await page.evaluate(() => {
        window.__realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'v4b.expedition' && window.__v4b.scene !== 'map') throw new DOMException('full', 'QuotaExceededError');
          return window.__realSetItem.call(this, key, value);
        };
      });
      assert.equal(index, ++lastStep);
      if (index === 1) {
        await capture('map');
        await press('tune');
        await wait('tune');
        await capture('tune');
        await press('confirm');
        await wait('map');
      }
      if (index === 6) assert.equal(state.affairs, 0, 'preview does not create an obligation');
      if (index === 7) assert.equal(state.affairs, 1, 'answering the branch creates one obligation');
      await open(target);
      continue;
    }
    if (scene === 'battle') {
      const wanted = state.currentNode === 'n1_firstFight' ? 'battle' :
        state.currentNode === 'n10_heartDemon' ? 'heart-demon' :
        state.currentNode === 'n12_tribulation' ? 'tribulation' : null;
      await fight(driver, tracking, async current => {
        if (captureEffects && current.effects?.killOrbs && !screenshotBattles.has('kill-orbs')) {
          screenshotBattles.add('kill-orbs');
          await frozenCapture('kill-orbs');
        }
        if (captureBosses) {
          for (const kind of ['boss', 'caveKing']) {
            if (!screenshotBattles.has(kind) && current.enemies.some(enemy => enemy.kind === kind && enemy.z >= .012)) {
              await page.waitForTimeout(1100); // let the entrance fade and wheel snap settle
              screenshotBattles.add(kind);
              await frozenCapture(kind);
            }
          }
        }
        if (!wanted || screenshotBattles.has(wanted) || current.time < 1400 ||
            (wanted === 'battle' && captureEffects && current.time < 9000 &&
              (current.time < 2100 || !current.enemies.length))) return;
        screenshotBattles.add(wanted);
        if (captureEffects) await page.waitForTimeout(2400); // clear the opening banner and settle the charge arcs
        await capture(wanted);
        if (wanted === 'battle') {
          if (captureEffects) await capture('slot-detail', async take => {
            const slot = (await read()).layout.slots.find(slot => slot.art === 'greatsword');
            await drag([slot], async () => {
              await page.waitForFunction(() => window.__v4b.inspecting);
              await take();
            });
          });
          await press('pause');
          await capture('pause');
          if (captureEffects) {
            await press('art-book');
            await capture('art-book');
            await press('back');
            await press('settings');
            await capture('settings');
            await press('back');
          }
          await press('resume');
        }
      }, captureEffects ? async effect => {
        if (screenshotBattles.has(effect)) return;
        await page.waitForFunction(effect => {
          const fx = window.__v4b.state.effects;
          return effect === 'sword-rain' ? fx.swordRain && fx.cutIn && fx.rainAge >= .2 : fx.greatswordAge >= .24;
        }, effect, { timeout: 3000 });
        screenshotBattles.add(effect);
        await frozenCapture(effect);
      } : undefined);
    } else if (scene === 'event') {
      if (state.currentNode === 'n3_teahouse') {
        await capture('teahouse');
        await press(layout.buttons.some(button => button.id === 'teaWarm') ? 'teaWarm' : 'teaTrial');
      } else if (state.currentNode === 'n5_omen') {
        await capture('omen');
        await press('event-continue');
      } else {
        await capture('rest');
        await press('restFill');
      }
    } else if (scene === 'realm') {
      await capture(`realm-${state.realm}`);
      await press('realm-continue');
    } else if (scene === 'offer') {
      await page.waitForTimeout(310);
      await capture('offer');
      if (captureEffects) await capture('offer-detail', async take => {
        const card = toCenter((await read()).layout.cards[0]);
        await drag([card], async () => {
          await page.waitForFunction(() => window.__v4b.inspecting);
          await take();
        });
      });
      const current = await read();
      if (!tracking.dragged) {
        const from = toCenter(current.layout.cards[0]);
        const to = current.layout.slots[0];
        await drag([from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]);
        tracking.dragged = (await read()).state.lastCommand.op === 'choose_offer';
      } else if (!tracking.skipped) {
        const before = state.stones;
        await press('skip');
        await wait('map');
        assert.equal((await read()).state.stones, before + 15);
        tracking.skipped = true;
      } else {
        const preferred = state.offerIds.findIndex(id => ['stoneLion', 'quakeDrum', 'twinChannel'].includes(id));
        if (preferred < 0) await press('skip');
        else {
          const p = toCenter(current.layout.cards[preferred]);
          await tap(p);
          await tap(current.layout.slots[0]);
        }
      }
    } else assert.fail(`Unexpected scene ${scene}`);
    await speed(0);
  }
  assert.fail(`Journey exceeded transition bound: ${JSON.stringify(await read())}`);
}

