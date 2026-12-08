// Tiny WebAudio blips so the demo has feedback without shipping audio files.
let ac: AudioContext | null = null;
let enabled = true;
const last = new Map<string, number>();

export function setSound(on: boolean): void { enabled = on; }
export function unlockAudio(): void {
  if (!ac) { try { ac = new AudioContext(); } catch { ac = null; } }
  if (ac?.state === 'suspended') void ac.resume();
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0): void {
  if (!ac || !enabled) return;
  const t = ac.currentTime;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS: Record<string, [number, () => void]> = {
  sword: [0.07, () => tone(1400, 0.06, 'triangle', 0.025, 500)],
  kill: [0.06, () => tone(520, 0.08, 'square', 0.02, -260)],
  release: [0, () => { tone(180, 0.25, 'sawtooth', 0.05, -90); tone(660, 0.18, 'triangle', 0.04, 220); }],
  thunder: [0.12, () => tone(90, 0.3, 'sawtooth', 0.05, -40)],
  slash: [0, () => tone(140, 0.3, 'square', 0.05, -70)],
  bell: [0.2, () => { tone(880, 0.6, 'sine', 0.05); tone(1320, 0.4, 'sine', 0.025); }],
  gate: [0.15, () => tone(110, 0.35, 'square', 0.06, -50)],
  ult: [0, () => { for (const f of [392, 523, 659, 784]) tone(f, 0.9, 'triangle', 0.035); }],
  realm: [0, () => { for (const [i, f] of [523, 659, 784, 1046].entries()) setTimeout(() => tone(f, 0.5, 'triangle', 0.04), i * 110); }],
  wave: [0, () => tone(330, 0.4, 'triangle', 0.04, 110)],
  lock: [0, () => tone(1200, 0.08, 'square', 0.02)],
  deflect: [0.12, () => tone(2400, 0.05, 'square', 0.012)],
};

export function play(kind: string): void {
  const s = SOUNDS[kind];
  if (!s || !ac) return;
  const now = ac.currentTime;
  if (now - (last.get(kind) ?? -1) < s[0]) return;
  last.set(kind, now);
  s[1]();
}
