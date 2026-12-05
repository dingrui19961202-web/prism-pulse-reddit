/**
 * Procedural WebAudio crystalline optical synthesizer — zero external audio files.
 * Gracefully no-ops when muted or when AudioContext is unavailable.
 */
class OpticalAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('pp_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    try {
      localStorage.setItem('pp_muted', val ? '1' : '0');
    } catch {
      // ignore storage failure in sandboxed iframe
    }
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
    slideToFreq?: number
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playPlace(isSplitter: boolean): void {
    if (isSplitter) {
      this.tone(660, 0.14, 'triangle', 0.11, 0, 740);
      this.tone(990, 0.18, 'sine', 0.08, 0.03, 1080);
    } else {
      this.tone(520, 0.11, 'triangle', 0.11, 0, 590);
      this.tone(1040, 0.09, 'sine', 0.05, 0.015);
    }
  }

  public playRotate(): void {
    this.tone(720, 0.09, 'sine', 0.09, 0, 860);
  }

  public playRemove(): void {
    this.tone(380, 0.09, 'sine', 0.08, 0, 240);
  }

  public playBlocked(): void {
    this.tone(150, 0.09, 'sawtooth', 0.05, 0, 110);
  }

  public playTargetLit(litIndex: number): void {
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = pentatonic[Math.min(litIndex, pentatonic.length - 1)] ?? 523.25;
    this.tone(base, 0.28, 'sine', 0.12, 0);
    this.tone(base * 2, 0.22, 'triangle', 0.05, 0.02);
  }

  public playSolved(isParMaster: boolean): void {
    const notes = isParMaster
      ? [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, 0.48, 'sine', 0.11, i * 0.065);
      this.tone(n * 1.5, 0.32, 'triangle', 0.035, i * 0.065 + 0.02);
    });
  }
}

export const audio = new OpticalAudioEngine();
