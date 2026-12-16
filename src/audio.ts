import { AUDIO } from './config';

export class AudioSynth {
  private context?: AudioContext;
  private muted = false;
  public get isMuted(): boolean { return this.muted; }
  public setMuted(muted: boolean): void { this.muted = muted; }
  public toggleMuted(): boolean { this.muted = !this.muted; return this.muted; }
  public async suspend(): Promise<void> { if (this.context?.state === 'running') await this.context.suspend(); }
  public async resume(): Promise<void> { if (this.context?.state === 'suspended' && !document.hidden) await this.context.resume(); }
  public async withAd<T>(play: () => Promise<T>): Promise<T> {
    const wasMuted = this.muted; this.muted = true;
    try { return await play(); } finally { this.muted = wasMuted; }
  }

  public unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') void this.context.resume();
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
