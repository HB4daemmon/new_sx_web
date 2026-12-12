import { Application, BlurFilter, Container, Sprite, TickerPlugin, extensions, type WebGLRenderer } from 'pixi.js';
import 'pixi.js/text';
import 'pixi.js/graphics';
import 'pixi.js/filters';
import type { RunEvent, RunCommand } from '../core/run.js';
import { RUN_SAVE_KEY, Run } from '../core/run.js';
import { ART_IDS, ENEMY_IDS, RELIC_IDS, type NodeId } from '../core/ids.js';
import { SLOT_INDICES, WHEEL_PHYSICS, wrapSlot, type SlotIndex } from '../core/slots.js';
import { FRAME_MS } from '../core/clock.js';
import type { LogicalPointer, PlatformAdapter, Sound, Viewport } from '../platform/types.js';
import { loadAtlas, type SceneAtlas } from '../render/atlas.js';
import { SLOT_STEP } from '../ui/layout.js';
import { C, M, T } from '../ui/theme.js';
import { BattleView } from './battle-view.js';
import { bubble, button, card, contains, image, label, panel, rule, sealStamp, type Box, type Point, ink } from './components/index.js';
import { COPY, format, offerFace } from './copy.js';
import { makeStage, pointOnWheel, type Stage } from './layout.js';
import { battleHud, defaultScroll, hud, lotScreen, mapHeight, mapWindow, nodePanel, routeMap, screenBackdrop, settlementScreen, titleScene, type Stats } from './screens.js';
import { WheelView, type WheelGeometry } from './wheel.js';
import { TuneDraft } from './tune.js';
import { artBook, artEntry, offerEntry, showDetail, tuneRows } from './loadout.js';

extensions.add(TickerPlugin);
type Scene = Run['state']['phase'] | 'loading' | 'title' | 'realm' | 'tune';
type Button = Box & { id: string; action: () => void };
type Drag =
  | { kind: 'wheel'; angle: number; lastAngle: number; direction: number; reversed: boolean; tooth: number; top: SlotIndex }
  | { kind: 'card'; index: number }
  | { kind: 'slot'; index: SlotIndex }
  | { kind: 'map' | 'book'; offset: number }
  | { kind: 'tap' };
type Pointer = {
  id: number; start: Point; at: Point; started: number; moved: boolean; drag: Drag; generation: number;
  inspect?: SlotIndex;
  held?: (offset: number) => void;
};
type TargetList = ReturnType<typeof routeMap>['nodes'];

const SETTINGS = 'v4b.sound';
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
  wall: 160, clank: 70, hit: 35, sword: 55, fire: 150, bell: 150, thunder: 100, greatsword: 160, kill: 45, orb: 105, bead: 115, tier1: 170, tier2: 170, tier3: 170, ready: 400,
};
const WHEEL_ART = ['fx-light', 'ic-dantian', ...ART_IDS.map(id => `ic-${id}`)];
const RELIC_ART = RELIC_IDS.map(id => `rl-${id}`);
const BATTLE_ART = [
  ...WHEEL_ART, ...RELIC_ART, ...ENEMY_IDS.map(id => `en-${id.toLowerCase()}`),
  'bg-dusk', 'bg-cave', 'bg-peak', 'hero', 'hero-cut', 'fx-cloud', 'prize', 'realm-jade', 'realm-gold',
];
const artFor: Record<Exclude<Scene, 'loading'>, string[]> = {
  title: ['bg-cover', 'title-ink'], lot: ['bg-map', ...WHEEL_ART, ...RELIC_ART], map: ['bg-map', 'fx-cloud', ...WHEEL_ART, ...RELIC_ART],
  battle: BATTLE_ART, offer: BATTLE_ART, realm: BATTLE_ART,
  event: ['bg-dusk', 'bg-peak', 'bg-map', 'story-tea', 'story-deer', 'story-rest', ...WHEEL_ART, ...RELIC_ART],
  tune: ['bg-map', ...WHEEL_ART, ...RELIC_ART], settlement: ['bg-peak', 'end-victory', 'end-defeat', ...WHEEL_ART, ...RELIC_ART],
};
const maxDistance = WHEEL_PHYSICS.DRAG_TAKEOVER_PX;
const HOLD_MS = 350;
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

export function startGame(platform: PlatformAdapter, wechat = false) {
  const app = new Application<WebGLRenderer>();
  const viewportLayer = new Container();
  const viewportClip = ink();
  const spill = new Container();
  const backdrop = new Container();
  const content = new Container();
  const overlay = new Container();
  const hover = new Container();
  const pressGlow = ink();
  const mapPanel = new Container();
  let stage = makeStage(platform.viewport());
  let run: Run | null = null;
  const readOnlyStorage = () => { try { return Run.isProfileReadOnly(platform.storage); } catch { return false; } };
  const safeResume = () => { try { return Run.resume(platform.storage); } catch (error) { console.warn('save not readable', error); return null; } };
  let resumable = safeResume();
  let atlas: SceneAtlas | undefined;
  let scope: readonly string[] | undefined;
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
  let pausePage: 'menu' | 'book' | 'settings' = 'menu';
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
  let holdPresentation = false;
  const soundAt = new Map<Sound, number>();
  let vibrationAt = -Infinity;
  let vibrationMs = 0;
  let mapOffset = 0;
  let mapGoal = 0;
  let routeArea: Box | undefined;
  let mapScroll: Container | undefined;
  let selectedNode: NodeId | null = null;
  let selectedCard: number | null = null;
  let tune: TuneDraft | undefined;
  let rows: ReturnType<typeof tuneRows> = [];
  let bagPage: number | null = null;
  let tuneMotion: { left: SlotIndex; right: SlotIndex; start: number } | undefined;
  let lastDantian = -Infinity; // performance.now() of the last accepted dantian tap
  let confirmStart = false;
  let notice: string | null = null;
  let noticeUntil = 0;
  let seedConsumed = false;
  const debugEnabled = platform.launchQuery().debug === '1';
  let lotRevealed = false;
  let revealedAt = -1;
  let restTuning = false;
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

  const clear = (layer: Container) => {
    // mapPanel is a long-lived layer: detach it, never destroy it.
    for (const child of layer.removeChildren()) if (child !== mapPanel) child.destroy({ children: true });
  };

  function play(sound: Sound, heavy = false, ms = sound === 'tooth' ? 10 : 0) {
    const now = performance.now();
    if (!muted && now - (soundAt.get(sound) ?? -Infinity) >= (SOUND_GAP[sound] ?? 0)) {
      soundAt.set(sound, now);
      if (platform.audio.playCue) platform.audio.playCue(sound, heavy);
      else platform.audio.playSfx(`${SOUND_FILE}#t=${CUES[sound]}`);
    }
    // Do not let a weaker cue truncate a stronger vibration in the same volley.
    if (ms && (ms === 25 || ms === 40 || ms > vibrationMs || now - vibrationAt >= Math.max(ms, vibrationMs, 35))) {
      vibrationAt = now;
      vibrationMs = ms;
      platform.vibrate(ms <= 25 ? 'light' : ms < 80 ? 'medium' : 'heavy', ms);
    }
  }

  function pause(next: boolean) {
    pressGlow.clear();
    pointer = undefined;
    if (next) simBacklog = simResidue = 0;
    clear(hover);
    paused = next;
    pausePage = 'menu';
    bookOffset = 0;
    if (!ready) return;
    drawPause();
    if (!next && visible) app.start();
    else {
      app.stop();
      if (visible) app.render();
    }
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
    buttons.push({ id, ...rect, action });
    button(content, rect, title, primary);
  }

  function drawPause() {
    pauseButtons = [];
    book = undefined;
    clear(overlay);
    if (!paused) return;
    const { x, y, w, h } = stage.safe;
    const center = x + w / 2;
    overlay.addChild(ink().rect(0, 0, stage.width, stage.height).fill({ color: C.ink, alpha: .83 }));
    const control = (id: string, value: string, rect: Box, action: () => void, primary = true) => {
      pauseButtons.push({ id, ...rect, action });
      button(overlay, rect, value, primary);
    };
    const redraw = (page: typeof pausePage) => {
      pausePage = page;
      drawPause();
      if (visible) app.render();
    };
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
    const items = settings ? 2 : run ? 3 : 2;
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
      control('back', COPY.ui.back, row(1), () => scene === 'title' ? pause(false) : redraw('menu'), false);
    } else {
      control('resume', COPY.ui.resume, row(0), () => pause(false));
      if (run) control('art-book', COPY.ui.artBook, row(1), () => redraw('book'), false);
      control('settings', COPY.ui.settings, row(items - 1), () => redraw('settings'), false);
    }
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
    lotRevealed = false;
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
      scene === 'settlement' || (scene === 'event' && run?.currentNode?.id === 'n11_rest') ? 'bg-peak' :
      scene === 'map' || scene === 'lot' || scene === 'tune' || run?.currentNode?.id === 'n5_omen' ? 'bg-map' : 'bg-dusk';
    platform.sceneBackground?.(bg);
    const texture = atlas?.textures.get(bg);
    if (!stage.inset || !texture) return;
    const sprite = new Sprite(texture);
    sprite.anchor.set(.5);
    sprite.position.set(renderWidth() / 2, stage.logicalHeight / 2);
    sprite.scale.set(Math.max((renderWidth() + 50) / texture.width, (stage.logicalHeight + 50) / texture.height));
    sprite.tint = '#9e93a3';
    const blur = new BlurFilter({ strength: 18, quality: 2 });
    sprite.filters = [blur];
    sprite.once('destroyed', () => blur.destroy());
    spill.addChild(sprite);
  }

  function refresh() {
    pressGlow.clear();
    clear(content);
    clear(hover);
    buttons = [];
    cards = [];
    rows = [];
    nodes = [];
    routeArea = undefined;
    mapScroll = undefined;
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
      // Starting over would discard the run in progress: ask for a second tap.
      add('start', resume && confirmStart ? `${COPY.ui.confirm}·${COPY.ui.start}` : COPY.ui.start,
        { x: cx - 127, y: stage.bottom - (resume ? 79 : h * .16), w: 254, h: resume ? M.btnH : 54 },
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
      const audio = { x: x + w - 48, y, w: 48, h: M.btnH };
      panel(content, audio);
      const icon = ink();
      const ix = audio.x + 22, iy = audio.y + 22;
      icon.poly([ix - 10, iy - 5, ix - 4, iy - 5, ix + 3, iy - 11, ix + 3, iy + 11, ix - 4, iy + 5, ix - 10, iy + 5]).fill(C.paperHi);
      if (muted) icon.moveTo(ix + 6, iy - 4).lineTo(ix + 13, iy + 4).moveTo(ix + 6, iy + 4).lineTo(ix + 13, iy - 4).stroke({ color: C.mist, width: 2 });
      else icon.moveTo(ix + 2 + Math.cos(-.85) * 10, iy + Math.sin(-.85) * 10).arc(ix + 2, iy, 10, -.85, .85).stroke({ color: C.paperHi, width: 2 });
      content.addChild(icon);
      buttons.push({ id: 'mute', ...audio, action: () => {
        muted = !muted;
        try { platform.storage.set(SETTINGS, muted ? '0' : '1'); } catch { /* a cosmetic setting */ }
        refresh();
      } });
      return;
    }
    if (!run) return;
    if (scene === 'lot') {
      updateMotion = lotScreen(content, art, stage, run, add, () => {
        if (safeApply({ op: 'draw_lot' })) {
          run!.drainEvents();
          lotRevealed = true;
          revealedAt = age;
          refresh();
        }
      }, () => { if (age - revealedAt > .35) void show('map'); }, lotRevealed, revealedAt);
      return;
    }
    if (scene === 'settlement') {
      sheet = settlementScreen(content, art, stage, run, stats, add, begin, title);
      const warning = run.savePending ? COPY.ui.savePending : run.saveDetached ? COPY.ui.saveDetached : null;
      if (warning) label(content, warning, cx, y + 4, { size: 12, color: C.warn, wrap: w - 40 });
      return;
    }
    if (scene === 'map') {
      screenBackdrop(content, art, stage, 'bg-map', .65);
      const route = routeMap(content, art, stage, run, mapOffset, selectedNode, add,
        id => dispatch({ op: 'choose_node', targetNodeId: id }),
        () => { restTuning = false; void show('tune'); });
      nodes = route.nodes;
      routeArea = route.area;
      mapScroll = route.scroll;
      content.addChild(mapPanel);
      drawNodePanel();
      hudUpdate = hud(content, stage, run, add, () => pause(true));
      if (run.saveDetached) label(content, COPY.ui.saveDetached, cx, y + 50, { size: 12, color: C.warn, wrap: w - 40 });
      return;
    }
    if (scene === 'tune' && tune) {
      screenBackdrop(content, art, stage, 'bg-map', .71);
      label(content, COPY.choices.restTune.name, cx, y - 3, { size: 27, kai: true, color: C.gold, outline: true });
      label(content, tune.selectedBag ? COPY.ui.bagHint : COPY.ui.tuneHint, cx, y + 29, { size: 13, outline: 3 });
      rows = tuneRows(content, art, stage, tune.slots, run.state.activeSlotIndex, tune.selected);
      wheelView = new WheelView(art);
      content.addChild(wheelView.root);
      const bagItems = tune.bag;
      if (bagItems.length) add('bag', COPY.ui.bag, { x: x + w - 64, y, w: 64, h: M.btnH },
        () => { bagPage = 0; refresh(); }, false);
      const width = (w - 12) / 2, by = stage.bottom - 44;
      add('restore', COPY.ui.restore, { x, y: by, w: width, h: M.btnH }, () => {
        tune = new TuneDraft(run!);
        tuneMotion = undefined;
        refresh();
      }, false);
      add('confirm', COPY.ui.confirm, { x: x + width + 12, y: by, w: width, h: M.btnH }, () => {
        for (const edit of tune!.edits) safeApply(edit);
        if (restTuning) dispatch({ op: 'choose_event', optionId: 'restTune' });
        else void show('map');
      });
      if (bagPage !== null) {
        buttons = [];
        content.addChild(ink().rect(0, 0, stage.width, stage.height).fill({ color: C.ink, alpha: .83 }));
        const pageSize = 5;
        const pages = Math.ceil(bagItems.length / pageSize);
        panel(content, { x, y: y + 70, w, h: 353 });
        label(content, COPY.ui.bag, cx, y + 81, { size: 26, kai: true, color: C.gold });
        bagItems.slice(bagPage * pageSize, (bagPage + 1) * pageSize).forEach((item, i) => {
          add(`bag-${item.kind}-${item.index}`, item.kind === 'art' ? COPY.arts[item.id].name : COPY.mods[item.id].name,
            { x: x + 18, y: y + 119 + i * 48, w: w - 36, h: M.btnH },
            () => { tune!.selectedBag = item; tune!.selected = null; bagPage = null; refresh(); }, false);
        });
        if (bagPage > 0) add('bag-prev', COPY.ui.previous, { x: x + 12, y: y + 369, w: 80, h: M.btnH },
          () => { bagPage!--; refresh(); }, false);
        if (bagPage + 1 < pages) add('bag-next', COPY.ui.next, { x: x + w - 92, y: y + 369, w: 80, h: M.btnH },
          () => { bagPage!++; refresh(); }, false);
        add('bag-back', COPY.ui.back, { x: cx - 64, y: y + 369, w: 128, h: M.btnH },
          () => { bagPage = null; refresh(); });
      }
      return;
    }
    if (scene === 'event') {
      const node = run.currentNode!;
      const words = COPY.nodes[node.id];
      screenBackdrop(content, art, stage, node.id === 'n5_omen' ? 'bg-map' : node.id === 'n11_rest' ? 'bg-peak' : 'bg-dusk', .58);
      hudUpdate = hud(content, stage, run, add, () => pause(true));
      const p = { x, y: y + h * .12, w, h: h * .415 };
      const storyY = p.y + p.h * .58;
      const artId = node.id === 'n3_teahouse' ? 'story-tea' : node.id === 'n11_rest' ? 'story-rest' : 'story-deer';
      const top = Math.max(y + 64, storyY - w * .48);
      const picture = image(content, art, artId, cx, (top + storyY + 10) / 2, w, storyY - top + 10, true);
      const frame = ink().roundRect(x, top, w, storyY - top + 10, 8).fill(C.paper);
      content.addChild(frame);
      picture.mask = frame;
      panel(content, { x, y: storyY, w, h: p.h * .42 });
      rule(content, cx, storyY + 28, 78, 135);
      label(content, words.banner ?? words.title, cx, storyY + 10, { size: 26, color: C.gold, kai: true });
      label(content, words.intro, cx, storyY + 52, { size: 14, wrap: w - 40 });
      if (node.id === 'n5_omen') {
        const height = Math.min(90, h * .13);
        node.next.forEach((id, i) => {
          const line = COPY.nodes[id];
          const r = { x, y: p.y + p.h + 10 + i * (height + 5), w, h: height };
          panel(content, r, C.paper);
          label(content, line.title, cx, r.y + 6, { size: 16, kai: true, color: C.ink });
          label(content, line.intro, cx, r.y + 30, { size: 12, color: C.ink, wrap: w - 25 });
        });
        add('event-continue', COPY.ui.confirm, { x: cx - 105, y: stage.bottom - 47, w: 210, h: M.btnH },
          () => dispatch({ op: 'choose_event', optionId: null }));
      } else {
        run.eventChoices.forEach((id, i) => {
          if (!id) return;
          const line = COPY.choices[id];
          const by = p.y + p.h + h * (run!.eventChoices.length === 1 ? .13 : .048) + i * h * .18;
          add(id, line.name, { x: cx - 137, y: by, w: 274, h: 50 }, () => {
            if (id === 'restTune') { restTuning = true; void show('tune'); }
            else dispatch({ op: 'choose_event', optionId: id });
          }, i === 0);
          label(content, line.desc, cx, by + 59, { size: 14, outline: true, wrap: w - 20 });
        });
      }
      return;
    }
    if (scene === 'realm') {
      screenBackdrop(content, art, stage, backgroundForAct[run.state.actIndex - 1], .76);
      const artY = y + h * .36;
      const realm = image(content, art, run.state.realm === 'jindan' ? 'realm-gold' : 'realm-jade',
        cx, artY, stage.width, h * .36);
      const mark = sealStamp(COPY.stamps.realmUp, 44);
      mark.position.set(x + w - 45, artY + realm.height / 2 - 10);
      mark.rotation = -.11;
      content.addChild(mark);
      const nameY = artY + realm.height / 2 + 27;
      rule(content, cx, nameY + 25, 60, 132);
      label(content, COPY.realms[run.state.realm], cx, nameY, { size: 38, kai: true, color: C.gold, outline: true });
      add('realm-continue', COPY.ui.confirm, { x: cx - 102, y: stage.bottom - 52, w: 204, h: M.btnH },
        () => void show(run!.state.phase));
      updateMotion = t => mark.scale.set(1 + (M.stampScale - 1) * Math.max(0, 1 - t / M.stampIn) ** 2);
      return;
    }
    hudUpdate = scene === 'battle' && run.battle ? battleHud(content, stage, run, add, () => pause(true)) :
      hud(content, stage, run, add, () => pause(true));
    if (scene === 'offer') {
      const tray = { x, y: stage.bottom - 143, w, h: 140 };
      panel(content, tray);
      // The wheel must remain a live drop target. Use only the free space above its effect line.
      const room = h - rewardLift(stage) - 112 - stage.layout.ringR - 79 - 69;
      const paintingHeight = Math.min(w * .48, Math.max(0, room - 104));
      const showPainting = paintingHeight >= 85;
      const head = y + 69 + (showPainting ? paintingHeight : 0);
      if (showPainting) {
        const prize = image(content, art, 'prize', cx, y + 69 + paintingHeight / 2, w - 10, paintingHeight, true);
        const clip = ink().roundRect(x + 5, y + 69, w - 10, paintingHeight + 7, 8).fill(C.ink);
        content.addChild(clip);
        prize.mask = clip;
      }
      panel(content, { x: x + 5, y: head, w: w - 10, h: 80 });
      const selected = selectedCard === null ? null : run.state.offers[selectedCard];
      const hint = !selected ? COPY.ui.offerHint : selected.kind === 'relic' ? COPY.ui.relicHint : COPY.ui.equipHint;
      label(content, selected ? offerFace(selected).copy.name : COPY.ui.pickOne, cx, head + 9,
        { size: 21, kai: true, color: C.gold });
      label(content, hint, cx, head + 45, { size: 14, color: C.paperHi });
      const cardLayer = new Container();
      content.addChild(cardLayer);
      const offers = run.state.offers;
      const width = Math.min(119, (w - (offers.length + 1) * 5) / offers.length);
      cards = offers.map((offer, index) => {
        const r = { x: cx + (index - (offers.length - 1) / 2) * (width + 5) - width / 2,
          y: tray.y + 4, w: width, h: tray.h - 8 };
        const face = offerFace(offer);
        card(cardLayer, art, r, face.copy, face.form, face.icon, selectedCard === index);
        return r;
      });
      if (notice) bubble(content, { x: x + 9, y: head + 15, w: w - 18, h: 50 }, notice);
      add('skip', `${COPY.ui.skip}\n+${run.skipStones} ${COPY.ui.stones}`, { x: x + w - 78, y: tray.y - 49, w: 78, h: M.btnH },
        () => completeReward({ op: 'skip' }), false);
      updateMotion = t => {
        cardLayer.y = (1 - Math.min(1, t / T.cardRise)) ** 2 * 25;
        cardLayer.alpha = Math.min(1, .45 + t / T.cardRise);
      };
    }
  }

  async function show(next: Exclude<Scene, 'loading'>) {
    intended = next;
    loadFailed = null;
    confirmStart = false;
    notice = null;
    pressGlow.clear();
    const version = ++generation;
    pointer = undefined;
    selectedCard = null;
    tune = next === 'tune' && run ? new TuneDraft(run) : undefined;
    tuneMotion = undefined;
    bagPage = null;
    if (next === 'map' && run) {
      selectedNode = null;
      mapGoal = defaultScroll(stage, run);
      mapOffset = scene === 'map' ? mapOffset : clamp(mapGoal + 64, 0, Math.max(0, mapHeight - mapWindow(stage).h));
    }
    if (next !== 'offer' && next !== 'realm') {
      stagedSlots = [...SLOT_INDICES];
      swaps.length = 0;
    }
    const retainBattle = combatScene(scene) && combatScene(next) && !!battleView && next !== 'battle';
    if (!retainBattle) {
      battleView?.destroy();
      battleView = undefined;
    }
    wheel = undefined;
    wheelView = undefined;
    age = 0;
    lastDantian = -Infinity;
    const covered = !!atlas && artFor[next].every(id => atlas!.textures.has(id));
    if (!covered && scope !== artFor[next] && !(scope === BATTLE_ART && combatScene(next))) {
      clear(content);
      clear(backdrop);
      clear(spill);
      clear(hover);
      atlas?.unload();
      atlas = undefined;
      scope = undefined;
      scene = 'loading';
      refresh();
      if (visible && paused) app.render();
      let loaded: SceneAtlas;
      try {
        loaded = await loadAtlas('atlas', new Set(artFor[next]));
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
      scope = artFor[next];
    }
    if (combatScene(next) && !battleView && run && atlas) {
      battleView = new BattleView(atlas.textures, run, play);
      battleView.setEffects(simple);
      backdrop.addChild(battleView.root);
      lift = next === 'battle' ? 0 : rewardLift(stage);
    }
    scene = next;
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
      if (command.op === 'choose_offer' && run.state.offers[command.index]?.kind === 'art') {
        notice = COPY.hints.bagFull;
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
      const budget = Math.min(simBacklog, Math.round(250_000 * Math.max(1, timeScale)));
      simBacklog -= budget;
      try { simBacklog += simulate(budget); } catch (error) { console.error(error); }
    }
    // Once the battle has ended (slow-motion outro), gestures from the battle scene must not reach the map.
    if (scene === 'battle' && !run?.battle) return false;
    if (!safeApply(command)) return false;
    afterWork();
    if (command.op === 'choose_node' && scene === 'map' && run?.state.phase === 'map') void show('map');
    return true;
  }

  function afterWork() {
    if (!run) return;
    const events = run.drainEvents();
    for (const ledger of run.drainLedgers()) lastVoidedMilli = ledger.voided;
    consume(events);
    if (scene === 'battle' && run.state.phase !== 'battle') {
      generation++; // gestures begun in the battle must not commit after it ends
      pointer = undefined;
      clear(hover);
      afterBattle = events.some(event => event.type === 'realm') ? 'realm' : run.state.phase;
      slowRemaining = .94;
    } else if (scene === 'tune' ? run.state.phase === 'map' && restTuning : run.state.phase !== scene) {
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
    battleView?.events(events);
  }

  function rewardLift(s: Stage) {
    return Math.max(s.safe.h * .10, 143);
  }

  function animate(dt: number) {
    age += dt;
    if (!run) { updateMotion?.(age); return; }
    if (pointer && !pointer.moved && !pointer.held && !paused) inspect(pointer);
    if (pointer?.held) return;
    const drag = pointer?.moved && pointer.drag.kind === 'wheel' ? pointer.drag.angle : null;
    if (scene === 'battle' || scene === 'offer') {
      const target = scene === 'offer' ? rewardLift(stage) : 0;
      lift = target + (lift - target) * Math.exp(-dt * 4 / T.liftWheel);
      if (timeScale !== 1 || !run.battle) battleView?.advanceFeedback(Math.round(dt * 1e6));
      wheel = battleView?.draw(stage, dt, lift, drag, scene === 'battle', swaps.length ? stagedSlots : undefined);
    } else if (scene === 'tune' && tune) {
      const moving = new Map<SlotIndex, Point>();
      const lastRow = rows[rows.length - 1];
      const wheelTop = lastRow.y + lastRow.h + 10;
      const wheelBottom = stage.bottom - 48;
      const center = (wheelTop + wheelBottom + 24) / 2;
      const tuneLift = stage.layout.wheelY - center;
      if (tuneMotion) {
        const t = clamp((age - tuneMotion.start) / .2, 0, 1);
        const slide = (1 - t) ** 2;
        const a = rows.find(row => row.index === tuneMotion!.left)!;
        const b = rows.find(row => row.index === tuneMotion!.right)!;
        const rotation = -run.state.activeSlotIndex * SLOT_STEP;
        const p = pointOnWheel(stage, rotation, a.index, tuneLift);
        const q = pointOnWheel(stage, rotation, b.index, tuneLift);
        const arc = Math.sin(t * Math.PI) * 24;
        const dx = q.x - p.x, dy = q.y - p.y;
        const len = Math.hypot(dx, dy);
        moving.set(a.index, { x: p.x + dx * slide - arc * dy / len, y: p.y + dy * slide + arc * dx / len });
        moving.set(b.index, { x: q.x - dx * slide + arc * dy / len, y: q.y - dy * slide - arc * dx / len });
        a.row.y = a.y + (b.y - a.y) * slide;
        b.row.y = b.y + (a.y - b.y) * slide;
        a.row.x = arc;
        b.row.x = -arc;
        if (t === 1) tuneMotion = undefined;
      }
      wheel = wheelView?.draw(stage, run, age, dt, tuneLift, null, {
        preview: tune.slots, selected: tune.selected, moving,
      });
    } else if (scene === 'map' && Math.abs(mapOffset - mapGoal) > .3 && pointer?.drag.kind !== 'map') {
      setMapOffset(mapGoal + (mapOffset - mapGoal) * Math.exp(-dt * 4 / T.mapScroll));
    }
    if (notice && age >= noticeUntil) { notice = null; refresh(); }
    hudUpdate?.(dt);
    updateMotion?.(age);
  }

  function highlight(target?: Box) {
    pressGlow.clear();
    if (target) pressGlow.roundRect(target.x, target.y, target.w, target.h, 7)
      .fill({ color: C.gold, alpha: .21 }).stroke({ color: C.paperHi, width: 2 });
    if (paused && visible) app.render();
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
      const slot = scene === 'tune' ? tuneSlotAt(p) : slotAt(p)?.index;
      let drag: Drag = { kind: 'tap' };
      const buttonHits = paused ? pauseButtons : buttons;
      const overButton = buttonHits.find(r => contains(r, p));
      if (overButton) highlight(overButton);
      if (paused && !overButton && book && contains(book.area, p)) drag = { kind: 'book', offset: bookOffset };
      if (!paused && !overButton && bagPage === null) {
        const index = cards.findIndex(r => contains(r, p));
        if (index >= 0) drag = { kind: 'card', index };
        else if (slot !== undefined && (scene === 'offer' || scene === 'tune')) drag = { kind: 'slot', index: slot };
        else if (scene === 'battle' && wheel && within(p, wheel.center, stage.layout.ringR + stage.layout.slotR)) {
          drag = { kind: 'wheel', angle: 0, lastAngle: angle(p, wheel.center), direction: 0, reversed: false, tooth: 0,
            top: run!.battle?.wheel.top ?? run!.state.activeSlotIndex };
        } else if (scene === 'map' && routeArea && contains(routeArea, p)) drag = { kind: 'map', offset: mapOffset };
      }
      pointer = { id: p.id, start: p, at: p, started: performance.now(), moved: false, drag, generation,
        inspect: paused || overButton || bagPage !== null || !['battle', 'tune', 'offer'].includes(scene) ? undefined : slot };
      return;
    }
    if (!pointer || p.id !== pointer.id) return;
    const gesture = pointer;
    if (gesture.drag.kind === 'tap' && (p.phase !== 'move' || !within(gesture.start, p, maxDistance))) highlight();
    if (p.phase === 'cancel') {
      pointer = undefined;
      clear(hover);
      return;
    }
    gesture.at = p;
    if (!within(gesture.start, p, maxDistance) && !gesture.held) gesture.moved = true;
    if (gesture.held) gesture.held(gesture.start.y - p.y);
    else if (gesture.moved) move(gesture);
    else if (p.phase === 'up') inspect(gesture);
    if (p.phase !== 'up') return;
    pointer = undefined;
    clear(hover);
    // A press that began under another scene (or during loading) never commits in the new one.
    if (gesture.held || gesture.generation !== generation) return;
    if (gesture.moved) settleDrag(gesture);
    else tap(gesture, p);
  }

  function inspect(gesture: Pointer) {
    if (!run || !atlas || performance.now() - gesture.started < HOLD_MS) return;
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
    return rows.find(row => contains(row, p))?.index ?? slotAt(p)?.index;
  }

  function tuneItem(index: SlotIndex) {
    if (!tune || bagPage !== null) return;
    if (tune.selectedBag) {
      tune.equip(index);
      play('tap');
    } else if (tune.selected === index) tune.selected = null;
    else if (tune.selected === null) tune.selected = index;
    else { swapTune(tune.selected, index); return; }
    refresh();
  }

  function swapTune(left: SlotIndex, right: SlotIndex) {
    if (!tune || left === right) return;
    tune.swap(left, right);
    tuneMotion = { left, right, start: age };
    play('tooth');
    refresh();
    animate(0);
  }

  /** Redraws only the selected-node panel (never the whole route, which leaks GL buffers in Pixi 8.12). */
  function drawNodePanel() {
    clear(mapPanel);
    buttons = buttons.filter(b => b.id !== 'enter');
    if (!selectedNode || !run || scene !== 'map') return;
    nodePanel(mapPanel, stage, run, selectedNode, (layer, id, title, rect, action) => {
      buttons.push({ id, ...rect, action });
      button(layer, rect, title, true);
    }, id => dispatch({ op: 'choose_node', targetNodeId: id }));
  }

  function setMapOffset(value: number) {
    mapOffset = value;
    if (mapScroll) mapScroll.y = -value;
  }

  /** Route markers in screen space for the current scroll offset. */
  function screenNodes() {
    const area = routeArea;
    return nodes.map(n => {
      const y = n.y - mapOffset;
      return { ...n, y, visible: !!area && y - n.radius >= area.y && y + 38 <= area.y + area.h };
    });
  }

  function slotAt(p: Point) {
    return wheel?.slots.find(slot => within(slot, p, slot.radius));
  }
  const angle = (p: Point, center: Point) => Math.atan2(p.y - center.y, p.x - center.x);
  function move(gesture: Pointer) {
    const { drag, at, start } = gesture;
    if (drag.kind === 'wheel' && wheel) {
      const now = angle(at, wheel.center);
      const delta = Math.atan2(Math.sin(now - drag.lastAngle), Math.cos(now - drag.lastAngle));
      drag.lastAngle = now;
      if (Math.abs(delta) < .006) return;
      const direction = Math.sign(delta);
      if (drag.direction && drag.direction !== direction && Math.abs(delta) > .045) drag.reversed = true;
      if (Math.abs(delta) > .045) drag.direction = direction;
      drag.angle += delta;
      const tooth = Math.round(drag.angle / (SLOT_STEP / 3));
      if (drag.tooth !== tooth) play('tooth');
      drag.tooth = tooth;
    } else if (drag.kind === 'book') {
      scrollBook(drag.offset + start.y - at.y, true);
    } else if (drag.kind === 'map') {
      setMapOffset(clamp(drag.offset + start.y - at.y, 0, Math.max(0, mapHeight - mapWindow(stage).h)));
      mapGoal = mapOffset;
      if (selectedNode) { selectedNode = null; drawNodePanel(); }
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
      const teeth = -Math.round(drag.angle / SLOT_STEP);
      if (teeth) dispatch({ op: 'drag', dir: teeth > 0 ? 1 : -1, teethPassed: Math.abs(teeth),
        targetSlotIdx: wrapSlot(drag.top + teeth), reversed: drag.reversed });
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
    if (scene === 'map') {
      const node = screenNodes().find(n => n.visible && n.open && within(n, p, n.radius));
      if (node) {
        selectedNode = node.id;
        play('tap');
        drawNodePanel();
      }
      return;
    }
    const slot = slotAt(p);
    if (scene === 'offer') {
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
      const index = tuneSlotAt(p);
      if (index !== undefined) tuneItem(index);
      return;
    }
    if (scene !== 'battle' || !run.battle || !wheel || !battleView) return;
    if (performance.now() - gesture.started >= 400) return;
    const sim = run.battle.wheel;
    if (slot && ((sim.bodyId === 'sanxiu' && sim.pipePending && !sim.puzzleLockActive) || sim.canRelease(slot.index))) {
      dispatch({ op: 'tap_slot', slotIdx: slot.index });
    } else if (within(p, wheel.center, stage.layout.danR)) {
      // Debounce on the input's wall clock, not the render-animation clock (which caps each frame at 35 ms).
      const now = performance.now();
      if (now - lastDantian < 300) return;
      lastDantian = now;
      dispatch({ op: 'tap_dantian' });
    } else {
      const cloud = battleView.cloudTargets.find(item => contains(item, p));
      const enemy = [...battleView.enemies].reverse().find(item => contains(item, p));
      if (cloud) dispatch({ op: 'tap_cloud', cloud: cloud.index });
      else if (enemy) dispatch({ op: 'tap_enemy', enemyUid: enemy.uid });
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
    if (run && scene === 'map') mapOffset = mapGoal = defaultScroll(stage, run);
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
    if (!visible || paused) { simBacklog = simResidue = 0; return; }
    let simulating = false;
    if (scene === 'battle' && run) {
      if (!run.battle) {
        slowRemaining -= dt * Math.max(1, Math.sqrt(timeScale));
        if (slowRemaining <= 0) void show(afterBattle);
      } else if (timeScale) {
        simulating = true;
        // ticker.elapsedMS is the uncapped wall delta (deltaMS is clamped by minFPS); the 35 ms cap on dt is for
        // presentation only. The simulation catches up at most 0.25 s × speed per render frame and carries the rest.
        const speed = Math.max(1, timeScale);
        // Same cumulative rounding with a signed residue as core/clock.ts, so 1.81 + 8.19 ms equals one 10 ms frame.
        const owed = Math.max(0, ticker.elapsedMS) * 1000 * timeScale + simResidue;
        const whole = Math.round(owed);
        simResidue = owed - whole;
        simBacklog += whole; // never truncated: a long frame is caught up over the following frames
        const budget = Math.min(simBacklog, Math.round(250_000 * speed));
        simBacklog -= budget;
        try { simBacklog += simulate(budget); } catch (error) { console.error(error); }
      }
    }
    if (!simulating) simBacklog = simResidue = simStall = 0;
    if (!holdPresentation) animate(dt);
  }

  const init = app.init({
    canvas: platform.canvas, preference: 'webgl', preferWebGLVersion: wechat ? 1 : 2, skipExtensionImports: true,
    antialias: !simple && platform.devicePixelRatio < 2, powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: false, width: renderWidth(), height: stage.logicalHeight, resolution: resolution(),
    backgroundColor: C.ink, autoStart: false,
  }).then(async () => {
    viewportLayer.addChild(backdrop, content, hover, overlay, pressGlow);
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
  });

  const debug = Object.freeze({
    get scene() { return scene; },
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
        buttons: (paused ? pauseButtons : buttons).map(({ action, ...r }) => box(r)),
        mapScrolling: scene === 'map' && Math.abs(mapOffset - mapGoal) > .3,
        tuneRows: rows.map(({ row, ...r }) => box(r)), tuneSelected: tune?.selected ?? null,
        tuneMoving: !!tuneMotion, bookOffset, bookSections: book?.offsets.length ?? 0,
        cards: cards.map(box), slots: wheel?.slots.map(circle) ?? [], dantian: wheel ? point(wheel.center) : null,
        nodes: screenNodes().map(circle), enemies: scene === 'battle' ? battleView?.enemies.map(box) ?? [] : [],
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
        affairs: s.worldState.unfinishedAffairs.length, top: b?.wheel.top ?? s.activeSlotIndex, pipePending: b?.wheel.pipePending,
        puzzleLock: b?.wheel.puzzleLockActive, ultimate: b?.wheel.canUseUltimate, flow: b?.wheel.dantianTotalMilli,
        time: b?.elapsedMs, lock: b?.lockId, cloudLock: b?.cloudLock, breakWindow: b?.breakWindow,
        enemies: b?.enemies, clouds: b?.clouds,
        lastCommand: s.commandLog[s.commandLog.length - 1]?.command, commandCount: s.commandLog.length, offerIds: s.offers.map(offer => offer.id),
        won: s.settlement?.won, diagnoses: sheet?.diagnoses, unlocks: sheet?.unlocks, lot: lotRevealed ? s.omenId : null,
        stats, effects: battleView?.diagnostics, lastVoidedMilli, drawCalls: measuredDraws, busyDrawCalls: busyDraws, waveDrawCalls: waveDraws, nextScene: intended,
      });
    },
    hash: () => run?.hash() ?? null,
    // Test-only speed control; release builds ignore it unless launched with ?debug=1.
    /** Debug only: stop the real ticker and feed synthetic frame deltas (ms) at normal speed; returns frame and hash. */
    drive: (deltas: number[]) => {
      if (!debugEnabled || !run) return null;
      app.stop();
      const saved = timeScale;
      timeScale = 1;
      for (const ms of deltas) tick({ deltaMS: ms, elapsedMS: ms });
      timeScale = saved;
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
