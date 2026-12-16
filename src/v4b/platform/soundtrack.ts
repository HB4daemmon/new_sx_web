import type { Sound } from './types.js';
import type { createShortAudio } from './audio.js';

export type Track = 'roam' | 'battle' | 'rest';
const MUSIC_VOLUME = .48;
const DUCK_VOLUME = .22;
const skills: readonly Sound[] = ['sword', 'fire', 'bell', 'greatsword', 'thunder', 'ultimate'];

export interface MusicPlayer {
  src: string;
  loop: boolean;
  volume: number;
  play(): void | Promise<void>;
  pause(): void;
  readonly paused?: boolean;
  onError?(listener: () => void): void;
  onPause?(listener: () => void): void;
  onStop?(listener: () => void): void;
}

/** Use the original cues while the optional music package is unavailable. */
export function withSoundtrack(
  audio: ReturnType<typeof createShortAudio>,
  create: () => MusicPlayer | undefined,
  load?: () => Promise<void>,
) {
  let player: MusicPlayer | undefined;
  let track: Track | null = null;
  let current: Track | undefined;
  let unlocked = false, visible = true, playing = false;
  let ready = !load, loading = false, prepared = false;
  let attempt = 0;
  let ducking: ReturnType<typeof setTimeout> | undefined;
  const volume = (value: number) => { try { if (player) player.volume = value; } catch { /* keep playing */ } };
  const samples = new Set<Sound>();

  function sync() {
    if (!track || !visible || !unlocked || !ready) {
      if (playing) {
        playing = false;
        attempt++;
        player?.pause();
      }
      return;
    }
    if (playing && current === track) return;
    const id = ++attempt;
    try {
      if (!player) {
        player = create();
        if (!player) return;
        const interrupted = () => {
          if (player?.paused !== false) playing = false;
        };
        player.onPause?.(interrupted);
        player.onStop?.(interrupted);
        player.onError?.(() => { playing = false; current = undefined; });
      }
      if (current !== track) {
        if (playing) player.pause();
        player.loop = true;
        clearTimeout(ducking);
        player.volume = MUSIC_VOLUME;
        player.src = `music/${track}.mp3`;
        current = track;
      }
      playing = true;
      void Promise.resolve(player.play()).catch(() => {
        if (id === attempt) playing = false; // Retry on a later gesture.
      });
    } catch { playing = false; }
  }

  function prepare() {
    if (prepared || loading || !track) return;
    if (!ready && load) {
      loading = true;
      void Promise.resolve().then(load).then(() => {
        loading = false;
        ready = true;
        prepare();
        sync();
      }, () => { loading = false; });
      return;
    }
    prepared = true;
    for (const sound of skills) {
      void audio.preloadSfx(`music/${sound}.wav`).then(() => samples.add(sound), () => {});
    }
  }

  return {
    ...audio,
    music(next: Track | null) {
      track = next;
      prepare();
      sync();
    },
    /** Pull the music under an ultimate's cut-in, then step it back up. */
    duck(milliseconds = 700) {
      if (!player || !playing) return;
      clearTimeout(ducking);
      volume(DUCK_VOLUME);
      ducking = setTimeout(() => {
        volume((MUSIC_VOLUME + DUCK_VOLUME) / 2);
        ducking = setTimeout(() => volume(MUSIC_VOLUME), 120);
      }, milliseconds);
    },
    playSample(sound: Sound, rate = 1) {
      if (!samples.has(sound)) return false;
      audio.playSfx(`music/${sound}.wav`, rate);
      return true;
    },
    unlock() {
      audio.unlock();
      unlocked = true;
      sync();
    },
    suspend() {
      visible = false;
      sync();
      audio.suspend();
    },
    resume() {
      visible = true;
      audio.resume();
      playing = false; // WeChat may have interrupted playback without a hide event.
      sync();
    },
  };
}
