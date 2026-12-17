import { AUDIO } from './config';

export class AudioSynth {
  private context?: AudioContext;
  private muted = false;
  private ambient?: {
    source: AudioBufferSourceNode;
    hum: OscillatorNode;
    filter: BiquadFilterNode;
    master: GainNode;
  };
  public get isMuted(): boolean { return this.muted; }
  public setMuted(muted: boolean): void { this.muted = muted; this.applyAmbientMute(); }
  public toggleMuted(): boolean { this.setMuted(!this.muted); return this.muted; }
  public async suspend(): Promise<void> { if (this.context?.state === 'running') await this.context.suspend(); }
  public async resume(): Promise<void> { if (this.context?.state === 'suspended' && !document.hidden) await this.context.resume(); }
  public async withAd<T>(play: () => Promise<T>): Promise<T> {
    const wasMuted = this.muted; this.setMuted(true);
    try { return await play(); } finally { this.setMuted(wasMuted); }
  }

  public unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') void this.context.resume();
    this.startAmbient();
  }

  private startAmbient(): void {
    const context = this.context;
    if (!context || this.ambient) return;
    const sampleCount = Math.floor(context.sampleRate * 2);
    const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let index = 0; index < sampleCount; index += 1) {
      brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[index] = brown * 3.4;
    }
    const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
    const filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = AUDIO.ambientBaseHz; filter.Q.value = 0.6;
    const rumbleGain = context.createGain(); rumbleGain.gain.value = AUDIO.ambientRumbleGain;
    const hum = context.createOscillator(); hum.type = 'sine'; hum.frequency.value = AUDIO.ambientHumHz;
    const humGain = context.createGain(); humGain.gain.value = AUDIO.ambientHumGain;
    const master = context.createGain(); master.gain.value = this.muted ? 0 : 1;
    source.connect(rumbleGain).connect(filter);
    hum.connect(humGain).connect(filter);
    filter.connect(master).connect(context.destination);
    source.start(); hum.start();
    this.ambient = { source, hum, filter, master };
  }

  private applyAmbientMute(): void {
    if (!this.ambient || !this.context) return;
    const now = this.context.currentTime;
    this.ambient.master.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.04);
  }

  public updateAmbient(speedRatio: number, boost: number): void {
    if (!this.ambient || !this.context) return;
    const cutoff = Math.min(AUDIO.ambientMaxHz, AUDIO.ambientBaseHz + speedRatio * AUDIO.ambientSpeedHz + boost * AUDIO.ambientBoostHz);
    this.ambient.filter.frequency.setTargetAtTime(cutoff, this.context.currentTime, 0.28);
  }

  public whoosh(): void {
    if (this.muted || !this.context) return;
    const context = this.context, now = context.currentTime;
    const duration = AUDIO.whooshDuration;
    const sampleCount = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < sampleCount; index += 1) data[index] = Math.random() * 2 - 1;
    const source = context.createBufferSource(); source.buffer = buffer;
    const filter = context.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(AUDIO.whooshStartHz, now);
    filter.frequency.exponentialRampToValueAtTime(AUDIO.whooshPeakHz, now + duration * 0.45);
    filter.frequency.exponentialRampToValueAtTime(AUDIO.whooshEndHz, now + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(AUDIO.masterGain * 0.9, now + duration * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(now);
    this.oscillator(660, 360, duration * 0.55, 'triangle', AUDIO.masterGain * 0.22);
  }

  private oscillator(startHz: number, endHz: number, duration: number, type: OscillatorType, volume: number = AUDIO.masterGain): void {
    if (this.muted || !this.context) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(startHz, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(now); oscillator.stop(now + duration);
  }

  private noise(duration: number, frequency: number, volume = AUDIO.masterGain * 0.6): void {
    if (this.muted || !this.context) return;
    const sampleCount = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, sampleCount, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < sampleCount; index += 1) data[index] = Math.random() * 2 - 1;
    const source = this.context.createBufferSource(); source.buffer = buffer;
    const filter = this.context.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = frequency;
    const gain = this.context.createGain(); const now = this.context.currentTime;
    gain.gain.setValueAtTime(volume, now); gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter).connect(gain).connect(this.context.destination); source.start(now);
  }

  public land(): void {
    this.oscillator(AUDIO.landStartHz, AUDIO.landEndHz, AUDIO.landDuration, 'triangle');
    this.noise(AUDIO.landDuration, AUDIO.landClankHz, AUDIO.masterGain * 0.35);
  }
  public smash(): void {
    this.oscillator(AUDIO.hammerStartHz, AUDIO.hammerEndHz, AUDIO.hammerDuration, 'sine', AUDIO.masterGain * 1.4);
    this.noise(AUDIO.steamDuration, 900, AUDIO.masterGain * 0.7);
  }
  public weld(combo: number): void {
    const hz = AUDIO.weldBaseHz * AUDIO.weldScale ** Math.min(combo, AUDIO.weldMaxCombo);
    this.oscillator(hz, hz * 1.35, 0.3, 'sine'); this.oscillator(hz * 1.5, hz * 1.8, 0.24, 'triangle', AUDIO.masterGain * 0.5);
  }
  public delivery(index: number): void {
    const pitch = 520 + Math.min(index, 12) * 115;
    this.oscillator(pitch, pitch * 1.18, .14, 'sine', AUDIO.masterGain * .85);
    this.oscillator(pitch * 2, pitch * 1.7, .1, 'triangle', AUDIO.masterGain * .35);
  }
  public overdrive(): void {
    this.oscillator(260, 620, 0.32, 'sine', AUDIO.masterGain * 0.7);
    this.noise(0.42, 1250, AUDIO.masterGain * 0.8);
  }
  public fail(): void {
    this.oscillator(AUDIO.failStartHz, AUDIO.failEndHz, AUDIO.failDuration, 'sawtooth', AUDIO.masterGain * 1.2);
    this.noise(AUDIO.failDuration, 170, AUDIO.masterGain * 0.7);
  }
  public sizzle(): void {
    this.noise(0.32, 420, AUDIO.masterGain * 0.55);
    this.oscillator(190, 62, 0.28, 'triangle', AUDIO.masterGain * 0.45);
  }
}

export const audio = new AudioSynth();
