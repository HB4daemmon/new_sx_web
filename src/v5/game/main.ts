import { createGame, currentItem, GONGFA, H, ITEMS, nextItem, swap, ultReady, W } from '../core/index.js';
import {
  createTrial, dailyChallenge, dailyConfig, dateKey, loadProfile, loadoutRules, outcomeFromState, prepareLevel,
  recordDaily, recordLevel, saveProfile, settleTrial, stageConfig, trialApply, trialView, type DailyChallenge,
  type PlayConfig, type TrialRun,
} from '../meta/index.js';
import { View } from '../render/view.js';
import { Battle, depth, Gesture, unproject, type Mode } from './battle.js';
import type { AimRequest, Line } from './aim.js';
import { campaign, goal, startGame, type ChapterSource } from './chapter.js';
import { el, menus, rewards, stars, type Scene } from './menus.js';

const ui = el('ui'), safe = el('safe');
const canvas = document.querySelector('canvas')!;
const main = document.querySelector('main')!;
const view = new View();

async function start() {
  const src: ChapterSource = await (await fetch('./chapter.json')).json();
  const data = campaign(src), { chapter, chapters, book, notes } = data;
  const storage = {
    get: (k: string) => localStorage.getItem(k),
    set: (k: string, v: string) => localStorage.setItem(k, v),
    remove: (k: string) => localStorage.removeItem(k),
  };
  const loaded = loadProfile(storage), profile = loaded.profile;
  let unsaved = loaded.issue === 'storage' || loaded.readOnly;
  function save() { unsaved = loaded.readOnly || !saveProfile(storage, profile); }

  let scene: Scene = 'title', stage = 0, time = 0, mode: Mode = profile.settings.aim === 'B' ? 'tap' : 'drag';
  // 旧存档的 A+2 是自动写入的默认值。新开关只在玩家主动开启后生效。
  const snapKey = 'v5.aim.snap';
  let snap = false;
  try { snap = storage.get(snapKey) === '1'; } catch { /* 本次使用默认设置 */ }
  let game = new Battle(createGame({ level: book[chapter.levels[0]], seed: 1 }));
  let armed = false, gesture: Gesture | undefined;
  let trial: TrialRun | undefined, daily: DailyChallenge | undefined;
  let config: PlayConfig;
  const worker = new Worker(new URL('./preview.js', import.meta.url), { type: 'module' });
  let sequence = 0, pending: Line | undefined, refined: Line | undefined;
  function request(q: AimRequest, line: Line) {
    pending = line;
    refined = undefined;
    worker.postMessage({ ...q, id: ++sequence });
  }
  worker.onmessage = ({ data }: MessageEvent<{ id: number; line: Line }>) => {
    // 丢弃已改向、松手、暂停或换关的结果。
    if (data.id === sequence && gesture && gesture.line === pending) refined = data.line;
  };
  const menu = menus(profile, data, view.atlas, show, save, map);
  const fit = () => { main.style.transform = 'scale(' + Math.min(safe.clientWidth / W, safe.clientHeight / H) + ')'; };
  new ResizeObserver(fit).observe(safe);
  fit();

  function show(next: Scene, html: string) {
    gesture = undefined;
    scene = next;
    ui.dataset.scene = scene;
    ui.innerHTML = html + (unsaved && next !== 'play' ? '<div class="warning">本次进度仅在当前页面有效</div>' : '');
  }

  function title() {
    show('title', `<h1><span>一</span><span>掷</span><span>下</span><span>山</span></h1>
      <div class="seal">降妖</div>
      <button id="begin" class="action begin">开始闯关</button>
      <p class="sub">掷出法宝 · 守住山门</p>`);
    el('begin').onclick = map;
  }

  function map() {
    trial = daily = undefined;
    menu.map(title, select, trialStart, dailyStart);
  }

  function select(i: number) {
    stage = i;
    const lv = book[chapter.levels[i]], note = notes.get(lv.id);
    menu.prepare(lv.name, note?.hint ?? '', lv, loadoutRules(profile, lv), ids => {
      const result = prepareLevel(profile, lv, ids, note?.seed ?? (i + 1));
      if (result.ok) { save(); enter(result.config); }
    });
  }

  function dailyStart() {
    const d = dailyChallenge(dateKey(new Date()), book);
    const best = profile.daily.records[d.key]?.score ?? 0;
    const lv = book[d.level];
    menu.prepare('每日一关', d.key + ' · 最佳 ' + best + ' 分 · 法宝均为 ' + d.tier + ' 阶', lv,
      { fixed: d.artifacts, owned: [], slots: d.artifacts.length, min: 0, suggested: [] },
      () => { daily = d; enter(dailyConfig(d, book)); });
  }

  function trialStart() {
    const def = chapter.trial!;
    menu.prepare('章末试炼', '连闯 ' + (def.stages ?? 5) + ' 关，山门耐久跨关保留。每关获胜后选一种增益，直到最后一关。', null,
      menu.trialRules(), loadout => {
        trial = createTrial(profile, chapter, book, { seed: Date.now(), loadout });
        enter(stageConfig(trial)!);
      });
  }

  function enter(cfg: PlayConfig) {
    config = cfg;
    armed = false;
    game = new Battle(startGame(cfg));
    play();
  }

  function label() {
    if (trial) return '试炼 ' + (trial.stage + 1) + ' / ' + trial.stages.length;
    return daily ? '每日一关' : String(stage + 1).padStart(2, '0') + ' ' + game.state.level.name;
  }
  function play() {
    const s = game.state;
    show('play', `<header>
      <button class="round" id="pause" aria-label="暂停">Ⅱ</button>
      <div class="stage"><strong>${label()}</strong>
        <small id="objective">${goal(s.level)}</small></div>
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
    const s = game.state, next = nextItem(s), item = currentItem(s);
    const obj: { type: string; n?: number } = s.level.objective;
    if (obj.type === 'kill') el('objective').textContent = '除妖 ' + s.kills + ' / ' + obj.n;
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
    else if (!game.state.throws && game.state.level.id === 'c1-03') h.textContent = '用乌鸦撞石傀，能破甲';
    else if (game.state.throws || trial || daily || stage > 0) h.textContent = '';
    else h.textContent = mode === 'tap' && game.state.mons.some(m => !m.under) ? '按住妖怪，左右滑动选碰点' : '向上拖动瞄准，松手掷出';
  }

  function pause() {
    const item = ITEMS[currentItem(game.state)];
    show('pause', `<div class="veil"><div class="sheet"><h2>稍歇片刻</h2>
      <p>${item.name} · ${item.desc}</p>
      ${trial?.xinfa.length ? '<p>心法 · ' + trialView(trial).xinfa.map(x => x.name).join('、') + '</p>' : ''}
      <button class="action" id="resume">继续</button>
      <button class="plain" id="mode"></button>
      <button class="plain" id="snap"></button>
      ${trial ? '' : '<button class="plain" id="restart">重新挑战</button>'}
      <button class="link" id="exit">${trial ? '放弃试炼' : '回到地图'}</button></div></div>`);
    const update = () => {
      el('mode').textContent = mode === 'tap' ? '切换为拖动瞄准' : '切换为点妖选位';
      el('snap').textContent = '拖动软吸附 · ' + (snap ? '开' : '关');
      el('snap').setAttribute('aria-pressed', String(snap));
      el('snap').hidden = mode === 'tap';
    };
    el('snap').onclick = () => {
      snap = !snap;
      try { storage.set(snapKey, snap ? '1' : '0'); } catch { unsaved = true; }
      profile.settings.aim = snap ? 'A+2' : 'A';
      save(); update();
    };
    update();
    el('mode').onclick = () => { mode = mode === 'tap' ? 'drag' : 'tap'; profile.settings.aim = mode === 'tap' ? 'B' : snap ? 'A+2' : 'A'; save(); update(); };
    el('resume').onclick = play;
    if (!trial) el('restart').onclick = () => enter(config);
    el('exit').onclick = () => {
      if (!trial) return map();
      trialApply(trial, { t: 'abandon' });
      trialResult(trial);
    };
  }

  function draft(run: TrialRun) {
    const v = trialView(run);
    show('draft', `<div class="veil"><div class="sheet" id="draft">
      <h2>三选一</h2><p>已过 ${v.depth} / ${v.stages} 关 · 山门 ${v.gate} / ${v.gateMax}</p>
      ${v.offers.map((o, i) => `<button class="plain" id="offer-${i}">${o.title}<small>${o.desc}</small></button>`).join('')}
      <button id="skip" class="link">跳过，进入下一关</button></div></div>`);
    function choose(i?: number) {
      const r = trialApply(run, i === undefined ? { t: 'skip' } : { t: 'pick', i });
      if (r.ok) enter(stageConfig(run)!);
    }
    v.offers.forEach((_, i) => el('offer-' + i).onclick = () => choose(i));
    el('skip').onclick = () => choose();
  }

  function trialResult(run: TrialRun) {
    const result = settleTrial(profile, run);
    save();
    const sum = (key: 'kills' | 'throws' | 'falls') => run.results.reduce((n, r) => n + r[key], 0);
    summary(result.won ? '试炼圆满' : '试炼结束', '通过 ' + result.depth + ' / ' + run.stages.length + ' 关',
      rewards(result.reward), null, '回到地图', map, { throws: sum('throws'), kills: sum('kills'), falls: sum('falls') });
  }

  function finish() {
    const s = game.state, outcome = outcomeFromState(s)!;
    if (trial) {
      trialApply(trial, { t: 'stage', outcome });
      return trial.phase === 'draft' ? draft(trial) : trialResult(trial);
    }
    const win = s.result === 'win', title = win ? '大获全胜' : s.gate <= 0 ? '山门失守' : '掷数用尽';
    if (daily) {
      const r = recordDaily(profile, daily.key, s.level, outcome);
      save();
      return summary(title, '每日一关 · 连续 ' + r.streak + ' 天', '本次 ' + r.score + ' 分 · 最佳 ' + r.best + ' 分',
        r.stars, '再次挑战', dailyStart);
    }
    const r = recordLevel(profile, chapters, chapter.id, s.level, outcome);
    save();
    const advance = win && stage + 1 < chapter.levels.length;
    summary(title, s.level.name + ' · 山门 ' + Math.max(0, s.gate) + ' / ' + s.gateMax,
      [rewards(r.reward), r.unlocked.trials.length ? '章末试炼已解锁' : ''].filter(Boolean).join(' · '),
      r.stars, advance ? '下一关' : win ? '章末试炼' : '重新选带',
      advance ? () => select(stage + 1) : win ? trialStart : () => select(stage));
  }

  function summary(title: string, subtitle: string, detail: string, score: number | null, action: string, next: () => void,
    s: { throws: number; kills: number; falls: number } = game.state) {
    show('result', `<div class="veil"><div class="sheet">
      <h2>${title}</h2>${score === null ? '' : '<div id="stars">' + stars(score) + '</div>'}
      <p>${subtitle}</p>
      <div class="stats"><span><b>${s.throws}</b>出手</span><span><b>${s.kills}</b>除妖</span><span><b>${s.falls}</b>坠崖</span></div>
      <strong id="reward">${detail}</strong>
      <button class="action" id="continue">${action}</button>
      ${next === map ? '' : '<button class="link" id="exit">回到地图</button>'}</div></div>`);
    el('continue').onclick = next;
    if (next !== map) el('exit').onclick = map;
  }

  let rect: DOMRect;
  const pos = (e: PointerEvent) => {
    const r = rect;
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  };
  canvas.onpointerdown = e => {
    rect = canvas.getBoundingClientRect();
    const p = pos(e);
    if (scene !== 'play' || e.button !== 0 || game.busy || gesture || p.y < 65 || p.y > 573) return;
    let id: number | undefined;
    if (mode === 'tap') {
      const q = unproject(p.x, p.y + 7);
      let best = 13;
      for (const m of game.state.mons) {
        if (m.under) continue;
        const d = Math.hypot(q.x - m.x, q.y - m.y) * depth(m.y) - 0.4 * game.state.grid.cw * depth(m.y);
        if (d < best) { id = m.id; best = d; }
      }
      if (id == null && game.state.mons.some(m => !m.under)) return;
    }
    gesture = new Gesture(e.pointerId, p, id);
    canvas.setPointerCapture(e.pointerId);
    sync();
  };
  canvas.onpointermove = e => {
    if (gesture?.pointer !== e.pointerId) return;
    gesture.move(pos(e));
  };
  canvas.onpointerup = e => {
    if (gesture?.pointer !== e.pointerId) return;
    gesture.move(pos(e));
    const angle = gesture.release(game.state);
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
      if (gesture) {
        const { cancel, cut } = gesture;
        gesture.frame(game.state, performance.now(), armed, snap, request);
        // 同一帧展示吸附角并允许按它出手，避免松手瞬间被未显示的预演改向。
        if (refined && gesture.line === pending) gesture.line = refined;
        refined = undefined;
        if (cancel !== gesture.cancel || cut !== gesture.cut) hint();
      }
      const busy = game.busy, walking = game.walking;
      game.tick(Math.min(0.25, dt));
      if (busy && !game.busy && game.state.result !== 'play') {
        finish();
      } else {
        if (walking !== game.walking) sync();
        const message = gesture || !game.messageTime ? '' : game.damage ? '山门 −' + game.damage : game.combo >= 2 ? '一掷 ' + game.combo + ' 妖' : '';
        if (el('combo').textContent !== message) el('combo').textContent = message;
      }
    }
    if (scene === 'result' || scene === 'draft') game.tick(dt);
    if (scene !== 'pause') time += dt;
    view.draw(scene, time, game, gesture);
    const status = [scene, trial ? trial.stage + 1 : daily ? 0 : stage + 1, game.busy ? 'busy' : 'ready', game.state.throws, game.state.falls, game.state.result, gesture?.line?.fate ?? '', gesture?.line?.brokenShields?.length ? 'armor' : ''].join('/');
    if (main.dataset.status !== status) main.dataset.status = status;
  }).then(title);
}

start().catch(error => {
  ui.textContent = '初始化失败，请检查游戏资源和 WebGL 后刷新';
  console.error(error);
});
