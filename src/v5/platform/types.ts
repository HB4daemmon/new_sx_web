import type { Track } from './soundtrack.js';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Viewport extends Size {
  /** Logical layout before scaling, in CSS pixels relative to the canvas. */
  safeArea: Rect;
  capsule: Rect | null;
}

export interface LogicalPointer {
  phase: 'down' | 'move' | 'up' | 'cancel';
  id: number;
  x: number;
  y: number;
}

export type Unsubscribe = () => void;
export type LaunchQuery = Readonly<Record<string, string>>;
export type Sound = 'tap' | 'tooth' | 'hit' | 'seal' | 'ultimate' | 'clear' |
  'sword' | 'fire' | 'thunder' | 'bell' | 'greatsword' | 'kill' | 'orb' | 'tier1' | 'tier2' | 'tier3' | 'ready' | 'bead' | 'wall' | 'drum' | 'clank';
export type Vibration = 'light' | 'medium' | 'heavy';

export interface PlatformAdapter {
  canvas: HTMLCanvasElement;
  readonly devicePixelRatio: number;
  readonly lowEnd?: boolean;
  sceneBackground?(artId: string): void;
  viewport(): Viewport;
  /** Fired after the viewport dimensions, safe area and pixel ratio have been updated. */
  onViewportChange(listener: (viewport: Viewport) => void): Unsubscribe;
  storage: {
    /** Save a whole node snapshot as a single serialized value. */
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
  };
  audio: {
    /** Call from a pointer gesture before playing the first sound. */
    unlock(): void;
    /** Preload a short, bundled sound for playback by path. */
    preloadSfx(path: string): Promise<void>;
    /** `rate` (1 = as recorded) re-pitches the cue where the backend can; others play it unchanged. */
    playSfx(path: string, rate?: number): void;
    music(track: Track | null): void;
    /** Briefly lower the music under a peak moment, then restore it. */
    duck?(milliseconds?: number): void;
    playSample(sound: Sound, rate?: number): boolean;
    playCue?(sound: Sound, heavy: boolean, rate?: number): void;
  };
  vibrate(type: Vibration, milliseconds?: number): void;
  onPointer(logicalSize: () => Size, listener: (pointer: LogicalPointer) => void): Unsubscribe;
  /** Save synchronously inside the listener. */
  onHide(listener: () => void): Unsubscribe;
  /** Resume audio and let the scene enter its paused state. */
  onShow(listener: (query: LaunchQuery) => void): Unsubscribe;
  launchQuery(): LaunchQuery;
  rewardedVideo(): Promise<'unavailable'>;
  share(): Promise<'unavailable'>;
}

export function logicalPointer(
  phase: LogicalPointer['phase'], id: number, x: number, y: number, viewport: Size, logical: Size,
): LogicalPointer {
  return { phase, id, x: x * logical.width / viewport.width, y: y * logical.height / viewport.height };
}

export async function unavailable(): Promise<'unavailable'> {
  return 'unavailable';
}
