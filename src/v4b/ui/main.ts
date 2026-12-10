// V4-B「墨焰聚灵」controller: canvas loop, thumb input on the gear wheel, sim events → hit-stop / shake / particles / SFX,
// plus the title, wave-break (三选一) and result screens. All drawn on one canvas.
import { ARTS, ENEMIES, EVOS, MANTRAS, MODS, REALM_NAMES, WAVES, type EnemyKind } from '../core/data.js';
import { DANTIAN_MAX, Game, SLOTS, type Ev, type Offer, type Settings, type Src } from '../core/sim.js';
import { loadArt, type ArtKey, type Sprite } from './assets.js';
import { Audio } from './audio.js';
import { Fx, INK } from './fx.js';
import { W, makeLayout, project, slotAngle, SLOT_STEP, topIndexOf, type Layout } from './layout.js';
import { KAI, Renderer, SANS, TIER_COL, type Bead, type WheelUi } from './render.js';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const g = canvas.getContext('2d')!;
const audio = new Audio();
const fx = new Fx();
const STEP = 1 / 60;

let L: Layout = makeLayout(640);
let R: Renderer;
let art: Record<ArtKey, Sprite> | null = null;
let loadPct = 0;

type Scene = 'load' | 'title' | 'play' | 'result';
let scene: Scene = 'load';
let paused = false;
let speed = 1;
let game: Game;
let acc = 0;
let t = 0;

const SETTINGS_KEY = 'v4b-settings';
const settings: Settings & { muted: boolean } = (() => {
  const def = { manualGate: 'any' as const, overflowMode: 'full' as const, muted: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }; } catch { return def; }
})();
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ } };
audio.setMuted(settings.muted);

const ui: WheelUi = { rot: 0, lift: 0, pressSlot: -1, dragging: false, hoverSlot: -1, tierPulse: [0, 0, 0, 0, 0], readyPulse: [0, 0, 0, 0, 0], danPulse: 0 };
let rotTarget = 0;
let liftTarget = 0;
let beads: Bead[] = [];
const combo = { n: 0, punch: 0 };
let banner = { text: '', sub: '', t: 0, max: 0 };
let breakDelay = 0;
let resultDelay = -1;
let lastWallFx = 0;
let lastClankStamp = 0;
const hints = { rotate: 0, manual: 0, dantian: 0, lock: 0, shownManual: false, shownDantian: false, shownLock: false };
let selected = -1; // selected offer in break
let drag: { kind: 'offer' | 'slot'; idx: number; x: number; y: number; moved: boolean } | null = null;
let press: { x: number; y: number; ang: number; lastAng: number; slot: number; moved: boolean; id: number } | null = null;
let buttons: { id: string; x: number; y: number; w: number; h: number }[] = [];

// ---------------- setup ----------------
function resize() {
  const rect = canvas.getBoundingClientRect();
  const H = Math.max(560, Math.round(W * rect.height / Math.max(1, rect.width)));
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  L = makeLayout(H);
  if (R) R.L = L;
}
window.addEventListener('resize', resize);
resize();

void loadArt('assets/v4b', (d, n) => { loadPct = d / n; }).then(a => {
  art = a; R = new Renderer(L, a); scene = 'title';
});

function newGame() {
  game = new Game((Math.random() * 2 ** 31) | 0, { manualGate: settings.manualGate, overflowMode: settings.overflowMode });
  ui.rot = 0; rotTarget = 0; liftTarget = 0; ui.lift = 0; beads = []; combo.n = 0; acc = 0;
  fx.parts = []; fx.corpses = []; fx.drops = []; fx.stamps = []; fx.rings = []; fx.bolts = []; fx.orbs = [];
  resultDelay = -1; breakDelay = 0; paused = false; selected = -1;
  hints.rotate = 7; hints.shownManual = false; hints.shownDantian = false; hints.shownLock = false;
  scene = 'play';
  waveBanner();
  expose();
}

function waveBanner() {
  const w = WAVES[game.waveIdx];
  banner = { text: `第${'一二三四五六'[game.waveIdx]}波`, sub: w.name, t: 1.9, max: 1.9 };
  audio.play('drum', 1); setTimeout(() => audio.play('drum', 0.8), 160); setTimeout(() => audio.play('drum', 1.2), 420);
}

function expose() {
  (window as unknown as Record<string, unknown>).__v4b = {
    get game() { return game; }, get scene() { return scene; }, get ui() { return ui; }, get L() { return L; },
    get paused() { return paused; }, get breakReady() { return breakDelay <= 0 && game?.phase === 'break'; },
    slotScreen, enemyScreen: (id: number) => { const e = game.enemies.find(o => o.id === id); return e ? R.enemyScreen(game, e) : null; },
    buttons: () => buttons,
  };
}
expose();

// ---------------- geometry helpers ----------------
function slotScreen(i: number) {
  const a = slotAngle(ui.rot, i);
  return { x: L.cx + Math.cos(a) * L.ringR, y: L.wheelY - ui.lift + Math.sin(a) * L.ringR };
}
function wheelCenter() { return { x: L.cx, y: L.wheelY - ui.lift }; }
function worldPos(lane: number, z: number, lift = 0.5) {
  const p = project(L, lane, z);
  return { x: p.x, y: p.y - 40 * p.s * lift, s: p.s };
}
function slotAt(x: number, y: number): number {
  const c = wheelCenter();
  if (Math.hypot(x - c.x, y - c.y) < L.danR + 6) return 99;
  for (let i = 0; i < SLOTS; i += 1) { const s = slotScreen(i); if (Math.hypot(x - s.x, y - s.y) < L.slotR + 7) return i; }
  return -1;
}
function hitButton(x: number, y: number) { return buttons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.id ?? null; }
function toLogical(ev: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * L.H };
}
const vibrate = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } };

// ---------------- input ----------------
// 禁止页面左右滑动返回、双指缩放、橡皮筋滚动与长按菜单
document.addEventListener('touchstart', ev => ev.preventDefault(), { passive: false });
document.addEventListener('touchmove', ev => ev.preventDefault(), { passive: false });
window.addEventListener('wheel', ev => ev.preventDefault(), { passive: false });
window.addEventListener('gesturestart', ev => ev.preventDefault(), { passive: false });
window.addEventListener('gesturechange', ev => ev.preventDefault(), { passive: false });
canvas.addEventListener('contextmenu', ev => ev.preventDefault());

canvas.addEventListener('pointerdown', ev => {
  ev.preventDefault();
  audio.unlock();
  canvas.setPointerCapture(ev.pointerId);
  const { x, y } = toLogical(ev);
  const b = hitButton(x, y);
  if (scene === 'title') { if (b) onButton(b); return; }
  if (scene === 'result') { if (b) onButton(b); return; }
  if (scene !== 'play') return;
  if (paused) { if (b) onButton(b); return; }
  if (b) { onButton(b); return; }
  const c = wheelCenter();
  const d = Math.hypot(x - c.x, y - c.y);
  if (game.phase === 'fight') liftTarget = 0;
  if (game.phase === 'break') {
    if (breakDelay > 0) return;
    const card = cardAt(x, y);
    if (card >= 0 && !game.picked) { drag = { kind: 'offer', idx: card, x, y, moved: false }; return; }
    const s = slotAt(x, y);
    if (s >= 0 && s < SLOTS) {
      if (selected >= 0 && !game.picked) { tryApply(selected, s); return; }
      drag = { kind: 'slot', idx: s, x, y, moved: false }; return;
    }
  }
  if (d <= L.toothR + 18 && (game.phase === 'fight' || game.phase === 'break')) {
    const ang = Math.atan2(y - c.y, x - c.x);
    press = { x, y, ang, lastAng: ang, slot: slotAt(x, y), moved: false, id: ev.pointerId };
    ui.pressSlot = press.slot;
    return;
  }
  if (game.phase === 'fight' && y < L.lineY + 40) tapField(x, y);
});

canvas.addEventListener('pointermove', ev => {
  const { x, y } = toLogical(ev);
  if (drag) {
    if (Math.hypot(x - drag.x, y - drag.y) > 6) drag.moved = true;
    drag.x = x; drag.y = y;
    const s = slotAt(x, y);
    ui.hoverSlot = s >= 0 && s < SLOTS ? s : -1;
    return;
  }
  if (!press || press.id !== ev.pointerId) return;
  if (!press.moved && Math.hypot(x - press.x, y - press.y) > 8) { press.moved = true; ui.dragging = true; ui.pressSlot = -1; }
  if (press.moved) {
    const c = wheelCenter();
    const ang = Math.atan2(y - c.y, x - c.x);
    let da = ang - press.lastAng;
    while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
    press.lastAng = ang;
    ui.rot += da; rotTarget = ui.rot;
    const top = topIndexOf(ui.rot);
    if (top !== game.top) { game.setTop(top); audio.play('rotate', 1, 1 + top * 0.08); hints.rotate = 0; }
  }
});

const endPointer = (ev: PointerEvent) => {
  const { x, y } = toLogical(ev);
  if (drag) {
    const d = drag; drag = null; ui.hoverSlot = -1;
    if (d.kind === 'offer') {
      const s = slotAt(x, y);
      if (d.moved && s >= 0 && s < SLOTS) tryApply(d.idx, s);
      else if (d.moved && y < L.H - 90) tryApply(d.idx, null);
      else if (!d.moved) {
        const o = game.offers[d.idx];
        if (selected === d.idx && (o.kind === 'mantra' || o.kind === 'evo')) tryApply(d.idx, null);
        else { selected = d.idx; audio.play('ui', 1, 1.2); }
      }
    } else if (d.kind === 'slot') {
      const s = slotAt(x, y);
      if (d.moved && s >= 0 && s < SLOTS && s !== d.idx) { game.swapSlots(d.idx, s); audio.play('tier', 1, 2); }
      else if (!d.moved) { rotTarget = snapTo(-d.idx * SLOT_STEP); game.setTop(d.idx); audio.play('rotate'); }
    }
    return;
  }
  if (!press || press.id !== ev.pointerId) return;
  const p = press; press = null; ui.pressSlot = -1; ui.dragging = false;
  if (p.moved) {
    rotTarget = Math.round(ui.rot / SLOT_STEP) * SLOT_STEP;
    game.setTop(topIndexOf(rotTarget));
    return;
  }
  if (game.phase !== 'fight') return;
  if (p.slot === 99) {
    if (game.releaseDantian()) { ui.danPulse = 1; vibrate(40); hints.dantian = 0; }
    else { ui.danPulse = 0.4; audio.play('ui', 1, 0.6); }
  } else if (p.slot >= 0) {
    if (game.release(p.slot)) { ui.readyPulse[p.slot] = 1; vibrate(25); hints.manual = 0; }
    else { ui.tierPulse[p.slot] = 0.35; audio.play('ui', 1, 0.6); }
  }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function snapTo(target: number) {
  // pick the equivalent angle nearest the current rotation so the wheel spins the short way
  let d = target - ui.rot;
  d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  return ui.rot + d;
}

function tapField(x: number, y: number) {
  let best: number | null = null, bd = 1e9;
  for (const e of game.enemies) {
    const s = R.enemyScreen(game, e);
    const inside = x > s.x - s.w * 0.6 && x < s.x + s.w * 0.6 && y > s.y - s.h - 10 && y < s.foot + 10;
    const d = Math.hypot(x - s.x, y - s.cy);
    if ((inside || d < 34) && d < bd) { bd = d; best = e.id; }
  }
  if (best === null) return;
  if (game.lockId === best) { game.lock(null); audio.play('ui', 1, 0.8); return; }
  game.lock(best);
  hints.lock = 0;
  audio.play('ui', 1, 1.5);
  const e = game.enemies.find(o => o.id === best)!;
  const s = R.enemyScreen(game, e);
  fx.ring(s.x, s.cy, 10, 40, 0.25, '#ff3b2f', 4);
}

function tryApply(idx: number, slot: number | null) {
  const o = game.offers[idx];
  if (!o) return;
  if ((o.kind === 'art' || o.kind === 'mod') && slot === null) { selected = idx; return; }
  if (game.applyOffer(idx, slot)) {
    selected = -1;
    audio.play('tier', 1, 3); vibrate(20);
    const p = slot !== null ? slotScreen(slot) : wheelCenter();
    fx.burst(p.x, p.y, 18, '#ffd23e', 220); fx.ring(p.x, p.y, 10, 60, 0.35, '#ffd23e', 6);
    if (slot !== null) ui.tierPulse[slot] = 1; else ui.danPulse = 1;
  }
}

function onButton(id: string) {
  audio.play('ui');
  switch (id) {
    case 'start': case 'again': newGame(); break;
    case 'pause': paused = true; break;
    case 'resume': paused = false; break;
    case 'speed': speed = speed === 1 ? 2 : 1; break;
    case 'mute': settings.muted = !settings.muted; audio.setMuted(settings.muted); saveSettings(); break;
    case 'gate': settings.manualGate = settings.manualGate === 'any' ? 'full' : 'any'; if (game) game.settings.manualGate = settings.manualGate; saveSettings(); break;
    case 'overflow': settings.overflowMode = settings.overflowMode === 'full' ? 'each' : 'full'; if (game) game.settings.overflowMode = settings.overflowMode; saveSettings(); break;
    case 'restart': newGame(); break;
    case 'title': scene = 'title'; paused = false; break;
    case 'jindan': game.debugJindan(); paused = false; break;
    case 'next':
      if (game.phase === 'break') {
        game.nextWave(); liftTarget = 0; selected = -1; waveBanner();
      }
      break;
  }
}

// ---------------- events → juice ----------------
const SRC_COL: Record<Src, string> = {
  sword: '#a9f5d6', fire: '#ffb627', bell: '#7fe8d0', greatsword: '#ffffff', thunder: '#fff6b0', pearl: '#bff4ff',
  pipe: '#58d6a8', ladle: '#ffd23e', dantian: '#ffd65a', zone: '#ff8a3a',
};
const INK_COL: Record<EnemyKind, string> = { crow: '#5a3c7a', bat: '#9a5ce0', fox: '#ff7a2a', golem: '#8a8f9e', banner: '#e8e2d6', boss: '#ff9a2a' };

function handle(ev: Ev) {
  switch (ev.type) {
    case 'shot':
      if (ev.art === 'sword') { audio.play('swish', 0.8, ev.tier >= 3 ? 1.3 : 1); R.heroKick = Math.max(R.heroKick, 0.3); }
      break;
    case 'hit': {
      const v = R.visOf(ev.id);
      const e = game.enemies.find(o => o.id === ev.id);
      const p = e ? R.enemyScreen(game, e) : null;
      const x = p ? p.x : worldPos(ev.lane, ev.z).x, y = p ? p.cy : worldPos(ev.lane, ev.z).y;
      v.flash = ev.src === 'zone' ? 0.035 : 0.07;
      if (ev.blocked) {
        v.shake = 1;
        fx.burst(x, y, 6, '#ffe08a', 260, 'spark', 2.5);
        audio.play('clank');
        if (t - lastClankStamp > 1.2) { lastClankStamp = t; fx.stamp('叮', x + 16, y - 18, 18, '#cfd6e6'); }
        break;
      }
      if (ev.src === 'zone') { if (Math.random() < 0.3) fx.burst(x, y, 2, '#ffb627', 80, 'ember', 3); break; }
      v.squash = Math.min(1, 0.45 + ev.heavy * 0.3);
      fx.burst(x, y, 4 + ev.heavy * 4, SRC_COL[ev.src], 240 + ev.heavy * 80, 'spark', 2.5 + ev.heavy * 0.6);
      if (ev.src === 'sword') fx.slash(x, y, 14 + (p?.s ?? 0.5) * 10, '#e8fff6', 5);
      audio.play('hit', 0.7 + ev.heavy * 0.25, 0.85 + Math.random() * 0.3);
      if (ev.heavy >= 2) { fx.stop(0.03 * ev.heavy); fx.shake(0.1 * ev.heavy); }
      break;
    }
    case 'kill': {
      const def = ENEMIES[ev.kind];
      const wp = worldPos(ev.lane, ev.z, def.flying ? 1.3 : 0.6);
      const sp = R.art[`en-${ev.kind}` as ArtKey];
      const heavy = ev.src === 'greatsword' || ev.src === 'dantian' || ev.src === 'thunder';
      if (sp) fx.corpse(sp, wp.x, wp.y, def.size * wp.s / sp.w, heavy ? 1.5 : 1, false);
      fx.burst(wp.x, wp.y, 8 + (def.elite ? 10 : 0), INK_COL[ev.kind], 200 + (def.elite ? 120 : 0), 'ink', 4 * Math.max(0.6, wp.s) + 1);
      fx.burst(wp.x, wp.y, 6, '#fff3dc', 320, 'spark', 2.5);
      if (ev.kind === 'golem') fx.burst(wp.x, wp.y, 10, '#8a8f9e', 260, 'shard', 6);
      if (def.qi) {
        const f = R.framePos(ui.lift);
        fx.orb(wp.x, wp.y, f.x, f.y - 34, ev.byLock ? '#ff6a4a' : '#7ff0c8', () => { R.frameKick = Math.min(1, R.frameKick + 0.35); audio.play('orb', 1, 1 + Math.min(1, combo.n / 40)); });
      }
      combo.n = game.combo; combo.punch = 1;
      if ([10, 25, 50, 100, 200].includes(game.combo)) {
        const label = { 10: '十连斩', 25: '廿五连', 50: '五十连斩', 100: '百斩', 200: '二百斩' }[game.combo as 10];
        fx.stamp(label, W - 70, 196, game.combo >= 50 ? 34 : 26, game.combo >= 50 ? '#ff4a3a' : '#ffc13a');
        audio.play('tier', 1, 3); fx.shake(0.15);
      }
      audio.play('kill', 1, 1 + Math.min(0.8, game.combo * 0.02));
      if (ev.kind === 'boss') {
        fx.stop(0.35); fx.shake(1); fx.flashScreen('#fff', 0.9); fx.slowT = 1.2;
        fx.stamp('伏诛', W / 2, L.H * 0.35, 84); audio.play('boom', 1.6); vibrate(120);
      } else if (def.elite) {
        fx.stop(0.07); fx.shake(0.3); fx.ring(wp.x, wp.y, 10, 70, 0.3, '#ffd23e', 7);
        audio.play('boom', 0.6); vibrate(30);
      }
      if (ev.byLock) fx.stamp('破', wp.x, wp.y - 20, 34);
      break;
    }
    case 'cast': {
      if (!ev.free) { R.heroKick = 1; ui.readyPulse[ev.slot] = 1; }
      else fx.stamp('齐', slotScreen(ev.slot).x, slotScreen(ev.slot).y - 40, 22, '#ffd23e');
      if (ev.art === 'bell') {
        const ly = L.lineY;
        fx.ring(W / 2, ly, 30, ev.tier >= 3 ? 420 : 160 + ev.tier * 60, 0.45, '#7fe8d0', 12, 0.32);
        fx.ring(W / 2, ly, 10, ev.tier >= 3 ? 300 : 120, 0.35, '#e9fff8', 6, 0.32);
        audio.play('bell', 0.6 + ev.tier * 0.2);
        if (ev.tier >= 3) { fx.shake(0.35); fx.stamp('震', W / 2, ly - 90, 46, '#4fc7a0'); }
      } else if (ev.art === 'greatsword') {
        const tg = ev.targets[0];
        if (tg) {
          const e = game.enemies.find(o => o.id === tg.id);
          const p = e ? R.enemyScreen(game, e) : { x: worldPos(tg.lane, tg.z).x, foot: worldPos(tg.lane, tg.z, 0).y, s: worldPos(tg.lane, tg.z).s };
          fx.drop(p.x, p.foot, 0.6 + p.s * 0.8 + ev.tier * 0.15, 0.26, ev.tier);
        }
        fx.darken = Math.max(fx.darken, 0.2 + ev.tier * 0.12);
        audio.play('cast', 0.8 + ev.tier * 0.2);
      } else if (ev.art === 'thunder') {
        audio.play('cast', 0.8 + ev.tier * 0.2);
        if (ev.tier >= 3) { fx.darken = 0.7; fx.stamp('雷', W / 2, L.H * 0.3, 80, '#ffd23e'); }
        else fx.darken = Math.max(fx.darken, 0.25);
      } else if (ev.art === 'pearl') {
        fx.flashScreen('#bff4ff', 0.45 + ev.tier * 0.1);
        for (let k = 0; k < 40; k += 1) fx.burst(Math.random() * W, Math.random() * L.lineY, 1, '#e8fbff', 30, 'snow', 4);
        audio.play('ice');
        if (ev.tier >= 2) fx.stamp('定', W / 2, L.H * 0.3, 70, '#5fd0f0');
      } else if (ev.art === 'ladle') {
        audio.play('tier', 1, 3);
      } else {
        audio.play('cast', 1.2); fx.stamp('泄', slotScreen(ev.slot).x, slotScreen(ev.slot).y - 46, 30, '#ffd23e');
      }
      break;
    }
    case 'strike': {
      const e = game.enemies.find(o => o.id === ev.id);
      const sc = e ? R.enemyScreen(game, e) : null;
      const wp = worldPos(ev.lane, ev.z, 0);
      const x = sc ? sc.x : wp.x, foot = sc ? sc.foot : wp.y, cy = sc ? sc.cy : wp.y - 20, s = sc ? sc.s : wp.s;
      if (ev.art === 'greatsword') {
        const k = ev.tier;
        fx.ring(x, foot, 10, 70 + k * 40, 0.4, '#fff3dc', 10, 0.45);
        fx.ring(x, foot, 6, 40 + k * 30, 0.3, '#ffd23e', 6, 0.45);
        fx.burst(x, foot, 10 + k * 6, '#6d6578', 300 + k * 60, 'shard', 5 + k);
        fx.burst(x, foot, 10 + k * 4, '#c9bfae', 160, 'dust', 6);
        fx.burst(x, cy, 12, '#ffffff', 420, 'spark', 3.5);
        fx.shake(0.35 + k * 0.22); fx.stop([0, 0.08, 0.12, 0.2][k]);
        if (k >= 3) { fx.flashScreen('#fff', 0.55); fx.stamp('斩', x, cy - 30, 96); }
        else if (k === 2) fx.stamp('破', x, cy - 24, 60);
        audio.play('boom', 0.7 + k * 0.3); audio.play('slash', 1);
        vibrate(30 + k * 25);
      } else if (ev.art === 'thunder') {
        fx.bolt(x + (Math.random() - 0.5) * 60, -10, x, cy, ev.tier >= 3 ? 6 : 4);
        fx.burst(x, cy, 10, '#fff6b0', 300, 'spark', 3);
        fx.ring(x, foot, 6, 36 + ev.tier * 10, 0.25, '#ffe14a', 5, 0.45);
        fx.shake(0.08 + ev.tier * 0.05);
        if (ev.tier >= 3) fx.flashScreen('#fff6b0', 0.25);
        audio.play('thunder', 0.6 + ev.tier * 0.2);
      } else if (ev.art === 'dantian') {
        fx.drop(x, foot, 0.7 + s * 0.6, 0.08, 2, true);
        fx.ring(x, foot, 6, 60, 0.3, '#ffd65a', 7, 0.45);
        fx.burst(x, cy, 10, '#ffd65a', 360, 'spark', 3);
        fx.shake(0.18);
        audio.play('hit', 1.4, 0.7); audio.play('slash', 0.8);
      }
      break;
    }
    case 'tier':
      if (ev.up) {
        ui.tierPulse[ev.slot] = 1;
        audio.play('tier', 1, ev.tier);
        if (ev.tier === 3) { const p = slotScreen(ev.slot); fx.burst(p.x, p.y, 14, TIER_COL[3], 200, 'spark', 3); fx.ring(p.x, p.y, 20, 46, 0.3, TIER_COL[3], 5); }
      }
      break;
    case 'ready':
      ui.readyPulse[ev.slot] = 1; audio.play('ready');
      if (!hints.shownManual) { hints.shownManual = true; hints.manual = 4; }
      break;
    case 'overflow':
      beads.push({ from: ev.from, to: ev.to, t: 0 }); audio.play('bead');
      break;
    case 'wall': {
      const p = worldPos(ev.lane, 1, 0.2);
      if (ev.kamikaze) {
        fx.burst(p.x, p.y, 14, '#5a3c7a', 260, 'ink', 5); fx.ring(p.x, p.y, 8, 50, 0.3, '#e8382e', 6, 0.5);
        fx.vignette = Math.max(fx.vignette, 0.7); fx.shake(0.3); audio.play('wall'); vibrate(50);
      } else if (t - lastWallFx > 0.55) {
        lastWallFx = t;
        fx.burst(p.x, p.y, 6, '#c9bfae', 160, 'dust', 4); fx.vignette = Math.max(fx.vignette, 0.35); fx.shake(0.15); audio.play('wall');
      }
      break;
    }
    case 'spawn':
      if (ev.kind === 'boss') { banner = { text: '山君', sub: '临门 · 锁头蓄红！', t: 2.2, max: 2.2 }; audio.play('roar'); fx.shake(0.5); }
      else if ((ev.kind === 'banner') && !hints.shownLock) { hints.shownLock = true; hints.lock = 4.5; }
      break;
    case 'zone': audio.play('fire', 0.6 + ev.tier * 0.25); break;
    case 'dantian':
      if (ev.phase === 'start') { fx.cutin = { t: 1.0, max: 1.0 }; fx.stop(0.55); audio.play('cast', 1.6); audio.play('drum', 1.4); vibrate(60); }
      else { fx.flashScreen('#fff8dc', 0.8); fx.shake(1); fx.stop(0.16); fx.stamp('诛', W / 2, L.H * 0.33, 120); audio.play('boom', 1.6); vibrate(140); }
      break;
    case 'dantianReady':
      ui.danPulse = 1; audio.play('ready');
      if (!hints.shownDantian) { hints.shownDantian = true; hints.dantian = 4; }
      break;
    case 'roar': {
      const e = game.enemies.find(o => o.id === ev.id);
      const p = e ? R.enemyScreen(game, e) : { x: W / 2, cy: L.H * 0.3 };
      fx.shake(0.7); fx.vignette = 0.6; fx.darken = 0.4; audio.play('roar');
      fx.ring(p.x, p.cy, 20, 200, 0.5, '#e8382e', 10); fx.stamp('吼', p.x, p.cy - 50, 56, '#ff6a3a');
      break;
    }
    case 'summon': { const p = worldPos(ev.lane, ev.z, 1); fx.burst(p.x, p.y, 8, '#8a4fd0', 120, 'ink', 4); break; }
    case 'shield': {
      for (let k = 0; k < 8; k += 1) { const p = worldPos(Math.random() * 3 - 0.5, 1, 0.3); fx.burst(p.x, p.y, 1, '#9ff5e2', 80, 'spark', 3); }
      break;
    }
    case 'waveClear':
      fx.slowT = Math.max(fx.slowT, 0.9);
      fx.stamp(ev.wave >= WAVES.length - 1 ? '胜' : '清', W / 2, L.H * 0.28, 90, '#ffd23e');
      audio.play('drum', 1.3);
      breakDelay = 1.1; liftTarget = 0;
      break;
    case 'realm':
      banner = { text: ev.realm >= 2 ? '结丹' : '筑基', sub: ev.realm >= 2 ? '金丹 · 双股灵河灌顶' : '筑基 · 满阶溢渡可连锁', t: 2.2, max: 2.2 };
      fx.flashScreen('#ffe7a3', 0.6); audio.play('win');
      break;
    case 'won': resultDelay = 1.8; audio.play('win'); break;
    case 'lost': resultDelay = 1.4; fx.flashScreen('#e8382e', 0.6); fx.shake(1); audio.play('lose'); break;
  }
}

// ---------------- loop ----------------
let last = performance.now();
function frame(now: number) {
  const raw = Math.min(0.05, (now - last) / 1000); last = now;
  t += raw;
  const slow = fx.slowT > 0 ? 0.3 : 1;
  fx.update(raw * slow);
  if (scene === 'play' && game && !paused) {
    if (fx.freeze > 0) fx.freeze -= raw;
    else {
      acc += raw * slow * speed;
      let n = 0;
      while (acc >= STEP && n < 8) {
        game.step(STEP); acc -= STEP; n += 1;
        for (const ev of game.events) handle(ev);
        game.events.length = 0;
      }
      if (n >= 8) acc = 0;
    }
    updateUi(raw);
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function updateUi(dt: number) {
  if (!ui.dragging) ui.rot += (rotTarget - ui.rot) * Math.min(1, dt * 16);
  if (game.phase === 'fight') liftTarget = 0;
  if (game.phase === 'break') {
    if (breakDelay > 0) { breakDelay -= dt; if (breakDelay <= 0) { liftTarget = 64; } }
  }
  ui.lift += (liftTarget - ui.lift) * Math.min(1, dt * 7);
  for (let i = 0; i < SLOTS; i += 1) { ui.tierPulse[i] = Math.max(0, ui.tierPulse[i] - dt * 3); ui.readyPulse[i] = Math.max(0, ui.readyPulse[i] - dt * 3); }
  ui.danPulse = Math.max(0, ui.danPulse - dt * 2.5);
  for (const b of beads) b.t += dt * 2.6;
  beads = beads.filter(b => b.t < 1);
  if (beads.length > 24) beads.splice(0, beads.length - 24);
  combo.punch = Math.max(0, combo.punch - dt * 6);
  if (game.combo === 0) combo.n = 0;
  banner.t = Math.max(0, banner.t - dt);
  hints.rotate = game.waveIdx === 0 && game.waveT < 14 && hints.rotate > 0 ? hints.rotate - dt * 0.2 : 0;
  hints.manual = Math.max(0, hints.manual - dt);
  hints.dantian = Math.max(0, hints.dantian - dt);
  hints.lock = Math.max(0, hints.lock - dt);
  R.tick(dt, game);
  if (resultDelay > 0) { resultDelay -= dt; if (resultDelay <= 0) { scene = 'result'; audio.play('ui'); } }
}

// ---------------- drawing ----------------
function draw() {
  const scale = canvas.width / W;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.imageSmoothingQuality = 'high';
  buttons = [];
  if (scene === 'load' || !art) { drawLoading(); return; }
  if (scene === 'title') { drawTitle(); return; }
  drawBattle();
  if (scene === 'result') drawResult();
  else if (paused) drawPause();
}

function drawLoading() {
  g.fillStyle = '#14111d'; g.fillRect(0, 0, W, L.H);
  g.fillStyle = '#ffe9b8'; g.font = `900 28px ${KAI}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('墨焰聚灵', W / 2, L.H * 0.42);
  g.fillStyle = INK; g.fillRect(80, L.H * 0.5, 200, 10);
  g.fillStyle = '#e8382e'; g.fillRect(82, L.H * 0.5 + 2, 196 * loadPct, 6);
}

function drawBattle() {
  g.save();
  g.translate(fx.ox, fx.oy);
  R.drawBackground(g, t);
  R.drawLanes(g, game);
  R.drawLine(g, game);
  R.drawEnemies(g, game);
  fx.drawWorld(g);
  R.drawProjectiles(g, game, 0);
  R.drawHero(g, t, ui.lift);
  R.drawStreams(g, game, t, ui.lift);
  R.drawWheel(g, game, ui, beads, t, fx);
  g.restore();

  R.drawHud(g, game, combo, t);
  // corner buttons (wheel stays the star; these sit in the bottom corners)
  if (game.phase === 'fight' || game.phase === 'break') {
    const by = L.H - 44;
    iconButton('pause', 10, by, '☰');
    iconButton('speed', W - 46, by, `×${speed}`);
    smallButton('jindan', 12, 88, 64, 20, '调试·金丹');
  }
  drawHints();
  drawBanner();
  if (game.phase === 'break' && breakDelay <= 0) drawBreak();
  fx.drawScreen(g, W, L.H, R.art['hero-cut']);
}

function iconButton(id: string, x: number, y: number, label: string) {
  g.fillStyle = INK; g.beginPath(); g.arc(x + 18, y + 20, 18, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2b2236'; g.beginPath(); g.arc(x + 18, y + 18, 16, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffe9b8'; g.font = `800 14px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x + 18, y + 19);
  buttons.push({ id, x, y, w: 36, h: 38 });
}

function smallButton(id: string, x: number, y: number, w: number, h: number, label: string) {
  g.fillStyle = 'rgba(20,16,30,0.7)'; R.round(g, x, y, w, h, 6); g.fill();
  g.setLineDash([3, 3]); g.strokeStyle = '#a99cbf'; g.lineWidth = 1; g.stroke(); g.setLineDash([]);
  g.fillStyle = '#d9cfe8'; g.font = `700 10px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x + w / 2, y + h / 2 + 0.5);
  buttons.push({ id, x, y, w, h });
}

function bubble(text: string, x: number, y: number, alpha: number) {
  g.save(); g.globalAlpha = Math.min(1, alpha);
  g.font = `800 13px ${SANS}`;
  const w = g.measureText(text).width + 22;
  const bx = Math.max(8, Math.min(W - w - 8, x - w / 2));
  g.fillStyle = INK; R.round(g, bx, y - 15, w, 30, 10); g.fill();
  g.fillStyle = '#fff3dc'; R.round(g, bx + 2, y - 13, w - 4, 26, 8); g.fill();
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, bx + w / 2, y + 1);
  g.restore();
}

function drawHints() {
  if (game.phase !== 'fight') return;
  if (hints.rotate > 0) {
    const c = wheelCenter();
    const a = Math.PI * 0.15 + Math.sin(t * 2.4) * 0.5;
    const fx0 = c.x + Math.cos(a) * (L.toothR - 6), fy0 = c.y + Math.sin(a) * (L.toothR - 6);
    g.save(); g.globalAlpha = Math.min(1, hints.rotate);
    g.fillStyle = INK; g.beginPath(); g.ellipse(fx0, fy0 + 10, 12, 16, 0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffe0c4'; g.beginPath(); g.ellipse(fx0, fy0 + 10, 10, 14, 0.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff3dc'; g.lineWidth = 3; g.beginPath(); g.arc(c.x, c.y, L.toothR + 12, Math.PI * 0.1 - 0.5, Math.PI * 0.1 + 0.5); g.stroke();
    g.restore();
    bubble('拇指拨动玉轮 · 把法宝转进顶部金框充能', W / 2, L.wheelY - L.toothR - 46, hints.rotate);
  }
  if (hints.manual > 0) {
    const i = game.slots.findIndex((_, k) => game.canRelease(k));
    if (i >= 0) { const p = slotScreen(i); bubble('点红「封」印 · 破封放大招！', p.x, p.y - 48, hints.manual); }
  }
  if (hints.dantian > 0) bubble('丹田满了 · 点盘心掀底牌！', W / 2, L.wheelY - 150, hints.dantian);
  if (hints.lock > 0) bubble('点住后排幡主 · 打上朱砂锁定', W / 2, L.H * 0.22, hints.lock);
}

function drawBanner() {
  if (banner.t <= 0) return;
  const k = 1 - banner.t / banner.max;
  const inK = Math.min(1, k / 0.15), outK = k > 0.8 ? (k - 0.8) / 0.2 : 0;
  const y = L.H * 0.3;
  g.save();
  g.globalAlpha = 1 - outK;
  g.translate((1 - inK) * 120 - outK * 120, 0);
  g.fillStyle = 'rgba(12,9,18,0.72)';
  g.beginPath(); g.moveTo(0, y - 34); g.lineTo(W, y - 44); g.lineTo(W, y + 34); g.lineTo(0, y + 44); g.closePath(); g.fill();
  g.strokeStyle = '#b81f22'; g.lineWidth = 3; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `900 40px ${KAI}`; g.lineWidth = 7; g.strokeStyle = INK; g.strokeText(banner.text, W / 2, y - 6);
  g.fillStyle = '#ffe9b8'; g.fillText(banner.text, W / 2, y - 6);
  g.font = `800 14px ${SANS}`; g.fillStyle = '#ff9b7a'; g.fillText(banner.sub, W / 2, y + 26);
  g.restore();
}

// ---------------- break (三选一) ----------------
function cardRect(i: number) { return { x: 10 + i * 78, y: L.H - 80, w: 72, h: 66 }; }
function cardAt(x: number, y: number) {
  if (game.phase !== 'break') return -1;
  for (let i = 0; i < game.offers.length; i += 1) { const r = cardRect(i); if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i; }
  return -1;
}

function offerInfo(o: Offer): { name: string; desc: string; tag: string; col: string; ch?: string; icon?: Sprite } {
  if (o.kind === 'art') {
    const d = ARTS[o.id];
    return { name: d.name, tag: d.kind === 'auto' ? '自动法宝' : '红封手动', col: d.kind === 'auto' ? '#4fc7a0' : '#e8382e',
      desc: d.support ? d.tiers[0] : `青 ${d.tiers[0]} · 金 ${d.tiers[1]} · 朱 ${d.tiers[2]}`, icon: R.art[`ic-${o.id}` as ArtKey] };
  }
  if (o.kind === 'mod') { const d = MODS[o.id]; return { name: d.name, tag: '拓窍 · 拖到玉印', col: '#7b5cd6', desc: d.desc, ch: d.name[0] }; }
  if (o.kind === 'mantra') { const d = MANTRAS[o.id]; return { name: d.name, tag: '行气心法 · 全局', col: '#e9b23c', desc: d.desc, ch: d.name[0] }; }
  const d = EVOS[o.id];
  return { name: d.name, tag: '筑基 · 本命进化', col: '#ff8fb0', desc: d.desc, icon: R.art['ic-dantian'] };
}

function drawCard(o: Offer, x: number, y: number, w: number, h: number, on: boolean, ghost = false) {
  const info = offerInfo(o);
  g.save();
  if (ghost) g.globalAlpha = 0.85;
  g.fillStyle = INK; R.round(g, x, y + 3, w, h, 9); g.fill();
  g.fillStyle = on ? '#fff3d0' : '#efe6d2'; R.round(g, x, y, w, h, 9); g.fill();
  g.lineWidth = on ? 3.5 : 2; g.strokeStyle = on ? info.col : INK; g.stroke();
  g.fillStyle = info.col; g.fillRect(x + 6, y + 5, w - 12, 4);
  if (info.icon) {
    const m = 34, k = Math.min(m / info.icon.w, m / info.icon.h);
    g.drawImage(info.icon.img, x + w / 2 - info.icon.w * k / 2, y + 30 - info.icon.h * k / 2, info.icon.w * k, info.icon.h * k);
  } else {
    g.fillStyle = INK; g.beginPath(); g.arc(x + w / 2, y + 30, 16, 0, Math.PI * 2); g.fill();
    g.fillStyle = info.col; g.beginPath(); g.arc(x + w / 2, y + 30, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = `900 16px ${KAI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(info.ch ?? '', x + w / 2, y + 31);
  }
  g.fillStyle = INK; g.font = `800 11px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(info.name, x + w / 2, y + h - 12);
  g.restore();
}

function drawBreak() {
  const k = Math.min(1, ui.lift / 64);
  g.save();
  g.translate(0, (1 - k) * 100);
  // tray
  g.fillStyle = INK; R.round(g, 4, L.H - 92, W - 8, 90, 14); g.fill();
  g.fillStyle = '#2b2236'; R.round(g, 6, L.H - 90, W - 12, 84, 12); g.fill();
  game.offers.forEach((o, i) => {
    const r = cardRect(i);
    if (drag?.kind === 'offer' && drag.idx === i && drag.moved) { g.globalAlpha = 0.3; drawCard(o, r.x, r.y, r.w, r.h, false); g.globalAlpha = 1; return; }
    if (game.picked) { g.globalAlpha = 0.35; drawCard(o, r.x, r.y, r.w, r.h, false); g.globalAlpha = 1; return; }
    drawCard(o, r.x, r.y, r.w, r.h, selected === i);
  });
  const nb = { x: 246, y: L.H - 80, w: 104, h: 64 };
  R.button(g, nb.x, nb.y, nb.w, nb.h, '迎下一波', { fill: game.picked || game.offers[0]?.kind !== 'evo' ? '#e9b23c' : '#b8a27a', size: 18 });
  buttons.push({ id: 'next', ...nb });
  g.restore();
  // info panel
  const py = 92;
  g.fillStyle = INK; R.round(g, 10, py, W - 20, 82, 12); g.fill();
  g.fillStyle = 'rgba(28,22,40,0.94)'; R.round(g, 12, py + 2, W - 24, 78, 10); g.fill();
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = `900 16px ${KAI}`; g.fillStyle = '#ffe9b8';
  const evo = game.offers[0]?.kind === 'evo';
  g.fillText(game.picked ? '已取 · 可拖玉印换位，点玉印设开局顶位' : evo ? `筑基！本命丹田三选一进化` : `第${game.waveIdx + 1}波已清 · 三选一`, 24, py + 18);
  const sel = drag?.kind === 'offer' ? drag.idx : selected;
  const o = game.offers[sel];
  g.font = `600 11.5px ${SANS}`; g.fillStyle = '#d9cfe8';
  if (o && !game.picked) {
    const info = offerInfo(o);
    g.fillStyle = info.col; g.font = `800 12px ${SANS}`; g.fillText(`【${info.tag}】${info.name}`, 24, py + 42);
    g.fillStyle = '#efe6d2'; g.font = `600 11.5px ${SANS}`; wrapText(info.desc, 24, py + 62, W - 48, 15);
  } else if (!game.picked) {
    wrapText(evo ? '点一张查看，再点一次确认（不选则默认第一张）。' : '法宝/拓窍：拖到玉印上（或先点卡再点玉印）。心法：点两下生效。拖玉印到另一枚上可互换位置。', 24, py + 44, W - 48, 15);
  } else {
    wrapText('点「迎下一波」开战。顶位会先吃满灵气——把想先蓄的法宝放在顶上。', 24, py + 44, W - 48, 15);
  }
  if (drag?.kind === 'offer' && drag.moved) drawCard(game.offers[drag.idx], drag.x - 36, drag.y - 33, 72, 66, true, true);
  if (drag?.kind === 'slot' && drag.moved) {
    const s = game.slots[drag.idx];
    if (s.art) { const ic = R.art[`ic-${s.art}` as ArtKey]; if (ic) { const m = 40, kk = Math.min(m / ic.w, m / ic.h); g.globalAlpha = 0.85; g.drawImage(ic.img, drag.x - ic.w * kk / 2, drag.y - ic.h * kk / 2, ic.w * kk, ic.h * kk); g.globalAlpha = 1; } }
  }
}

function wrapText(text: string, x: number, y: number, maxW: number, lh: number) {
  let line = '', yy = y;
  for (const ch of text) {
    if (g.measureText(line + ch).width > maxW) { g.fillText(line, x, yy); line = ch; yy += lh; }
    else line += ch;
  }
  if (line) g.fillText(line, x, yy);
}

// ---------------- title / pause / result ----------------
function toggleRow(id: string, y: number, label: string, value: string) {
  g.fillStyle = 'rgba(20,16,30,0.82)'; R.round(g, 30, y, W - 60, 34, 9); g.fill();
  g.strokeStyle = '#5b4c70'; g.lineWidth = 1.5; g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `700 12px ${SANS}`; g.fillStyle = '#cfc4df'; g.fillText(label, 42, y + 17.5);
  g.textAlign = 'right'; g.font = `800 12.5px ${SANS}`; g.fillStyle = '#ffd23e'; g.fillText(`${value} ⇄`, W - 42, y + 17.5);
  buttons.push({ id, x: 30, y, w: W - 60, h: 34 });
}

function drawTitle() {
  R.drawBackground(g, t);
  g.fillStyle = 'rgba(12,9,20,0.45)'; g.fillRect(0, 0, W, L.H);
  const hero = R.art['hero-cut'];
  if (hero) { const w = 380, h = hero.h / hero.w * w; g.drawImage(hero.img, -30, L.H * 0.2, w, h); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `900 54px ${KAI}`; g.lineWidth = 10; g.strokeStyle = INK; g.strokeText('墨焰聚灵', W / 2, L.H * 0.12);
  g.fillStyle = '#ffe9b8'; g.fillText('墨焰聚灵', W / 2, L.H * 0.12);
  g.font = `800 13px ${SANS}`; g.lineWidth = 4; g.strokeText('随时修仙 V4 · B 版可玩 Demo', W / 2, L.H * 0.12 + 40);
  g.fillStyle = '#ff9b7a'; g.fillText('随时修仙 V4 · B 版可玩 Demo', W / 2, L.H * 0.12 + 40);
  const y0 = L.H * 0.56;
  g.fillStyle = 'rgba(20,16,30,0.82)'; R.round(g, 30, y0, W - 60, 92, 10); g.fill();
  g.textAlign = 'left'; g.font = `700 12px ${SANS}`; g.fillStyle = '#efe6d2';
  const tips = ['① 拇指拨玉轮：转进顶部金框的法宝吃灵气升阶', '② 青→金→朱 三段色阶；朱砂满阶向两侧溢渡金珠', '③ 红「封」手动印点放大招；点怪打朱砂锁头', '④ 丹田蓄满点盘心，掀本命底牌「诛邪剑雨」'];
  tips.forEach((s, k) => g.fillText(s, 42, y0 + 16 + k * 20));
  toggleRow('gate', y0 + 102, '红封释放门槛', settings.manualGate === 'any' ? '青瓷即可点放' : '须满三阶朱砂');
  toggleRow('overflow', y0 + 142, '溢渡触发', settings.overflowMode === 'full' ? '满三阶外溢' : '每升一阶溅珠');
  toggleRow('mute', y0 + 182, '音效（打击感建议开）', settings.muted ? '关' : '开');
  const bw = 200, bh = 56, bx = (W - bw) / 2, by = Math.min(L.H - 70, y0 + 232);
  const pulse = 1 + Math.sin(t * 4) * 0.03;
  g.save(); g.translate(W / 2, by + bh / 2); g.scale(pulse, pulse); g.translate(-W / 2, -(by + bh / 2));
  R.button(g, bx, by, bw, bh, '守 山 门', { fill: '#d8322a', color: '#fff3dc', size: 24 });
  g.restore();
  buttons.push({ id: 'start', x: bx, y: by, w: bw, h: bh });
}

function drawPause() {
  g.fillStyle = 'rgba(8,6,14,0.72)'; g.fillRect(0, 0, W, L.H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 30px ${KAI}`; g.fillStyle = '#ffe9b8'; g.fillText('暂停', W / 2, L.H * 0.2);
  const y0 = L.H * 0.28;
  toggleRow('gate', y0, '红封释放门槛', settings.manualGate === 'any' ? '青瓷即可点放' : '须满三阶朱砂');
  toggleRow('overflow', y0 + 42, '溢渡触发', settings.overflowMode === 'full' ? '满三阶外溢' : '每升一阶溅珠');
  toggleRow('mute', y0 + 84, '音效', settings.muted ? '关' : '开');
  const bw = 180, bx = (W - bw) / 2;
  R.button(g, bx, y0 + 140, bw, 48, '继续', { size: 20 }); buttons.push({ id: 'resume', x: bx, y: y0 + 140, w: bw, h: 48 });
  R.button(g, bx, y0 + 200, bw, 44, '重新开始', { fill: '#cfc4df', size: 17 }); buttons.push({ id: 'restart', x: bx, y: y0 + 200, w: bw, h: 44 });
  R.button(g, bx, y0 + 256, bw, 44, '回到标题', { fill: '#cfc4df', size: 17 }); buttons.push({ id: 'title', x: bx, y: y0 + 256, w: bw, h: 44 });
}

function drawResult() {
  const won = game.phase === 'won';
  g.fillStyle = 'rgba(8,6,14,0.75)'; g.fillRect(0, 0, W, L.H);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `900 46px ${KAI}`; g.lineWidth = 9; g.strokeStyle = INK;
  const title = won ? '山门守住了' : '山门失守';
  g.strokeText(title, W / 2, L.H * 0.24); g.fillStyle = won ? '#ffd23e' : '#ff6a5a'; g.fillText(title, W / 2, L.H * 0.24);
  g.font = `700 13px ${SANS}`; g.fillStyle = '#d9cfe8';
  g.fillText(won ? `${REALM_NAMES[game.realm]}境 · 六波妖潮尽数伏诛` : `倒在第 ${game.waveIdx + 1} 波「${WAVES[game.waveIdx].name}」`, W / 2, L.H * 0.24 + 40);
  const rows: [string, string][] = [['斩妖', String(game.stats.kills)], ['最高连斩', String(game.stats.maxCombo)], ['破封放招', String(game.stats.casts)], ['掀丹田底牌', String(game.stats.dantian)]];
  rows.forEach(([a, b], k) => {
    const y = L.H * 0.36 + k * 34;
    g.fillStyle = 'rgba(40,32,56,0.9)'; R.round(g, 60, y, W - 120, 28, 7); g.fill();
    g.textAlign = 'left'; g.fillStyle = '#cfc4df'; g.font = `700 13px ${SANS}`; g.fillText(a, 74, y + 14.5);
    g.textAlign = 'right'; g.fillStyle = '#ffe9b8'; g.font = `900 16px ${KAI}`; g.fillText(b, W - 74, y + 15);
  });
  const bw = 200, bx = (W - bw) / 2, by = L.H * 0.36 + 150;
  R.button(g, bx, by, bw, 54, '再战一局', { fill: '#d8322a', color: '#fff3dc', size: 22 }); buttons.push({ id: 'again', x: bx, y: by, w: bw, h: 54 });
  R.button(g, bx, by + 66, bw, 42, '回到标题', { fill: '#cfc4df', size: 16 }); buttons.push({ id: 'title', x: bx, y: by + 66, w: bw, h: 42 });
}

void DANTIAN_MAX;
