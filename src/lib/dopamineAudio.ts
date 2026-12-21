/**
 * Lightweight zero-asset procedural Web Audio synth for tactile Peakus UI juice.
 * Never loads external files; generates all pops, magnetic clicks, combo chimes,
 * keystrokes, and fanfare chords purely via Web Audio oscillators & filtered noise.
 */

const PENTATONIC_RATIOS = [
  1,
  9 / 8,
  5 / 4,
  3 / 2,
  5 / 3,
  2,
  9 / 4,
  5 / 2,
  3,
  10 / 3,
];

class DopamineAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterVolume = 0.7;
  private lastKeystrokeAt = 0;

  setMasterVolume(volume0to100: number): void {
    const v = Number.isFinite(volume0to100) ? Math.max(0, Math.min(100, volume0to100)) : 70;
    this.masterVolume = v / 100;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private gainScale(base: number): number {
    return Math.max(0.0001, base * Math.max(0.15, this.masterVolume));
  }

  playWindowOpen(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(740, t + 0.085);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gainScale(0.14), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);

    // Subtle harmonic overtone sparkle
    const over = ctx.createOscillator();
    const og = ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(980, t + 0.01);
    over.frequency.exponentialRampToValueAtTime(1480, t + 0.09);
    og.gain.setValueAtTime(0.0001, t + 0.01);
    og.gain.exponentialRampToValueAtTime(this.gainScale(0.05), t + 0.025);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    over.connect(og);
    og.connect(ctx.destination);
    over.start(t + 0.01);
    over.stop(t + 0.12);
  }

  playWindowClose(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(580, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.09);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gainScale(0.12), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  playWindowMinimize(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(290, t + 0.075);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gainScale(0.09), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  playSnapClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Tactile magnetic click transient
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t);
    bp.Q.setValueAtTime(3.2, t);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(this.gainScale(0.16), t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.03);

    // Subtle low magnetic thud
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(190, t);
    thud.frequency.exponentialRampToValueAtTime(85, t + 0.045);
    tg.gain.setValueAtTime(this.gainScale(0.14), t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    thud.connect(tg);
    tg.connect(ctx.destination);
    thud.start(t);
    thud.stop(t + 0.06);
  }

  playTaskChime(combo = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const idx = Math.max(0, Math.min(PENTATONIC_RATIOS.length - 1, Math.floor(combo) - 1));
    const rootFreq = 523.25 * PENTATONIC_RATIOS[idx]; // C5 ascending pentatonically with combo
    const fifthFreq = rootFreq * 1.498;
    const octaveFreq = rootFreq * 2;

    const notes = combo >= 3 ? [rootFreq, fifthFreq, octaveFreq] : [rootFreq, fifthFreq];

    notes.forEach((freq, i) => {
      const start = t + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(this.gainScale(0.16), start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  playSessionFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Warm celebratory major 9th arpeggio (C5 - E5 - G5 - B5 - D6)
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66];
    chord.forEach((freq, i) => {
      const start = t + i * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(this.gainScale(0.15), start + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.68);
    });
  }

  playLevelUp(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Bright ascending level-up arpeggio (D5 - F#5 - A5 - D6)
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, i) => {
      const start = t + i * 0.05;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(this.gainScale(0.14), start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  playKeystroke(): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastKeystrokeAt < 28) return;
    this.lastKeystrokeAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Slight natural pitch micro-jitter per switch press
    const jitter = 0.94 + Math.random() * 0.14;

    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800 * jitter, t);
    bp.Q.setValueAtTime(2.6, t);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(this.gainScale(0.065), t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.02);

    const thock = ctx.createOscillator();
    const tg = ctx.createGain();
    thock.type = 'sine';
    thock.frequency.setValueAtTime(165 * jitter, t);
    thock.frequency.exponentialRampToValueAtTime(75, t + 0.022);
    tg.gain.setValueAtTime(this.gainScale(0.045), t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    thock.connect(tg);
    tg.connect(ctx.destination);
    thock.start(t);
    thock.stop(t + 0.028);
  }

  playUiClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.exponentialRampToValueAtTime(310, t + 0.028);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gainScale(0.06), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.036);
  }

  playModeShift(mode: 'home' | 'focus' | 'ambient'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const pair =
      mode === 'focus'
        ? [392.0, 587.33] // G4 -> D5 energetic focus lock
        : mode === 'ambient'
        ? [440.0, 523.25] // A4 -> C5 calm cloud drift
        : [523.25, 659.25]; // C5 -> E5 open home chime

    pair.forEach((freq, i) => {
      const start = t + i * 0.035;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(this.gainScale(0.075), start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }
}

export const dopamineAudio = new DopamineAudioEngine();

