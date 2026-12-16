import assert from 'node:assert/strict';
import test from 'node:test';
import { CLAY_BREAK_LANDINGS, CLAY_BREAK_SECONDS, CLAY_ROSTER, batMotion, clayBreakMotion, clayMotion,
  clayStepDust } from '../../build/v4b/game/clay-motion.js';

const sample = (kind, pose, progress, time = 2) => clayMotion(pose, time, 1, false, false, kind, progress);

test('steps alternate, plant without sliding, and only kick up dust at contact', () => {
  function scan(kind, overheat = false) {
    const contacts = [];
    let previous;
    for (let i = 0; i < 4000; i++) {
      const t = i / 1000;
      const step = clayMotion('walk', t, 3, false, false, kind, 0, false, { overheat });
      const dust = clayStepDust('walk', t, 3, kind, false, false, overheat);
      if (dust.active) assert.equal(step.lift, 0, kind);
      if (previous) {
        const advance = .001 + step.stride - previous.stride;
        assert.ok(advance >= -1e-9 && advance < .005, kind + ' neither reverses nor teleports');
        if (!step.lift && !previous.lift) assert.ok(Math.abs(advance) < 1e-9, kind + ' planted');
        if (!step.lift && previous.lift) {
          assert.ok(dust.active && dust.progress < .03 && step.stretch > 0, kind);
          if (contacts.length) assert.equal(dust.side, -contacts.at(-1).side);
          contacts.push({ t, side: dust.side });
        }
      }
      previous = step;
    }
    assert.ok(contacts.length >= 5);
    return contacts;
  }
  const shield = scan('golem'), tiger = scan('boss'), fox = scan('fox');
  assert.ok(shield.length < tiger.length && tiger.length < fox.length);
  assert.ok(Math.abs((fox[2].t - fox[1].t) - (fox[1].t - fox[0].t)) > .08, 'long bound and short catch');
  assert.ok(scan('furnace', true).length > scan('furnace').length);
  scan('caveKing');
});

test('the crow coasts between wingbeats and the bat darts without snapping across centre', () => {
  let glide = 0, longest = 0, previous = batMotion(0, 2, false);
  for (let i = 1; i <= 240; i++) {
    const t = i / 60;
    const crow = sample('crow', 'walk', 0, t);
    glide = crow.stretch === 0 ? glide + 1 : 0;
    longest = Math.max(longest, glide);
    const bat = batMotion(t, 2, false);
    assert.ok(Math.abs(bat.shift - previous.shift) < 1.5);
    previous = bat;
  }
  assert.ok(longest > 36 && longest < 90, 'sustained glide between strokes');
  assert.deepEqual(batMotion(1, 2, true), { shift: 0, lift: 0, rotation: 0, stretch: 0 });
});

test('windups settle, carry into release, stick at contact and rejoin the live gait', () => {
  for (const kind of Object.keys(CLAY_ROSTER)) {
    const walk = sample(kind, 'walk', 0);
    assert.deepEqual(sample(kind, 'charge', 0), walk, kind);
    const ready = sample(kind, 'charge', 1);
    assert.deepEqual(sample(kind, 'charge', .98, 231), ready, kind);
    assert.deepEqual(sample(kind, 'smash', 0), ready, kind);
    const hit = sample(kind, 'smash', .35);
    assert.ok(Math.abs(hit.reach - ready.reach) >= 15, kind);
    assert.deepEqual(sample(kind, 'smash', .44, 5), hit, kind);
    for (const pose of ['smash', 'hurt']) assert.deepEqual(sample(kind, pose, 1), walk, kind);
  }
});

test('windups preserve flight and separate the early shield brace from the late fox crouch', () => {
  for (const kind of ['crow', 'heartDemon', 'lanternGhost', 'spiritboy']) {
    for (let i = 0; i <= 30; i++) assert.ok(sample(kind, 'charge', i / 30, i / 15).lift >= 4, kind);
  }
  assert.deepEqual(sample('golem', 'charge', .6), sample('golem', 'charge', 1));
  assert.equal(sample('fox', 'charge', .5).stretch, 0);
  assert.ok(sample('fox', 'charge', .95).stretch > .12);
});

test('tiger lands hard, furnace vaults before the gate, banner recoils, and the fox brakes late', () => {
  const attack = (kind, t) => sample(kind, 'smash', t);
  assert.ok(attack('boss', .18).lift > 14);
  assert.ok(clayMotion('smash', 2, 1, false, false, 'boss', .18, true).lift > attack('boss', .18).lift);
  assert.equal(attack('boss', .35).lift, 0);
  assert.ok(attack('boss', .35).stretch > .1);
  assert.ok(attack('furnace', .18).lift > 20);
  assert.ok(attack('banner', .35).reach < 0);
  assert.ok(attack('fox', .6).reach > 24 && attack('fox', .9).reach < 8);
  assert.ok(sample('fox', 'hurt', .4).lift > sample('golem', 'hurt', .4).lift);
});

test('break recoil sticks on the first dust beat, rebounds once and stays down after the second', () => {
  const [land, settle] = CLAY_BREAK_LANDINGS;
  const at = t => clayBreakMotion(t, 1, false);
  assert.ok(at(land / 2).lift > 20 && at(land / 2).reach < -12);
  assert.deepEqual(at(land), at(land + .04));
  assert.ok(at(land).stretch > .1);
  assert.ok(at((land + settle) / 2).lift > 5);
  for (let t = settle; t < CLAY_BREAK_SECONDS; t += .01) assert.equal(at(t).lift, 0);
  assert.deepEqual(at(CLAY_BREAK_SECONDS), clayBreakMotion(.2, 1, true));
});
