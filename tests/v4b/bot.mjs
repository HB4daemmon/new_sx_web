// Scripted players for the V4-B demo: balance smoke over many seeds. Usage: node tests/v4b/bot.mjs [runs]
import { Game, SLOTS, DANTIAN_MAX } from '../../dist-v4b/v4b/core/sim.js';
import { ARTS } from '../../dist-v4b/v4b/core/data.js';

const DT = 1 / 60;
export function play(seed, style, settings) {
  const g = new Game(seed, settings);
  let think = 0, rotT = 0, minWall = 100; const waveT = [];
  while ((g.phase === 'fight' || g.phase === 'break') && g.t < 900) {
    if (g.phase === 'break') { waveT.push(Math.round(g.waveT)); breakPick(g, style); g.nextWave(); continue; }
    g.step(DT); g.events.length = 0; minWall = Math.min(minWall, g.wall);
    think -= DT; rotT -= DT;
    const period = style === 'slow' ? 2 : style === 'lazy' ? 3 : 0.25;
    if (style === 'idle' || think > 0) continue;
    think = period;
    if (style === 'rotate') { g.setTop(g.top + 1); continue; }
    // lock priorities
    const banner = g.enemies.find(e => e.kind === 'banner' && e.z > 0.05);
    const boss = g.enemies.find(e => e.kind === 'boss');
    g.lock(banner ? banner.id : boss ? boss.id : null);
    const danger = g.enemies.some(e => e.z > 0.75);
    for (let i = 0; i < SLOTS; i++) {
      if (!g.canRelease(i)) continue;
      const s = g.slots[i];
      if (ARTS[s.art].support) { g.release(i); continue; }
      if (g.tierOf(i) >= 3 || (danger && g.tierOf(i) >= 2)) g.release(i);
    }
    if (g.dantian >= DANTIAN_MAX && (g.enemies.length >= 6 || boss || danger)) g.releaseDantian();
    // choose top: park the main auto on top (overflow feeds both neighbours), detour to a starving manual when safe
    let want = -1;
    const autoMain = Math.max(0, g.slots.findIndex(s => s.art === 'sword'));
    const adj = i => i === (autoMain + 1) % SLOTS || i === (autoMain + 4) % SLOTS;
    if (g.top !== autoMain && g.kindOf(g.top) === 'manual' && g.tierOf(g.top) < 3 && g.tierOf(autoMain) >= 2) want = g.top;
    else if (autoMain >= 0 && g.tierOf(autoMain) < 3) want = autoMain;
    else {
      let best = -1;
      for (let i = 0; i < SLOTS; i++) if (i !== autoMain && g.kindOf(i) === 'manual' && !ARTS[g.slots[i].art].support && g.tierOf(i) < (adj(i) ? 2 : 3) && (best < 0 || g.tierOf(i) < g.tierOf(best))) best = i;
      want = best >= 0 && !danger ? best : autoMain;
    }
    if (want >= 0 && want !== g.top) g.setTop(want);
  }
  waveT.push(Math.round(g.waveT));
  return { won: g.phase === 'won', wave: g.waveIdx + 1, t: Math.round(g.t), wall: Math.round(minWall), kills: g.stats.kills, waveT };
}

function breakPick(g, style) {
  if (style === 'idle' || style === 'rotate') return;
  const o = g.offers[0];
  if (o.kind === 'evo') { g.applyOffer(0, null); return; }
  for (let k = 0; k < g.offers.length; k++) {
    const of = g.offers[k];
    if (of.kind === 'mantra') { g.applyOffer(k, null); return; }
  }
  const m = g.offers.findIndex(x => x.kind === 'mod' && (x.id === 'backflow' || x.id === 'abyss'));
  if (m >= 0) { const slot = g.slots.findIndex(s => s.art === 'greatsword'); g.applyOffer(m, slot); }
}

const runs = Number(process.argv[2] || 12);
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const settings of [{ manualGate: 'any', overflowMode: 'full' }, { manualGate: 'full', overflowMode: 'each' }]) {
    console.log('settings', JSON.stringify(settings));
    for (const style of ['idle', 'rotate', 'lazy', 'slow', 'smart']) {
      const res = Array.from({ length: runs }, (_, k) => play(k + 1, style, settings));
      const wins = res.filter(r => r.won).length;
      const waves = res.map(r => r.wave);
      console.log(style.padEnd(7), `win ${wins}/${runs}`, 'waves', waves.join(','), 'avg t', Math.round(res.reduce((a, r) => a + r.t, 0) / runs), 'minWall', res.map(r => r.wall).join(','), 'waveT', res[0].waveT.join('/'));
    }
  }
}
