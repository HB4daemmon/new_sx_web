import { pathToFileURL } from 'node:url';
import { createStreams, random } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { slotCap, wrapSlot } from '../../build/v4b/core/slots.js';

function rotate(run, target) {
  const top = run.battle.wheel.top;
  if (target === top) return;
  const clockwise = wrapSlot(target - top);
  const dir = clockwise <= 2 ? 1 : -1;
  run.apply({ op: 'drag', dir, teethPassed: dir === 1 ? clockwise : 5 - clockwise, targetSlotIdx: target });
}

export function fight(run) {
  const { battle } = run;
  const wheel = battle.wheel;
  const red = wheel.slots.find(slot => slot.art === 'greatsword');
  const elite = battle.enemies.find(enemy => ['banner', 'golem', 'boss', 'caveKing', 'heartDemon'].includes(enemy.kind));
  const cloud = battle.clouds.find(item => item.status === 'gathering' &&
    item.strikeMs - battle.elapsedMs < 3200 && item.strikeMs > battle.elapsedMs);
  if (elite?.kind === 'heartDemon' && wheel.puzzleLockActive && elite.breakUntil > battle.elapsedMs) {
    run.apply({ op: 'tap_enemy', enemyUid: elite.uid });
  } else if (cloud && !battle.breakWindow) {
    if (battle.cloudLock !== cloud.index) run.apply({ op: 'tap_cloud', cloud: cloud.index });
  } else if (elite && battle.lockId !== elite.uid) {
    run.apply({ op: 'tap_enemy', enemyUid: elite.uid });
  }
  if (wheel.canUseUltimate && battle.enemies.length >= 2) run.apply({ op: 'tap_dantian' });
  if (red && wheel.canRelease(red.index) && (battle.breakWindow || (!elite && battle.enemies.length >= 4) ||
      (elite && elite.breakUntil === 0 && elite.nextActionMs - battle.elapsedMs > 1900))) {
    run.apply({ op: 'tap_slot', slotIdx: red.index });
  }
  const holdRed = red && !wheel.canRelease(red.index) &&
    (elite || ['elite', 'boss'].includes(run.currentNode.kind)) && !cloud;
  if (holdRed && (!battle.enemies.some(enemy => enemy.z > 0.83 && enemy.armor === 0) || elite?.z > 0.8)) {
    rotate(run, red.index);
  } else {
    const art = battle.enemies.filter(enemy => enemy.z > 0.28).length >= 4 ? 'fire' : 'sword';
    const target = wheel.slots.find(slot => slot.art === art) ?? wheel.slots.find(slot => slot.art);
    if (target) rotate(run, target.index);
  }
  if (red && wheel.pipePending && !wheel.puzzleLockActive && red.chargeMilli < slotCap(red)) {
    run.apply({ op: 'tap_slot', slotIdx: red.index });
  }
  run.step(0.25);
}

export function playFirstRun(seed, { banner = seed % 2 === 1, escort = seed % 3 === 0, storage, style = 'rotation' } = {}) {
  // The input generator has its own stream so random gestures never reroll game outcomes.
  const inputs = createStreams(seed);
  let pulse = 0;
  const run = new Run(seed, { storage });
  const milestones = [];
  for (let i = 0; i < 2400 && run.state.phase !== 'settlement'; i++) {
    const { phase } = run.state;
    if (phase === 'map') {
      const available = run.availableNodes;
      const target = available.find(node => node.id === (banner ? 'n2b_bannerHunt' : 'n2a_crowTide')) ??
        available.find(node => node.id === 'n10_heartDemon') ??
        available.find(node => node.kind === (escort ? 'dojo' : 'ruins')) ??
        available.find(node => node.kind === 'spring') ?? available[0];
      run.apply({ op: 'choose_node', targetNodeId: target.id });
    } else if (phase === 'event') {
      const kind = run.currentNode.kind;
      const honeSlot = run.state.slots.find(slot => slot.art && !slot.honed)?.index;
      const emptySlot = run.state.slots.find(slot => !slot.art)?.index;
      const slotIdx = kind === 'dojo' ? emptySlot : honeSlot;
      const optionId = { forge: honeSlot === undefined ? 'reforge' : 'hone', spring: 'restFill',
        dojo: 'sword', ruins: 'withdraw', market: 'leave' }[kind];
      if (!run.apply({ op: 'choose_event', optionId, slotIdx })) throw new Error('Invalid choice ' + kind);
    } else if (phase === 'offer') {
      const index = run.currentNode.id === 'n1_firstFight' ? 0 : run.state.offers.findIndex(offer => ['stoneLion', 'quakeDrum', 'twinChannel'].includes(offer.id));
      run.apply(index < 0 ? { op: 'skip' } : { op: 'choose_offer', index });
    } else if (phase === 'battle') {
      if (style === 'rotation') fight(run);
      else {
        const wheel = run.battle.wheel;
        if (style === 'random' && pulse % 8 === 0) rotate(run, Math.floor(random(inputs, 'combatStream') * 3));
        if (style === 'light' && pulse % 32 === 0) rotate(run, wheel.top === 0 ? 2 : 0);
        if (style !== 'idle' && pulse % 8 === 0 && wheel.canRelease(2)) run.apply({ op: 'tap_slot', slotIdx: 2 });
        run.step(.25);
        pulse++;
      }
    }
    milestones.push(...run.drainEvents().filter(event =>
      ['node', 'realm', 'finished', 'break', 'puzzleUnlocked', 'cloud'].includes(event.type)));
  }
  if (!run.state.settlement) throw new Error('Bot stalled at ' + run.state.currentNodeId);
  return { run, milestones };
}

// Run the same first-run routes, event choices and reward priorities with four input policies.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = 24;
  for (const style of ['idle', 'light', 'random', 'rotation']) {
    const runs = Array.from({ length: count }, (_, i) => playFirstRun(i + 1, { style }).run.state);
    const mean = read => (runs.reduce((sum, state) => sum + read(state), 0) / count).toFixed(2);
    const wins = runs.filter(state => state.settlement?.won).length;
    const lost = mean(state => state.battleReports.reduce((sum, battle) => sum + battle.wallLost, 0));
    console.log(`${style}: ${wins}/${count} clears, mean gate HP ${mean(s => s.gateHp)}, damage before healing ${lost}, mean nodes ${mean(s => s.visitedNodeIds.length)}`);
  }
}
