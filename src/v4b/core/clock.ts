export const FRAME_MS = 10;
const FRAME_MICROS = FRAME_MS * 1000;

export class FrameClock {
  private remainderMicros = 0;
  private fractionalMicros = 0;

  takeFrames(seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    // Quantize cumulative time and carry the signed rounding residue across calls.
    const microsWithResidue = Math.min(seconds * 1_000_000, Number.MAX_SAFE_INTEGER - FRAME_MICROS) + this.fractionalMicros;
    const micros = Math.round(microsWithResidue);
    this.fractionalMicros = microsWithResidue - micros;
    const total = this.remainderMicros + micros;
    this.remainderMicros = total % FRAME_MICROS;
    return Math.floor(total / FRAME_MICROS);
  }

  reset() {
    this.remainderMicros = this.fractionalMicros = 0;
  }
}
