// Balance guard (final review P1-1): playing must matter. A zero-input player has to fall in act 2–3,
// while the scripted competent bot still clears the first run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playFirstRun } from './bot-p1.mjs';
import { Run } from '../../build/v4b/core/run.js';

function idleRun(seed) {
  const r = new Run(seed);
  for (let guard = 0; guard < 100000 && r.state.phase !== 'settlement'; guard++) {
    const s = r.state;
    if (s.phase === 'map') r.apply({ op: 'choose_node', targetNodeId: r.availableNodes[0].id });
    else if (s.phase === 'event') r.apply({ op: 'choose_event', optionId: r.eventChoices.includes('restFill') ? 'restFill' : r.eventChoices.includes('teaWarm') ? 'teaWarm' : r.eventChoices[0] });
    else if (s.phase === 'offer') r.apply({ op: 'skip' });
    else r.step(0.25);
  }
  return r;
}

test('a zero-input player loses the first run in act 2 or 3, the scripted bot wins', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const idle = idleRun(seed);
    assert.equal(idle.state.settlement?.won, false, `seed ${seed}: idle player must not win`);
    const reached = idle.state.visitedNodeIds.length;
    assert.ok(reached >= 5 && reached <= 12, `seed ${seed}: idle player should fall in act 2–3, fell at node ${reached}`);
    assert.equal(playFirstRun(seed).run.state.settlement?.won, true, `seed ${seed}: scripted bot must clear`);
  }
});
