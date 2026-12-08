// Scripted players for the V4 聚灵玉轮 simulation (balance smoke checks, not real playtests).
import { Game, ARTIFACTS } from '../../build/v4/core/game.js';

export const POLICIES = {
  /** 手慢的普通玩家：每 2 秒才看一眼盘面，按“会玩”的思路操作一次。 */
  casual(g, t) { if (Math.floor(t / 2) !== Math.floor((t - 1 / 30) / 2)) POLICIES.skilled(g, 0); },
  /** 从不碰盘：只靠起手自动法宝。 */
  idle() {},
  /** 每 4 秒顺序拨一格，从不点放。 */
  spinner(g, t) { if (Math.floor(t / 4) !== Math.floor((t - 0.1) / 4)) g.spinTo((g.top + 1) % 5); },
  /** 会玩：把未满的手动印拨进金框，满了就点放；锁后排幡主和山君；丹田满就掀。 */
  skilled(g, t) {
    const threat = g.enemies.some(e => e.kind !== 'crow' && e.kind !== 'bat' && e.d > 0.15) || g.enemies.filter(e => e.d > 0.6).length >= 4;
    for (let i = 0; i < 5; i += 1) if (g.isManual(i) && g.tier(i) === 3 && threat) g.tapSlot(i);
    if (g.dantianReady) g.tapDantian();
    const vip = g.enemies.find(e => e.kind === 'boss') ?? g.enemies.find(e => e.kind === 'banner' && e.d > 0.1);
    if (vip && g.lockId !== vip.id) g.tapEnemy(vip.id);
    const hungry = [0, 1, 2, 3, 4].filter(i => g.isManual(i) && g.tier(i) < 3);
    const sword = g.slots.findIndex(s => s.art === 'sword');
    const wantTop = sword >= 0 && g.tier(sword) < 2 ? sword
      : hungry.length ? hungry.sort((a, b) => g.slots[b].charge - g.slots[a].charge)[0] : sword;
    if (wantTop >= 0 && g.top !== wantTop && (t === 0 || (g.time * 10 | 0) % 15 === 0)) g.spinTo(wantTop);
  },
};

export function play(policy, { seed = 'bot', settings = {}, maxTime = 900, breakPick = true } = {}) {
  const g = new Game(seed, settings);
  const dt = 1 / 30;
  let t = 0;
  while (t < maxTime && g.phase !== 'won' && g.phase !== 'lost') {
    if (g.phase === 'evolve') g.chooseEvolution(g.evolveChoices[0]);
    if (g.phase === 'break') {
      if (breakPick) {
        const k = g.bag.findIndex(o => o);
        const o = g.bag[k];
        if (o) {
          if (o.kind === 'artifact') { const j = g.slots.findIndex(s => s.art === 'bell'); g.applyOffer(k, j >= 0 ? j : 2); }
          else if (o.kind === 'mod') g.applyOffer(k, g.slots.findIndex(s => s.art === 'greatsword') >= 0 ? g.slots.findIndex(s => s.art === 'greatsword') : 0);
          else g.applyOffer(k, 0);
        }
      }
      g.nextWave();
    }
    POLICIES[policy](g, t);
    g.step(dt);
    t += dt;
  }
  return { phase: g.phase, wave: g.wave + 1, gate: g.gateHp, time: Math.round(t), kills: g.kills,
    dealt: Object.fromEntries(g.slots.filter(s => s.art).map(s => [ARTIFACTS[s.art].short, Math.round(s.dealt)])) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const policy of Object.keys(POLICIES)) for (const seed of ['a', 'b', 'c']) console.log(policy, seed, JSON.stringify(play(policy, { seed })));
}
