import { Application, BlurFilter, Container, Sprite, TickerPlugin, extensions, type WebGLRenderer } from 'pixi.js';
import 'pixi.js/text';
import 'pixi.js/graphics';
import 'pixi.js/filters';
import type { RunEvent, RunCommand } from '../core/run.js';
import { BAG_ART_MAX, RUN_SAVE_KEY, Run } from '../core/run.js';
import { ART_IDS, ENEMY_IDS, RELIC_IDS, type BodyId, type StarterArtId } from '../core/ids.js';
import { ART, PASSIVE_FORBIDDEN_MODS } from '../core/content.js';
import { createSlots, SLOT_INDICES, WHEEL_PHYSICS, slotCap, tierStep, type SlotIndex } from '../core/slots.js';
import { FRAME_MS } from '../core/clock.js';
import type { LogicalPointer, PlatformAdapter, Sound, Viewport } from '../platform/types.js';
import { loadAtlas, type SceneAtlas } from '../render/atlas.js';
import { C, M, T } from '../ui/theme.js';
import { FIRM_PRESS, WheelGesture, turnTo } from './gesture.js';
import { BattleView } from './battle-view.js';
import { CLAY_ACTIVE_MONSTER_FRAMES, clayBaseFrame } from './clay-motion.js';
import { CLAY_IMPACT_FRAMES } from '../render/clay-impact.js';
import { MATERIALS, useMaterials, bubble, button, card, cardDetailRect, contains, image, label, panel, rule, PressFace, pop, sweepLight, type Box, type Point, ink } from './components/index.js';
import { COPY, format, offerFace, shareRows } from './copy.js';
import { loadoutOf } from '../core/sets.js';
import { makeStage, type Stage } from './layout.js';
import {
  battleHud, daoBoard, daoHud, daoReport, DAO_TEXT, eventScreen, hud, lotScreen, realmScreen, routeMap, routeWheel, screenBackdrop,
  settlementScreen, shareStrip, starterScreen, titleScene, type Stats,
} from './screens.js';
import { DaoRun } from '../core/dao-run.js';
import type { DaoEntry } from '../core/dao.js';
import { WheelView, type WheelGeometry } from './wheel.js';
import { TuneDraft } from './tune.js';
import { artBook, artEntry, bagEntry, bagTray, offerEntry, showDetail, tuneLayout, tuneRows, type Entry } from './loadout.js';
import type { mountWorkbench } from './workbench.js';

extensions.add(TickerPlugin);
type Scene = Run['state']['phase'] | 'loading' | 'title' | 'realm' | 'tune';
type Button = Box & { id: string; action: () => void; face: PressFace };
type Drag =
  | WheelGesture
  | { kind: 'card'; index: number }
  | { kind: 'slot'; index: SlotIndex }
  | { kind: 'book'; offset: number }
  | { kind: 'tap' };
type Pointer = {
  id: number; start: Point; at: Point; started: number; moved: boolean; drag: Drag; generation: number;
  /** Travel (px) before this press becomes a drag; defaults to the core's takeover distance. */
  slop?: number;
  inspect?: SlotIndex;
  held?: (offset: number) => void;
};
type TargetList = ReturnType<typeof routeMap>['nodes'];

const SETTINGS = 'v4b.sound';
const SPEED_SETTINGS = 'v4b.speed';
const FX_SETTINGS = 'v4b.effects';
const backgroundForAct = ['bg-dusk', 'bg-cave', 'bg-peak'] as const;
const STATS = 'v4b.presentation-stats';
const SOUND_FILE = 'assets/tap.wav';
const CUES: Record<Sound, string> = {
  tap: '0,0.095', tooth: '0.105,0.143', hit: '0.153,0.288', seal: '0.298,0.543',
  ultimate: '0.553,1.013', clear: '1.023,1.353', sword: '1.363,1.483', fire: '1.493,1.793',
  thunder: '1.803,2.223', bell: '2.233,2.653', greatsword: '2.663,3.143', kill: '3.153,3.303',
  orb: '3.313,3.413', tier1: '3.423,3.673', tier2: '3.683,3.933', tier3: '3.943,4.263',
  ready: '4.273,4.573', bead: '4.583,4.653', wall: '4.663,4.923', drum: '4.933,5.223',
  clank: '5.233,5.353',
};
const SOUND_GAP: Partial<Record<Sound, number>> = {
  wall: 160, clank: 70, hit: 35, sword: 55, fire: 150, bell: 150, thunder: 100, greatsword: 160, kill: 45, orb: 400, bead: 115, tier1: 170, tier2: 170, tier3: 170, ready: 400,
};
const WHEEL_ART = ['fx-light', 'ic-dantian', ...ART_IDS.map(id => `ic-${id}`)];
const RELIC_ART = RELIC_IDS.map(id => `rl-${id}`);
const ENEMY_ART = ENEMY_IDS.map(clayBaseFrame);
const BATTLE_ART = [
  ...WHEEL_ART, ...RELIC_ART, ...ENEMY_ART,
  'bg-dusk', 'bg-cave', 'bg-peak', 'hero', 'hero-cut', 'fx-cloud', 'prize', 'realm-jade', 'realm-gold',
];
const artFor: Record<Exclude<Scene, 'loading'>, string[]> = {
  starter: ['bg-map', ...WHEEL_ART],
  title: ['bg-cover', 'title-ink'], lot: ['bg-map', ...WHEEL_ART, ...RELIC_ART], map: ['bg-map', 'fx-cloud', ...WHEEL_ART, ...RELIC_ART, ...ENEMY_ART],
  battle: BATTLE_ART, offer: BATTLE_ART, realm: BATTLE_ART,
  event: ['bg-map', 'fx-cloud', 'ui-ingot', ...WHEEL_ART, ...RELIC_ART],
  tune: ['bg-map', ...WHEEL_ART, ...RELIC_ART], settlement: ['bg-peak', 'end-victory', 'end-defeat', ...WHEEL_ART, ...RELIC_ART],
};
function prefersReducedMotion() {
  try {
    const host = globalThis as { matchMedia?: (query: string) => { matches: boolean } };
    return typeof host.matchMedia === 'function' && host.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}
const CLAY_WHEEL = ['ui-clay-wheel', 'ui-socket', 'ui-active', 'ui-center', 'ui-tier'];
function sceneArt(scene: Exclude<Scene, 'loading'>) {
  const ids = new Set(artFor[scene]);
  for (const material of MATERIALS) ids.add('mat-' + material);
  if (combatScene(scene) || scene === 'event' || scene === 'map') {
    for (const id of CLAY_WHEEL) ids.add(id);
  }
  if (combatScene(scene)) {
    ids.add('fx-sword');
    for (const id of CLAY_ACTIVE_MONSTER_FRAMES) ids.add(id);
    for (const id of CLAY_IMPACT_FRAMES) ids.add(id);
  }
  if (combatScene(scene) || scene === 'map') ids.add('ui-ingot');
  if (scene === 'lot') ids.add('ui-cup');
  if (scene === 'lot' || scene === 'starter') ids.add('ui-slip');
  return ids;
}

const maxDistance = WHEEL_PHYSICS.DRAG_TAKEOVER_PX;
const HOLD_MS = 350;
/** In battle a held finger is usually waiting on a seal, so the detail card takes longer to appear. */
const BATTLE_HOLD_MS = 500;
/** A tap on a seal that the next pulse fills is held this long (ms) and cast the moment it is ready. */
const CAST_BUFFER_MS = 300;
/** Music stays ducked this long (ms) under an ultimate's cut-in. */
const ULT_DUCK_MS = 700;
/** Seconds after a scene appears during which new presses are ignored (multi-tap fall-through guard). */
const SCENE_GRACE = .22;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const within = (a: Point, b: Point, radius: number) => Math.hypot(a.x - b.x, a.y - b.y) <= radius;
const combatScene = (scene: Scene) => scene === 'battle' || scene === 'offer' || scene === 'realm';
const FRAME_MICROS = FRAME_MS * 1000;
const emptyStats = () => ({ kills: 0, combo: 0, casts: 0, dantian: 0 });
const validStats = (value: unknown): value is ReturnType<typeof emptyStats> =>
  !!value && typeof value === 'object' && (['kills', 'combo', 'casts', 'dantian'] as const).every(key => {
    const n = (value as Record<string, unknown>)[key];
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  });

export function startGame(platform: PlatformAdapter, wechat = false, mount?: typeof mountWorkbench) {
  const app = new Application<WebGLRenderer>();
  const viewportLayer = new Container();
  const viewportClip = ink();
  const spill = new Container();
  const backdrop = new Container();
  const content = new Container();
  const overlay = new Container();
  const hover = new Container();
  let press: { face: PressFace; age: number; releasing: boolean } | undefined;
  let modalAge = 1;
  let detailAge = 1;
  let cardFaces: PressFace[] = [];
  let stage = makeStage(platform.viewport());
  let run: Run | null = null;
  const readOnlyStorage = () => { try { return Run.isProfileReadOnly(platform.storage); } catch { return false; } };
  const safeResume = () => { try { return Run.resume(platform.storage); } catch (error) { console.warn('save not readable', error); return null; } };
  let resumable = safeResume();
  let atlas: SceneAtlas | undefined;
  let generation = 0;
  let scene: Scene = 'loading';
  let intended: Scene = 'title';
  let battleView: BattleView | undefined;
  let wheelView: WheelView | undefined;
  let wheel: WheelGeometry | undefined;
  let hudUpdate: ((dt: number) => void) | undefined;
  let updateMotion: ((age: number) => void) | undefined;
  let nodes: TargetList = [];
  let cards: Box[] = [];
  let buttons: Button[] = [];
  let pauseButtons: Button[] = [];
  let sheet: ReturnType<typeof settlementScreen> | undefined;
  let pointer: Pointer | undefined;
  let paused = false;
  let pausePage: 'menu' | 'book' | 'settings' | 'board' = 'menu';
  let book: ReturnType<typeof artBook> | undefined;
  let bookOffset = 0;
  let visible = true;
  let muted = (() => { try { return platform.storage.get(SETTINGS) === '0'; } catch { return false; } })();
  let simple = (() => {
    try { return (platform.storage.get(FX_SETTINGS) ?? (platform.lowEnd ? 'simple' : 'standard')) === 'simple'; }
    catch { return !!platform.lowEnd; }
  })();
  const resolution = () => Math.min(simple || platform.lowEnd ? 2 : 3, platform.devicePixelRatio);
  const renderWidth = () => stage.logicalWidth + stage.inset * 2;
  let ready = false;
  let age = 0;
  let lift = 0;
  let timeScale = 1;
  /** Player battle speed (1× / 1.5×): scales how much wall time feeds the fixed 10 ms simulation, never the step. */
  let playSpeed = (() => { try { return platform.storage.get(SPEED_SETTINGS) === '1.5' ? 1.5 : 1; } catch { return 1; } })();
  /** 问道试剑: the cleared expedition it started from, and the recorded result of the latest attempt. */
  let daoSource: Run | null = null;
  let daoEntry: DaoEntry | null = null;
  let daoResult: { place: number; record: boolean } | null = null;
  let holdPresentation = false;
  const soundAt = new Map<Sound, number>();
  let vibrationAt = -Infinity;
  let vibrationMs = 0;
  let eventSlot: SlotIndex = 0;
  let eventSlotPinned = false;
  let selectedCard: number | null = null;
  let selectedStarter: StarterArtId | null = null;
  // 道体在择器页选：本次会话记住上一趟用的，peek 是正在看说明的那一格（可以是没解锁的）。
  let selectedBody: BodyId = 'sanxiu';
  let peekBody: BodyId = 'sanxiu';
  let detailModal: ((offset: number) => void) | null = null;
  let detailOffset = 0;
  let tune: TuneDraft | undefined;
  let rows: ReturnType<typeof tuneRows> = [];
  let bagPage = 0;
  let tuneMotion: { left: SlotIndex; right: SlotIndex; start: number } | undefined;
  let lastDantian = -Infinity; // performance.now() of the last accepted dantian tap
  /** A buffered tap on a seal that is one pulse short of full. */
  let pendingCast: { slot: SlotIndex; until: number; generation: number } | undefined;
  /** Each slot's charge at the last render frame and the size of its latest gain: predicts what the next pulse brings. */
  const chargeSeen = [0, 0, 0, 0, 0];
  const chargeGain = [0, 0, 0, 0, 0];
  let chargeWheel: object | undefined;
  let confirmStart = false;
  let notice: string | null = null;
  let noticeUntil = 0;
  let seedConsumed = false;
  const debugEnabled = platform.launchQuery().debug === '1';
  let lotRevealed = false;
  let revealedAt = -1;
  let stats = emptyStats();
  const streak = { combo: 0, lastKill: -1000 };
  /** This session's latest profile: carried across the title screen even when it could not be saved. */
  let sessionProfile: Run['profile'] | undefined;
  /** A run kept in memory at the title because its latest boundary is not on disk. */
  let heldRun: Run | null = null;
  /** The last run stopped saving because another session holds newer progress (title banner). */
  let sessionDetached = false;
  let lastVoidedMilli = 0;
  let frameDraws = 0;
  let measuredDraws = 0;
  let busyDraws = 0;
  let waveDraws = 0;
  let slowRemaining = 0;
  let afterBattle: Exclude<Scene, 'loading'> = 'offer';
  let loadFailed: Exclude<Scene, 'loading'> | null = null;
  /** Wall-clock microseconds owed to the battle simulation, spread over render frames (never dropped mid-battle). */
  let simBacklog = 0;
  let simResidue = 0;
  /** Hit-stop debt in microseconds. It starts after the exact sim frame whose events asked for it, so the result
   *  depends only on elapsed wall time, never on how that time was split into render frames. */
  let simStall = 0;
  let stagedSlots = [...SLOT_INDICES];
  const swaps: { left: SlotIndex; right: SlotIndex }[] = [];

  // Keep the live expedition (including unsaved edits) separate from every in-memory trial.
  let restoreExpedition: (() => void) | undefined;
  const workbench = mount?.({
    get paused() { return paused; },
    pause,
    play(trial) {
      platform.audio.unlock();
      if (!restoreExpedition) {
        const previous = { run, stats, streak: { ...streak }, lastVoidedMilli, tune, bagPage, eventSlot, eventSlotPinned,
          selectedCard, stagedSlots, swaps: [...swaps], timeScale, holdPresentation };
        const destination = scene === 'battle' && !run?.battle ? afterBattle : scene === 'loading' ? 'title' : scene;
        restoreExpedition = () => {
          restoreExpedition = undefined;
          ({ run, stats, lastVoidedMilli, timeScale, holdPresentation } = previous);
          Object.assign(streak, previous.streak);
          simBacklog = simResidue = simStall = 0;
          pause(destination === 'battle');
          void show(destination, () => {
            ({ tune, bagPage, eventSlot, eventSlotPinned, selectedCard, stagedSlots } = previous);
            swaps.splice(0, swaps.length, ...previous.swaps);
          });
        };
      }
      run = trial;
      stats = emptyStats();
      streak.combo = 0;
      streak.lastKill = -1000;
      simBacklog = simResidue = simStall = lastVoidedMilli = 0;
      timeScale = 1;
      holdPresentation = false;
      pause(false);
      void show('battle');
    },
    exit() { restoreExpedition?.(); },
  });

  const clear = (layer: Container) => {
    for (const child of layer.removeChildren()) child.destroy({ children: true });
  };

  function updateMusic() {
    platform.audio.music(muted ? null : combatScene(scene) ? 'battle' :
      scene === 'event' || scene === 'settlement' ? 'rest' : 'roam');
  }

  function play(sound: Sound, heavy = false, ms = sound === 'tooth' ? 10 : 0, rate = 1) {
    const now = performance.now();
    if (!muted && now - (soundAt.get(sound) ?? -Infinity) >= (SOUND_GAP[sound] ?? 0)) {
      soundAt.set(sound, now);
      if (!platform.audio.playSample(sound, rate)) {
        if (platform.audio.playCue) platform.audio.playCue(sound, heavy, rate);
        else platform.audio.playSfx(`${SOUND_FILE}#t=${CUES[sound]}`, rate);
      }
    }
    // Do not let a weaker cue truncate a stronger vibration in the same volley.
    if (ms && (ms === 25 || ms === 40 || ms > vibrationMs || now - vibrationAt >= Math.max(ms, vibrationMs, 35))) {
      vibrationAt = now;
      vibrationMs = ms;
      platform.vibrate(ms <= 25 ? 'light' : ms < 80 ? 'medium' : 'heavy', ms);
    }
  }

  function pause(next: boolean) {
    resetPress();
    pointer = undefined;
    if (next) simBacklog = simResidue = 0;
    clear(hover);
    paused = next;
    pausePage = 'menu';
    bookOffset = 0;
    if (!ready) return;
    drawPause();
    if (visible) app.start();
    else app.stop();
  }
  platform.onHide(() => {
    visible = false;
    try {
      retrySave();
    } finally {
      pause(true);
    }
  });
  platform.onShow(() => {
    visible = true;
    retrySave();
    pause(true);
  });

  function add(id: string, title: string, rect: Box, action: () => void, primary = true) {
    const face = title ? button(content, rect, title, primary) : new PressFace(content, rect);
    buttons.push({ id, ...rect, action, face });
  }

  function openDetail(entry: Entry) {
    if (!atlas) return;
    clear(hover);
    detailAge = 0;
    detailOffset = 0;
    detailModal = showDetail(hover, atlas.textures, stage, entry);
  }

  function closeDetail() {
    detailModal = null;
    detailOffset = 0;
    clear(hover);
  }

  function drawPause() {
    pauseButtons = [];
    book = undefined;
    clear(overlay);
    overlay.scale.set(1);
    workbench?.sync(scene, paused);
    if (!paused || workbench?.openNow) return;
    modalAge = 0;
    if (visible) app.start();
    const { x, y, w, h } = stage.safe;
    const center = x + w / 2;
    overlay.addChild(ink().rect(0, 0, stage.width, stage.height).fill({ color: C.ink, alpha: .69 }));
    const control = (id: string, value: string, rect: Box, action: () => void, primary = true) => {
      pauseButtons.push({ id, ...rect, action, face: button(overlay, rect, value, primary) });
    };
    const redraw = (page: typeof pausePage) => {
      pausePage = page;
      drawPause();
      if (visible) app.render();
    };
    if (pausePage === 'board' && atlas) {
      daoBoard(overlay, atlas.textures, stage, boardProfile()?.daoBoard ?? []);
      control('back', COPY.ui.back, { x: center - 91, y: stage.bottom - 47, w: 182, h: M.btnH },
        () => scene === 'title' || scene === 'settlement' ? pause(false) : redraw('menu'));
      return;
    }
    if (pausePage === 'book' && run && atlas) {
      label(overlay, COPY.ui.artBook, center, y, { size: 31, color: C.gold, kai: true });
      book = artBook(overlay, atlas.textures, stage, run);
      scrollBook(bookOffset);
      const tabs = [COPY.ui.wheelSection, COPY.ui.dantianSection.split(' · ')[0], COPY.ui.manualsSection, COPY.ui.relicsSection];
      tabs.forEach((tab, i) => {
        const cell = (w - 18) / 4;
        control(`book-${i}`, tab, { x: x + i * (cell + 6), y: y + 36, w: cell, h: M.btnH },
          () => scrollBook(book!.offsets[i], true), false);
      });
      control('back', COPY.ui.back, { x: center - 91, y: stage.bottom - 47, w: 182, h: M.btnH }, () => redraw('menu'));
      return;
    }
    const settings = pausePage === 'settings';
    const items = settings ? 2 : 2 + Number(!!run) + Number(!!workbench);
    const r = { x: x + 24, y: y + h / 2 - (76 + items * 53) / 2, w: w - 48, h: 76 + items * 53 };
    panel(overlay, r);
    rule(overlay, center, r.y + 36, 47, 113);
    label(overlay, settings ? COPY.ui.settings : COPY.ui.pause, center, r.y + 17, { size: 29, color: C.gold, kai: true });
    const row = (i: number) => ({ x: r.x + 23, y: r.y + 68 + i * 53, w: r.w - 46, h: M.btnH });
    if (settings) {
      control('effects', `${COPY.ui.effects} · ${simple ? COPY.ui.effectsSimple : COPY.ui.effectsStandard}`, row(0), () => {
        simple = !simple;
        try { platform.storage.set(FX_SETTINGS, simple ? 'simple' : 'standard'); } catch { /* cosmetic setting */ }
        battleView?.setEffects(simple);
        resize(platform.viewport());
      });
      control('back', COPY.ui.back, row(items - 1), () => scene === 'title' ? pause(false) : redraw('menu'), false);
    } else {
      control('resume', COPY.ui.resume, row(0), () => pause(false));
      if (run) control('art-book', COPY.ui.artBook, row(1), () => redraw('book'), false);
      if (workbench) control(workbench.id, workbench.label, row(items - 2), workbench.open, false);
      control('settings', COPY.ui.settings, row(items - 1), () => redraw('settings'), false);
    }
  }

  /** The newest profile this session can see, for the 问道榜. */
  function boardProfile() {
    const disk = Run.readProfile(platform.storage);
    const own = run instanceof DaoRun ? daoSource : run;
    const candidates = [daoSource?.profile, own?.profile, resumable?.profile, sessionProfile, disk ?? undefined]
      .filter((p): p is Run['profile'] => !!p);
    return candidates.sort((a, b) => b.totalRuns - a.totalRuns || b.daoBoard.length - a.daoBoard.length)[0];
  }

  function openBoard() {
    pause(true);
    pausePage = 'board';
    drawPause();
    app.render();
  }

  function speedToggle() {
    return { value: playSpeed, toggle: () => {
      playSpeed = playSpeed > 1 ? 1 : 1.5;
      try { platform.storage.set(SPEED_SETTINGS, String(playSpeed)); } catch { /* a cosmetic setting */ }
      refresh();
    } };
  }

  /** Enters the 60-second trial with the cleared expedition's full loadout (in memory only). */
  function startDao() {
    const source = run instanceof DaoRun ? daoSource : run;
    if (!source) return;
    let trial: DaoRun;
    try { trial = new DaoRun(source.state); } catch (error) { console.error(error); return; }
    daoSource = source;
    daoEntry = daoResult = null;
    run = trial;
    run.drainEvents();
    run.drainLedgers();
    stats = emptyStats();
    streak.combo = 0;
    streak.lastKill = -1000;
    simBacklog = simResidue = simStall = lastVoidedMilli = 0;
    void show('battle');
  }

  function leaveDao() {
    if (daoSource) run = daoSource;
    daoSource = null;
    daoEntry = daoResult = null;
    title();
  }

  function scrollBook(value: number, render = false) {
    if (!book) return;
    bookOffset = clamp(value, 0, book.limit);
    book.scroll.y = -bookOffset;
    if (render && visible) app.render();
  }

  function begin() {
    const query = seedConsumed ? undefined : platform.launchQuery().seed;
    seedConsumed = true;
    const seed = query && /^\d{1,10}$/.test(query) ? Number(query) : Math.floor(Math.random() * 2 ** 32);
    const candidates = [run?.profile, resumable?.profile, sessionProfile].filter(p => !!p);
    // The newest of this session's copies; the Run constructor also compares it with the disk and keeps the newer.
    const profile = candidates.sort((a, b) => b!.totalRuns - a!.totalRuns)[0];
    stats = emptyStats();
    // The opening snapshot carries zeroed stats, never a previous run's (a fixed seed can reuse the same runId).
    try { run = new Run(seed, { profile, storage: platform.storage, presentation: emptyStats() }); }
    catch (error) {
      // Unreadable storage: play from memory and leave whatever is on disk untouched.
      console.error(error);
      run = new Run(seed, { profile, presentation: emptyStats() });
    }
    run.presentation = statsSnapshot; // frozen into every boundary snapshot together with the run state
    heldRun = null;
    sessionDetached = false;
    lastVoidedMilli = 0;
    streak.combo = 0;
    streak.lastKill = -1000;
    // A returning player sees the rolled omen on the opening cards, with no extra confirmation.
    lotRevealed = run.state.phase === 'lot' && safeApply({ op: 'draw_lot' });
    if (lotRevealed) run.drainEvents();
    void show(run.state.phase);
  }

  function proceed() {
    if (!resumable) return;
    const inMemory = resumable === heldRun; // kept from this session: its stats are still live in memory
    run = resumable;
    heldRun = null;
    if (inMemory) { void show(run.state.phase); return; }
    stats = validStats(run.presentation) ? { ...run.presentation } : legacyStats(run);
    run.presentation = statsSnapshot;
    void show(run.state.phase);
  }

  /** Stats saved by builds before they moved into the run save (a separate key, boundary-tagged or not). */
  function legacyStats(target: Run) {
    try {
      const saved = platform.storage.get(STATS);
      const value = saved ? JSON.parse(saved) : null;
      const boundary = `${target.state.runId}:${target.state.battleReports.length}`;
      if (value?.runId === target.state.runId && (value.boundary === undefined || value.boundary === boundary) &&
          validStats(value.stats)) return { ...value.stats };
    } catch { /* Statistics are optional presentation data. */ }
    return emptyStats();
  }

  /** Retries the unsaved boundary of whichever run holds one (the live run, or one held at the title).
   *  Returns true when nothing is left unsaved. */
  function retrySave() {
    const target = run ?? heldRun;
    if (!target?.savePending) return true;
    try { target.persistBoundary(); } catch (error) { console.warn('save retried later', error); }
    if (target.savePending) return false;
    if (target.saveDetached) sessionDetached = true;
    if (target === heldRun && scene === 'title') {
      // Now on disk: resume it from storage like any saved run, and drop the "not saved" banner.
      heldRun = null;
      resumable = safeResume();
      if (ready) refresh();
    }
    return true;
  }

  function title() {
    if (run) sessionProfile = run.profile;
    const leaving = run;
    // If the latest boundary never reached storage, the disk holds an older one: keep the in-memory run (and its
    // profile) instead of resuming from the stale save.
    heldRun = retrySave() ? null : run;
    sessionDetached = !!leaving?.saveDetached; // read after the retry, which may itself detect the conflict
    resumable = heldRun ?? safeResume();
    run = null;
    void show('title');
  }

  function refreshBackground() {
    clear(spill);
    const bg = scene === 'title' ? 'bg-cover' : combatScene(scene) && run ? backgroundForAct[run.state.actIndex - 1] :
      scene === 'settlement' ? 'bg-peak' : 'bg-map';
    platform.sceneBackground?.(bg);
    const texture = atlas?.textures.get(bg);
    if (!stage.inset || !texture) return;
    const sprite = new Sprite(texture);
    sprite.anchor.set(.5);
    sprite.position.set(renderWidth() / 2, stage.logicalHeight / 2);
    sprite.scale.set(Math.max((renderWidth() + 50) / texture.width, (stage.logicalHeight + 50) / texture.height));
    sprite.tint = '#bceae8';
    const blur = new BlurFilter({ strength: 18, quality: 2 });
    sprite.filters = [blur];
    sprite.once('destroyed', () => blur.destroy());
    spill.addChild(sprite);
  }

  function refresh() {
    resetPress();
    clear(content);
    clear(hover);
    buttons = [];
    cards = [];
    cardFaces = [];
    rows = [];
    nodes = [];
    sheet = undefined;
    updateMotion = undefined;
    hudUpdate = undefined;
    const { x, y, w, h } = stage.safe;
    const cx = x + w / 2;
    if (scene === 'loading') {
      const tip = COPY.loadingTips[(run?.state.actIndex ?? 1) - 1];
      rule(content, cx, y + h * .4 + 23, 83, 141);
      label(content, COPY.ui.subtitle, cx, y + h * .4, { size: 34, kai: true, color: C.gold });
      panel(content, { x: x + 8, y: y + h * .54, w: w - 16, h: 58 });
      label(content, tip, cx, y + h * .54 + 12, { size: 13, color: C.mistText, wrap: w - 44 });
      const failed = loadFailed;
      if (!failed) {
        const dots = [-1, 0, 1].map(i => {
          const dot = ink().regularPoly(cx + i * 17, y + h * .49, 4, 4).fill(C.gold);
          content.addChild(dot);
          return dot;
        });
        updateMotion = t => dots.forEach((dot, i) => { dot.alpha = .6 + .4 * Math.sin(t * 6 - i * 1.4); });
      }
      if (failed) add('retry', COPY.ui.restart, { x: x + 20, y: stage.bottom - 55, w: w - 40, h: M.btnH }, () => void show(failed));
      return;
    }
    if (!atlas) return;
    const art = atlas.textures;
    if (scene === 'title') {
      updateMotion = titleScene(content, art, stage);
      const resume = !!resumable && resumable.state.phase !== 'settlement';
      const banner = heldRun?.savePending ? COPY.ui.savePending : sessionDetached ? COPY.ui.saveDetached
        : readOnlyStorage() ? COPY.ui.readOnlyProfile : null;
      if (banner) {
        panel(content, { x: x + 10, y: stage.bottom - 196, w: w - 20, h: 40 });
        label(content, banner, cx, stage.bottom - 186, { size: 13, color: C.warn, wrap: w - 40 });
      }
      if (resume) add('continue', COPY.ui.continueRun, { x: cx - 127, y: stage.bottom - 144, w: 254, h: 52 }, proceed);
      const startOffset = resume ? 79 : h * .16;
      // Starting over would discard the run in progress: ask for a second tap.
      add('start', resume && confirmStart ? `${COPY.ui.confirm}·${COPY.ui.start}` : COPY.ui.start,
        { x: cx - 127, y: stage.bottom - startOffset, w: 254, h: resume ? M.btnH : 54 },
        () => {
          if (!resume && !heldRun) {
            // The title may have failed to read the disk, or another session may have started a run since: look again
            // before a fresh run could replace a run in progress. Never when a run is held in memory: the disk then
            // holds an older boundary of that very run.
            const fresh = safeResume();
            if (fresh && fresh.state.phase !== 'settlement') { resumable = fresh; confirmStart = false; refresh(); return; }
          }
          if (resume && !confirmStart) { confirmStart = true; refresh(); } else begin();
        }, !resume || confirmStart);
      add('settings', COPY.ui.settings, { x, y, w: 65, h: M.btnH }, () => {
        pause(true);
        pausePage = 'settings';
        drawPause();
        app.render();
      }, false);
      add('dao-board', DAO_TEXT.board, { x: x + 71, y, w: 74, h: M.btnH }, openBoard, false);
      const audio = { x: x + w - 48, y, w: 48, h: M.btnH };
      const sound = new PressFace(content, audio);
      panel(sound, audio);
      const icon = ink();
      const ix = audio.x + 22, iy = audio.y + 22;
      icon.poly([ix - 10, iy - 5, ix - 4, iy - 5, ix + 3, iy - 11, ix + 3, iy + 11, ix - 4, iy + 5, ix - 10, iy + 5]).fill(C.paperHi);
      if (muted) icon.moveTo(ix + 6, iy - 4).lineTo(ix + 13, iy + 4).moveTo(ix + 6, iy + 4).lineTo(ix + 13, iy - 4).stroke({ color: C.mist, width: 2 });
      else icon.moveTo(ix + 2 + Math.cos(-.85) * 10, iy + Math.sin(-.85) * 10).arc(ix + 2, iy, 10, -.85, .85).stroke({ color: C.paperHi, width: 2 });
      sound.addChild(icon);
      buttons.push({ id: 'mute', ...audio, face: sound, action: () => {
        muted = !muted;
        updateMusic();
        try { platform.storage.set(SETTINGS, muted ? '0' : '1'); } catch { /* a cosmetic setting */ }
        refresh();
      } });
      return;
    }
    if (!run) return;
    const extraPause = () => {
      add('pause', COPY.ui.pause, { x, y, w: 62, h: M.btnH }, () => pause(true), false);
    };
    if (scene === 'starter') {
      if (!run.profile.unlockedBodies.includes(selectedBody)) selectedBody = run.state.bodyId;
      const view = starterScreen(content, art, stage, run, selectedStarter, selectedBody, peekBody);
      for (const chip of view.bodies) {
        buttons.push({ id: 'body-' + chip.id, ...chip.rect, face: chip.face, action: () => {
          if (!chip.locked) selectedBody = chip.id;
          peekBody = chip.id;
          play('tap');
          refresh();
        } });
      }
      updateMotion = view.motion;
      for (const item of view.items) {
        add('starter-detail-' + item.art, '', item.detailRect,
          () => openDetail(artEntry(createSlots([{ art: item.art, maxTier: 1 }])[0], run!)), false);
        buttons.push({ id: 'starter-' + item.art, ...item.rect, face: item.face, action: () => {
          if (selectedStarter === item.art) dispatch({ op: 'choose_starter', art: item.art, body: selectedBody });
          else { selectedStarter = item.art; refresh(); }
        } });
      }
      if (selectedStarter) {
        add('starter-confirm', '执' + COPY.arts[selectedStarter].short + '下山',
          { x: cx - 122, y: view.confirmY, w: 244, h: 50 },
          () => { if (selectedStarter) dispatch({ op: 'choose_starter', art: selectedStarter, body: selectedBody }); }, true);
      }
      extraPause();
      return;
    }
    if (scene === 'lot') {
      updateMotion = lotScreen(content, art, stage, run, add, () => {
        if (safeApply({ op: 'draw_lot' })) {
          run!.drainEvents();
          lotRevealed = true;
          revealedAt = age;
          refresh();
        }
      }, () => { if (age - revealedAt > .35) void show(run!.state.phase); }, lotRevealed, revealedAt);
      extraPause();
      return;
    }
    if (scene === 'settlement' && run instanceof DaoRun) {
      daoReport(content, art, stage, daoEntry ?? run.entry(), daoResult, add, startDao, openBoard, leaveDao);
      return;
    }
    if (scene === 'settlement') {
      const cleared = run.state.settlement?.won && run.currentNode?.id === 'n12_tribulation';
      sheet = settlementScreen(content, art, stage, run, stats, add, begin, title,
        cleared ? { start: startDao, board: openBoard } : undefined);
      extraPause();
      const warning = run.savePending ? COPY.ui.savePending : run.saveDetached ? COPY.ui.saveDetached : null;
      if (warning) label(content, warning, cx, y + 4, { size: 12, color: C.warn, wrap: w - 40 });
      return;
    }
    if (scene === 'map') {
      screenBackdrop(content, art, stage, 'bg-map', .33);
      nodes = routeMap(content, art, stage, run, add, () => void show('tune')).nodes;
      for (const { id, rect, face } of nodes) {
        buttons.push({ id: 'node-' + id, ...rect, face, action: () => dispatch({ op: 'choose_node', targetNodeId: id }) });
      }
      wheelView = new WheelView(art);
      content.addChild(wheelView.root);
      hudUpdate = hud(content, stage, run, add, () => pause(true));
      return;
    }
    if (scene === 'tune' && tune) {
      screenBackdrop(content, art, stage, 'bg-map', .55);
      const draft = tune;
      const { actions, slotButtons, bagButtons, footerButtons } = tuneLayout(stage);
      extraPause();
      label(content, COPY.ui.equipTitle, cx, y - 4, { size: 26, kai: true, color: C.gold, outline: true });
      const hint = label(content, notice || COPY.ui.tuneHint, cx + 32, y + 33,
        { size: 13, outline: 3, color: notice ? C.warn : C.paperHi });
      if (hint.width > w - 72) hint.scale.set((w - 72) / hint.width);
      rows = tuneRows(content, art, stage, draft.slots, run.state.activeSlotIndex, draft.selected);
      const sel = draft.selected, item = draft.selectedBag;
      if (sel !== null) {
        const slot = draft.slots[sel];
        const targets = slotButtons(slot);
        add('slot-detail', '查看详情', targets[0], () => openDetail(artEntry(slot, run!)), false);
        if (slot.art) add('unequip-art', COPY.ui.unequipArt, targets[1], () => unequip('art', sel));
        if (slot.mod) add('unequip-mod', COPY.ui.unequipMod, targets[targets.length - 1], () => unequip('mod', sel));
      } else if (item) {
        const entry = bagEntry(item, run);
        const message = label(content, '已选【' + entry.name + '】\n请点上方任意槽位装入', x, actions.y + 20,
          { size: 13, kai: true, align: 'left', color: C.gold, outline: 3 });
        message.anchor.y = .5;
        add('bag-detail', '查看详情', bagButtons[0], () => openDetail(entry), false);
        add('bag-cancel', '取消', bagButtons[1], () => {
          draft.selectedBag = null;
          notice = null;
          refresh();
        }, false);
      } else {
        label(content, '点槽位调整顺序，或从行囊选取装备', cx, actions.y + 20,
          { size: 15, kai: true, color: C.gold, outline: 3 }).anchor.y = .5;
      }
      const tray = bagTray(content, art, stage, draft.bag, item, bagPage);
      bagPage = tray.page;
      if (bagPage > 0) add('bag-prev', '‹', tray.prev, () => { bagPage--; refresh(); }, false);
      if (bagPage + 1 < tray.pages) add('bag-next', '›', tray.next, () => { bagPage++; refresh(); }, false);
      for (const card of tray.cards) {
        const id = 'bag-' + card.item.kind + '-' + card.item.index;
        add(id + '-detail', '', card.detailRect, () => openDetail(bagEntry(card.item, run!)), false);
        buttons.push({ id, ...card.rect, face: card.face, action: () => {
          draft.selectedBag = card.item;
          draft.selected = null;
          notice = null;
          refresh();
        } });
      }
      add('restore', COPY.ui.restore, footerButtons[0], () => {
        tune = new TuneDraft(run!);
        notice = null;
        bagPage = 0;
        tuneMotion = undefined;
        refresh();
      }, false);
      add('confirm', COPY.ui.confirm, footerButtons[1], () => {
        for (const edit of draft.edits) safeApply(edit);
        void show('map');
      });
      return;
    }
    if (scene === 'event') {
      screenBackdrop(content, art, stage, 'bg-map', .43);
      hudUpdate = hud(content, stage, run, add, () => pause(true));
      eventScreen(content, art, stage, run, eventSlot, add, command => {
        notice = null;
        const bought = command.op === 'buy' ? run?.state.offers[command.index] : undefined;
        const buyTarget = command.op === 'buy' && bought && run ? (command.slotIdx ?? run.defaultSlotFor(bought)) : undefined;
        if (!dispatch(command) && run) {
          const id = command.op === 'choose_event' ? command.optionId : 'buy';
          const item = command.op === 'buy' ? run.state.offers[command.index] : id === 'reforge' ? run.state.offers[0] : null;
          const slotCheck = command.op === 'buy' ? buyTarget : eventSlot;
          if (id === 'refresh' || (id === 'buy' && item && run.state.spiritStones < run.price(item))) notice = '灵石不足';
          else if (item?.kind === 'mod' && slotCheck !== undefined && !run.canEquipMod(item.id, slotCheck)) notice = COPY.ui.passiveModForbidden;
          else if (item?.kind === 'art' && slotCheck !== undefined && !run.canEquipArt(item.id, slotCheck)) notice = COPY.ui.passiveLimit;
          else if (item?.kind === 'art') notice = COPY.hints.bagFull; else if (id === 'hone') notice = '请选择尚未开锋的法宝';
          else if (id === 'salvage') notice = '须保留至少一件攻击法宝';
          else if (id === 'heal') notice = '山门气血已满，可选吐纳或散劫';
          else if (id === 'restTune') notice = '已无劫云';
          else notice = COPY.hints.bagFull;
          noticeUntil = age + 1.8;
        } else if (bought && run) {
          const itemName = offerFace(bought).copy.name;
          if (bought.kind === 'relic') notice = `已购入奇珍【${itemName}】，已生效（见图鉴）`;
          else if (bought.kind === 'ult') notice = `已换修丹田【${itemName}】`;
          else if (bought.kind === 'art' && bought.upgrade) notice = `【${itemName}】已升至${bought.nextTier ?? 2}阶`;
          else if (bought.kind === 'art') {
            notice = buyTarget !== undefined ? `已将【${itemName}】装入 ${buyTarget + 1} 号槽` : `已将【${itemName}】收入行囊`;
          } else {
            notice = buyTarget !== undefined ? `已将【${itemName}】铭入 ${buyTarget + 1} 号槽` : `已将【${itemName}】收入行囊`;
          }
          noticeUntil = age + 2.4;
          eventSlotPinned = false;
          eventSlot = run.state.slots.find(slot => !slot.art)?.index ?? run.state.activeSlotIndex;
        }
        if (scene === 'event') { refresh(); animate(0); }
      }, notice, openDetail, eventSlotPinned);
      wheelView = new WheelView(art);
      content.addChild(wheelView.root);
      return;
    }
    if (scene === 'realm') {
      updateMotion = realmScreen(content, art, stage, run, add, () => void show(run!.state.phase));
      extraPause();
      return;
    }
    hudUpdate = scene === 'battle' && run.battle ? (run.battle.dao ?
      daoHud(content, art, stage, run, add, () => pause(true), speedToggle()) :
      battleHud(content, art, stage, run, add, () => pause(true), speedToggle())) :
      hud(content, stage, run, add, () => pause(true));
    if (scene === 'offer') {
      const center = stage.layout.wheelY - rewardLift(stage);
      const head = y + (center - y - 77) / 2;
      const selected = selectedCard === null ? null : run.state.offers[selectedCard];
      const directTake = !!selected && (selected.kind === 'relic' || selected.kind === 'ult' || selected.kind === 'stones' ||
        (selected.kind === 'art' && !!selected.upgrade));
      const hint = !selected ? COPY.ui.offerHint : selected.kind === 'ult' ? '再点一次卡片，直接换修此丹田' :
        selected.kind === 'art' && selected.upgrade ? '再点一次卡片，直接升阶强化' :
        directTake ? COPY.ui.relicHint : run.defaultSlotFor(selected) !== undefined ? COPY.ui.equipHint : COPY.ui.equipFullHint;
      const name = selected ? offerFace(selected).copy.name : COPY.ui.pickOne;
      // 刚打完的这一场谁在出力：标题下方一条，地方不够就不画。
      const loadout = loadoutOf(run.state.slots, run.state.relics);
      const shares = center - y - 77 >= 100 ? shareRows(run.state.battleReports.slice(-1)) : [];
      const titleY = shares.length ? head - 15 : head;
      label(content, name, cx, titleY, { size: 28, kai: true, color: C.gold, outline: 6 }).anchor.y = .5;
      image(content, art, 'prize', cx - Math.min(129, name.length * 14 + 33), titleY, 52, 52);
      shareStrip(content, { x: x + 12, y: titleY + 24, w: w - 24, h: 28 }, shares, COPY.build.shareBattle);
      label(content, hint, cx, center + 117, { size: 15, kai: true, outline: 4 });
      const offers = run.state.offers;
      const width = Math.min(122, (w - (offers.length - 1) * 7) / offers.length);
      const motions: ((t: number) => void)[] = [];
      cards = offers.map((offer, index) => {
        const top = center + 153;
        const r = { x: cx + (index - (offers.length - 1) / 2) * (width + 7) - width / 2,
          y: top, w: width, h: stage.bottom - top - 7 };
        const item = offerFace(offer, loadout);
        const layer = content.addChild(new Container());
        const face = card(layer, art, r, item.copy, item.form, item.icon, selectedCard === index);
        cardFaces.push(face);
        const shine = face.addChild(ink());
        layer.pivot.set(r.x + width / 2, top + r.h / 2);
        layer.x = layer.pivot.x;
        motions.push(age => {
          const t = Math.max(0, age - index * .033);
          const rise = pop(t / T.cardRise);
          layer.alpha = Math.min(1, .35 + 7 * t);
          layer.y = layer.pivot.y + (1 - rise) * 38 - (selectedCard === index ? 7 : 0);
          layer.scale.set(.82 + .18 * rise);
          sweepLight(shine, r, (t - .14) / .31);
        });
        return r;
      });
      if (notice) bubble(content, { x: x + 9, y: head - 25, w: w - 18, h: 50 }, notice);
      add('skip', COPY.ui.skip + '\n+' + run.skipStones + ' ' + COPY.ui.stones,
        { x: x + w - 77, y: center + 54, w: 77, h: 50 }, () => completeReward({ op: 'skip' }), false);
      updateMotion = t => motions.forEach(animateCard => animateCard(t));
    }
  }

  async function show(next: Exclude<Scene, 'loading'>, restoreDraft?: () => void) {
    intended = next;
    loadFailed = null;
    confirmStart = false;
    notice = null;
    resetPress();
    const version = ++generation;
    pointer = undefined;
    selectedCard = null;
    selectedStarter = next === 'starter' ? 'sword' : null;
    peekBody = selectedBody;
    closeDetail();
    tune = next === 'tune' && run ? new TuneDraft(run) : undefined;
    tuneMotion = undefined;
    bagPage = 0;
    if (next === 'event' && run) {
      const kind = run.currentNode?.kind;
      eventSlotPinned = false;
      eventSlot = (kind === 'market' ?
        run.state.slots.find(slot => !slot.art)?.index : undefined) ?? run.state.activeSlotIndex;
    }
    if (next !== 'offer' && next !== 'realm') {
      stagedSlots = [...SLOT_INDICES];
      swaps.length = 0;
    }
    restoreDraft?.();
    const retainBattle = !restoreDraft && combatScene(scene) && combatScene(next) && !!battleView && next !== 'battle';
    if (!retainBattle) {
      battleView?.destroy();
      battleView = undefined;
    }
    wheel = undefined;
    wheelView = undefined;
    age = 0;
    lastDantian = -Infinity;
    const wanted = sceneArt(next);
    if (!atlas || ![...wanted].every(id => atlas!.textures.has(id))) {
      clear(content);
      clear(backdrop);
      clear(spill);
      clear(hover);
      atlas?.unload();
      atlas = undefined;
      useMaterials(undefined);
      scene = 'loading';
      workbench?.sync(scene, paused);
      refresh();
      if (visible && paused) app.render();
      let loaded: SceneAtlas;
      try {
        loaded = await loadAtlas('atlas', wanted);
      } catch (error) {
        console.error(error);
        if (version === generation) {
          loadFailed = next;
          refresh();
          if (visible && paused) app.render();
        }
        return;
      }
      if (version !== generation) { loaded.unload(); return; }
      atlas = loaded;
      useMaterials(loaded.textures);
    }
    if (combatScene(next) && !battleView && run && atlas) {
      battleView = new BattleView(atlas.textures, run, play);
      battleView.setEffects(simple);
      // Low-spec graphics only trims particles; prefers-reduced-motion also stills sprite hops (web only).
      battleView.setReducedMotion(prefersReducedMotion());
      backdrop.addChild(battleView.root);
      lift = next === 'battle' ? 0 : rewardLift(stage);
    }
    scene = next;
    updateMusic();
    age = 0;
    refreshBackground();
    refresh();
    animate(0);
    drawPause();
    if (visible && paused) app.render();
  }

  function completeReward(command: Extract<RunCommand, { op: 'choose_offer' | 'skip' }>) {
    if (!run) return;
    if (command.op === 'choose_offer' && command.slotIdx !== undefined) {
      command = { ...command, slotIdx: stagedSlots[command.slotIdx] };
    }
    if (!safeApply(command)) {
      const offer = command.op === 'choose_offer' ? run.state.offers[command.index] : undefined;
      if (offer?.kind === 'art' && command.op === 'choose_offer' && command.slotIdx !== undefined &&
          !run.canEquipArt(offer.id, command.slotIdx)) {
        notice = run.state.slots[command.slotIdx].mod && ART[offer.id].kind === 'passive' &&
          PASSIVE_FORBIDDEN_MODS.includes(run.state.slots[command.slotIdx].mod!) ? COPY.ui.passiveModForbidden : COPY.ui.passiveLimit;
        noticeUntil = age + 1.8;
        refresh();
      } else if (offer?.kind === 'art' || offer?.kind === 'mod') {
        notice = offer.kind === 'art' ? COPY.hints.bagFull : COPY.ui.passiveModForbidden;
        noticeUntil = age + 1.8;
        refresh();
      }
      return;
    }
    for (const swap of swaps) safeApply({ op: 'swap_slots', ...swap });
    afterWork();
  }

  /** Run.apply that never leaves the UI wedged if persistence throws (e.g. storage full). */
  function safeApply(command: RunCommand) {
    if (!run) return false;
    try { return run.apply(command); } catch (error) { console.error(error); return true; }
  }

  function dispatch(command: RunCommand) {
    // Spend time owed from before this input first, so a hit-stop the command raises is paid from later time only.
    if (scene === 'battle' && run?.battle && timeScale && visible && !paused) {
      // Bounded like a render frame; anything older stays queued for the following ticks.
      const budget = Math.min(simBacklog, Math.round(250_000 * Math.max(1, timeScale) * playSpeed));
      simBacklog -= budget;
      try { simBacklog += simulate(budget); } catch (error) { console.error(error); }
    }
    // Once the battle has ended (slow-motion outro), gestures from the battle scene must not reach the map.
    if (scene === 'battle' && !run?.battle) return false;
    if (!safeApply(command)) return false;
    afterWork();
    return true;
  }

  function afterWork() {
    if (!run) return;
    const events = run.drainEvents();
    for (const ledger of run.drainLedgers()) lastVoidedMilli = ledger.voided;
    consume(events);
    if (run instanceof DaoRun && run.state.phase === 'settlement' && !daoEntry) {
      daoEntry = run.entry();
      try { daoResult = daoSource?.recordDao(daoEntry) ?? null; } catch (error) { console.error(error); }
    }
    if (scene === 'battle' && run.state.phase !== 'battle') {
      generation++; // gestures begun in the battle must not commit after it ends
      pointer = undefined;
      clear(hover);
      afterBattle = events.some(event => event.type === 'realm') ? 'realm' : run.state.phase;
      slowRemaining = .94;
    } else if (scene !== 'tune' && run.state.phase !== scene) {
      void show(run.state.phase);
    }
  }

  /** Folds run events into presentation stats; `streak` tracks the running kill combo. */
  function tally(target: Stats, streak: { combo: number; lastKill: number }, events: readonly RunEvent[], frame: number) {
    for (const event of events) {
      if (event.type === 'kill') {
        streak.combo = frame - streak.lastKill <= 90 ? streak.combo + 1 : 1;
        streak.lastKill = frame;
        target.kills++;
        target.combo = Math.max(target.combo, streak.combo);
      } else if (event.type === 'onCast' && event.castKind === 'player_manual') target.casts++;
      else if (event.type === 'onProjectileFire' && 'effect' in event && event.effect in COPY.ults) target.dantian++;
    }
  }

  /** Stats as of the boundary being saved: what is consumed so far plus the run's not-yet-drained events. */
  function statsSnapshot() {
    const copy = { ...stats };
    if (run) tally(copy, { ...streak }, run.events, run.state.frame);
    return copy;
  }

  function consume(events: RunEvent[]) {
    if (!run || !events.length) return;
    tally(stats, streak, events, run.state.frame);
    if (events.some(event => event.type === 'onProjectileFire' && 'effect' in event && event.effect in COPY.ults)) {
      platform.audio.duck?.(ULT_DUCK_MS);
    }
    battleView?.events(events);
  }

  function rewardLift(s: Stage) {
    return s.layout.wheelY - (s.safe.y + 36 + s.safe.h * .334);
  }

  function animate(dt: number) {
    age += dt;
    enter(content, scene === 'battle' ? 1 : age, .035);
    if (pointer?.held || detailModal) enter(hover, detailAge += dt, .12);
    else enter(hover, 1, 0);
    if (!run) { updateMotion?.(age); return; }
    if (pointer && !pointer.moved && !pointer.held && !paused && !detailModal) inspect(pointer);
    if (pointer?.held || detailModal) return;
    const drag = pointer?.moved && pointer.drag.kind === 'wheel' ? pointer.drag.angle : null;
    if (scene === 'battle' || scene === 'offer') {
      const target = scene === 'offer' ? rewardLift(stage) : 0;
      lift = target + (lift - target) * Math.exp(-dt * 4 / T.liftWheel);
      if (timeScale !== 1 || !run.battle) battleView?.advanceFeedback(Math.round(dt * 1e6));
      wheel = battleView?.draw(stage, dt, lift, drag, scene === 'battle', swaps.length ? stagedSlots : undefined,
        simStall > 0);
    } else if ((scene === 'map' || scene === 'event') && wheelView) {
      const { scale, center } = routeWheel(stage, scene === 'map');
      wheel = wheelView.draw(stage, run, age, dt, stage.layout.wheelY - center, null,
        { selected: scene === 'event' && (run.currentNode?.kind !== 'market' || eventSlotPinned) ? eventSlot : null, simple });
      wheelView.root.pivot.copyFrom(wheel.center);
      wheelView.root.position.copyFrom(wheel.center);
      wheelView.root.scale.set(scale);
      // Hit tests and long-press details use stage coordinates.
      for (const slot of wheel.slots) {
        slot.x = wheel.center.x + (slot.x - wheel.center.x) * scale;
        slot.y = center + (slot.y - center) * scale;
        slot.radius *= scale;
      }
    } else if (scene === 'tune' && tuneMotion) {
      // Keep the targets stationary during a swap, even when a player taps three rows rapidly.
      const t = clamp((age - tuneMotion.start) / .2, 0, 1);
      for (const { index, row } of rows) {
        if (index === tuneMotion.left || index === tuneMotion.right) {
          row.x = (index === tuneMotion.left ? 1 : -1) * Math.sin(t * Math.PI) * 5;
        }
      }
      if (t === 1) tuneMotion = undefined;
    }
    if (notice && age >= noticeUntil) { notice = null; refresh(); }
    hudUpdate?.(dt);
    updateMotion?.(age);
  }

  function enter(layer: Container, elapsed: number, amount: number) {
    const progress = pop(elapsed / .19);
    layer.pivot.set(stage.layout.cx, stage.height / 2);
    layer.position.copyFrom(layer.pivot);
    layer.scale.set(1 - amount * (1 - progress));
    layer.alpha = .77 + .23 * progress;
  }

  function resetPress() {
    if (press && !press.face.destroyed) press.face.press(0, 1);
    press = undefined;
  }

  function updatePress(dt: number) {
    if (!press || press.face.destroyed) { press = undefined; return; }
    press.age += dt;
    const t = Math.min(1, press.age / .18);
    press.face.press(press.releasing ? 1 - pop(t) : 1, t);
    if (press.releasing && t >= 1) resetPress();
  }

  function input(p: LogicalPointer) {
    if (!visible) return;
    if (p.phase === 'down') {
      if (pointer && p.id !== pointer.id) return;
      if (scene === 'loading' && !buttons.length) return;
      // A fast multi-tap must not fall through into the next scene; the pause overlay is always live
      // (the clock stops while paused, so a grace window there could never expire).
      if (!paused && scene !== 'battle' && age < SCENE_GRACE) return;
      platform.audio.unlock();
      if (detailModal) {
        pointer = { id: p.id, start: p, at: p, started: performance.now(), moved: false, drag: { kind: 'tap' }, generation };
        return;
      }
      const slot = scene === 'tune' ? tuneSlotAt(p) : slotAt(p)?.index;
      let drag: Drag = { kind: 'tap' };
      const buttonHits = paused ? pauseButtons : buttons;
      const overButton = buttonHits.find(r => contains(r, p));
      const started = performance.now();
      let firm = false;
      let face = overButton?.face;
      if (paused && !overButton && book && contains(book.area, p)) drag = { kind: 'book', offset: bookOffset };
      if (!paused && !overButton) {
        const index = cards.findIndex(r => contains(r, p));
        const overCardDetail = index >= 0 && contains(cardDetailRect(cards[index]), p);
        const overRowDetail = scene === 'tune' && rows.some(row => contains(row.detailRect, p));
        if (index >= 0 && !overCardDetail) drag = { kind: 'card', index };
        else if (slot !== undefined && (scene === 'offer' || scene === 'tune') && !overRowDetail) drag = { kind: 'slot', index: slot };
        else if (scene === 'battle' && wheel && (slot !== undefined || within(p, wheel.center, stage.layout.ringR + stage.layout.slotR))) {
          firm = slot !== undefined && !!run!.battle?.wheel.canRelease(slot);
          drag = new WheelGesture(run!.battle?.wheel.top ?? run!.state.activeSlotIndex, wheel.center, p, started, firm);
        }
        if (drag.kind === 'card') face = cardFaces[drag.index];
        else if (slot !== undefined && !overRowDetail) {
          face = rows.find(row => contains(row, p))?.face ??
            (wheelView ?? battleView?.wheel)?.slotFace(slot);
        }
      }
      resetPress();
      if (face) {
        press = { face, age: 0, releasing: false };
        updatePress(0);
        if (paused) { app.start(); app.render(); }
      }
      pointer = { id: p.id, start: p, at: p, started, moved: false, drag, generation, slop: firm ? FIRM_PRESS.slopPx : undefined,
        inspect: paused || overButton || !['battle', 'tune', 'offer', 'event', 'map'].includes(scene) ? undefined : slot };
      return;
    }
    if (!pointer || p.id !== pointer.id) return;
    const gesture = pointer;
    if (press && !press.releasing && (p.phase !== 'move' || !within(gesture.start, p, maxDistance))) {
      press.releasing = true;
      press.age = 0;
      if (paused) app.start();
    }
    if (detailModal) {
      if (p.phase === 'cancel') { pointer = undefined; return; }
      gesture.at = p;
      if (!within(gesture.start, p, maxDistance)) gesture.moved = true;
      if (gesture.moved) detailModal(detailOffset + gesture.start.y - p.y);
      if (p.phase === 'up') {
        if (gesture.moved) detailOffset = Math.max(0, detailOffset + gesture.start.y - p.y);
        else closeDetail();
        pointer = undefined;
      }
      return;
    }
    if (p.phase === 'cancel') {
      pointer = undefined;
      clear(hover);
      return;
    }
    gesture.at = p;
    // A slow frame cannot turn a completed hold into a drag between ticks.
    if (!gesture.moved && !gesture.held) inspect(gesture);
    if (!within(gesture.start, p, gesture.slop ?? maxDistance) && !gesture.held) gesture.moved = true;
    if (gesture.held) gesture.held(gesture.start.y - p.y);
    else if (gesture.moved) move(gesture);
    if (p.phase !== 'up') return;
    pointer = undefined;
    clear(hover);
    // A press that began under another scene (or during loading) never commits in the new one.
    if (gesture.held || gesture.generation !== generation) return;
    // A quick jab that rolled a few pixels off a ready seal is still a tap.
    const { drag } = gesture;
    if (gesture.moved && !(drag.kind === 'wheel' && drag.pokes(p, performance.now()))) settleDrag(gesture);
    else tap(gesture, p);
  }

  function inspect(gesture: Pointer) {
    if (!run || !atlas || (gesture.inspect === undefined && gesture.drag.kind !== 'card') || performance.now() - gesture.started < (scene === 'battle' ? BATTLE_HOLD_MS : HOLD_MS)) return;
    detailAge = 0;
    if (gesture.inspect !== undefined) {
      const index = gesture.inspect;
      const slot = tune?.slots[index] ?? run.battle?.wheel.slots[index] ??
        run.state.slots[scene === 'offer' ? stagedSlots[index] : index];
      gesture.held = showDetail(hover, atlas.textures, stage, artEntry(slot, run));
    } else if (gesture.drag.kind === 'card') {
      const offer = run.state.offers[gesture.drag.index];
      if (offer) gesture.held = showDetail(hover, atlas.textures, stage, offerEntry(offer, run));
    }
  }

  function tuneSlotAt(p: Point) {
    return rows.find(row => contains(row, p))?.index;
  }

  function unequip(kind: 'art' | 'mod', index: SlotIndex) {
    if (!tune) return;
    if (!tune.unequip(kind, index)) {
      const full = tune.bag.filter(item => item.kind === 'art').length >= BAG_ART_MAX;
      notice = kind === 'mod' ? '该灵纹无法卸下' : full ? COPY.hints.bagFull : '须保留至少一件攻击法宝';
      noticeUntil = age + 1.8;
      play('clank');
    } else {
      notice = null;
      const last = tune.bag.map(item => item.kind).lastIndexOf(kind);
      bagPage = Math.max(0, Math.floor(last / tuneLayout(stage).pageSize));
      play('tooth');
    }
    refresh();
  }

  function tuneItem(index: SlotIndex) {
    if (!tune) return;
    notice = null;
    if (tune.selectedBag) {
      const refused = tune.equip(index);
      if (refused) {
        notice = COPY.ui[refused];
        noticeUntil = age + 1.8;
        play('clank');
      } else play('tap');
    } else if (tune.selected === index) tune.selected = null;
    else if (tune.selected === null) tune.selected = index;
    else { swapTune(tune.selected, index); return; }
    refresh();
  }

  function swapTune(left: SlotIndex, right: SlotIndex) {
    if (!tune || tune.selectedBag || left === right) return;
    notice = null;
    tune.swap(left, right);
    tuneMotion = { left, right, start: age };
    play('tooth');
    refresh();
    animate(0);
  }

  /** A committed turn: the frame locks on the new top, the hero starts a pose and the wheel seats with a firm click. */
  function turned(click = true) {
    pendingCast = undefined;
    const top = run?.battle?.wheel.top;
    if (top !== undefined) battleView?.turned(top);
    if (click) play('tap', false, 25);
  }

  function refuse(slot: SlotIndex) {
    battleView?.rejectSlot(slot);
    play('clank');
  }

  /** Whether a seal that cannot be released yet is within one pulse of full, judging by its latest gain. */
  function fillsNextPulse(index: SlotIndex) {
    const sim = run?.battle?.wheel;
    if (!sim || sim.kindOf(index) !== 'manual' || index === sim.sealedSlot) return false;
    const slot = sim.slots[index];
    const missing = (slot.maxTier ?? 3) * tierStep(slot) - slot.chargeMilli;
    return missing > 0 && missing <= chargeGain[index];
  }

  /** Once per render frame: track per-slot gains and fire a buffered seal tap as soon as its slot fills. */
  function settleBufferedCast() {
    const sim = scene === 'battle' ? run?.battle?.wheel : undefined;
    if (sim !== chargeWheel) {
      // A new battle (or none): carried-over charge is not a gain.
      chargeWheel = sim;
      pendingCast = undefined;
      chargeGain.fill(0);
      for (const slot of sim?.slots ?? []) chargeSeen[slot.index] = slot.chargeMilli;
    }
    if (!sim) return;
    for (const slot of sim.slots) {
      const delta = slot.chargeMilli - chargeSeen[slot.index];
      if (delta) chargeGain[slot.index] = Math.max(0, delta);
      chargeSeen[slot.index] = slot.chargeMilli;
    }
    if (!pendingCast) return;
    const { slot, until } = pendingCast;
    if (pendingCast.generation !== generation) pendingCast = undefined;
    else if (sim.canRelease(slot)) {
      pendingCast = undefined;
      dispatch({ op: 'tap_slot', slotIdx: slot });
    } else if (performance.now() > until) {
      pendingCast = undefined;
      refuse(slot);
    }
  }

  function slotAt(p: Point) {
    return wheel?.slots.find(slot => within(slot, p, slot.radius));
  }
  function move(gesture: Pointer) {
    const { drag, at, start } = gesture;
    if (drag.kind === 'wheel' && wheel) {
      if (drag.move(at, performance.now())) play('tooth');
    } else if (drag.kind === 'book') {
      scrollBook(drag.offset + start.y - at.y, true);
    } else if (drag.kind === 'slot' && tune && atlas) {
      if (!hover.children.length) {
        const ghost = new Container();
        const item = tune.slots[drag.index];
        panel(ghost, { x: -34, y: -57, w: 68, h: 52 }, C.paper);
        if (item.art) image(ghost, atlas.textures, `ic-${item.art}`, 0, -32, 40, 40);
        else label(ghost, COPY.ui.emptySlot, 0, -40, { size: 15, kai: true, color: C.ink });
        hover.addChild(ghost);
      }
      hover.children[0].position.set(at.x, at.y);
    } else if (drag.kind === 'card' && run && atlas) {
      if (!hover.children.length) {
        const ghost = new Container();
        const face = offerFace(run.state.offers[drag.index]);
        panel(ghost, { x: -32, y: -49, w: 64, h: 45 }, C.paper);
        if (face.icon) image(ghost, atlas.textures, face.icon, 0, -27, 34, 34);
        else label(ghost, face.copy.name, 0, -36, { size: 12, kai: true, color: C.ink });
        hover.addChild(ghost);
      }
      hover.children[0].position.set(at.x, at.y);
    }
  }

  function settleDrag(gesture: Pointer) {
    const { drag, at } = gesture;
    const slot = slotAt(at);
    if (drag.kind === 'wheel') {
      const command = drag.release(performance.now());
      if (command && dispatch(command)) turned();
    } else if (drag.kind === 'card' && slot) {
      completeReward({ op: 'choose_offer', index: drag.index, slotIdx: slot.index });
    } else if (drag.kind === 'slot' && scene === 'tune') {
      const other = tuneSlotAt(at);
      if (other !== undefined) swapTune(drag.index, other);
    } else if (drag.kind === 'slot' && slot && drag.index !== slot.index) {
      const swap = { left: drag.index, right: slot.index };
      if (!dispatch({ op: 'swap_slots', ...swap }) && scene === 'offer') {
        // The core checkpoints equipment on the map. Show the pending permutation in the tray.
        [stagedSlots[swap.left], stagedSlots[swap.right]] = [stagedSlots[swap.right], stagedSlots[swap.left]];
        swaps.push(swap);
        play('tooth');
      }
    }
  }

  function tap(gesture: Pointer, p: Point) {
    const hits = paused ? pauseButtons : buttons;
    const pressed = hits.find(target => contains(target, p) && contains(target, gesture.start));
    if (pressed) {
      play('tap');
      pressed.action();
      return;
    }
    if (paused || !run) return;
    const slot = slotAt(p);
    if (scene === 'event' && slot) {
      if (run.currentNode?.kind === 'market') {
        eventSlotPinned = eventSlotPinned && eventSlot === slot.index ? false : true;
      }
      eventSlot = slot.index;
      notice = null;
      play('tap');
      refresh();
      animate(0);
      return;
    }
    if (scene === 'offer') {
      const detailIdx = cards.findIndex(r => contains(cardDetailRect(r), p) && contains(cardDetailRect(r), gesture.start));
      if (detailIdx >= 0) {
        const offer = run.state.offers[detailIdx];
        if (offer) { play('tap'); openDetail(offerEntry(offer, run)); }
        return;
      }
      if (slot && selectedCard !== null) completeReward({ op: 'choose_offer', index: selectedCard, slotIdx: slot.index });
      else {
        const index = cards.findIndex(r => contains(r, p));
        if (index >= 0) {
          if (index === selectedCard) completeReward({ op: 'choose_offer', index });
          else { selectedCard = index; play('tap'); refresh(); }
        }
      }
      return;
    }
    if (scene === 'tune') {
      const detailRow = rows.find(row => contains(row.detailRect, p) && contains(row.detailRect, gesture.start));
      if (detailRow && tune) {
        play('tap');
        openDetail(artEntry(tune.slots[detailRow.index], run));
        return;
      }
      const index = tuneSlotAt(p);
      if (index !== undefined) tuneItem(index);
      return;
    }
    if (scene !== 'battle' || !run.battle || !wheel || !battleView) return;
    if (performance.now() - gesture.started >= BATTLE_HOLD_MS) return;
    const sim = run.battle.wheel;
    // Hold on to the slot under the finger at touch-down even if a previous snap is still settling.
    const target = gesture.inspect;
    if (target !== undefined) {
      const canPipe = sim.bodyId === 'sanxiu' && sim.pipePending && !sim.puzzleLockActive &&
        sim.kindOf(target) !== 'passive' && sim.slots[target].chargeMilli < slotCap(sim.slots[target]);
      if (sim.canRelease(target) || canPipe) {
        pendingCast = undefined;
        dispatch({ op: 'tap_slot', slotIdx: target });
      } else if (pendingCast?.slot === target) {
        // Already waiting on this seal: a second tap must not turn the wheel away from it.
      } else if (fillsNextPulse(target)) {
        pendingCast = { slot: target, until: performance.now() + CAST_BUFFER_MS, generation };
        play('tap');
      } else {
        pendingCast = undefined;
        const sealed = sim.kindOf(target) === 'manual';
        const command = turnTo(sim.top, target);
        const moved = !!command && dispatch(command);
        if (moved) turned(!sealed);
        // An unfilled seal says so, whether or not the wheel turned to it.
        if (sealed) refuse(target);
      }
    } else if (within(p, wheel.center, stage.layout.danR)) {
      // Debounce on the input's wall clock, not the render-animation clock (which caps each frame at 35 ms).
      const now = performance.now();
      if (now - lastDantian < 300) return;
      lastDantian = now;
      dispatch({ op: 'tap_dantian' });
    } else {
      const battle = run.battle;
      const hits = battleView.enemies.filter(item => contains(item, p)).reverse();
      const distance = (item: Box) => Math.hypot(item.x + item.w / 2 - p.x, item.y + item.h / 2 - p.y);
      const target = hits.find(item => item.uid === battle.puzzleTargetUid) ??
        hits.sort((a, b) => distance(a) - distance(b))[0];
      if (target) {
        const clear = battle.lockSource === 'manual' && battle.lockId === target.uid && target.uid !== battle.puzzleTargetUid;
        if (dispatch({ op: 'tap_enemy', enemyUid: clear ? null : target.uid })) play('tap');
      }
    }
  }

  function resize(view: Viewport) {
    if (!(view.width > 0 && view.height > 0)) return;
    stage = makeStage(view);
    app.renderer.resize(renderWidth(), stage.logicalHeight, resolution());
    viewportLayer.position.x = stage.inset;
    viewportLayer.scale.set(stage.u);
    viewportClip.clear();
    if (stage.inset) viewportClip.rect(stage.inset, 0, stage.logicalWidth, stage.logicalHeight).fill(C.paper);
    viewportLayer.mask = stage.inset ? viewportClip : null;
    refreshBackground();
    pointer = undefined;
    if (scene === 'offer') lift = rewardLift(stage);
    refresh();
    animate(0);
    drawPause();
    if (paused && visible) app.render();
  }

  /** Hit-stop requests from the battle view become stall debt (µs); debug fast-forward skips hit-stop. */
  function takeStall() {
    if (!battleView) return;
    if (timeScale === 1) simStall = Math.max(simStall, Math.round(battleView.freeze * 1_000_000));
    battleView.freeze = 0;
  }

  /** Advances the battle one 10 ms frame at a time out of `budget` µs, paying hit-stop debt from the time after the
   *  frame that raised it. Every completed frame consumes its events exactly once, even if the save write failed.
   *  Returns the unspent budget. */
  function simulate(budget: number) {
    takeStall();
    while (run?.battle) {
      if (simStall > 0) {
        const pay = Math.min(simStall, budget, battleView?.nextBeat ?? Infinity);
        simStall -= pay;
        budget -= pay;
        battleView?.advanceFeedback(pay);
        takeStall();
        if (!budget) break;
        continue;
      }
      if (budget < FRAME_MICROS) break;
      budget -= FRAME_MICROS;
      if (timeScale === 1) battleView?.advanceFeedback(FRAME_MICROS);
      try { run.advanceFrames(1); } catch (error) { console.error(error); }
      afterWork();
      takeStall();
    }
    return budget;
  }

  function tick(ticker: { deltaMS: number; elapsedMS: number }) {
    const dt = Math.min(.035, ticker.deltaMS / 1000);
    measuredDraws = frameDraws;
    frameDraws = 0;
    const count = battleView?.enemies.length ?? 0;
    if (scene === 'battle' && count >= 6) busyDraws = Math.max(busyDraws, measuredDraws);
    if (scene === 'battle' && count > 0) waveDraws = Math.max(waveDraws, measuredDraws);
    updatePress(dt);
    if (!visible || paused) {
      simBacklog = simResidue = 0;
      enter(overlay, modalAge += dt, .06);
      if (modalAge >= .2 && (!press || (!press.releasing && press.age > .2))) app.stop();
      return;
    }
    let simulating = false;
    if (scene === 'battle' && run) {
      if (!run.battle) {
        slowRemaining -= dt * Math.max(1, Math.sqrt(timeScale));
        if (slowRemaining <= 0) {
          if (restoreExpedition) workbench!.open();
          else void show(afterBattle);
        }
      } else if (timeScale) {
        simulating = true;
        // ticker.elapsedMS is the uncapped wall delta (deltaMS is clamped by minFPS); the 35 ms cap on dt is for
        // presentation only. The simulation catches up at most 0.25 s × speed per render frame and carries the rest.
        const speed = Math.max(1, timeScale) * playSpeed;
        // Same cumulative rounding with a signed residue as core/clock.ts, so 1.81 + 8.19 ms equals one 10 ms frame.
        // 1× / 1.5× only scales how much wall time is owed; every step stays the fixed 10 ms frame (replays unchanged).
        const owed = Math.max(0, ticker.elapsedMS) * 1000 * timeScale * playSpeed + simResidue;
        const whole = Math.round(owed);
        simResidue = owed - whole;
        simBacklog += whole; // never truncated: a long frame is caught up over the following frames
        const budget = Math.min(simBacklog, Math.round(250_000 * speed));
        simBacklog -= budget;
        try { simBacklog += simulate(budget); } catch (error) { console.error(error); }
      }
    }
    if (!simulating) simBacklog = simResidue = simStall = 0;
    settleBufferedCast();
    if (!holdPresentation) animate(dt);
  }

  const init = app.init({
    canvas: platform.canvas, preference: 'webgl', preferWebGLVersion: wechat ? 1 : 2, skipExtensionImports: true,
    antialias: !simple && platform.devicePixelRatio < 2, powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false, width: renderWidth(), height: stage.logicalHeight, resolution: resolution(),
    backgroundColor: C.ink, autoStart: false,
  }).then(async () => {
    viewportLayer.addChild(backdrop, content, hover, overlay);
    app.stage.addChild(spill, viewportLayer, viewportClip);
    const geometry = app.renderer.geometry;
    const draw = geometry.draw.bind(geometry);
    geometry.draw = (...args: Parameters<typeof draw>) => { frameDraws++; return draw(...args); };
    app.ticker.add(tick, undefined, 10);
    ready = true;
    resize(platform.viewport());
    platform.onViewportChange(resize);
    platform.onPointer(() => ({ width: renderWidth(), height: stage.logicalHeight }), p =>
      input({ ...p, x: (p.x - stage.inset) / stage.u, y: p.y / stage.u }));
    if (!paused) app.start();
    const audio = platform.audio.playCue ? Promise.resolve() : platform.audio.preloadSfx(SOUND_FILE);
    await Promise.all([show('title'), audio]);
    workbench?.ready(platform.launchQuery());
  });

  const debug = Object.freeze({
    get scene() { return scene; },
    get theme() { return 'clay'; },
    get paused() { return paused; },
    get pausePage() { return paused ? pausePage : null; },
    get inspecting() { return !!pointer?.held; },
    /** False during the post-scene-change input grace window. */
    get inputReady() { return paused || scene === 'battle' || age >= SCENE_GRACE; },
    get visible() { return visible; },
    get layout() {
      const point = <P extends Point>(p: P) => ({ ...p, x: p.x * stage.u + stage.inset, y: p.y * stage.u });
      const box = <B extends Box>(r: B) => ({ ...point(r), w: r.w * stage.u, h: r.h * stage.u });
      const circle = <P extends Point & { radius: number }>(p: P) => ({ ...point(p), radius: p.radius * stage.u });
      return structuredSnapshot({
        width: renderWidth(), height: stage.logicalHeight, resolution: resolution(), safe: box(stage.safe),
        buttons: (paused ? pauseButtons : buttons).map(({ action, face, ...r }) => box(r)),
        mapScrolling: false, eventSlot,
        tuneRows: rows.map(({ row, face, ...r }) => box(r)), tuneSelected: tune?.selected ?? null,
        tuneMoving: !!tuneMotion, bookOffset, bookSections: book?.offsets.length ?? 0,
        cards: cards.map(box), slots: wheel?.slots.map(circle) ?? [], dantian: wheel ? point(wheel.center) : null,
        nodes: nodes.map(({ face, rect, ...n }) => ({ ...n, open: true, visible: true, rect: box(rect),
          ...point({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }) })),
        enemies: scene === 'battle' ? battleView?.enemies.map(box) ?? [] : [],
        clouds: scene === 'battle' ? battleView?.cloudTargets.map(box) ?? [] : [],
      });
    },
    get state() {
      if (!run) return null;
      const b = run.battle;
      const s = run.state;
      return structuredSnapshot({
        phase: s.phase, frame: s.frame, realm: s.realm, runId: s.runId, currentNode: s.currentNodeId,
        visited: s.visitedNodeIds, available: s.visibleNodeIds, stones: s.spiritStones, hp: b?.gateHp ?? s.gateHp,
        nodeKind: run.currentNode?.kind, ruins: s.ruins, world: s.worldState, guardMs: b?.guardRemainingMs,
        top: b?.wheel.top ?? s.activeSlotIndex, pipePending: b?.wheel.pipePending,
        puzzleLock: b?.wheel.puzzleLockActive, ultimate: b?.wheel.canUseUltimate, flow: b?.wheel.dantianTotalMilli,
        time: b?.elapsedMs, lock: b?.lockId, lockSource: b?.lockSource, cloudLock: b?.cloudLock, breakWindow: b?.breakWindow,
        enemies: b?.enemies, clouds: b?.clouds,
        lastCommand: s.commandLog[s.commandLog.length - 1]?.command, commandCount: s.commandLog.length, offerIds: s.offers.map(offer => offer.id),
        won: s.settlement?.won, diagnoses: sheet?.diagnoses, unlocks: sheet?.unlocks, bodyUnlocks: sheet?.bodies, body: s.bodyId,
        momentum: b?.wheel.leiguMomentum, pills: b?.wheel.slots.map(slot => [slot.wenPills, slot.wuPills]), lot: lotRevealed ? s.omenId : null,
        stats, effects: battleView?.diagnostics, lastVoidedMilli, drawCalls: measuredDraws, busyDrawCalls: busyDraws, waveDrawCalls: waveDraws, nextScene: intended,
      });
    },
    hash: () => run?.hash() ?? null,
    // Test-only speed control; release builds ignore it unless launched with ?debug=1.
    /** Debug only: stop the real ticker and feed synthetic frame deltas (ms) at normal speed; returns frame and hash. */
    drive: (deltas: number[]) => {
      if (!debugEnabled || !run) return null;
      app.stop();
      const saved = timeScale, savedSpeed = playSpeed;
      timeScale = playSpeed = 1;
      for (const ms of deltas) tick({ deltaMS: ms, elapsedMS: ms });
      timeScale = saved;
      playSpeed = savedSpeed;
      return { frame: run.state.frame, hash: run.hash() };
    },
    holdPresentation: (hold: boolean) => { if (debugEnabled) holdPresentation = hold; },
    setTimeScale: (value: number) => { if (debugEnabled && Number.isFinite(value)) timeScale = clamp(value, 0, 24); },
  });
  return { debug, init };
}

// A snapshot also works on WeChat base libraries without the structuredClone global.
function structuredSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
