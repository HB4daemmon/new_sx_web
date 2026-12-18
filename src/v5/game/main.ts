import {
  createGame, currentItem, GONGFA, H, ITEMS, LEVELS, nextItem, swap, ultReady, W,
  type GameConfig, type GameState,
} from '../core/index.js';
import { nodes } from '../render/landscape.js';
import { View } from '../render/view.js';
import { Battle, Gesture, project, type Mode } from './battle.js';

const stages = [
  { level: LEVELS.first, name: '山门初掷', seed: 1 },
  { level: LEVELS.mixed, name: '群妖过桥', seed: 3 },
  { level: LEVELS.cliff, name: '崖风道', seed: 7 },
];

// 外层可用 stageConfig、trialApply 和 trialView(run).offers 实现此端口，界面不自行抽奖。
export type TrialStep =
  | { phase: 'stage'; config: GameConfig; stage: number; gateMax: number }
  | { phase: 'draft'; offers: { title: string; desc: string }[] }
  | { phase: 'won' | 'lost' | 'abandoned' };
export interface TrialPort {
  start(): TrialStep;
  finish(state: GameState): TrialStep;
  pick(i: number): TrialStep;
  abandon(): void;
}

type Scene = 'title' | 'map' | 'play' | 'pause' | 'result' | 'draft';
const ui = document.querySelector<HTMLElement>('#ui')!;
const canvas = document.querySelector('canvas')!;
const safe = document.querySelector<HTMLElement>('#safe')!;
const main = document.querySelector('main')!;
const el = (id: string) => document.getElementById(id)!;
const view = new View();

function start(trial?: TrialPort) {
  let scene: Scene = 'title', stage = 0, time = 0, mode: Mode = 'drag';
  let game = new Battle(createGame(stages[0]));
  let armed = false, gesture: Gesture | undefined, trialStage = 0;
  const cleared = new Set<number>();
  const fit = () => { main.style.transform = 'scale(' + Math.min(safe.clientWidth / W, safe.clientHeight / H) + ')'; };
  new ResizeObserver(fit).observe(safe);
  fit();

  function show(next: Scene, html: string) {
    gesture = undefined;
    scene = next;
    ui.dataset.scene = scene;
    ui.innerHTML = html;
  }

  function title() {
    show('title', `<h1><span>一</span><span>掷</span><span>下</span><span>山</span></h1>
      <div class="seal">降妖</div>
      <button id="begin" class="action begin">开始闯关</button>
      <p class="sub">掷出法宝 · 守住山门</p>`);
    el('begin').onclick = map;
  }

  function map() {
    trialStage = 0;
    const current = stages.findIndex((_, n) => !cleared.has(n));
    show('map', `<button class="round back" id="back" aria-label="返回标题">‹</button>
      <div class="map-title"><p>第一章</p><h2>青云岭</h2></div>
      ${stages.map((v, i) => `<button id="level-${i + 1}" class="stop ${i === current ? 'current' : ''}" style="left:${nodes[i][0]}px;top:${nodes[i][1]}px"><b>${i + 1}</b><span>${v.name}${cleared.has(i) ? ' ✓' : ''}</span></button>`).join('')}
      <div class="map-foot">${trial && cleared.size === stages.length ? '<button id="trial">进入章末试炼 ›</button>' : '已通关　' + cleared.size + ' / ' + stages.length}</div>`);
    el('back').onclick = title;
    stages.forEach((_, i) => el('level-' + (i + 1)).onclick = () => enter(i));
    if (trial && document.getElementById('trial')) el('trial').onclick = () => trialStep(trial.start());
  }

  function enter(i: number) {
    stage = i; armed = false;
    game = new Battle(createGame(stages[i]));
    play();
  }

  function play() {
    const s = game.state, obj = s.level.objective;
    show('play', `<header>
      <button class="round" id="pause" aria-label="暂停">Ⅱ</button>
      <div class="stage"><strong>${trialStage ? '试炼 ' + trialStage : '0' + (stage + 1) + ' ' + stages[stage].name}</strong>
        <small id="objective">${obj.type === 'boss' ? '击败石傀王' : '守住山门'}</small></div>
      <div class="gate">山门　<b id="hp"></b><span class="bar"><i id="meter"></i></span></div>
      <div class="count"><small>余掷</small><b id="left"></b></div></header>
      <div id="hint"></div><div id="combo" role="status"></div>
      <footer><button id="swap" aria-label="交换下一件法宝"></button>
      <div class="relic" id="relic"><small>本次法宝</small><strong id="item"></strong></div>
      <button id="ult" class="action"></button></footer>`);
    el('pause').onclick = pause;
    el('swap').onclick = () => { if (!game.busy && !gesture) { swap(s); sync(); } };
    el('ult').onclick = () => { if (!game.busy && !gesture && ultReady(s)) { armed = !armed; sync(); } };
    sync();
  }

  function sync() {
    const s = game.state, next = nextItem(s), item = currentItem(s), obj = s.level.objective;
    const locked = game.busy || !!gesture;
    if (obj.type === 'fall') el('objective').textContent = '坠崖 ' + s.falls + ' / ' + obj.n;
    el('hp').textContent = Math.max(s.gate, 0) + '/' + s.gateMax;
    el('meter').style.width = Math.max(0, s.gate / s.gateMax * 100) + '%';
    el('left').textContent = String(Math.max(0, s.level.turnLimit - s.throws));
    el('item').textContent = ITEMS[item].name;
    const swapBtn = el('swap') as HTMLButtonElement;
    swapBtn.disabled = locked || !next || next === item;
    swapBtn.innerHTML = '<span>' + (next === item ? '下一件' : '交换 ⇄') + '</span>' + (next ? ITEMS[next].name : '—');
    const ult = el('ult') as HTMLButtonElement;
    ult.disabled = locked || !ultReady(s);
    ult.setAttribute('aria-pressed', String(armed));
    ult.innerHTML = '<small>' + (s.ultCd ? '冷却 ' + s.ultCd + ' 回合' : armed ? '已启用' : '绝 技') + '</small>' + GONGFA[s.gongfa].ult;
    hint();
  }

  function hint() {
    const h = el('hint');
    h.classList.toggle('aiming', !!gesture);
    el('relic').hidden = !!gesture;
    if (game.busy) h.textContent = '';
    else if (gesture?.cancel) h.textContent = '松手取消';
    else if (gesture?.target != null) h.textContent = ['左切', '正撞', '右切'][gesture.cut + 1] + '\n下滑取消';
    else if (gesture) h.textContent = '松手掷出\n下滑取消';
    else if (armed) h.textContent = GONGFA[game.state.gongfa].ultDesc;
    else if (game.state.throws) h.textContent = '';
    else h.textContent = mode === 'tap' ? '按住妖怪，左右滑动选碰点' : '向上拖动瞄准，松手掷出';
  }

  function pause() {
    const item = ITEMS[currentItem(game.state)];
    show('pause', `<div class="veil"><div class="sheet"><h2>稍歇片刻</h2>
      <p>${item.name} · ${item.desc}</p>
      <button class="action" id="resume">继续</button>
      <button class="plain" id="mode"></button>
      ${trialStage ? '' : '<button class="plain" id="restart">重新挑战</button>'}
      <button class="link" id="exit">${trialStage ? '放弃试炼' : '回到地图'}</button></div></div>`);
    const update = () => { el('mode').textContent = mode === 'tap' ? '切换为拖动瞄准' : '切换为点妖选位'; };
    update();
    el('mode').onclick = () => { mode = mode === 'tap' ? 'drag' : 'tap'; update(); };
    el('resume').onclick = play;
    if (!trialStage) el('restart').onclick = () => enter(stage);
    el('exit').onclick = () => { if (trialStage) trial?.abandon(); map(); };
  }

  function trialStep(step: TrialStep) {
    if (step.phase === 'stage') {
      game = new Battle(createGame(step.config));
      game.state.gateMax = step.gateMax;
      trialStage = step.stage + 1;
      armed = false;
      play();
    } else if (step.phase === 'draft') {
      show('draft', '<div class="veil"><div class="sheet" id="draft"><h2>三选一</h2></div></div>');
      step.offers.forEach(({ title, desc }, i) => {
        const button = document.createElement('button');
        button.textContent = title; button.className = 'plain';
        const detail = document.createElement('small');
        detail.textContent = desc;
        button.append(detail);
        button.onclick = () => trialStep(trial!.pick(i));
        el('draft').append(button);
      });
    } else if (step.phase === 'abandoned') map();
    else result(step.phase === 'won');
  }

  function result(win: boolean) {
    const s = game.state;
    if (win && !trialStage) cleared.add(stage);
    const advance = win && stage + 1 < stages.length && !trialStage;
    const leave = !!trialStage || (win && !advance);
    show('result', `<div class="veil"><div class="sheet">
      <h2>${win ? '大获全胜' : s.gate <= 0 ? '山门失守' : '掷数用尽'}</h2>
      <p>${trialStage ? '试炼第 ' + trialStage + ' 关' : stages[stage].name} · 山门 ${Math.max(0, s.gate)} / ${s.gateMax}</p>
      <div class="stats"><span><b>${s.throws}</b>出手</span><span><b>${s.kills}</b>除妖</span><span><b>${s.falls}</b>坠崖</span></div>
      <button class="action" id="continue">${advance ? '下一关' : leave ? '回到地图' : '再试一次'}</button>
      ${leave ? '' : '<button class="link" id="exit">回到地图</button>'}</div></div>`);
    el('continue').onclick = () => leave ? map() : enter(stage + Number(advance));
    if (!leave) el('exit').onclick = map;
  }

  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  };
  canvas.onpointerdown = e => {
    const p = pos(e);
    if (scene !== 'play' || e.button !== 0 || game.busy || gesture || p.y < 65 || p.y > 573) return;
    let id: number | undefined;
    if (mode === 'tap') {
      let best = 12;
      for (const m of game.state.mons) {
        const q = project(m.x, m.y);
        const d = Math.hypot(q.x - p.x, q.y - 7 - p.y) - m.r;
        if (d < best) { id = m.id; best = d; }
      }
      if (id == null) return;
    }
    gesture = new Gesture(e.pointerId, p, id);
    gesture.move(game.state, p, armed, e.timeStamp);
    canvas.setPointerCapture(e.pointerId);
    sync();
  };
  canvas.onpointermove = e => {
    if (gesture?.pointer !== e.pointerId) return;
    gesture.move(game.state, pos(e), armed, e.timeStamp);
    hint();
  };
  canvas.onpointerup = e => {
    if (gesture?.pointer !== e.pointerId) return;
    const angle = gesture.release();
    gesture = undefined;
    if (angle != null) { game.fire(angle, armed); armed = false; }
    sync();
  };
  canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (gesture?.pointer === e.pointerId) { gesture = undefined; sync(); }
  };
  document.onvisibilitychange = () => { if (document.hidden && scene === 'play') pause(); };
  return view.init(canvas, dt => {
    if (scene === 'play') {
      const busy = game.busy, walking = game.walking;
      game.tick(Math.min(0.25, dt));
      if (busy && !game.busy && game.state.result !== 'play') {
        if (trialStage) trialStep(trial!.finish(game.state));
        else result(game.state.result === 'win');
      } else {
        if (walking !== game.walking) sync();
        const message = gesture || !game.messageTime ? '' : game.damage ? '山门 −' + game.damage : game.combo >= 2 ? '一掷 ' + game.combo + ' 妖' : '';
        if (el('combo').textContent !== message) el('combo').textContent = message;
      }
    }
    if (scene === 'result' || scene === 'draft') game.tick(dt);
    if (scene !== 'pause') time += dt;
    view.draw(scene, time, game, gesture);
    const status = [scene, stage + 1, game.busy ? 'busy' : 'ready', game.state.throws, game.state.falls, game.state.result, gesture?.line?.fate ?? ''].join('/');
    if (main.dataset.status !== status) main.dataset.status = status;
  }).then(title);
}

declare global { interface Window { v5Trial?: TrialPort } }
start(window.v5Trial).catch(error => {
  ui.textContent = '画面初始化失败，请启用 WebGL 并刷新页面';
  console.error(error);
});
