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
    // A route sign enters its node at once: there is no confirmation panel to wait for.
    await tap(layout.nodes.find(node => node.id === id));
    await page.waitForFunction(id => window.__v4b.scene !== 'map' && window.__v4b.state?.currentNode === id, id, { timeout: 5000 })
      .catch(error => { throw new Error(`Tapping ${id} did not enter it`, { cause: error }); });
  };
  /** Title → first playable map: run one opens on the starter picker, later runs show the drawn lot there too. */
  const begin = async (button = 'start') => {
    await press(button);
    await page.waitForFunction(() => ['starter', 'map'].includes(window.__v4b.scene), null, { timeout: 12000 });
    if ((await read()).scene === 'starter') await press('starter-confirm');
    return wait('map');
  };
  const advance = async (ms = 500) => {
    // Pause at simulation boundaries so Chromium scheduling cannot skip a tactical choice. One render frame feeds the
    // battle its whole wall-clock delta times the scale, so the scale is trimmed every frame to what is left: a slow
    // or contended machine then stops on the same simulation time as a fast one instead of seconds past it.
    await page.evaluate(ms => new Promise((resolve, reject) => {
      const game = window.__v4b;
      const until = game.state.time + ms;
      const top = game.state.currentNode === 'n1_firstFight' && game.state.time < 2100 ? 3 : 14;
      const deadline = performance.now() + 8000;
      let last = performance.now();
      const sample = () => {
        const now = performance.now();
        const frame = Math.max(16, now - last);
        last = now;
        const left = until - game.state.time;
        if (game.scene !== 'battle' || game.state?.phase !== 'battle' || left <= 0) {
          game.setTimeScale(0);
          resolve();
        } else if (now > deadline) {
          game.setTimeScale(0);
          reject(new Error(`Battle clock did not advance to ${until} ms`));
        } else {
          game.setTimeScale(Math.max(.25, Math.min(top, left / frame)));
          requestAnimationFrame(sample);
        }
      };
      game.setTimeScale(Math.min(top, ms / 16));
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
  return { page, read, speed, wait, load, drag, tap, press, open, begin, advance, rotate, errors };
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
    // The round「详」buttons are 32 px by design (see presentation.test.mjs) and the battle speed chip is 36 px tall
    // (64 px wide, tucked under the pause button); every other control keeps 44 px.
    const least = /(^|-)detail(-|$)/.test(button.id) ? 32 : button.id === 'speed' ? 36 : 44;
    assert.ok(button.h >= least * u - .1, `${button.id} has a ${least} px touch target`);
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
  // Route signs are cards now: the whole card must stay on the stage.
  for (const node of layout.nodes.filter(n => n.visible)) inStage(node.rect, node.id);
}

/** Enters a fight node, wins it with the bot and declines the reward: back on the map with the node cleared. */
export async function clear(driver, id, tracking = {}) {
  const { open, wait, read, press, speed } = driver;
  await open(id);
  await wait('battle');
  await fight(driver, tracking);
  const after = await read();
  assert.equal(after.scene, 'offer', `The bot should win ${id}: ended on ${after.scene} with ${Math.ceil(after.state.hp)} HP`);
  await speed(1);
  await press('skip');
  return wait('map');
}

export async function fight(driver, tracking, onFrame, onCast) {
  const { read, speed, tap, rotate, advance, page } = driver;
  await speed(0);
  for (let i = 0; i < 600; i++) {
    const { scene, state, layout } = await read();
    if (scene !== 'battle' || state.phase !== 'battle') {
      await tracking.onOutro?.();
      await speed(14);
      await page.waitForFunction(() => !['loading', 'battle'].includes(window.__v4b.scene));
      await speed(0);
      return;
    }
    if (!layout.dantian) continue;
    if (onFrame) await onFrame(state);
    const red = layout.slots.find(slot => slot.art === 'greatsword');
    const elite = state.enemies.find(enemy => eliteKinds.has(enemy.kind));
    const cloud = state.clouds.find(cloud => cloud.status === 'gathering' &&
      cloud.strikeMs - state.time < 3100 && cloud.strikeMs > state.time);
    if (elite && state.puzzleLock && elite.breakUntil > state.time) {
      const hit = layout.enemies.find(target => target.uid === elite.uid);
      if (hit) await tap(toCenter(hit));
    }
    if (state.ultimate && state.enemies.length >= (tracking.dantian ? 2 : 1)) {
      await tap(layout.dantian);
      const cast = (await read()).state.stats.dantian > state.stats.dantian;
      if (cast) { tracking.dantian = true; await onCast?.('sword-rain'); }
    }
    // A lit seal is never hoarded: past the tactical window it goes off as soon as anything is in range.
    if (!red?.ready) tracking.readyAt = undefined;
    else tracking.readyAt ??= state.time;
    const stale = red?.ready && state.enemies.length > 0 && state.time - tracking.readyAt > 2600;
    if (red?.ready && !state.pipePending && (state.breakWindow || stale ||
        (!elite && state.enemies.length >= 4) ||
        (elite && !elite.breakUntil && elite.nextActionMs - state.time > 1900))) {
      const before = (await read()).state.stats.casts;
      await tap(red);
      const cast = (await read()).state.stats.casts > before;
      if (cast) { tracking.red = true; await onCast?.('greatsword'); }
    }
    const hold = red && !red.ready && (elite || ['elite', 'boss'].includes(state.nodeKind)) && !cloud;
    const nextArt = hold && (!state.enemies.some(e => e.z > .83 && !e.armor) || elite?.z > .8) ? 'greatsword' :
      state.enemies.filter(e => e.z > .28).length >= 4 ? 'fire' : 'sword';
    if (state.pipePending && !state.puzzleLock && red && red.charge < 36000) await tap(red);
    const next = layout.slots.find(slot => slot.art === nextArt);
    if (next && next.index !== state.top) await rotate(next.index, state.top, layout.dantian);
    await advance(elite || state.enemies.length >= 5 ? 300 : 500);
  }
  assert.fail(`Battle did not finish: ${JSON.stringify((await read()).state)}`);
}

// Route plans, one entry per step: a node id, or the kind of node to take from the hand (first card otherwise).
// `fights` keeps the build strong; `venues` walks through every venue screen once.
const ROUTES = {
  fights: ['n1_firstFight', 'battle', 'forge', 'battle', 'battle', 'spring', 'boss',
    'battle', 'battle', 'forge', 'elite', 'battle', 'spring', 'boss',
    'n9_harvest', 'battle', 'forge', 'elite', 'battle', 'spring', 'boss'],
  venues: ['n1_firstFight', 'battle', 'ruins', 'battle', 'elite', 'market', 'boss',
    'battle', 'battle', 'forge', 'elite', 'battle', 'spring', 'boss',
    'n9_harvest', 'battle', 'market', 'elite', 'battle', 'spring', 'boss'],
};
const STEPS = ROUTES.fights.length;

export async function journey(driver, { banner = true, venues = false, failFinalSave = false, retryBy = 'visibility', capture = async () => {}, captureEffects = false, captureBosses = false } = {}) {
  const { page, wait, read, press, load, open, drag, tap, speed } = driver;
  const tracking = { red: false, dantian: false, skipped: false, dragged: false };
  const plan = [...(venues ? ROUTES.venues : ROUTES.fights)];
  if (!venues && banner) plan[1] = 'elite';
  const kinds = [];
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
  for (let visits = 0; visits < 160; visits++) {
    const { scene, state, layout } = await read();
    if (scene === 'loading') {
      await page.waitForFunction(() => window.__v4b.scene !== 'loading');
      continue;
    }
    if (scene === 'starter') {
      // Run one opens here with no lot; the picker commits with one tap on the confirm button.
      assert.equal(state.lot, null, 'the first run draws no lot');
      assert.equal(state.visited.length, 0);
      await capture('starter');
      await press('starter-confirm');
      await wait('map');
      continue;
    }
    if (scene === 'settlement') {
      await capture('settlement');
      assert.equal(state.won, true, `The bot lost at ${state.currentNode} (step ${state.visited.length}/${STEPS}, ` +
        `${Math.ceil(state.hp)} HP): a balance outcome, the flow up to here is sound`);
      assert.equal(state.visited.length, STEPS, `Reached all ${STEPS} steps with ${state.hp} HP`);
      assert.ok(state.visited.includes(banner && !venues ? 'n2b_bannerHunt' : 'n2a_crowTide'));
      if (venues) assert.ok(state.visited.includes('a1_ruins'));
      if (venues) assert.deepEqual([...new Set(kinds)].sort(), ['battle', 'boss', 'elite', 'forge', 'market', 'ruins', 'spring']);
      assert.ok(state.diagnoses.length <= 1, 'the settlement shows one suggestion at most');
      assert.equal(state.unlocks.length, 5, 'the first settlement hands out the first unlock batch only');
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
          assert.ok((await wait('starter')).state.lot, 'run two opens on the picker with its lot drawn');
          assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('v4b.expedition')).run.currentNodeId), 'n12_tribulation');
          await load();
          await wait('title');
          await press('continue');
          await wait('starter');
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
      // Run two draws its lot on the way in and shows it on the starter picker: no extra tap.
      await press('start');
      const second = await wait('starter');
      assert.ok(second.state.lot, 'run two opens on the picker with its lot drawn');
      await page.waitForFunction(() => window.__v4b.inputReady);
      await capture('starter-lot');
      await press('starter-confirm');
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
      const index = state.visited.length + 1;
      const wanted = plan[index - 1];
      const target = layout.nodes.find(node => node.id === wanted || node.kind === wanted) ?? layout.nodes[0];
      assert.ok(target, `Step ${index} offers a route`);
      assert.deepEqual(layout.nodes.map(node => node.id).sort(), [...state.available].sort(), 'every open route is on screen');
      if (failFinalSave && index === STEPS) await page.evaluate(() => {
        window.__realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'v4b.expedition' && window.__v4b.scene !== 'map') throw new DOMException('full', 'QuotaExceededError');
          return window.__realSetItem.call(this, key, value);
        };
      });
      assert.equal(index, ++lastStep, 'each node advances the route by exactly one step');
      if (index === 1) {
        await capture('map');
        await press('tune');
        await wait('tune');
        await capture('tune');
        await press('confirm');
        await wait('map');
      }
      kinds.push(target.kind);
      await open(target.id);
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
          return effect === 'sword-rain' ? fx.swordRain && fx.cutIn && fx.rainAge >= .2 : fx.greatswordAge >= .18;
        }, effect, { timeout: 3000 });
        screenshotBattles.add(effect);
        await frozenCapture(effect);
      } : undefined);
    } else if (scene === 'event') {
      // Each venue leaves through its own buttons; a refused choice (nothing to hone, full health) falls through.
      const exits = { market: ['leave'], ruins: ['withdraw'], forge: ['hone', 'reforge', 'salvage'], spring: ['restFill', 'heal'] };
      assert.ok(exits[state.nodeKind], `Unexpected venue ${state.nodeKind}`);
      await capture(state.nodeKind);
      for (const id of exits[state.nodeKind]) {
        if ((await read()).scene !== 'event') break;
        await press(id);
        await page.waitForTimeout(120);
      }
      await wait('map');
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
      // Same reward policy as the headless reference bot (tests/v4b/bot-p1.mjs): the area art after the opening
      // fight, later only the three sturdy relics, otherwise the stones.
      const current = await read();
      const pick = ids => state.offerIds.findIndex(id => ids.includes(id));
      if (!tracking.dragged) {
        const fire = pick(['fire']);
        const from = toCenter(current.layout.cards[Math.max(0, fire)]);
        const to = current.layout.slots.find(slot => !slot.art) ?? current.layout.slots[0];
        await drag([from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]);
        tracking.dragged = (await read()).state.lastCommand.op === 'choose_offer';
      } else if (!tracking.skipped || pick(['stoneLion', 'quakeDrum', 'twinChannel']) < 0) {
        const before = state.stones;
        await press('skip');
        await wait('map');
        assert.ok((await read()).state.stones > before, 'skipping pays spirit stones');
        tracking.skipped = true;
      } else {
        // Two taps take a card: select, then collect.
        const p = toCenter(current.layout.cards[pick(['stoneLion', 'quakeDrum', 'twinChannel'])]);
        await tap(p);
        await tap(p);
        await page.waitForTimeout(120);
        if ((await read()).scene === 'offer') await press('skip');
      }
    } else assert.fail(`Unexpected scene ${scene}`);
    await speed(0);
  }
  assert.fail(`Journey exceeded transition bound: ${JSON.stringify(await read())}`);
}
