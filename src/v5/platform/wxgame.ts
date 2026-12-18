import { withSoundtrack, type MusicPlayer } from './soundtrack.js';
import { createShortAudio, type SoundContext } from './audio.js';
import {
  logicalPointer, unavailable, type LaunchQuery, type Rect, type Vibration, type Viewport,
} from './types.js';
import type { PlatformV5, WorkerLike } from './types-v5.js';

/** 存档值带前缀：微信对缺失键返回空串，以此区分本游戏写入的值。 */
export const WX_STORAGE_TAG = 'v5:';

interface WxWorker {
  postMessage(data: unknown): void;
  onMessage(listener: (data: any) => void): void;
  terminate(): void;
}

interface WxTouch {
  identifier: number;
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
}
type TouchListener = (event: { changedTouches: readonly WxTouch[] }) => void;
type ShowListener = (options?: { query?: Record<string, string> }) => void;
interface WxWindowSize {
  windowWidth: number;
  windowHeight: number;
}
interface WxWindowInfo extends WxWindowSize {
  pixelRatio: number;
  screenTop?: number;
  safeArea?: Rect;
  benchmarkLevel?: number;
}

interface InnerAudio extends MusicPlayer {
  src: string;
  volume: number;
  startTime?: number;
  stop(): void;
  play(): void;
}

export interface WxGameApi {
  loadSubpackage?(options: { name: string; success(): void; fail(error: unknown): void }): void;
  createCanvas(): HTMLCanvasElement;
  createImage(): HTMLImageElement;
  getWindowInfo?(): WxWindowInfo;
  getSystemInfoSync?(): WxWindowInfo;
  getDeviceInfo?(): { benchmarkLevel?: number };
  onWindowResize?(listener: (size: WxWindowSize) => void): void;
  getMenuButtonBoundingClientRect(): Rect;
  getLaunchOptionsSync(): { query?: Record<string, string> };
  setInnerAudioOption(options: { obeyMuteSwitch: boolean; mixWithOther: boolean }): void;
  createWebAudioContext?(): SoundContext;
  createInnerAudioContext?(): InnerAudio;
  onAudioInterruptionEnd?(listener: () => void): void;
  getFileSystemManager(): {
    readFileSync(path: string, encoding: 'utf8'): string;
    readFile(options: {
      filePath: string;
      success(result: { data: ArrayBuffer }): void;
      fail(error: unknown): void;
    }): void;
  };
  createWorker?(path: string): WxWorker;
  loadFont?(path: string): string | null;
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
  vibrateShort(options: { type: Vibration }): void;
  onShow(listener: ShowListener): void;
  onHide(listener: () => void): void;
  onTouchStart(listener: TouchListener): void;
  onTouchMove(listener: TouchListener): void;
  onTouchEnd(listener: TouchListener): void;
  onTouchCancel(listener: TouchListener): void;
  offTouchStart(listener: TouchListener): void;
  offTouchMove(listener: TouchListener): void;
  offTouchEnd(listener: TouchListener): void;
  offTouchCancel(listener: TouchListener): void;
}

declare const wx: WxGameApi;

export function createWxPlatform(api = wx, { webAudio = false } = {}): PlatformV5 {
  api.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: true });
  const canvas = api.createCanvas(); // The first WeChat canvas is the screen.
  const fs = api.getFileSystemManager();
  const pool: InnerAudio[] = [];
  const skills = new Map<string, InnerAudio>();
  const stopTimers: (ReturnType<typeof setTimeout> | undefined)[] = [];
  const poolSize = 4;
  let nextAudio = 0;
  // WeChat's obeyMuteSwitch option applies to InnerAudioContext on iOS.
  const shortAudio = createShortAudio(() => webAudio ? api.createWebAudioContext?.() : undefined, webAudio ? filePath =>
    new Promise((resolve, reject) => {
      fs.readFile({ filePath, success: ({ data }) => resolve(data), fail: reject });
    }) : undefined, {
    play(path, start, duration) {
      if (!api.createInnerAudioContext) return;
      // Keep long skill tails out of the rotating tap/hit pool.
      if (path.startsWith('music/')) {
        let skill = skills.get(path);
        if (!skill) {
          skill = api.createInnerAudioContext();
          skill.src = path;
          skill.volume = .85;
          skills.set(path, skill);
        } else skill.stop();
        skill.play();
        return;
      }
      const index = nextAudio;
      nextAudio = (nextAudio + 1) % poolSize;
      const sound = pool[index] ?? (pool[index] = api.createInnerAudioContext());
      clearTimeout(stopTimers[index]);
      sound.stop();
      if (sound.src !== path) sound.src = path;
      sound.startTime = start;
      sound.volume = 0.65;
      sound.play();
      if (duration !== undefined) stopTimers[index] = setTimeout(() => sound.stop(), duration * 1000);
    },
    stop() {
      for (const skill of skills.values()) skill.stop();
      pool.forEach((sound, index) => { clearTimeout(stopTimers[index]); sound.stop(); });
    },
  });

  const audio = withSoundtrack(shortAudio, () => api.createInnerAudioContext?.(), () =>
    new Promise<void>((success, fail) => {
      if (!api.loadSubpackage) { fail(new Error('Subpackages unavailable')); return; }
      api.loadSubpackage({ name: 'music', success, fail });
    }));

  let query: LaunchQuery = { ...api.getLaunchOptionsSync().query };
  let visible = true;
  const show = new Set<(query: LaunchQuery) => void>();
  const hide = new Set<() => void>();
  const viewportListeners = new Set<(viewport: Viewport) => void>();
  let geometry = readGeometry();
  let benchmark = geometry.benchmark;
  try { benchmark ??= api.getDeviceInfo?.().benchmarkLevel; }
  catch { /* Older base libraries may not report a benchmark. */ }
  function refreshGeometry(size?: WxWindowSize) {
    if (size && !(size.windowWidth > 0 && size.windowHeight > 0)) return;
    geometry = readGeometry(size);
    for (const listener of viewportListeners) listener(geometry.viewport);
  }
  api.onWindowResize?.(refreshGeometry);
  api.onAudioInterruptionEnd?.(() => { if (visible) audio.resume(); });
  api.onShow(options => {
    visible = true;
    if (options) query = { ...options.query };
    audio.resume();
    if (!api.onWindowResize) refreshGeometry();
    for (const listener of show) listener(query);
  });
  api.onHide(() => {
    visible = false;
    try {
      for (const listener of hide) listener();
    } finally {
      audio.suspend();
    }
  });

  function readGeometry(size?: WxWindowSize) {
    let info: WxWindowInfo | undefined;
    try { info = api.getWindowInfo?.(); } catch { /* older base libraries can reject this call */ }
    if (!info?.windowWidth || !info.windowHeight) info = api.getSystemInfoSync?.();
    const { windowWidth: width, windowHeight: height } = size ?? info ?? { windowWidth: 0, windowHeight: 0 };
    if (!(width > 0 && height > 0)) throw new Error('WeChat window size is unavailable');
    const { safeArea, screenTop = 0, pixelRatio } = info ?? {};
    const capsule = api.getMenuButtonBoundingClientRect();
    const fromScreen = (rect: Rect) => ({
      left: rect.left, right: rect.right, top: rect.top - screenTop, bottom: rect.bottom - screenTop,
    });
    return {
      benchmark: info?.benchmarkLevel,
      pixelRatio: pixelRatio || 1,
      viewport: {
        width, height,
        safeArea: safeArea ? fromScreen(safeArea) : { left: 0, top: 0, right: width, bottom: height },
        capsule: capsule && capsule.right > capsule.left && capsule.bottom > capsule.top ? fromScreen(capsule) : null,
      },
    };
  }

  return {
    kind: 'wechat',
    atlasDir: 'atlas',
    clayAtlasDir: 'clay',
    async readJson<T>(path: string) {
      return JSON.parse(fs.readFileSync(path, 'utf8')) as T;
    },
    createWorker(name): WorkerLike | null {
      // game.json 声明 workers 根目录；旧基础库没有该接口时由调用方在主线程计算。
      try { return api.createWorker?.(`workers/${name}.js`) ?? null; } catch { return null; }
    },
    async loadFont(_family, path) {
      // wx.loadFont 只认 ttf/otf；woff/woff2 直接用系统字体兜底。
      if (!/\.(ttf|otf)$/i.test(path)) return null;
      try { return api.loadFont?.(path) || null; } catch { return null; }
    },
    canvas,
    get devicePixelRatio() { return geometry.pixelRatio; },
    lowEnd: benchmark !== undefined && benchmark >= 0 && benchmark < 12,
    viewport: () => geometry.viewport,
    onViewportChange(listener) {
      viewportListeners.add(listener);
      return () => { viewportListeners.delete(listener); };
    },
    storage: {
      get(key) {
        const value = api.getStorageSync(key);
        // WeChat uses an empty string for missing values; our own writes are tagged.
        return typeof value === 'string' && value.startsWith(WX_STORAGE_TAG) ? value.slice(WX_STORAGE_TAG.length) : null;
      },
      set: (key, value) => api.setStorageSync(key, WX_STORAGE_TAG + value),
      remove: key => api.removeStorageSync(key),
    },
    audio,
    vibrate(type) { try { api.vibrateShort?.({ type }); } catch { /* Device has no haptics. */ } },
    onPointer(logicalSize, listener) {
      const phases = [
        ['down', 'onTouchStart', 'offTouchStart'],
        ['move', 'onTouchMove', 'offTouchMove'],
        ['up', 'onTouchEnd', 'offTouchEnd'],
        ['cancel', 'onTouchCancel', 'offTouchCancel'],
      ] as const;
      const handlers = phases.map(([phase, on, off]) => {
        const dispatch: TouchListener = ({ changedTouches }) => {
          const screen = geometry.viewport;
          const size = logicalSize();
          if (!screen.width || !screen.height) return;
          for (const touch of changedTouches) {
            const x = touch.clientX ?? touch.pageX;
            const y = touch.clientY ?? touch.pageY;
            if (x !== undefined && y !== undefined) {
              listener(logicalPointer(phase, touch.identifier, x, y, screen, size));
            }
          }
        };
        api[on](dispatch);
        return () => api[off](dispatch);
      });
      return () => { for (const remove of handlers) remove(); };
    },
    onHide(listener) {
      hide.add(listener);
      return () => { hide.delete(listener); };
    },
    onShow(listener) {
      show.add(listener);
      return () => { show.delete(listener); };
    },
    launchQuery: () => query,
    rewardedVideo: unavailable,
    share: unavailable,
  };
}
