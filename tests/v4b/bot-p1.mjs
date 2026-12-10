import { Run } from '../../build/v4b/core/run.js';
import { slotCap, wrapSlot } from '../../build/v4b/core/slots.js';

function rotate(run, target) {
  const top = run.battle.wheel.top;
  if (target === top) return;
  const clockwise = wrapSlot(target - top);
  const dir = clockwise <= 2 ? 1 : -1;
  run.apply({ op: 'drag', dir, teethPassed: dir === 1 ? clockwise : 5 - clockwise, targetSlotIdx: target });
}

function fight(run) {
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
    (elite || [4, 7, 8, 10, 12].includes(run.currentNode.step)) && !cloud;
  if (holdRed && (!battle.enemies.some(enemy => enemy.z > 0.83 && enemy.armor === 0) || elite?.z > 0.8)) {
    rotate(run, red.index);
  } else {
    const art = battle.enemies.filter(enemy => enemy.z > 0.28).length >= 4 ? 'fire' : 'sword';
    rotate(run, wheel.slots.find(slot => slot.art === art).index);
  }
  if (red && wheel.pipePending && !wheel.puzzleLockActive && red.chargeMilli < slotCap(red)) {
    run.apply({ op: 'tap_slot', slotIdx: red.index });
  }
  run.step(0.25);
}

export function playFirstRun(seed, { banner = seed % 2 === 1, escort = seed % 3 === 0, storage } = {}) {
  const run = new Run(seed, { storage });
  const milestones = [];
  for (let i = 0; i < 2400 && run.state.phase !== 'settlement'; i++) {
    const { phase } = run.state;
    if (phase === 'map') {
      const available = run.availableNodes;
      const target = available.find(node => node.id === (banner ? 'n2b_bannerHunt' : 'n2a_crowTide') ||
        node.id === (escort ? 'n6b_escort' : 'n6a_fawn')) ?? available[0];
      run.apply({ op: 'choose_node', targetNodeId: target.id });
    } else if (phase === 'event') {
      const optionId = run.eventChoices.includes('restFill') ? 'restFill' :
        run.eventChoices.includes('teaWarm') ? 'teaWarm' : run.eventChoices[0];
      run.apply({ op: 'choose_event', optionId });
    } else if (phase === 'offer') {
      const index = run.state.offers.findIndex(offer => ['stoneLion', 'quakeDrum', 'twinChannel'].includes(offer.id));
      run.apply(index < 0 ? { op: 'skip' } : { op: 'choose_offer', index });
    } else if (phase === 'battle') {
      fight(run);
    }
    milestones.push(...run.drainEvents().filter(event =>
      ['node', 'realm', 'finished', 'break', 'puzzleUnlocked', 'cloud'].includes(event.type)));
  }
  return { run, milestones };
}
