// 聚灵玉轮 demo entry: canvas loop, pointer gestures, DOM overlays (start / settings / evolve / result).
import { ARTIFACTS, ARTS, EVOLUTIONS, MODS, REALMS, WAVES } from '../core/data.js';
import { Game, type Fx, type Settings } from '../core/game.js';
import { H, HERO, W, WHEEL, slotPos } from '../core/layout.js';
import { HUD, Renderer, TRAY, artifactInfo, enemyBox, liftPx, offerName, trayCell, type View } from './render.js';
import { play, setSound, unlockAudio } from './sfx.js';
import { STYLES, loadStyle, type StyleId } from './theme.js';

interface Prefs { style: StyleId; tray: boolean; manualGate: Settings['manualGate']; overflow: Settings['overflow']; sound: boolean }
const PREF_KEY = 'suishi.v4.prefs';
const prefs: Prefs = { style: 'guochao', tray: true, manualGate: 'any', overflow: 'full', sound: true, ...readPrefs() };
function readPrefs(): Partial<Prefs> { try { return JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}'); } catch { return {}; } }
function savePrefs(): void { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } }

const stage = document.getElementById('stage') as HTMLDivElement;
const canvas = document.getElementById('game') as HTMLCanvasElement;
const overlay = document.getElementById('overlay') as HTMLDivElement;
const ctx = canvas.getContext('2d')!;
const renderer = new Renderer(ctx, STYLES[prefs.style].palette, {});
let game = new Game(`run-${Date.now()}`, prefs);
let started = false;
let paused = true;
let speed = 1;
let scale = 1;
let endShownAt = 0;
const seen = new WeakSet<Fx>();
const view: View = { time: 0, lift: 0, tray: prefs.tray, drag: null, info: null, speed: 1, shake: 0, extra: 0 };

// ───────────────────────── layout ─────────────────────────
function fit(): void {
  const vw = window.innerWidth, vh = window.innerHeight;
  scale = Math.min(vw / W, vh / H);
  // 比 9:16 更高的屏幕：逻辑画布向上延伸（远山与天空），玉轮与防线始终贴底。
  const tall = Math.min(vh / scale, H * 1.3);
  view.extra = tall - H;
  const w = Math.floor(W * scale), h = Math.floor(tall * scale);
  stage.style.width = `${w}px`; stage.style.height = `${h}px`;
  stage.style.setProperty('--s', String(scale));
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
}
window.addEventListener('resize', fit);
fit();

async function applyStyle(id: StyleId): Promise<void> {
  prefs.style = id; savePrefs();
  renderer.pal = STYLES[id].palette;
  document.body.style.background = STYLES[id].palette.page;
  document.documentElement.dataset.style = id;
  renderer.img = await loadStyle(id);
}

// ───────────────────────── input ─────────────────────────
type Kind = 'wheel' | 'slot' | 'offer' | 'enemy' | 'button' | 'none';
interface Gesture { id: number; x0: number; y0: number; kind: Kind; slot: number | 'dantian' | null; offer: number; enemy: number; button: string; moved: boolean; angle: number }
let gesture: Gesture | null = null;

function logical(e: PointerEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale - view.extra };
}
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
function wheelCenter(): { x: number; y: number } { return { x: WHEEL.x, y: WHEEL.y - liftPx(view) }; }
function slotAt(x: number, y: number, pad = 4): number | 'dantian' | null {
  const c = wheelCenter();
  if (dist(x, y, c.x, c.y) <= WHEEL.core + pad) return 'dantian';
  let best: number | null = null, bd = Infinity;
  for (let i = 0; i < 5; i += 1) {
    const p = slotPos(i, game.rot, liftPx(view));
    const d = dist(x, y, p.x, p.y);
    if (d <= WHEEL.slot + pad && d < bd) { best = i; bd = d; }
  }
  return best;
}
function enemyAt(x: number, y: number): number {
  const list = [...game.enemies].sort((a, b) => b.d - a.d);
  for (const e of list) {
    const b = enemyBox(e);
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return e.id;
  }
  return 0;
}
function buttonAt(x: number, y: number): string {
  const d = HUD.debug;
  const ty = y + view.extra; // 顶部 HUD 贴屏幕顶
  if (game.phase === 'battle' && x >= d.x && x <= d.x + d.w && ty >= d.y - 4 && ty <= d.y + d.h + 4) return 'debug';
  if (game.phase === 'battle') {
    if (dist(x, y, HUD.settings.x, HUD.settings.y) <= HUD.settings.r + 6) return 'settings';
    if (dist(x, y, HUD.speed.x, HUD.speed.y) <= HUD.speed.r + 6) return 'speed';
  }
  if (game.phase === 'break') {
    const b = TRAY.button;
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return 'next';
  }
  return '';
}

// 禁止页面左右滑动返回、双指缩放、橡皮筋滚动与长按菜单（保留弹窗 .panel 纵向滚动与按钮点击）
let panelTouch: { x: number; y: number } | null = null;
const inPanel = (target: EventTarget | null): boolean => target instanceof Element && target.closest('.panel') !== null;
document.addEventListener('touchstart', e => {
  if (inPanel(e.target) && e.touches.length === 1) {
    panelTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    return;
  }
  panelTouch = null;
  e.preventDefault();
}, { passive: false });
document.addEventListener('touchmove', e => {
  if (inPanel(e.target) && e.touches.length === 1 && panelTouch) {
    const dx = Math.abs(e.touches[0].clientX - panelTouch.x);
    const dy = Math.abs(e.touches[0].clientY - panelTouch.y);
    if (dx <= dy) return;
  }
  e.preventDefault();
}, { passive: false });
document.addEventListener('touchend', () => { panelTouch = null; }, { passive: true });
document.addEventListener('touchcancel', () => { panelTouch = null; }, { passive: true });
window.addEventListener('wheel', e => {
  if (Math.abs(e.deltaX) > 0 || !inPanel(e.target)) e.preventDefault();
}, { passive: false });
window.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
window.addEventListener('gesturechange', e => e.preventDefault(), { passive: false });
canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  unlockAudio();
  if (!started || paused || gesture) return;
  const p = logical(e);
  canvas.setPointerCapture(e.pointerId);
  const g: Gesture = { id: e.pointerId, x0: p.x, y0: p.y, kind: 'none', slot: null, offer: -1, enemy: 0, button: '', moved: false, angle: 0 };
  const c = wheelCenter();
  g.button = buttonAt(p.x, p.y);
  if (g.button) g.kind = 'button';
  else if (game.phase === 'break' && p.y >= TRAY.y) {
    for (let k = 0; k < 3; k += 1) { const r = trayCell(k); if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) { g.kind = 'offer'; g.offer = k; } }
  } else if (dist(p.x, p.y, c.x, c.y) <= WHEEL.r + WHEEL.teeth + 10) {
    g.slot = slotAt(p.x, p.y);
    g.kind = game.phase === 'break' && typeof g.slot === 'number' && game.slots[g.slot].art ? 'slot' : 'wheel';
    g.angle = Math.atan2(p.y - c.y, p.x - c.x);
  } else if (game.phase === 'battle') {
    g.enemy = enemyAt(p.x, p.y);
    if (g.enemy) g.kind = 'enemy';
  }
  gesture = g;
});

canvas.addEventListener('pointermove', e => {
  const g = gesture;
  if (!g || g.id !== e.pointerId) return;
  const p = logical(e);
  if (!g.moved && dist(p.x, p.y, g.x0, g.y0) > 8) {
    g.moved = true;
    if (g.kind === 'wheel') game.beginDrag();
    if (g.kind === 'slot') view.drag = { slot: g.slot as number, x: p.x, y: p.y, drop: null };
    if (g.kind === 'offer' && game.bag[g.offer]) view.drag = { offer: game.bag[g.offer]!, x: p.x, y: p.y, drop: null };
  }
  if (!g.moved) return;
  if (g.kind === 'wheel') {
    const c = wheelCenter();
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    let da = a - g.angle;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    game.rotateBy(da);
    g.angle = a;
  } else if (view.drag) {
    view.drag.x = p.x; view.drag.y = p.y;
    const at = slotAt(p.x, p.y, 14);
    view.drag.drop = at === g.slot ? null : at;
  }
});

function endGesture(e: PointerEvent, cancel = false): void {
  const g = gesture;
  if (!g || g.id !== e.pointerId) return;
  gesture = null;
  if (g.kind === 'wheel' && g.moved) { game.endDrag(); return; }
  if (view.drag) {
    const drop = view.drag.drop;
    if (!cancel && view.drag.slot !== undefined && typeof drop === 'number') game.swapSlots(view.drag.slot, drop);
    if (!cancel && view.drag.offer) {
      const o = view.drag.offer;
      const target = o.kind === 'art' ? 0 : drop;
      if (target !== null && game.applyOffer(g.offer, target)) {
        view.info = { title: `已取：${offerName(o)}`, lines: [describeOffer(o)] };
        play('release');
      }
    }
    view.drag = null;
    return;
  }
  if (cancel || g.moved) return;
  // 轻点
  if (g.kind === 'button') return pressButton(g.button);
  if (g.kind === 'enemy') { if (game.tapEnemy(g.enemy)) play('lock'); return; }
  if (g.kind === 'offer') { const o = game.bag[g.offer]; if (o) view.info = { title: offerName(o), lines: [describeOffer(o)], tag: offerTag(o) }; return; }
  if (g.slot === 'dantian') {
    if (game.phase === 'battle') { if (!game.tapDantian()) toast('丹田未满三阶'); }
    else view.info = { title: `丹田 · ${REALMS[game.realm]}`, lines: dantianLines() };
    return;
  }
  if (typeof g.slot === 'number') {
    const s = game.slots[g.slot];
    if (game.phase === 'battle') { if (game.tapSlot(g.slot)) play('release'); }
    else if (s.art) { const info = artifactInfo(s.art); view.info = { ...info, lines: s.mod ? [...info.lines, `拓窍 · ${MODS[s.mod].name}：${MODS[s.mod].desc}`] : info.lines }; }
  }
}
canvas.addEventListener('pointerup', e => endGesture(e));
canvas.addEventListener('pointercancel', e => endGesture(e, true));

function pressButton(name: string): void {
  if (name === 'settings') openSettings();
  if (name === 'speed') { speed = speed === 1 ? 2 : 1; view.speed = speed; }
  if (name === 'debug') game.setRealm(game.realm >= 2 ? 0 : 2);
  if (name === 'next') { view.info = null; game.nextWave(); }
}

function describeOffer(o: NonNullable<Game['bag'][number]>): string {
  if (o.kind === 'artifact') return artifactInfo(o.id).lines.join('；');
  if (o.kind === 'mod') return `${MODS[o.id].desc}（拖到玉印上）`;
  return `${ARTS[o.id].desc}（拖出即生效）`;
}
function offerTag(o: NonNullable<Game['bag'][number]>): string {
  return o.kind === 'artifact' ? artifactInfo(o.id).tag : o.kind === 'mod' ? '拓窍改池' : '行气心法';
}
function dantianLines(): string[] {
  const lines = ['盘心本命：承接溢渡与释放回流，蓄满三阶点击掀底牌（全屏剑雨，破重甲）'];
  if (game.evolution) lines.push(`本命进化 · ${EVOLUTIONS[game.evolution].name}：${EVOLUTIONS[game.evolution].desc}`);
  return lines;
}

let toastTimer = 0;
function toast(text: string): void {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; stage.appendChild(el); }
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('on'), 1100);
}

// ───────────────────────── overlays ─────────────────────────
function show(html: string, cls: string): void {
  overlay.className = cls;
  overlay.innerHTML = html;
  overlay.hidden = false;
  paused = true;
}
function hide(): void { overlay.hidden = true; overlay.innerHTML = ''; paused = false; }

function styleCards(): string {
  return `<div class="styles">${Object.values(STYLES).map(s => `
    <button class="style-card${s.id === prefs.style ? ' on' : ''}" data-style="${s.id}" style="--paper:${s.palette.paper};--ink:${s.palette.ink};--jade:${s.palette.jade}">
      <img src="./assets/v4/${s.id}/hero.webp" alt="" draggable="false"><b>${s.name}</b><small>${s.blurb}</small></button>`).join('')}</div>`;
}
function toggles(): string {
  const row = (label: string, key: string, opts: [string, string][], cur: string) => `<div class="row"><span>${label}</span><div class="seg">${opts.map(([v, t]) => `<button data-key="${key}" data-val="${v}" class="${v === cur ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
  return `<div class="toggles">
    ${row('底部薄盘托', 'tray', [['1', '保留'], ['0', '无底托']], prefs.tray ? '1' : '0')}
    ${row('红封释放门槛', 'manualGate', [['any', '青瓷即可点放'], ['full', '须满三阶']], prefs.manualGate)}
    ${row('溢渡触发', 'overflow', [['full', '满三阶外溢'], ['perTier', '每阶溅一珠']], prefs.overflow)}
    ${row('音效', 'sound', [['1', '开'], ['0', '关']], prefs.sound ? '1' : '0')}
  </div>`;
}
function bindControls(onStyle?: () => void): void {
  overlay.querySelectorAll<HTMLButtonElement>('[data-style]').forEach(b => b.addEventListener('click', async () => {
    await applyStyle(b.dataset.style as StyleId);
    overlay.querySelectorAll('[data-style]').forEach(x => x.classList.toggle('on', x === b));
    onStyle?.();
  }));
  overlay.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.key!, val = b.dataset.val!;
    if (key === 'tray') { prefs.tray = val === '1'; view.tray = prefs.tray; }
    if (key === 'sound') { prefs.sound = val === '1'; setSound(prefs.sound); }
    if (key === 'manualGate') { prefs.manualGate = val as Settings['manualGate']; game.settings.manualGate = prefs.manualGate; }
    if (key === 'overflow') { prefs.overflow = val as Settings['overflow']; game.settings.overflow = prefs.overflow; }
    savePrefs();
    b.parentElement!.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  }));
}

function openStart(): void {
  started = false;
  show(`<div class="panel start">
    <h1>随时修仙</h1><p class="sub">聚灵玉轮 · 可玩 Demo</p>
    <ol class="howto">
      <li><b>拨盘</b>：拇指搭在玉轮上拖转，把法宝拨进 12 点金框接灵</li>
      <li><b>点放</b>：带红「封」的手动印蓄能后轻点破封；丹田满三阶点击掀底牌</li>
      <li><b>锁头</b>：点上方妖物打朱砂角标，单体大招优先打它</li>
    </ol>
    <h3>画风</h3>${styleCards()}
    <details><summary>原型手感开关（待实测的 3 个微调点）</summary>${toggles()}</details>
    <button class="primary" data-act="go">开始护山</button>
  </div>`, 'ov-start');
  bindControls();
  overlay.querySelector('[data-act="go"]')!.addEventListener('click', () => { unlockAudio(); newRun(); });
}

function openSettings(): void {
  show(`<div class="panel">
    <h2>暂停</h2>
    <h3>画风</h3>${styleCards()}
    <h3>原型手感开关</h3>${toggles()}
    <div class="actions"><button data-act="home">回首页</button><button data-act="restart">重开本局</button><button class="primary" data-act="resume">继续</button></div>
  </div>`, 'ov-settings');
  bindControls();
  overlay.querySelector('[data-act="resume"]')!.addEventListener('click', hide);
  overlay.querySelector('[data-act="restart"]')!.addEventListener('click', newRun);
  overlay.querySelector('[data-act="home"]')!.addEventListener('click', openStart);
}

function openEvolve(): void {
  show(`<div class="panel evolve">
    <h2>破境 · 筑基</h2><p class="sub">满阶溢渡可沿盘连锁传递。本命丹田三选一进化：</p>
    <div class="cards">${game.evolveChoices.map(id => `<button class="card" data-evo="${id}"><b>${EVOLUTIONS[id].name}</b><span>${EVOLUTIONS[id].desc}</span></button>`).join('')}</div>
  </div>`, 'ov-evolve');
  overlay.querySelectorAll<HTMLButtonElement>('[data-evo]').forEach(b => b.addEventListener('click', () => {
    game.chooseEvolution(b.dataset.evo as never);
    play('realm');
    hide();
  }));
}

function openResult(): void {
  const won = game.phase === 'won';
  const rows = game.slots.filter(s => s.art).map(s => ({ name: ARTIFACTS[s.art!].name, dealt: Math.round(s.dealt) }));
  const max = Math.max(1, ...rows.map(r => r.dealt));
  show(`<div class="panel result ${won ? 'win' : 'lose'}">
    <h2>${won ? '山君伏诛 · 护山功成' : '山门失守'}</h2>
    <p class="sub">${won ? `六波妖潮尽退，山门余 ${game.gateHp} 玉` : `止步第 ${game.wave + 1} 波「${WAVES[game.wave].name}」`}</p>
    <div class="stats"><div><b>${Math.round(game.time)}s</b><span>用时</span></div><div><b>${game.kills}</b><span>斩妖</span></div><div><b>${REALMS[game.realm]}</b><span>境界</span></div></div>
    <h3>本局玉印输出</h3>
    <div class="bars">${rows.map(r => `<div class="bar"><span>${r.name}</span><i style="width:${(r.dealt / max) * 100}%"></i><em>${r.dealt}</em></div>`).join('')}</div>
    <div class="actions"><button data-act="home">换个画风</button><button class="primary" data-act="again">再来一局</button></div>
  </div>`, 'ov-result');
  overlay.querySelector('[data-act="again"]')!.addEventListener('click', newRun);
  overlay.querySelector('[data-act="home"]')!.addEventListener('click', openStart);
}

function newRun(): void {
  game = new Game(`run-${Date.now()}`, { manualGate: prefs.manualGate, overflow: prefs.overflow });
  view.lift = 0; view.drag = null; view.info = null; view.shake = 0;
  speed = 1; view.speed = 1; endShownAt = 0;
  started = true;
  hide();
}

// ───────────────────────── loop ─────────────────────────
const SHAKE: Record<string, number> = { gate: 0.6, roar: 1, ult: 0.8, slash: 0.35 };
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  view.time += dt;
  if (started && !paused && !document.hidden) {
    const total = dt * speed;
    const steps = Math.ceil(total / (1 / 60));
    for (let k = 0; k < steps; k += 1) game.step(total / steps);
  }
  for (const f of game.fx) {
    if (seen.has(f)) continue;
    seen.add(f);
    play(f.kind);
    if (SHAKE[f.kind]) view.shake = Math.max(view.shake, SHAKE[f.kind]);
  }
  view.shake = Math.max(0, view.shake - dt * 3);
  const wantLift = game.phase === 'break' || game.phase === 'evolve' ? 1 : 0;
  view.lift = Math.max(0, Math.min(1, view.lift + Math.sign(wantLift - view.lift) * dt * 2.6));
  if (started && !paused) {
    if (game.phase === 'evolve') openEvolve();
    if (game.phase === 'won' || game.phase === 'lost') {
      endShownAt ||= view.time;
      if (view.time - endShownAt > 0.9) openResult();
    }
  }
  renderer.draw(game, view);
  requestAnimationFrame(frame);
}

document.addEventListener('keydown', e => {
  if (!started || paused) return;
  if (e.key === 'ArrowLeft') { game.spinTo((game.top + 1) % 5); }
  if (e.key === 'ArrowRight') { game.spinTo((game.top + 4) % 5); }
  if (e.key === ' ') { e.preventDefault(); if (!game.tapDantian()) game.tapSlot(game.top); }
  if (e.key === 'j' || e.key === 'J') pressButton('debug');
});
document.addEventListener('visibilitychange', () => { if (document.hidden && started && overlay.hidden && game.phase === 'battle') openSettings(); });

// Test/debug hook (read-only helpers + logical→client mapping).
declare global { interface Window { __v4: unknown } }
window.__v4 = {
  game: () => game,
  view,
  toClient: (x: number, y: number) => { const r = canvas.getBoundingClientRect(); return { x: r.left + x * scale, y: r.top + (y + view.extra) * scale }; },
  slotPos: (i: number) => slotPos(i, game.rot, liftPx(view)),
  wheel: () => wheelCenter(),
  enemyCenter: (id: number) => { const e = game.enemies.find(x => x.id === id); if (!e) return null; const b = enemyBox(e); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; },
  trayCell: (k: number) => { const c = trayCell(k); return { x: c.x + c.w / 2, y: c.y + c.h / 2 }; },
  nextButton: () => ({ x: TRAY.button.x + TRAY.button.w / 2, y: TRAY.button.y + TRAY.button.h / 2 }),
  hud: HUD,
  hero: HERO,
};

setSound(prefs.sound);
void applyStyle(prefs.style).then(() => { openStart(); requestAnimationFrame(frame); });
