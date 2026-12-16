// Only the WebAudio methods supported by both browsers and WeChat are needed.
export type SoundContext = Pick<AudioContext,
  'destination' | 'state' | 'resume' | 'suspend' | 'createBufferSource'> & {
  decodeAudioData(
    bytes: ArrayBuffer, success: (sound: AudioBuffer) => void, failure: (error: unknown) => void,
  ): void | { then?: unknown };
};

export function createShortAudio(
  open: () => SoundContext | undefined,
  read: ((path: string) => Promise<ArrayBuffer>) | undefined,
  fallback?: { play(path: string, start: number, duration?: number): void; stop(): void },
) {
  const encoded = new Map<string, ArrayBuffer>();
  const decoded = new Map<string, Promise<AudioBuffer>>();
  let context: SoundContext | undefined;
  let unlocked = false;
  let visible = true;

  function resume() {
    visible = true;
    if (context && context.state !== 'running') {
      void Promise.resolve(context.resume()).catch(() => { /* wait for the next gesture */ });
    }
  }

  return {
    resume,
    suspend() {
      visible = false;
      if (context) void Promise.resolve(context.suspend()).catch(() => {});
      fallback?.stop();
    },
    unlock() {
      if (!unlocked) {
        unlocked = true;
        try { context = open(); } catch { /* allow the native audio fallback */ }
      }
      resume();
    },
    async preloadSfx(path: string) {
      if (read && !encoded.has(path)) encoded.set(path, await read(path));
    },
    /** `rate` re-pitches the WebAudio voice; the native fallback cannot and plays the clip as recorded. */
    playSfx(clip: string, rate = 1) {
      const [path, fragment] = clip.split('#t=');
      const [start, end] = fragment ? fragment.split(',').map(Number) : [0];
      const duration = end === undefined ? undefined : end - start;
      if (!unlocked || !visible) return;
      if (!context) {
        fallback?.play(path, start, duration);
        return;
      }
      const runtime = context;
      const bytes = encoded.get(path);
      if (!bytes) return;
      let buffer = decoded.get(path);
      if (!buffer) {
        // Some WeChat base libraries support callbacks without returning a Promise.
        buffer = new Promise<AudioBuffer>((resolve, reject) => {
          const result = runtime.decodeAudioData(bytes.slice(0), resolve, reject);
          if (typeof result?.then === 'function') result.then(resolve, reject);
        }).catch(error => {
          decoded.delete(path);
          throw error;
        });
        decoded.set(path, buffer);
      }
      void buffer.then(sound => {
        if (!visible) return;
        const source = runtime.createBufferSource();
        source.buffer = sound;
        // The offset and duration below are measured in buffer time, so a re-pitched cue still ends on its own slice.
        if (rate !== 1 && source.playbackRate) source.playbackRate.value = rate;
        source.connect(runtime.destination);
        source.start(0, start, duration);
      }).catch(() => {
        if (visible) fallback?.play(path, start, duration);
      });
    },
  };
}
