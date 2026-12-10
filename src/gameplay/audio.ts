import type { VehicleMode } from '../types';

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

    // Subtle Baja / Longboard motor hum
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

    if (mode === 'baja' && this.engineOsc && this.engineGain) {
      const targetFreq = 52 + Math.min(speed, 26) * 5.8;
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineGain.gain.setTargetAtTime(0.028 + Math.min(speed / 24, 1) * 0.025, now, 0.1);
    } else if (mode === 'longboard' && this.engineOsc && this.engineGain) {
      const targetFreq = 110 + Math.min(speed, 16) * 14;
      this.engineOsc.type = 'triangle';
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineGain.gain.setTargetAtTime(speed > 0.6 ? 0.016 : 0.0, now, 0.1);
    } else {
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08);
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
