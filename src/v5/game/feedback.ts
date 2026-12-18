import type { Profile } from '../meta/index.js';
import type { PlatformAdapter, Sound } from '../platform/types.js';
import type { Scene } from './screens.js';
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

export function feedback(platform: PlatformAdapter, settings: Profile['settings']) {
  const soundAt = new Map<Sound, number>();
  let vibrationMs = 0, vibrationAt = -Infinity;
  const { audio } = platform;
  if (!audio.playCue) void audio.preloadSfx(SOUND_FILE).catch(() => {});
  function music(scene: Scene) {
    audio.music(!settings.sfx ? null : scene === 'play' ? 'battle' :
      scene === 'pause' || scene === 'result' || scene === 'draft' ? 'rest' : 'roam');
  }
  function play(sound: Sound, ms = 0, rate = 1) {
    const now = performance.now();
    if (settings.sfx && now - (soundAt.get(sound) ?? -Infinity) >= (SOUND_GAP[sound] ?? 0)) {
      soundAt.set(sound, now);
      if (sound === 'ultimate') audio.duck?.(700);
      if (!audio.playSample(sound, rate)) {
        if (audio.playCue) audio.playCue(sound, ms >= 40, rate);
        else audio.playSfx(SOUND_FILE + '#t=' + CUES[sound], rate);
      }
    }
    ms = Math.round(ms * settings.shake / 2);
    if (ms && (ms > vibrationMs || now - vibrationAt >= Math.max(ms, vibrationMs, 45))) {
      vibrationAt = now;
      vibrationMs = ms;
      platform.vibrate(ms <= 25 ? 'light' : ms < 80 ? 'medium' : 'heavy', ms);
    }
  }
  return { play, music };
}
