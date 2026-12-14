import { pathToFileURL } from 'node:url';
import { assertLedger } from '../../build/v4b/core/bus.js';
import { createStreams, random } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { slotCap, wrapSlot } from '../../build/v4b/core/slots.js';

function rotate(run, target) {
  if (!run.battle) return;
  const top = run.battle.wheel.top;
  if (target === top) return;
  const clockwise = wrapSlot(target - top);
  const dir = clockwise <= 2 ? 1 : -1;
  run.apply({ op: 'drag', dir, teethPassed: dir === 1 ? clockwise : 5 - clockwise, targetSlotIdx: target });
}

export function fight(run) {
  const { battle } = run;
  const wheel = battle.wheel;
  // A boss kill routs the field and ends the battle inside any command: stop issuing orders then.
  const act = command => run.battle === battle && !battle.outcome && run.apply(command);
  const red = wheel.slots.find(slot => slot.art === 'greatsword');
  // 先锁后排幡主，再锁正在蓄力的精锐，最后是首领与重甲。
  const elites = battle.enemies.filter(enemy => ['banner', 'golem', 'boss', 'caveKing', 'heartDemon'].includes(enemy.kind));
  const elite = elites.find(enemy => enemy.kind === 'banner') ??
    elites.find(enemy => enemy.breakUntil > battle.elapsedMs) ?? elites[0];
  const cloud = battle.clouds.find(item => item.status === 'gathering' &&
    item.strikeMs - battle.elapsedMs < 3200 && item.strikeMs > battle.elapsedMs);
  if (elite?.kind === 'heartDemon' && wheel.puzzleLockActive && elite.breakUntil > battle.elapsedMs) {
    act({ op: 'tap_enemy', enemyUid: elite.uid });
  } else if (cloud && !battle.breakWindow) {
    if (battle.cloudLock !== cloud.index) act({ op: 'tap_cloud', cloud: cloud.index });
  } else if (elite && battle.lockId !== elite.uid) {
    act({ op: 'tap_enemy', enemyUid: elite.uid });
  }
  if (wheel.canUseUltimate && battle.enemies.length >= 2) act({ op: 'tap_dantian' });
  if (red && wheel.canRelease(red.index) && (battle.breakWindow || (!elite && battle.enemies.length >= 4) ||
      (elite && elite.breakUntil === 0 && elite.nextActionMs - battle.elapsedMs > 1900))) {
    act({ op: 'tap_slot', slotIdx: red.index });
  }
  if (run.battle !== battle || battle.outcome) return;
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
    act({ op: 'tap_slot', slotIdx: red.index });
  }
  if (run.battle === battle) run.step(0.25);
}

export function playFirstRun(seed, { banner = seed % 2 === 1, bats = seed % 4 >= 2, storage, style = 'rotation' } = {}) {
  // The input generator has its own stream so random gestures never reroll game outcomes.
  const inputs = createStreams(seed);
  let pulse = 0;
  const run = new Run(seed, { storage });
  const milestones = [];
  for (let i = 0; i < 2400 && run.state.phase !== 'settlement'; i++) {
    const { phase } = run.state;
    if (phase === 'starter') {
      run.apply({ op: 'choose_starter', art: 'sword' });
    } else if (phase === 'map') {
      const available = run.availableNodes;
      const target = available.find(node => node.id === (bats ? 'n1_batRaid' : 'n1_firstFight')) ??
        available.find(node => node.id === (banner ? 'n2b_bannerHunt' : 'n2a_crowTide')) ??
        available.find(node => node.id === 'n10_heartDemon') ??
        available.find(node => node.kind === 'ruins' || node.kind === 'spring') ?? available[0];
      if (!run.apply({ op: 'choose_node', targetNodeId: target.id })) throw new Error('Invalid route ' + target.id);
    } else if (phase === 'event') {
      const kind = run.currentNode.kind;
      const slotIdx = run.state.slots.find(slot => slot.art && !slot.honed)?.index;
      const optionId = { forge: slotIdx === undefined ? 'reforge' : 'hone', spring: 'restFill',
        ruins: 'withdraw', market: 'leave' }[kind];
      if (!run.apply({ op: 'choose_event', optionId, slotIdx })) throw new Error('Invalid choice ' + kind);
    } else if (phase === 'offer') {
      const first = run.currentNode.step === 1;
      const index = run.state.offers.findIndex(offer => first ? offer.id === 'fire' :
        ['stoneLion', 'quakeDrum', 'twinChannel'].includes(offer.id));
      run.apply(index < 0 ? { op: 'skip' } : { op: 'choose_offer', index, slotIdx: first ? 2 : undefined });
    } else if (phase === 'battle') {
      if (style === 'rotation') fight(run);
      else {
        const wheel = run.battle.wheel;
        const occupied = wheel.slots[2].art ? 3 : 2;
        if (style === 'random' && pulse % 8 === 0) rotate(run, Math.floor(random(inputs, 'combatStream') * occupied));
        if (style === 'light' && pulse % 32 === 0) rotate(run, wheel.top === 0 ? 1 : 0);
        if (run.battle && style !== 'idle' && pulse % 8 === 0 && wheel.canRelease(1)) run.apply({ op: 'tap_slot', slotIdx: 1 });
        if (run.battle) run.step(.25);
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
    const runs = Array.from({ length: count }, (_, i) => {
      const { run } = playFirstRun(i + 1, { style });
      run.drainLedgers().forEach(assertLedger);
      return run.state;
    });
    const mean = read => (runs.reduce((sum, state) => sum + read(state), 0) / count).toFixed(2);
    const wins = runs.filter(state => state.settlement?.won).length;
    const lost = mean(state => state.battleReports.reduce((sum, battle) => sum + battle.wallLost, 0));
    const normal = runs.flatMap(state => state.battleReports.filter(report =>
      state.actGraph.find(node => node.id === report.node).kind === 'battle'));
    const idle = 100 * normal.reduce((n, r) => n + r.idleMs, 0) / Math.max(1, normal.reduce((n, r) => n + r.elapsedMs, 0));
    const fallen = [1, 2, 3].map(act => runs.filter(state => !state.settlement?.won && state.actIndex === act).length);
    console.log(`${style}: ${wins}/${count} clears, mean gate HP ${mean(s => s.gateHp)}, damage before healing ${lost}, ` +
      `mean nodes ${mean(s => s.visitedNodeIds.length)}, defeats by act ${fallen.join('/')}, normal-fight idle ${idle.toFixed(1)}%`);
  }
}
