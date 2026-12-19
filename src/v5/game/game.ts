import { COPY, rewards } from '../content/copy.js';
import { createGame, currentItem, ITEMS, swap, ultReady, type LevelDef } from '../core/index.js';
import {
  createTrial, dailyChallenge, dailyConfig, dateKey, loadProfile, loadoutRules, outcomeFromState, prepareLevel,
  recordDaily, recordLevel, saveProfile, settleTrial, stageConfig, trialApply, trialView, type DailyChallenge,
  type PlayConfig, type TrialRun,
} from '../meta/index.js';
import type { LogicalPointer } from '../platform/types.js';
import type { GameHandle, PlatformV5, WorkerLike } from '../platform/types-v5.js';
import { View } from '../render/view.js';
import { CONTENT_CHAPTERS } from '../tools/content.gen.js';
import { fullLine, type AimRequest, type Line } from './aim.js';
import { Battle, depth, Gesture, unproject, type Contact, type Mode } from './battle.js';
import { battleHud } from './battle-view.js';
import { campaign, startGame as createStage } from './chapter.js';
import { ceramic, ink, rule, text } from './components/index.js';
import { C } from './components/theme.js';
import { feedback } from './feedback.js';
import { makeStage } from './layout.js';
import { lessonFor } from './onboarding.js';
import { screens, type Scene, type Summary } from './screens.js';

export function startGame(platform: PlatformV5): GameHandle {
  const ui = COPY.ui, view = new View(), { screen } = view, { root } = screen;
  const data = campaign(CONTENT_CHAPTERS[0]), { chapter, chapters, book, notes } = data;
  const { storage } = platform;
  const loaded = loadProfile(storage), profile = loaded.profile;
  let unsaved = loaded.issue === 'storage' || loaded.readOnly;
  let snapSaveFailed = false;
  function save() { unsaved = loaded.readOnly || !saveProfile(storage, profile) || snapSaveFailed; }

  let scene: Scene = 'title', stage = 0, time = 0, mode: Mode = profile.settings.aim === 'B' ? 'tap' : 'drag';
  // 旧存档的 A+2 是自动写入的默认值。新开关只在玩家主动开启后生效。
  const snapKey = 'v5.aim.snap';
  let snap = false;
  try { snap = storage.get(snapKey) === '1'; } catch { /* 本次使用默认设置 */ }
  let game = new Battle(createGame({ level: book[chapter.levels[0]], seed: 1 }));
  let armed = false, gesture: Gesture | undefined;
  let trial: TrialRun | undefined, daily: DailyChallenge | undefined;
  let config: PlayConfig;
  const audio = feedback(platform, profile.settings);
  let worker: WorkerLike | null | undefined;
  let speed = 1, age = 0, ready = false;
  let pointer: number | undefined;
  let hud: ReturnType<typeof battleHud> | undefined;
  let summary: Summary | undefined;
  let layout = makeStage(platform.viewport());
  let sequence = 0, pending: Line | undefined, refined: Line | undefined;
  function request(q: AimRequest, line: Line) {
    pending = line;
    refined = undefined;
    if (worker) worker.postMessage({ ...q, id: ++sequence });
    else refined = fullLine(q);
  }
  function prepareWorker() {
    if (worker !== undefined) return;
    worker = platform.createWorker('preview');
    worker?.onMessage(({ id, line }: { id: number; line: Line }) => {
      if (id === sequence && gesture && gesture.line === pending) refined = line;
    });
  }

  const menu = screens(screen, view.atlas, profile, data, show, save, map, () => audio.play('tier2', 40));
  function show(next: Scene) {
    pointer = gesture = refined = pending = hud = undefined;
    sequence++;
    scene = next;
    age = 0;
    screen.clear();
    audio.music(scene);
    view.shakeStrength = profile.settings.shake / 2;
    view.warning.visible = unsaved && scene !== 'play';
  }
  function title() {
    menu.title(map, () => settings(false), () => { profile.settings.sfx = !profile.settings.sfx; save(); title(); });
  }
  function map() {
    trial = daily = undefined;
    menu.chapterMap(title, select, trialStart, dailyStart);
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
    menu.prepare(ui.daily, COPY.daily(d.key, best, d.tier), book[d.level],
      { fixed: d.artifacts, owned: [], slots: d.artifacts.length, min: 0, suggested: [] },
      () => { daily = d; enter(dailyConfig(d, book)); });
  }
  function trialStart() {
    const def = chapter.trial!;
    const rules = loadoutRules(profile, { ...book[chapter.levels[0]], items: [], loadout: undefined } as LevelDef);
    const slots = Math.min(rules.slots, def.pouchMax ?? 4);
    menu.prepare(ui.trial, COPY.trial(def.stages ?? 5), null,
      { ...rules, slots, min: Math.min(slots, rules.min), fixed: null, suggested: rules.suggested.slice(0, slots) }, loadout => {
        trial = createTrial(profile, chapter, book, { seed: Date.now(), loadout });
        enter(stageConfig(trial)!);
      });
  }
  function contact(f: Contact) {
    const sword = game.shot?.balls[0].item === 'sword';
    view.impact(f, sword);
    switch (f.k) {
      case 'hit': audio.play(sword ? 'sword' : 'hit', 18); break;
      case 'armor': case 'collapse': audio.play('greatsword', 83); break;
      case 'blocked': case 'crack': audio.play('clank', 24); break;
      case 'ring': audio.play('bell', 40); break;
      case 'boom': audio.play('fire', 48); break;
      case 'zap': audio.play('thunder', 35); break;
      case 'gate': audio.play('wall', 85); break;
      case 'fall': case 'hole': case 'slip': case 'hp': audio.play('kill', 12); break;
    }
  }
  function enter(cfg: PlayConfig) {
    prepareWorker();
    config = cfg;
    armed = false;
    game = new Battle(createStage(cfg), contact);
    view.reset();
    play();
  }
  function play() {
    show('play');
    const s = game.state;
    const title = trial ? ui.trialLabel + ' ' + (trial.stage + 1) + ' / ' + trial.stages.length
      : daily ? ui.daily : String(stage + 1).padStart(2, '0') + ' ' + s.level.name;
    const lesson = trial || daily ? undefined : lessonFor(s.level.id, !!profile.levels[s.level.id]?.stars);
    hud = battleHud(screen, view.atlas, game, title, lesson, mode, speed, () => settings(true),
      () => { speed = speed === 1 ? 1.5 : 1; play(); },
      () => { swap(s); audio.play('tooth', 10); hud?.sync(armed); },
      () => { if (ultReady(s)) { armed = !armed; hud?.sync(armed); } });
    hud.sync(armed);
  }

  function settings(paused: boolean) {
    show(paused ? 'pause' : 'settings');
    if (paused) root.addChild(ink().rect(0, 0, 393, 659).fill({ color: '#0b2530', alpha: .56 }));
    else menu.backdrop('bg-map', .46);
    const top = paused ? 47 : 130;
    ceramic(root, { x: 20, y: top, w: 353, h: paused ? 565 : 397 }, 'teal');
    rule(root, 196.5, top + 40, 55, 130);
    text(root, paused ? ui.pause : ui.settings, 196.5, top + 38, 29, C.gold);
    if (paused) {
      const item = ITEMS[currentItem(game.state)];
      text(root, item.name + ' · ' + item.desc, 196.5, 157, 14, C.paper, 303, false, false, 301);
      if (trial?.xinfa.length) text(root, ui.xinfa + ' · ' + trialView(trial).xinfa.map(x => x.name).join('、'), 196.5, 220, 14, C.gold, 304);
    }
    const row = (i: number, half?: number) => ({
      x: half == null ? 57 : 46 + half * 155, y: (paused ? 246 : 229) + i * 59, w: half == null ? 279 : 146, h: 47,
    });
    const prefs = profile.settings;
    function update() { save(); settings(paused); }
    screen.button('resume', paused ? ui.resume : ui.back, row(0), paused ? play : title, true);
    screen.button('mode', mode === 'tap' ? ui.tap : ui.drag, row(1, 0), () => {
      mode = mode === 'tap' ? 'drag' : 'tap';
      prefs.aim = mode === 'tap' ? 'B' : snap ? 'A+2' : 'A';
      update();
    });
    screen.button('snap', ui.snap + ' · ' + (snap ? ui.on : ui.off), row(1, 1), () => {
      snap = !snap;
      try { storage.set(snapKey, snap ? '1' : '0'); snapSaveFailed = false; } catch { snapSaveFailed = true; }
      prefs.aim = snap ? 'A+2' : 'A';
      update();
    }, false, mode === 'tap', snap);
    screen.button('sound', ui.sound + ' · ' + (prefs.sfx ? ui.on : ui.off), row(2, 0), () => {
      prefs.sfx = !prefs.sfx; update();
    }, false, false, prefs.sfx);
    screen.button('shake', ui.vibration[prefs.shake], row(2, 1), () => {
      prefs.shake = prefs.shake === 2 ? 0 : prefs.shake === 1 ? 2 : 1;
      audio.play('tooth', 40); update();
    });
    if (!paused) return;
    if (!trial) screen.button('restart', ui.restart, row(3), () => enter(config));
    screen.button('exit', trial ? ui.abandon : ui.exit, row(trial ? 3 : 4), () => {
      if (!trial) return map();
      trialApply(trial, { t: 'abandon' });
      trialResult(trial);
    });
  }
  function result(r: Summary) {
    summary = r;
    menu.result(r);
    audio.play(r.won ? 'clear' : 'drum', r.won ? 40 : 25);
  }
  function trialResult(run: TrialRun) {
    const r = settleTrial(profile, run);
    save();
    const sum = (key: 'kills' | 'throws' | 'falls') => run.results.reduce((n, v) => n + v[key], 0);
    result({ title: r.won ? ui.trialWin : ui.trialEnd, subtitle: COPY.cleared(r.depth, run.stages.length), won: r.won,
      detail: rewards(r.reward), score: null, action: ui.exit, next: map, stats: { throws: sum('throws'), kills: sum('kills'), falls: sum('falls') } });
  }
  function finish() {
    const s = game.state, outcome = outcomeFromState(s)!;
    if (trial) {
      const run = trial;
      trialApply(run, { t: 'stage', outcome });
      if (run.phase !== 'draft') return trialResult(run);
      audio.play('clear', 40);
      return menu.draft(trialView(run), i => {
        const r = trialApply(run, i === undefined ? { t: 'skip' } : { t: 'pick', i });
        if (r.ok) enter(stageConfig(run)!);
      });
    }
    const won = s.result === 'win', title = won ? ui.win : s.gate <= 0 ? ui.loss : ui.empty;
    if (daily) {
      const r = recordDaily(profile, daily.key, s.level, outcome);
      save();
      return result({ won, title, subtitle: COPY.streak(r.streak), detail: COPY.score(r.score, r.best),
        score: r.stars, action: ui.again, next: dailyStart, stats: s });
    }
    const r = recordLevel(profile, chapters, chapter.id, s.level, outcome);
    save();
    const advance = won && stage + 1 < chapter.levels.length;
    result({ won, title, subtitle: s.level.name + ' · ' + ui.hp + ' ' + Math.max(0, s.gate) + ' / ' + s.gateMax,
      detail: [rewards(r.reward), r.unlocked.trials.length ? ui.unlocked : ''].filter(Boolean).join(' · '),
      score: r.stars, action: advance ? ui.nextLevel : won ? ui.trial : ui.reselect, stats: s,
      next: advance ? () => select(stage + 1) : won ? trialStart : () => select(stage) });
  }
  function cancel() {
    pointer = gesture = undefined;
    screen.release();
    hud?.sync(armed);
  }
  function input(e: LogicalPointer) {
    if (!ready || (pointer != null && pointer !== e.id)) return;
    const p = { x: (e.x - layout.safe.x) / layout.scale, y: (e.y - layout.safe.y) / layout.scale };
    if (e.phase === 'down') {
      platform.audio.unlock();
      pointer = e.id;
      const dial = mode === 'drag' && Math.hypot(p.x - 55, p.y - 600) <= 50;
      if (screen.press(p) || scene !== 'play' || game.busy || gesture || p.y < 65 || (p.y > 573 && !dial) || p.x < 0 || p.x > 393) return;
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
      gesture = new Gesture(e.id, p, id);
      hud?.sync(armed, gesture);
      return;
    }
    if (pointer !== e.id) return;
    if (e.phase === 'cancel') return cancel();
    gesture?.move(p);
    if (e.phase !== 'up') return;
    pointer = undefined;
    if (!gesture) {
      const action = screen.release(p);
      if (action) { audio.play('tap', 10); action(); }
      return;
    }
    const angle = gesture.release(game.state);
    gesture = undefined;
    if (angle != null) {
      game.fire(angle, armed);
      audio.play(armed ? 'ultimate' : 'seal', armed ? 85 : 20);
      armed = false;
    }
    hud?.sync(armed);
  }

  function frame(dt: number) {
    if (!ready) return;
    if (scene === 'play') {
      if (gesture) {
        const { cancel, cut } = gesture;
        const armor = !!gesture.line?.brokenShields?.length;
        gesture.frame(game.state, performance.now(), armed, snap, request);
        if (refined && gesture.line === pending) gesture.line = refined;
        refined = undefined;
        if (cancel !== gesture.cancel || cut !== gesture.cut || armor !== !!gesture.line?.brokenShields?.length) {
          hud?.hint(armed, gesture);
          view.invalidate();
        }
      }
      const busy = game.busy, walking = game.walking;
      if (!gesture) game.tick(dt * speed);
      if (busy && !game.busy && game.state.result !== 'play') finish();
      else if (walking !== game.walking) hud?.sync(armed);
    }
    if (scene !== 'pause') time += dt;
    age += dt;
    screen.animate?.(age, dt);
    view.draw(scene, time, scene === 'play' ? dt * speed : 0, game, gesture);
  }
  const init = view.init(platform, frame).then(() => {
    layout = makeStage(platform.viewport());
    platform.onViewportChange(v => { layout = makeStage(v); cancel(); });
    platform.onPointer(() => layout, input);
    platform.onHide(() => { cancel(); if (scene === 'play') settings(true); });
    platform.onShow(() => audio.music(scene));
    title();
    ready = true;
  });
  return { init, debug: {
    get scene() { return ready ? scene : 'loading'; },
    get paused() { return scene === 'pause'; },
    get inputReady() { return ready; },
    get layout() {
      const { scale, safe } = layout;
      return { ...layout, buttons: screen.controls.map(({ id, x, y, w, h, disabled, pressed }) => ({
        id, x: safe.x + x * scale, y: safe.y + y * scale, w: w * scale, h: h * scale, disabled, pressed,
      })) };
    },
    get state() {
      return { item: ITEMS[currentItem(game.state)].name, hint: hud?.tip.text ?? '', hp: game.state.gate + '/' + game.state.gateMax,
        stars: summary?.score, speed, unsaved, armed, aim: gesture?.line?.angle, depth: trial?.stage };
    },
    get status() {
      return [scene, trial ? trial.stage + 1 : daily ? 0 : stage + 1, game.busy ? 'busy' : 'ready', game.state.throws,
        game.state.falls, game.state.result, gesture?.line?.fate ?? '', gesture?.line?.brokenShields?.length ? 'armor' : ''].join('/');
    },
  } };
}
