import { createShortAudio } from './audio.js';
import { logicalPointer, unavailable, type LogicalPointer, type PlatformAdapter, type Viewport } from './types.js';

export function createWebPlatform(canvas: HTMLCanvasElement): PlatformAdapter {
  const viewportListeners = new Set<(viewport: Viewport) => void>();
  const readViewport = ({ width, height, left, top, right, bottom }: DOMRect): Viewport => {
    const style = getComputedStyle(document.body);
    const inset = (edge: string) => parseFloat(style.getPropertyValue(`--safe-${edge}`)) || 0;
    return { width, height, safeArea: {
      left: Math.max(0, inset('left') - left), top: Math.max(0, inset('top') - top),
      right: width - Math.max(0, right - innerWidth + inset('right')),
      bottom: height - Math.max(0, bottom - innerHeight + inset('bottom')),
    }, capsule: null };
  };
  let viewport = readViewport(canvas.getBoundingClientRect());
  let pixelRatio = window.devicePixelRatio || 1;
  function refreshViewport(bounds = canvas.getBoundingClientRect()) {
    const next = readViewport(bounds);
    const ratio = window.devicePixelRatio || 1;
    if (next.width === viewport.width && next.height === viewport.height && ratio === pixelRatio &&
        next.safeArea.top === viewport.safeArea.top && next.safeArea.right === viewport.safeArea.right &&
        next.safeArea.bottom === viewport.safeArea.bottom && next.safeArea.left === viewport.safeArea.left) return;
    viewport = next;
    pixelRatio = ratio;
    for (const listener of viewportListeners) listener(viewport);
  }
  window.addEventListener('resize', () => refreshViewport());
  new ResizeObserver(() => refreshViewport()).observe(canvas);

  const launchQuery = () => Object.fromEntries(new URLSearchParams(location.search));
  const audio = createShortAudio(() => {
    const Constructor = window.AudioContext ?? (window as Window & {
      webkitAudioContext?: typeof AudioContext;
    }).webkitAudioContext;
    return Constructor ? new Constructor() : undefined;
  }, async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`SFX could not load: ${path}`);
    return response.arrayBuffer();
  });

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

  return {
    canvas,
    get devicePixelRatio() { return pixelRatio; },
    viewport: () => viewport,
    onViewportChange(listener) {
      viewportListeners.add(listener);
      return () => { viewportListeners.delete(listener); };
    },
    storage: {
      get: key => localStorage.getItem(key),
      set: (key, value) => localStorage.setItem(key, value),
      remove: key => localStorage.removeItem(key),
    },
    audio,
    vibrate: type => { navigator.vibrate?.({ light: 10, medium: 20, heavy: 35 }[type]); },
    onPointer(logicalSize, listener) {
      const phases = {
        pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'cancel',
      } as const;
      const onPointer = (event: PointerEvent) => {
        const phase: LogicalPointer['phase'] = phases[event.type as keyof typeof phases];
        if (phase === 'down') canvas.setPointerCapture(event.pointerId);
        const bounds = canvas.getBoundingClientRect();
        if (viewport.width && viewport.height) {
          listener(logicalPointer(phase, event.pointerId,
            event.clientX - bounds.left, event.clientY - bounds.top, viewport, logicalSize()));
        }
      };
      const events = Object.keys(phases) as (keyof typeof phases)[];
      for (const event of events) canvas.addEventListener(event, onPointer);
      return () => {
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
