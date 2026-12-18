import { withSoundtrack } from './soundtrack.js';
import { webHaptics } from './web-haptics.js';
import { Audio } from './synth.js';
import { createShortAudio } from './audio.js';
import { logicalPointer, unavailable, type LogicalPointer, type Sound, type Viewport } from './types.js';
import type { PlatformV5, WorkerLike, WorkerName } from './types-v5.js';

const synthCue: Record<Sound, Parameters<Audio['play']>[0]> = {
  tap: 'ui', tooth: 'rotate', hit: 'hit', seal: 'cast', ultimate: 'slash', clear: 'win',
  sword: 'swish', fire: 'fire', thunder: 'thunder', bell: 'bell', greatsword: 'boom', kill: 'kill', orb: 'orb',
  tier1: 'tier', tier2: 'tier', tier3: 'tier', ready: 'ready', bead: 'bead', wall: 'wall', drum: 'drum', clank: 'clank',
};
const cueInterval: Partial<Record<Sound, number>> = { thunder: 110, bell: 140, ultimate: 250, greatsword: 210 };

export interface WebPlatformOptions {
  /** 仍用 DOM 控件的区域（选择器）。其中的单指纵向滑动与点击不被拦截。 */
  domUi?: string;
  /** 资源根（缺省为页面所在目录）。 */
  base?: string;
  /** 透明叠加画布；不给则在主画布后插入一块，并随主画布同步 CSS 位置与尺寸。传 null 不提供。 */
  ink?: HTMLCanvasElement | null;
}

function overlay(canvas: HTMLCanvasElement, given: HTMLCanvasElement | null | undefined) {
  if (given !== undefined) return given ?? undefined;
  const ink = document.createElement('canvas');
  ink.dataset.platform = 'ink';
  ink.setAttribute('aria-hidden', 'true');
  ink.style.cssText = 'position:absolute;pointer-events:none;touch-action:none;margin:0';
  canvas.after(ink);
  return ink;
}

export function createWebPlatform(
  canvas = document.querySelector<HTMLCanvasElement>('#game')!,
  { domUi = '[data-dom-ui]', base = document.baseURI, ink: inkOption }: WebPlatformOptions = {},
): PlatformV5 {
  const url = (path: string) => new URL(path, base).href;
  const ink = overlay(canvas, inkOption);
  function placeInk() {
    // 叠加画布与主画布同在一个定位父级里，按 offset 盒对齐（不受 transform 缩放影响）。
    if (!ink || inkOption !== undefined) return;
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = canvas;
    Object.assign(ink.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }
  placeInk();
  const viewportListeners = new Set<(viewport: Viewport) => void>();
  const visual = window.visualViewport;
  const readViewport = ({ width, height, left, top, right, bottom }: DOMRect): Viewport => {
    const style = getComputedStyle(document.body);
    const inset = (edge: string) => parseFloat(style.getPropertyValue(`--safe-${edge}`)) || 0;
    return { width, height, safeArea: {
      left: Math.max(0, inset('left') - left), top: Math.max(0, (visual?.offsetTop ?? 0) + inset('top') - top),
      right: width - Math.max(0, right - innerWidth + inset('right')),
      bottom: height - Math.max(0, bottom - ((visual?.offsetTop ?? 0) + (visual?.height ?? innerHeight)) + inset('bottom')),
    }, capsule: null };
  };
  function syncVisibleHeight() {
    if (!visual || !visual.height) return;
    document.body.style.setProperty('--viewport-height', `${visual.height}px`);
    document.body.style.setProperty('--viewport-top', `${visual.offsetTop}px`);
  }
  syncVisibleHeight();
  let viewport = readViewport(canvas.getBoundingClientRect());
  let pixelRatio = window.devicePixelRatio || 1;
  function refreshViewport(bounds = canvas.getBoundingClientRect()) {
    placeInk();
    const next = readViewport(bounds);
    const ratio = window.devicePixelRatio || 1;
    if (next.width === viewport.width && next.height === viewport.height && ratio === pixelRatio &&
        next.safeArea.top === viewport.safeArea.top && next.safeArea.right === viewport.safeArea.right &&
        next.safeArea.bottom === viewport.safeArea.bottom && next.safeArea.left === viewport.safeArea.left) return;
    viewport = next;
    pixelRatio = ratio;
    for (const listener of viewportListeners) listener(viewport);
  }
  function onWindowResize() { syncVisibleHeight(); refreshViewport(); }
  window.addEventListener('resize', onWindowResize);
  visual?.addEventListener('resize', onWindowResize);
  visual?.addEventListener('scroll', onWindowResize);
  new ResizeObserver(() => refreshViewport()).observe(canvas);

  const launchQuery = () => Object.fromEntries(new URLSearchParams(location.search));
  const synth = new Audio();
  const haptics = webHaptics(canvas);
  const recent = new Map<Sound, number>();
  const audio = withSoundtrack(createShortAudio(() => {
    synth.unlock();
    return synth.ctx ?? undefined;
  }, async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`SFX could not load: ${path}`);
    return response.arrayBuffer();
  }), () => new window.Audio());

  const hide = new Set<() => void>();
  const show = new Set<(query: ReturnType<typeof launchQuery>) => void>();
  let visible = !document.hidden;
  const setVisible = (next: boolean) => {
    if (visible === next) return;
    visible = next;
    if (next) {
      audio.resume();
      for (const listener of show) listener(launchQuery());
    } else {
      try {
        for (const listener of hide) listener();
      } finally {
        audio.suspend();
      }
    }
  };
  document.addEventListener('visibilitychange', () => setVisible(!document.hidden));
  window.addEventListener('pagehide', () => setVisible(false));
  window.addEventListener('pageshow', () => setVisible(!document.hidden));

  // Block mobile horizontal back/forward swipes, rubber-band scrolling, pinch-zoom and long-press menus
  // on the game stage while keeping vertical scroll and clicks working inside the web-only trial UI.
  let uiTouch: { x: number; y: number } | null = null;
  const inUi = (target: EventTarget | null) =>
    target instanceof Element && target.closest(domUi) !== null;
  document.addEventListener('touchstart', event => {
    if (inUi(event.target) && event.touches.length === 1) {
      uiTouch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      return;
    }
    uiTouch = null;
    // Cancelling touchstart also cancels the tap's click, and the switch-based tap haptic (browsers without
    // navigator.vibrate) is armed by exactly that click. There a single touch away from the screen edges keeps its
    // click: touch-action and the touchmove handler below still stop scrolling, and edge swipes stay cancelled here.
    const touch = event.touches[0];
    const edge = 24;
    if (haptics.needsClick && event.touches.length === 1 && touch.clientX > edge && touch.clientX < window.innerWidth - edge) return;
    event.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', event => {
    if (inUi(event.target) && event.touches.length === 1 && uiTouch) {
      const dx = Math.abs(event.touches[0].clientX - uiTouch.x);
      const dy = Math.abs(event.touches[0].clientY - uiTouch.y);
      if (dx <= dy) return;
    }
    event.preventDefault();
  }, { passive: false });
  document.addEventListener('touchend', () => { uiTouch = null; }, { passive: true });
  document.addEventListener('touchcancel', () => { uiTouch = null; }, { passive: true });
  window.addEventListener('wheel', event => {
    if (Math.abs(event.deltaX) > 0 || !inUi(event.target)) event.preventDefault();
  }, { passive: false });
  window.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
  window.addEventListener('gesturechange', event => event.preventDefault(), { passive: false });
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  return {
    canvas,
    get devicePixelRatio() { return pixelRatio; },
    kind: 'web',
    atlasDir: 'atlas',
    clayAtlasDir: 'clay',
    ink,
    async readJson<T>(path: string) {
      const response = await fetch(url(path));
      if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
      return response.json() as Promise<T>;
    },
    createWorker(name: WorkerName): WorkerLike | null {
      if (typeof Worker !== 'function') return null;
      try {
        const worker = new Worker(url(`${name}.js`), { type: 'module' });
        return {
          postMessage: data => worker.postMessage(data),
          onMessage: listener => worker.addEventListener('message', ({ data }) => listener(data)),
          terminate: () => worker.terminate(),
        };
      } catch { return null; }
    },
    async loadFont(family, path) {
      try {
        const face = new FontFace(family, `url("${url(path)}")`);
        document.fonts.add(await face.load());
        return family;
      } catch { return null; }
    },
    viewport: () => viewport,
    onViewportChange(listener) {
      viewportListeners.add(listener);
      return () => { viewportListeners.delete(listener); };
    },
    storage: {
      // 隐私模式等场景下 localStorage 访问本身会抛错；meta 的 load/save 负责兜底。
      get: key => localStorage.getItem(key),
      set: (key, value) => localStorage.setItem(key, value),
      remove: key => localStorage.removeItem(key),
    },
    audio: {
      ...audio,
      playCue(sound, heavy, rate = 1) {
        if (!visible) return;
        const now = performance.now();
        if (now - (recent.get(sound) ?? -Infinity) < (cueInterval[sound] ?? 0)) return;
        recent.set(sound, now);
        try {
          synth.unlock();
          synth.play(synthCue[sound], heavy ? 1.33 : .78, sound === 'tier3' ? 3 : sound === 'tier2' ? 2 : rate);
          if (sound === 'ultimate') synth.play('boom', 1.2);
        } catch { /* The game can continue on devices without WebAudio. */ }
      },
    },
    vibrate: haptics.vibrate,
    onPointer(logicalSize, listener) {
      haptics.attach();
      const phases = {
        pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'cancel',
      } as const;
      const onPointer = (event: PointerEvent) => {
        const phase: LogicalPointer['phase'] = phases[event.type as keyof typeof phases];
        if (phase === 'down') {
          event.preventDefault();
          canvas.setPointerCapture(event.pointerId);
        }
        // Touch browsers may only grant media activation on release.
        if (phase === 'up' && event.pointerType === 'touch') audio.unlock();
        const bounds = canvas.getBoundingClientRect();
        if (viewport.width && viewport.height) {
          haptics.pointer(event, () => listener(logicalPointer(phase, event.pointerId,
            event.clientX - bounds.left, event.clientY - bounds.top, viewport, logicalSize())));
        }
      };
      const events = Object.keys(phases) as (keyof typeof phases)[];
      for (const event of events) canvas.addEventListener(event, onPointer);
      return () => {
        haptics.dispose();
        for (const event of events) canvas.removeEventListener(event, onPointer);
      };
    },
    onHide(listener) {
      hide.add(listener);
      return () => { hide.delete(listener); };
    },
    onShow(listener) {
      show.add(listener);
      return () => { show.delete(listener); };
    },
    launchQuery,
    rewardedVideo: unavailable,
    share: unavailable,
  };
}
