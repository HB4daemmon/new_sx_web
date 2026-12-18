// Synthesised SFX (WebAudio, no files). Every sound is a few oscillators / filtered noise with hard envelopes
// so hits feel punchy. Calls are throttled per sound so a sword storm doesn't turn into mush.

type Snd = 'swish' | 'hit' | 'clank' | 'kill' | 'boom' | 'thunder' | 'fire' | 'bell' | 'ice' | 'tier' | 'ready'
  | 'bead' | 'wall' | 'cast' | 'roar' | 'drum' | 'orb' | 'ui' | 'win' | 'lose' | 'slash' | 'rotate';

export class Audio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  noiseBuf: AudioBuffer | null = null;
  muted = false;
  last = new Map<Snd, number>();
  gapMs: Partial<Record<Snd, number>> = { swish: 45, hit: 35, clank: 70, kill: 30, bead: 60, wall: 160, fire: 200, orb: 40, rotate: 50 };

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
  }

  setMuted(m: boolean) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.7; }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private tone(type: OscillatorType, f0: number, f1: number, peak: number, attack: number, decay: number, delay = 0) {
    const c = this.ctx!, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
    this.env(g, t, peak, attack, decay);
    o.connect(g).connect(this.master!);
    o.start(t); o.stop(t + attack + decay + 0.05);
  }

  private noise(filter: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number, decay: number, delay = 0) {
    const c = this.ctx!, t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const bf = c.createBiquadFilter(); bf.type = filter; bf.Q.value = q;
    bf.frequency.setValueAtTime(f0, t); bf.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + attack + decay);
    const g = c.createGain(); this.env(g, t, peak, attack, decay);
    src.connect(bf).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5); src.stop(t + attack + decay + 0.05);
  }

  play(s: Snd, power = 1, pitch = 1) {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now(), gap = this.gapMs[s] ?? 0;
    if (gap && now - (this.last.get(s) ?? 0) < gap) return;
    this.last.set(s, now);
    const p = Math.min(1.6, power);
    switch (s) {
      case 'swish': this.noise('bandpass', 2400 * pitch, 900, 1.4, 0.16 * p, 0.005, 0.09); break;
      case 'slash': this.noise('bandpass', 3800, 600, 0.9, 0.4 * p, 0.004, 0.16); this.tone('sawtooth', 900, 120, 0.08 * p, 0.003, 0.12); break;
      case 'hit':
        if (p > 1.2) this.tone('triangle', 145, 46, .23, .002, .135);
        this.tone('sine', 190 * pitch, 60, 0.32 * p, 0.002, 0.09);
        this.noise('highpass', 3000, 1800, 0.7, 0.16 * p, 0.001, 0.035);
        break;
      case 'clank':
        this.tone('square', 1650, 1500, 0.07, 0.001, 0.12); this.tone('triangle', 2470, 2300, 0.08, 0.001, 0.18);
        this.noise('highpass', 5000, 4000, 1, 0.08, 0.001, 0.04);
        break;
      case 'kill':
        this.tone('square', 520 * pitch, 260 * pitch, 0.1 * p, 0.002, 0.07);
        this.noise('lowpass', 1800, 300, 0.8, 0.28 * p, 0.002, 0.14);
        break;
      case 'boom':
        this.tone('sine', 140, 32, 0.9 * p, 0.004, 0.55); this.tone('triangle', 75, 30, 0.5 * p, 0.004, 0.4);
        this.noise('lowpass', 2600, 120, 0.6, 0.75 * p, 0.003, 0.6);
        this.noise('highpass', 4000, 2500, 0.6, 0.25 * p, 0.001, 0.05);
        break;
      case 'thunder':
        this.noise('highpass', 6000, 1500, 0.5, 0.5 * p, 0.001, 0.07);
        this.noise('lowpass', 1400, 90, 0.7, 0.7 * p, 0.01, 0.7);
        this.tone('sawtooth', 110, 40, 0.18 * p, 0.002, 0.35);
        break;
      case 'fire': this.noise('lowpass', 500, 1600, 0.8, 0.28 * p, 0.05, 0.4); this.noise('bandpass', 900, 300, 1.5, 0.12 * p, 0.02, 0.3); break;
      case 'bell':
        this.tone('sine', 392, 388, 0.32 * p, 0.003, 1.3); this.tone('sine', 988, 980, 0.12 * p, 0.003, 0.8); this.tone('sine', 196, 194, 0.3 * p, 0.003, 1.1);
        this.noise('lowpass', 900, 200, 0.6, 0.3 * p, 0.002, 0.2);
        break;
      case 'ice':
        this.noise('highpass', 7000, 3000, 0.8, 0.3, 0.004, 0.5);
        [1320, 1760, 2349].forEach((f, k) => this.tone('triangle', f, f, 0.08, 0.002, 0.35, k * 0.05));
        break;
      case 'tier': { const f = [0, 660, 880, 1175][Math.round(pitch)] ?? 880; this.tone('triangle', f, f, 0.14, 0.003, 0.25); this.tone('sine', f * 1.5, f * 1.5, 0.06, 0.003, 0.3, 0.04); break; }
      case 'ready': this.tone('square', 784, 784, 0.07, 0.002, 0.08); this.tone('square', 1175, 1175, 0.08, 0.002, 0.14, 0.07); break;
      case 'bead': this.tone('sine', 1500 + Math.random() * 300, 1900, 0.05, 0.002, 0.07); break;
      case 'orb': this.tone('sine', 700 * pitch, 1100 * pitch, 0.05, 0.002, 0.06); break;
      case 'wall': this.tone('sine', 90, 45, 0.6, 0.003, 0.3); this.noise('lowpass', 700, 100, 0.7, 0.4, 0.003, 0.25); break;
      case 'cast': this.noise('bandpass', 400, 3200, 1.2, 0.3 * p, 0.12, 0.12); this.tone('sawtooth', 220, 880, 0.08 * p, 0.12, 0.1); break;
      case 'roar':
        this.noise('lowpass', 300, 140, 2, 0.8, 0.1, 1.0); this.tone('sawtooth', 70, 50, 0.3, 0.1, 0.9); this.tone('square', 105, 80, 0.12, 0.1, 0.8);
        break;
      case 'drum': this.tone('sine', 120, 50, 0.8 * p, 0.003, 0.32); this.noise('lowpass', 900, 200, 0.6, 0.3 * p, 0.002, 0.1); break;
      case 'ui': this.tone('triangle', 900 * pitch, 900 * pitch, 0.09, 0.002, 0.06); break;
      case 'rotate': this.tone('square', 260 * pitch, 240 * pitch, 0.035, 0.001, 0.025); this.noise('highpass', 2500, 2000, 1, 0.04, 0.001, 0.02); break;
      case 'win': [523, 659, 784, 1047].forEach((f, k) => { this.tone('triangle', f, f, 0.18, 0.004, 0.5, k * 0.12); this.tone('sine', f / 2, f / 2, 0.1, 0.004, 0.5, k * 0.12); }); break;
      case 'lose': [392, 330, 262, 196].forEach((f, k) => this.tone('triangle', f, f * 0.97, 0.16, 0.004, 0.5, k * 0.18)); break;
    }
  }
}
