import type { VehicleMode } from '../types';

export type UiSoundKind = 'move' | 'select' | 'back' | 'error' | 'toggleOn' | 'toggleOff' | 'tab' | 'slider';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private stepAccum = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureInit();
      this.ctx?.resume();
      if (this.windGain && this.ctx) {
        this.windGain.gain.setTargetAtTime(0.018, this.ctx.currentTime, 0.25);
      }
    } else if (this.ctx) {
      if (this.windGain) this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
    return this.enabled;
  }

  private ensureInit() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Gentle filtered campus breeze
    const bufLen = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 1.4;

    const wGain = ctx.createGain();
    wGain.gain.value = 0.0;
    noise.connect(filter);
    filter.connect(wGain);
    wGain.connect(ctx.destination);
    noise.start();
    this.windGain = wGain;

    // Subtle Baja / scooter motor hum
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 65;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 260;

    const eGain = ctx.createGain();
    eGain.gain.value = 0;
    osc.connect(lpf);
    lpf.connect(eGain);
    eGain.connect(ctx.destination);
    osc.start();
    this.engineOsc = osc;
    this.engineGain = eGain;
  }

  updateMovement(dt: number, speed: number, mode: VehicleMode, grounded: boolean) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (mode === 'baja' || mode === 'scooter') this.rush(0.018);
    if (mode === 'baja' && this.engineOsc && this.engineGain) {
      const targetFreq = 52 + Math.min(speed, 26) * 5.8;
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineGain.gain.setTargetAtTime(0.028 + Math.min(speed / 24, 1) * 0.025, now, 0.1);
    } else if (mode === 'scooter' && this.engineOsc && this.engineGain) {
      const targetFreq = 110 + Math.min(speed, 16) * 14;
      this.engineOsc.type = 'triangle';
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineGain.gain.setTargetAtTime(speed > 0.6 ? 0.016 : 0.0, now, 0.1);
    } else if (mode === 'jetpack' && !grounded && this.engineOsc && this.engineGain) {
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.setTargetAtTime(38 + Math.min(speed, 27) * 1.4, now, 0.1);
      this.engineGain.gain.setTargetAtTime(0.045, now, 0.08);
      this.rush(0.05 + Math.min(speed / 27, 1) * 0.05);
      return;
    } else {
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      if (mode === 'web' && !grounded) this.rush(0.018 + Math.min(speed / 30, 1) * 0.07);
      else this.rush(0.018);
      // Soft footsteps when walking
      if (grounded && speed > 1.2) {
        this.stepAccum += dt * (speed > 7.5 ? 3.2 : 2.1);
        if (this.stepAccum >= 1) {
          this.stepAccum = 0;
          this.playFootstep();
        }
      }
    }
  }

  /** The breeze, louder the faster you fly. */
  private rush(level: number) {
    if (this.windGain && this.ctx) this.windGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.12);
  }

  /** A web leaves the wrist. */
  playWeb() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this.note('sine', 1500, now, 0.03, 0.13, 420);
    this.note('triangle', 260, now + 0.1, 0.03, 0.07);
  }

  private playFootstep() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(50, now + 0.06);
    g.gain.setValueAtTime(0.035, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playDiscoveryChime() {
    if (!this.ctx || !this.enabled) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = now + i * 0.08;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(this.ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  /**
   * Menu sounds, tuned to C-major pentatonic so they sit with the discovery chime.
   * Quieter than gameplay sounds; silent unless Sound is on. No hover ticks on touch.
   */
  playUi(kind: UiSoundKind, opts: { pointerType?: string; volume?: number; step?: number } = {}) {
    if (!this.ctx || !this.enabled) return;
    const vol = opts.volume ?? 0.6;
    if (vol <= 0) return;
    if (kind === 'move' && opts.pointerType === 'touch') return;
    const now = this.ctx.currentTime;
    if (now - (this.uiLast[kind] ?? -1) < 0.04) return;
    this.uiLast[kind] = now;
    const ctx = this.ctx;
    const tone = (type: OscillatorType, f0: number, f1: number, t: number, peak: number, decay: number, slide = 0, dest: AudioNode = ctx.destination) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      if (slide) osc.frequency.exponentialRampToValueAtTime(f1, t + slide);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak * vol, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + decay);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + decay + 0.02);
    };
    switch (kind) {
      case 'move':
        tone('sine', 1318.5, 0, now, 0.016, 0.045);
        break;
      case 'select':
        tone('triangle', 783.99, 0, now, 0.05, 0.14);
        tone('triangle', 1046.5, 0, now + 0.045, 0.05, 0.14);
        break;
      case 'back':
        tone('triangle', 1046.5, 0, now, 0.04, 0.11);
        tone('triangle', 783.99, 0, now + 0.04, 0.04, 0.11);
        break;
      case 'toggleOn':
        tone('sine', 1046.5, 1318.5, now, 0.04, 0.12, 0.06);
        break;
      case 'toggleOff':
        tone('sine', 1318.5, 1046.5, now, 0.035, 0.1, 0.06);
        break;
      case 'tab':
        tone('triangle', 880, 0, now, 0.035, 0.07);
        break;
      case 'slider': {
        const steps = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
        tone('sine', steps[Math.max(0, Math.min(5, opts.step ?? 0))], 0, now, 0.015, 0.035);
        break;
      }
      case 'error': {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        lp.connect(ctx.destination);
        tone('triangle', 293.66, 0, now, 0.035, 0.18, 0, lp);
        tone('triangle', 311.13, 0, now, 0.035, 0.18, 0, lp);
        break;
      }
    }
  }

  private uiLast: Partial<Record<UiSoundKind, number>> = {};

  /** One short note, used by the quest sounds below. */
  private note(type: OscillatorType, freq: number, at: number, peak: number, decay: number, slideTo = 0) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + decay);
    g.gain.setValueAtTime(0.001, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, at + decay);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + decay + 0.03);
  }

  /** A quest begins: a low two-note sting. */
  playQuestStart() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this.note('sawtooth', 196, now, 0.03, 0.22);
    this.note('sawtooth', 293.66, now + 0.16, 0.035, 0.5);
    this.note('triangle', 587.33, now + 0.16, 0.03, 0.5);
  }

  /** 0: next line of dialogue, 1: picked something up, 2: checkpoint or step done, 3: last-ten-seconds tick. */
  playQuestBlip(kind: 0 | 1 | 2 | 3) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (kind === 0) this.note('sine', 660, now, 0.02, 0.06);
    else if (kind === 1) {
      this.note('triangle', 880, now, 0.05, 0.12);
      this.note('triangle', 1318.5, now + 0.06, 0.05, 0.18);
    } else if (kind === 2) {
      this.note('triangle', 659.25, now, 0.05, 0.14);
      this.note('triangle', 987.77, now + 0.08, 0.05, 0.14);
      this.note('triangle', 1318.5, now + 0.16, 0.05, 0.3);
    } else this.note('square', 1046.5, now, 0.012, 0.05);
  }

  /** Quest passed: a rising fanfare. */
  playQuestPassed() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.note('triangle', f, now + i * 0.11, 0.06, i === 4 ? 0.9 : 0.24);
      this.note('sawtooth', f / 2, now + i * 0.11, 0.018, i === 4 ? 0.9 : 0.22);
    });
  }

  /** Quest failed: two notes falling. */
  playQuestFailed() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this.note('sawtooth', 311.13, now, 0.035, 0.3, 277.18);
    this.note('sawtooth', 207.65, now + 0.26, 0.04, 0.7, 155.56);
  }

  /** A snowball leaves the hand. */
  playThrow() {
    if (!this.ctx || !this.enabled) return;
    this.note('sine', 520, this.ctx.currentTime, 0.03, 0.14, 180);
  }

  /** A snowball lands on someone. */
  playSplat() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this.note('triangle', 180, now, 0.06, 0.12, 70);
    this.note('square', 90, now, 0.02, 0.08);
  }

  playHopperPickup() {
    if (!this.ctx || !this.enabled) return;
    const notes = [587.33, 880, 1174.66];
    const now = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * 0.065;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(g);
      g.connect(this.ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }
}
