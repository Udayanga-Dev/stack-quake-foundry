import { AUDIO, STORAGE_MUSIC_MUTED_KEY, STORAGE_SFX_MUTED_KEY } from './config';

export type SmashTier = 'noWeld' | 'forged' | 'heavy' | 'mega';
export interface MotionState {
  speedNorm: number;
  boostActive: boolean;
  dangerLevel: number;
  sectorIndex: number;
  combo: number;
}

type VoiceBus = 'sfx' | 'drums' | 'bass' | 'drive';
interface VoiceOptions {
  attack?: number;
  sustain?: boolean;
  release?: number;
  bus?: VoiceBus;
  wet?: number;
  pan?: number;
  panTo?: number;
  detune?: number;
  filterType?: BiquadFilterType;
  filterStart?: number;
  filterEnd?: number;
  filterQ?: number;
  vibratoHz?: number;
  vibratoCents?: number;
}
interface NoiseOptions {
  filterType?: BiquadFilterType;
  startHz?: number;
  endHz?: number;
  q?: number;
  attack?: number;
  sustain?: boolean;
  release?: number;
  bus?: VoiceBus;
  wet?: number;
  pan?: number;
  panTo?: number;
}
interface MetalOptions {
  ratio?: number;
  index?: number;
  wet?: number;
  pan?: number;
  panTo?: number;
  bus?: VoiceBus;
  attack?: number;
  sustain?: boolean;
  release?: number;
  detune?: number;
}
interface AmbientBed {
  brownSource: AudioBufferSourceNode;
  pinkSource: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  pinkFilter: BiquadFilterNode;
  rumbleGain: GainNode;
  pinkGain: GainNode;
  hum: OscillatorNode;
  humFifth: OscillatorNode;
  humGain: GainNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  master: GainNode;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const midiToHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const MIN_GAIN = 0.0001;

export class AudioSynth {
  private context?: AudioContext;
  private muted = false;
  private musicMuted = false;
  private adMuted = false;
  private musicPaused = false;
  private masterGainNode?: GainNode;
  private sfxGain?: GainNode;
  private musicGain?: GainNode;
  private ambienceGain?: GainNode;
  private convolver?: ConvolverNode;
  private reverbReturn?: GainNode;
  private musicLowpass?: BiquadFilterNode;
  private musicLayers?: { drums: GainNode; bass: GainNode; drive: GainNode; tension: GainNode };
  private ambient?: AmbientBed;
  private noiseBuffer?: AudioBuffer;
  private schedulerId?: number;
  private nextNoteTime = 0;
  private stepIndex = 0;
  private lastWarningAt = -10000;
  private motion: MotionState = { speedNorm: 0, boostActive: false, dangerLevel: 0, sectorIndex: 0, combo: 1 };

  public constructor() {
    try {
      if (globalThis.localStorage?.getItem(STORAGE_SFX_MUTED_KEY) === '1') this.muted = true;
      if (globalThis.localStorage?.getItem(STORAGE_MUSIC_MUTED_KEY) === '1') this.musicMuted = true;
    } catch { /* storage may be unavailable */ }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void this.suspend();
        else void this.resume();
      });
    }
  }

  public get isMuted(): boolean { return this.muted; }
  public get isMusicMuted(): boolean { return this.musicMuted; }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.persistFlag(STORAGE_SFX_MUTED_KEY, muted);
    this.applyMasterGain();
  }
  public toggleMuted(): boolean { this.setMuted(!this.muted); return this.muted; }
  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    this.persistFlag(STORAGE_MUSIC_MUTED_KEY, muted);
    this.applyMusicGain(0.03);
  }
  public toggleMusicMuted(): boolean { this.setMusicMuted(!this.musicMuted); return this.musicMuted; }

  public async suspend(): Promise<void> {
    this.stopScheduler();
    if (this.context?.state === 'running') await this.context.suspend();
  }
  public async resume(): Promise<void> {
    if (this.context?.state === 'suspended' && !document.hidden) {
      await this.context.resume();
      this.startScheduler();
    }
  }
  public async withAd<T>(play: () => Promise<T>): Promise<T> {
    this.adMuted = true; this.applyMasterGain();
    try { return await play(); } finally { this.adMuted = false; this.applyMasterGain(); }
  }
  public unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.context) {
      this.context = new AudioContext();
      this.createGraph();
      this.createAmbientBed();
      this.createMusicDrone();
    }
    if (this.context.state === 'suspended' && !document.hidden) void this.context.resume();
    this.applyMasterGain();
    this.applyMusicGain(0.03);
    this.applyMotionState();
    this.startScheduler();
  }

  private persistFlag(key: string, value: boolean): void {
    try { globalThis.localStorage?.setItem(key, value ? '1' : '0'); } catch { /* storage may be unavailable */ }
  }
  private applyMasterGain(): void {
    if (!this.context || !this.masterGainNode) return;
    this.masterGainNode.gain.setTargetAtTime(this.muted || this.adMuted ? 0 : 0.82, this.context.currentTime, 0.04);
  }
  private musicBaseGain(): number { return this.musicMuted ? 0 : 0.74; }
  private applyMusicGain(timeConstant = 0.04): void {
    if (!this.context || !this.musicGain) return;
    const now = this.context.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(this.musicBaseGain(), now, timeConstant);
  }
  public duckMusic(strength: number = AUDIO.musicDuckDb, releaseSec = 0.4): void {
    if (!this.context || !this.musicGain) return;
    const base = this.musicBaseGain();
    if (base <= 0.001) return;
    const now = this.context.currentTime;
    const ducked = Math.max(MIN_GAIN, base * 10 ** (-clamp(strength, 0, 12) / 20));
    const param = this.musicGain.gain;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(ducked, now, 0.008);
    param.setTargetAtTime(base, now + 0.045, Math.max(0.035, releaseSec / 3));
  }
  public setMusicPaused(paused: boolean): void {
    this.musicPaused = paused;
    this.applyMusicLowpass();
  }
  private applyMusicLowpass(): void {
    if (!this.context || !this.musicLowpass) return;
    const now = this.context.currentTime;
    const cutoff = this.musicPaused
      ? AUDIO.musicPauseCutoffHz
      : 7600 + this.motion.speedNorm * 1200 + (this.motion.boostActive ? 1800 : 0);
    this.musicLowpass.frequency.setTargetAtTime(cutoff, now, this.musicPaused ? 0.24 : 0.34);
  }
  public setMotionState(state: Partial<MotionState>): void {
    if (state.speedNorm !== undefined) this.motion.speedNorm = clamp(state.speedNorm, 0, 1.4);
    if (state.boostActive !== undefined) this.motion.boostActive = state.boostActive;
    if (state.dangerLevel !== undefined) this.motion.dangerLevel = clamp(state.dangerLevel, 0, 1);
    if (state.sectorIndex !== undefined) this.motion.sectorIndex = clamp(Math.round(state.sectorIndex), 0, 2);
    if (state.combo !== undefined) this.motion.combo = Math.max(1, state.combo);
    this.applyMotionState();
  }
  public updateAmbient(speedRatio: number, boost: number): void {
    this.setMotionState({ speedNorm: speedRatio, boostActive: boost > 0.02 });
  }
  private applyMotionState(): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const m = this.motion;
    if (this.ambient) {
      const cutoff = clamp(
        AUDIO.ambientBaseHz + m.speedNorm * AUDIO.ambientSpeedHz + (m.boostActive ? AUDIO.ambientBoostHz : 0) + m.dangerLevel * 90,
        70,
        AUDIO.ambientMaxHz,
      );
      this.ambient.filter.frequency.setTargetAtTime(cutoff, now, 0.28);
      this.ambient.pinkFilter.frequency.setTargetAtTime(cutoff * 1.65 + 220, now, 0.36);
      this.ambient.master.gain.setTargetAtTime(0.86 + m.speedNorm * 0.12 + (m.boostActive ? 0.16 : 0) + m.dangerLevel * 0.06, now, 0.35);
      this.ambient.pinkGain.gain.setTargetAtTime(0.028 + m.speedNorm * 0.02 + (m.boostActive ? 0.028 : 0), now, 0.35);
    }
    if (this.musicLayers) {
      const drive = m.boostActive || m.combo >= 2 ? 0.96 : m.sectorIndex >= 2 ? 0.52 : 0.12;
      const tension = m.dangerLevel > 0.7 ? clamp((m.dangerLevel - 0.7) / 0.3, 0, 1) * 0.85 : 0;
      this.musicLayers.drums.gain.setTargetAtTime(0.94 + (m.boostActive ? 0.05 : 0), now, 0.22);
      this.musicLayers.bass.gain.setTargetAtTime(0.88 + (m.boostActive ? 0.1 : 0), now, 0.24);
      this.musicLayers.drive.gain.setTargetAtTime(drive, now, 0.35);
      this.musicLayers.tension.gain.setTargetAtTime(tension, now, 0.8);
    }
    if (!this.musicPaused) this.applyMusicLowpass();
  }

  private createGraph(): void {
    const ctx = this.context;
    if (!ctx || this.sfxGain) return;
    this.masterGainNode = ctx.createGain();
    this.masterGainNode.gain.value = this.muted || this.adMuted ? 0 : 0.82;
    this.masterGainNode.connect(ctx.destination);

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    const k = 1.25;
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    shaper.curve = curve;
    shaper.oversample = '2x';

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 16;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    shaper.connect(compressor);
    compressor.connect(this.masterGainNode);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 1.0;
    this.sfxGain.connect(shaper);

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0.9;
    this.ambienceGain.connect(shaper);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicBaseGain();
    this.musicGain.connect(shaper);

    this.musicLowpass = ctx.createBiquadFilter();
    this.musicLowpass.type = 'lowpass';
    this.musicLowpass.Q.value = 0.55;
    this.musicLowpass.frequency.value = this.musicPaused ? AUDIO.musicPauseCutoffHz : 8800;
    this.musicLowpass.connect(this.musicGain);

    this.musicLayers = {
      drums: this.createMusicLayer(0.94),
      bass: this.createMusicLayer(0.88),
      drive: this.createMusicLayer(0.12),
      tension: this.createMusicLayer(0),
    };

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this.createImpulseResponse(ctx);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = AUDIO.reverbWet;
    this.convolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.sfxGain);

    const noiseLength = Math.floor(ctx.sampleRate * 2);
    const noise = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const noiseData = noise.getChannelData(0);
    for (let i = 0; i < noiseLength; i += 1) noiseData[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noise;
  }
  private createMusicLayer(gain: number): GainNode {
    const ctx = this.context!;
    const node = ctx.createGain();
    node.gain.value = gain;
    node.connect(this.musicLowpass!);
    return node;
  }
  private createImpulseResponse(ctx: AudioContext): AudioBuffer {
    const seconds = AUDIO.reverbSeconds;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const reflectionSeconds = [0.011, 0.019, 0.029, 0.043, 0.061];
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let low = 0, low2 = 0;
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const noise = Math.random() * 2 - 1;
        low = low * 0.62 + noise * 0.38;
        low2 = low2 * 0.86 + low * 0.14;
        const decay = Math.pow(1 - t, 2.6) * Math.exp(-t * 2.1);
        const ring = 0.84 + 0.16 * Math.sin((i / ctx.sampleRate) * Math.PI * 2 * (1180 + channel * 170));
        data[i] = (low * 0.58 + low2 * 0.42) * decay * ring * 0.55;
      }
      for (let r = 0; r < reflectionSeconds.length; r += 1) {
        const index = Math.floor((reflectionSeconds[r] + channel * 0.0017) * ctx.sampleRate);
        if (index < length) data[index] += (r % 2 === 0 ? 1 : -1) * (0.24 - r * 0.035) * (channel === 0 ? 1 : 0.82);
      }
    }
    return buffer;
  }
  private createLoopNoiseBuffer(ctx: AudioContext, seconds: number, kind: 'brown' | 'pink'): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (kind === 'brown') {
        brown = (brown + 0.02 * white) / 1.02;
        data[i] = brown * 3.4;
      } else {
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.13;
      }
    }
    const fade = Math.max(2, Math.min(4096, Math.floor(length * 0.08)));
    const startSample = data[0];
    for (let i = 0; i < fade; i += 1) {
      const t = i / (fade - 1);
      data[length - fade + i] = data[length - fade + i] * (1 - t) + startSample * t;
    }
    data[length - 1] = startSample;
    return buffer;
  }
  private createAmbientBed(): void {
    const ctx = this.context;
    if (!ctx || this.ambient || !this.ambienceGain) return;
    const brown = ctx.createBufferSource(); brown.buffer = this.createLoopNoiseBuffer(ctx, 4, 'brown'); brown.loop = true;
    const pink = ctx.createBufferSource(); pink.buffer = this.createLoopNoiseBuffer(ctx, 4, 'pink'); pink.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = AUDIO.ambientBaseHz; filter.Q.value = 0.7;
    const pinkFilter = ctx.createBiquadFilter(); pinkFilter.type = 'lowpass'; pinkFilter.frequency.value = 460; pinkFilter.Q.value = 0.5;
    const rumbleGain = ctx.createGain(); rumbleGain.gain.value = AUDIO.ambientRumbleGain * 1.4;
    const pinkGain = ctx.createGain(); pinkGain.gain.value = 0.028;
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = AUDIO.ambientHumHz;
    const humFifth = ctx.createOscillator(); humFifth.type = 'triangle'; humFifth.frequency.value = AUDIO.ambientHumHz * 1.5; humFifth.detune.value = 4;
    const humGain = ctx.createGain(); humGain.gain.value = AUDIO.ambientHumGain * 1.15;
    const master = ctx.createGain(); master.gain.value = 0.86;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 22;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
    brown.connect(rumbleGain).connect(filter).connect(master);
    pink.connect(pinkFilter).connect(pinkGain).connect(master);
    hum.connect(humGain); humFifth.connect(humGain); humGain.connect(master);
    master.connect(this.ambienceGain);
    brown.start(); pink.start(); hum.start(); humFifth.start(); lfo.start();
    this.ambient = { brownSource: brown, pinkSource: pink, filter, pinkFilter, rumbleGain, pinkGain, hum, humFifth, humGain, lfo, lfoGain, master };
  }
  private createMusicDrone(): void {
    const ctx = this.context;
    if (!ctx || !this.musicLayers) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 310; filter.Q.value = 1.4;
    const mix = ctx.createGain(); mix.gain.value = 1;
    const notes = [73.42, 77.78, 36.71];
    const gains = [0.05, 0.032, 0.045];
    notes.forEach((hz, index) => {
      const osc = ctx.createOscillator(); osc.type = index === 2 ? 'triangle' : 'sawtooth';
      osc.frequency.value = hz; osc.detune.value = index === 0 ? -4 : index === 1 ? 5 : 0;
      const g = ctx.createGain(); g.gain.value = gains[index];
      osc.connect(g).connect(mix); osc.start();
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.16;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 52;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency); lfo.start();
    mix.connect(filter).connect(this.musicLayers.tension);
  }

  private ready(): boolean {
    return Boolean(this.context && this.sfxGain && !this.muted);
  }
  private envelope(param: AudioParam, when: number, attack: number, peak: number, duration: number, sustain = false, release?: number): void {
    const end = when + Math.max(0.02, duration);
    const attackEnd = when + Math.min(Math.max(0.001, attack), duration * 0.5);
    const safePeak = Math.max(MIN_GAIN, peak);
    param.setValueAtTime(MIN_GAIN, when);
    param.exponentialRampToValueAtTime(safePeak, attackEnd);
    if (sustain) {
      const rel = Math.min(duration * 0.7, release ?? duration * 0.35);
      const holdEnd = Math.max(attackEnd + 0.005, end - rel);
      param.setValueAtTime(safePeak, holdEnd);
    }
    param.exponentialRampToValueAtTime(MIN_GAIN, end);
  }
  private connectVoice(output: AudioNode, when: number, duration: number, options: { bus?: VoiceBus; wet?: number; pan?: number; panTo?: number } = {}): void {
    const ctx = this.context;
    if (!ctx) return;
    const panner = ctx.createStereoPanner();
    const pan = clamp(options.pan ?? 0, -1, 1);
    panner.pan.setValueAtTime(pan, when);
    if (options.panTo !== undefined) panner.pan.linearRampToValueAtTime(clamp(options.panTo, -1, 1), when + Math.max(0.02, duration));
    output.connect(panner);
    const bus = options.bus ?? 'sfx';
    if (bus === 'sfx') {
      panner.connect(this.sfxGain!);
      if ((options.wet ?? 0) > 0.001 && this.convolver) {
        const send = ctx.createGain(); send.gain.value = options.wet ?? 0;
        panner.connect(send); send.connect(this.convolver);
      }
    } else {
      const layer = this.musicLayers?.[bus];
      if (layer) panner.connect(layer);
    }
  }
  private tone(when: number, type: OscillatorType, startHz: number, endHz: number, duration: number, peak: number, options: VoiceOptions = {}): void {
    const ctx = this.context;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, startHz), when);
    if (Math.abs(endHz - startHz) > 0.01) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), when + Math.max(0.02, duration));
    if (options.detune) osc.detune.value = options.detune;
    let tail: AudioNode = osc;
    if (options.filterType) {
      const filter = ctx.createBiquadFilter();
      filter.type = options.filterType;
      filter.Q.value = options.filterQ ?? 0.8;
      filter.frequency.setValueAtTime(Math.max(20, options.filterStart ?? 1200), when);
      if (options.filterEnd !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.filterEnd), when + Math.max(0.02, duration));
      tail.connect(filter); tail = filter;
    }
    const gain = ctx.createGain();
    this.envelope(gain.gain, when, options.attack ?? 0.005, peak, duration, options.sustain, options.release);
    tail.connect(gain);
    osc.start(when); osc.stop(when + duration + 0.04);
    if (options.vibratoHz && options.vibratoCents) {
      const lfo = ctx.createOscillator(); lfo.frequency.value = options.vibratoHz;
      const lfoGain = ctx.createGain(); lfoGain.gain.value = options.vibratoCents;
      lfo.connect(lfoGain); lfoGain.connect(osc.detune);
      lfo.start(when); lfo.stop(when + duration + 0.04);
    }
    this.connectVoice(gain, when, duration, options);
  }
  private noiseBurst(when: number, duration: number, peak: number, options: NoiseOptions = {}): void {
    const ctx = this.context;
    if (!ctx || !this.noiseBuffer) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer; source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType ?? 'bandpass';
    filter.Q.value = options.q ?? 0.9;
    filter.frequency.setValueAtTime(Math.max(20, options.startHz ?? 1200), when);
    if (options.endHz !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.endHz), when + Math.max(0.02, duration));
    const gain = ctx.createGain();
    this.envelope(gain.gain, when, options.attack ?? 0.004, peak, duration, options.sustain, options.release);
    source.connect(filter).connect(gain);
    source.start(when, Math.random() * 1.25);
    source.stop(when + duration + 0.04);
    this.connectVoice(gain, when, duration, options);
  }
  private fmRing(when: number, baseHz: number, duration: number, peak: number, options: MetalOptions = {}): void {
    const ctx = this.context;
    if (!ctx) return;
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(baseHz * 1.006, when);
    carrier.frequency.exponentialRampToValueAtTime(Math.max(20, baseHz), when + Math.min(0.16, duration * 0.4));
    if (options.detune) carrier.detune.value = options.detune;
    const modulator = ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.value = baseHz * (options.ratio ?? 1.41);
    const modGain = ctx.createGain();
    const indexAmount = baseHz * (options.index ?? 1.5);
    modGain.gain.setValueAtTime(indexAmount, when);
    modGain.gain.exponentialRampToValueAtTime(Math.max(0.1, indexAmount * 0.02), when + duration * 0.55);
    modulator.connect(modGain).connect(carrier.frequency);
    const gain = ctx.createGain();
    this.envelope(gain.gain, when, options.attack ?? 0.002, peak, duration, options.sustain, options.release);
    carrier.connect(gain);
    carrier.start(when); carrier.stop(when + duration + 0.04);
    modulator.start(when); modulator.stop(when + duration + 0.04);
    this.connectVoice(gain, when, duration, options);
  }
  private anvilRing(when: number, baseHz: number, duration: number, peak: number, options: MetalOptions = {}): void {
    const wet = options.wet ?? 0.45;
    const pan = options.pan ?? 0;
    const bus = options.bus ?? 'sfx';
    this.fmRing(when, baseHz, duration, peak, { ratio: 1.41, index: 2.4, wet, pan, bus });
    this.fmRing(when, baseHz * 2.03, duration * 0.66, peak * 0.46, { ratio: 2.76, index: 1.7, wet: wet * 0.85, pan: pan + 0.08, bus });
    this.fmRing(when, baseHz * 2.76, duration * 0.46, peak * 0.28, { ratio: 1.17, index: 1.15, wet: wet * 0.7, pan: pan - 0.08, bus });
    this.fmRing(when, baseHz * 4.07, duration * 0.3, peak * 0.16, { ratio: 3.11, index: 0.8, wet: wet * 0.5, pan, bus });
  }
  private crystallineChime(when: number, hz: number, duration: number, peak: number, options: MetalOptions = {}): void {
    const wet = options.wet ?? 0.5;
    const pan = options.pan ?? 0;
    this.fmRing(when, hz, duration, peak, { ratio: 3.01, index: 1.15, wet, pan, attack: 0.004 });
    this.fmRing(when, hz * 2.003, duration * 0.72, peak * 0.4, { ratio: 2.76, index: 0.85, wet: wet * 0.8, pan: pan + 0.12 });
    this.tone(when, 'sine', hz, hz, duration * 0.9, peak * 0.34, { attack: 0.012, wet, pan });
    this.tone(when, 'triangle', hz, hz, duration * 0.55, peak * 0.18, { attack: 0.008, wet: wet * 0.55, pan: pan - 0.1, detune: 8 });
  }

  public playMove(colNorm: number): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    const pan = clamp(colNorm, -1, 1) * 0.72;
    this.noiseBurst(when, 0.028, 0.036, { filterType: 'bandpass', startHz: 3300 + pan * 280, endHz: 4300, q: 1.5, attack: 0.001, pan });
    this.fmRing(when, 1850 + pan * 130, 0.055, 0.026, { ratio: 2.37, index: 1.2, pan, wet: 0.04 });
    this.tone(when, 'triangle', 230, 165, 0.036, 0.018, { attack: 0.001, pan });
  }
  public playDrop(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    this.noiseBurst(when, 0.2, 0.052, { filterType: 'bandpass', startHz: 3500, endHz: 1050, q: 0.9, attack: 0.012, pan: 0.05, wet: 0.05 });
    this.noiseBurst(when, 0.12, 0.02, { filterType: 'highpass', startHz: 5200, endHz: 2600, q: 0.6, attack: 0.006, pan: 0.08 });
    this.tone(when, 'sawtooth', 780, 235, 0.16, 0.026, { filterType: 'lowpass', filterStart: 1600, filterEnd: 640, filterQ: 1.4, attack: 0.006, pan: 0.05 });
    this.tone(when, 'triangle', 752, 250, 0.15, 0.024, { detune: 11, attack: 0.008, pan: 0.05 });
    this.tone(when, 'sine', 96, 68, 0.06, 0.04, { attack: 0.002 });
  }
  public playLand(dangerRatio = 0, stackHeightRatio = 0): void {
    if (!this.ready()) return;
    const danger = clamp(dangerRatio, 0, 1), stack = clamp(stackHeightRatio, 0, 1);
    const pitch = 1 - stack * 0.12 - danger * 0.08;
    const when = this.context!.currentTime + 0.001;
    this.tone(when, 'triangle', 178 * pitch, 57 * pitch, 0.16, 0.13 + danger * 0.035, { attack: 0.002 });
    this.tone(when, 'sine', 94 * pitch, 39 * pitch, 0.19, 0.085, { attack: 0.003 });
    this.noiseBurst(when, 0.055, 0.046 + danger * 0.02, { filterType: 'bandpass', startHz: 1060 * pitch, endHz: 600 * pitch, q: 1.7, attack: 0.002 });
    this.fmRing(when, 430 * pitch, 0.11, 0.026, { ratio: 1.73, index: 0.9, wet: 0.12 });
    this.noiseBurst(when, 0.085, 0.024, { filterType: 'lowpass', startHz: 430, endHz: 170, q: 0.7, attack: 0.003 });
  }
  public land(): void { this.playLand(0, 0); }

  public playSmash(combo = 1, tier: SmashTier = 'noWeld'): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    if (tier === 'noWeld') {
      this.tone(when, 'sine', 106, 39, 0.16, 0.1, { attack: 0.003 });
      this.tone(when, 'triangle', 79, 38, 0.2, 0.055, { attack: 0.004, filterType: 'lowpass', filterStart: 250, filterEnd: 120 });
      this.noiseBurst(when, 0.13, 0.04, { filterType: 'lowpass', startHz: 240, endHz: 110, q: 0.8, attack: 0.003 });
      this.noiseBurst(when + 0.012, 0.18, 0.018, { filterType: 'highpass', startHz: 1400, endHz: 2500, q: 0.6, attack: 0.02, pan: 0.05 });
      this.duckMusic(1.6, 0.16);
      return;
    }
    const heavy = tier === 'heavy' || tier === 'mega';
    const mega = tier === 'mega';
    const strength = mega ? 1.2 : heavy ? 1.02 : 0.86;
    this.tone(when, 'sine', mega ? 126 : 110, mega ? 27 : 32, mega ? 0.55 : 0.36, 0.15 * strength, { attack: 0.002 });
    this.tone(when, 'triangle', 78, 29, 0.4, 0.055 * strength, { attack: 0.004, filterType: 'lowpass', filterStart: 260, filterEnd: 90 });
    const anvilBase = mega ? 440 : heavy ? 349.23 : 293.66;
    this.anvilRing(when, anvilBase, mega ? 1.9 : heavy ? 1.35 : 0.95, 0.07 * strength, { wet: mega ? 0.95 : 0.55 });
    this.noiseBurst(when + 0.007, mega ? 0.48 : heavy ? 0.36 : 0.26, 0.055 * strength, { filterType: 'bandpass', startHz: 3300, endHz: 880, q: 0.85, attack: 0.006, pan: 0.06 });
    this.noiseBurst(when + 0.014, 0.16, 0.022, { filterType: 'highpass', startHz: 4300, endHz: 2500, q: 0.7, attack: 0.004, pan: -0.12 });
    const offsets = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
    const degree = Math.min(offsets.length - 1, Math.max(0, Math.round(combo) - 1));
    const chimeHz = 293.66 * 2 ** (offsets[degree] / 12);
    this.crystallineChime(when + 0.035, chimeHz, mega ? 1.45 : heavy ? 0.8 : 0.6, 0.05, { wet: mega ? 0.9 : 0.5 });
    if (heavy) this.crystallineChime(when + 0.075, chimeHz * 1.4983, mega ? 1.35 : 0.7, 0.036, { wet: mega ? 0.85 : 0.5, pan: 0.2 });
    if (mega) {
      this.crystallineChime(when + 0.11, chimeHz * 2, 1.55, 0.032, { wet: 0.9, pan: -0.42 });
      this.crystallineChime(when + 0.14, chimeHz * 1.2599, 1.3, 0.028, { wet: 0.85, pan: 0.46 });
      this.tone(when, 'sawtooth', 146.83, 146.83, 0.7, 0.028, { filterType: 'lowpass', filterStart: 340, filterEnd: 720, filterQ: 1.2, attack: 0.04, sustain: true, release: 0.35, wet: 0.6, pan: -0.15 });
      this.tone(when, 'triangle', 220, 220, 0.65, 0.03, { attack: 0.05, sustain: true, release: 0.3, wet: 0.55, pan: 0.15 });
      this.duckMusic(6, 0.55);
    } else if (heavy) {
      this.duckMusic(4.5, 0.36);
    } else {
      this.duckMusic(3.4, 0.26);
    }
  }
  public smash(): void { this.playSmash(1, 'forged'); }
  public weld(combo: number): void { this.playSmash(combo, 'forged'); }

  public playFluxSpawn(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.01;
    this.crystallineChime(when, 523.25, 0.7, 0.032, { wet: 0.55, pan: -0.18 });
    this.crystallineChime(when + 0.06, 659.25, 0.65, 0.026, { wet: 0.55, pan: 0.18 });
    this.crystallineChime(when + 0.12, 783.99, 0.75, 0.022, { wet: 0.55, pan: 0.02 });
    this.noiseBurst(when + 0.02, 0.34, 0.016, { filterType: 'highpass', startHz: 5200, endHz: 7600, q: 0.7, attack: 0.09, pan: 0.05, wet: 0.25 });
  }
  public playFluxMatch(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.005;
    this.crystallineChime(when, 587.33, 0.95, 0.045, { wet: 0.65, pan: -0.2 });
    this.crystallineChime(when + 0.045, 880, 0.9, 0.038, { wet: 0.65, pan: 0.22 });
    this.crystallineChime(when + 0.09, 1174.66, 1.05, 0.03, { wet: 0.65, pan: 0 });
    this.tone(when, 'sawtooth', 146.83, 220, 0.45, 0.026, { filterType: 'lowpass', filterStart: 320, filterEnd: 1100, filterQ: 1.1, attack: 0.04, sustain: true, release: 0.2, wet: 0.4 });
    this.noiseBurst(when, 0.4, 0.02, { filterType: 'bandpass', startHz: 4200, endHz: 6400, q: 0.9, attack: 0.06, wet: 0.3 });
  }
  public playOrbPickup(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.005;
    this.tone(when, 'sawtooth', 112, 475, 0.36, 0.032, { filterType: 'bandpass', filterStart: 290, filterEnd: 1900, filterQ: 1.15, attack: 0.025, pan: -0.12, wet: 0.2 });
    this.tone(when, 'sawtooth', 114, 486, 0.36, 0.024, { filterType: 'bandpass', filterStart: 360, filterEnd: 2300, filterQ: 1.05, attack: 0.03, pan: 0.12, wet: 0.2 });
    this.noiseBurst(when, 0.42, 0.045, { filterType: 'bandpass', startHz: 430, endHz: 1550, q: 0.8, attack: 0.05, wet: 0.15 });
    this.tone(when + 0.13, 'sine', 220, 330, 0.46, 0.06, { attack: 0.045, sustain: true, release: 0.22, wet: 0.35 });
    this.tone(when + 0.13, 'triangle', 330, 495, 0.42, 0.032, { attack: 0.05, sustain: true, release: 0.2, wet: 0.3, pan: 0.1 });
  }
  public overdrive(): void { this.playOrbPickup(); }

  public playBridgeWhoosh(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.01;
    const duration = 1.05;
    this.noiseBurst(when, duration, 0.06, { filterType: 'bandpass', startHz: 540, endHz: 165, q: 1.3, attack: 0.2, sustain: true, release: 0.56, pan: 0.65, panTo: -0.65, wet: 0.55 });
    this.tone(when, 'triangle', 186, 76, duration, 0.04, { filterType: 'lowpass', filterStart: 760, filterEnd: 250, filterQ: 2.3, attack: 0.16, sustain: true, release: 0.56, pan: 0.55, panTo: -0.55, wet: 0.45 });
    this.tone(when, 'sawtooth', 148, 66, duration, 0.02, { filterType: 'bandpass', filterStart: 430, filterEnd: 150, filterQ: 2.6, attack: 0.2, sustain: true, release: 0.5, pan: 0.45, panTo: -0.45, wet: 0.45 });
  }
  public whoosh(): void { this.playBridgeWhoosh(); }

  public playBridgeHit(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    this.noiseBurst(when, 0.28, 0.065, { filterType: 'bandpass', startHz: 2200, endHz: 680, q: 1.15, attack: 0.004, pan: 0.12, wet: 0.12 });
    this.noiseBurst(when + 0.025, 0.14, 0.03, { filterType: 'highpass', startHz: 3100, endHz: 1700, q: 0.8, attack: 0.003, pan: 0.16 });
    this.noiseBurst(when + 0.06, 0.12, 0.02, { filterType: 'bandpass', startHz: 1600, endHz: 900, q: 1.4, attack: 0.002, pan: -0.08 });
    this.tone(when, 'triangle', 122, 44, 0.24, 0.115, { attack: 0.003 });
    this.tone(when, 'sine', 71, 33, 0.28, 0.075, { attack: 0.005 });
    this.noiseBurst(when, 0.16, 0.04, { filterType: 'lowpass', startHz: 390, endHz: 140, q: 1.0, attack: 0.003 });
    this.anvilRing(when, 178, 0.42, 0.028, { wet: 0.35 });
  }
  public playRazorClear(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    this.noiseBurst(when, 0.08, 0.036, { filterType: 'highpass', startHz: 4200, endHz: 6600, q: 0.7, attack: 0.002, pan: 0.16 });
    this.fmRing(when, 1650, 0.22, 0.04, { ratio: 2.41, index: 1.8, wet: 0.36, pan: 0.12 });
    this.tone(when, 'sine', 2250, 3180, 0.12, 0.02, { attack: 0.002, pan: 0.1, wet: 0.26 });
    this.tone(when, 'triangle', 430, 620, 0.16, 0.018, { attack: 0.004, pan: 0.08 });
  }
  public playClutchSave(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.01;
    const chord = [293.66, 440, 587.33];
    chord.forEach((hz, index) => {
      this.fmRing(when + index * 0.045, hz, 1.15, 0.04, { ratio: 2.02, index: 1.25, wet: 0.62, pan: -0.28 + index * 0.28, attack: 0.006 });
      this.tone(when + index * 0.045, 'triangle', hz, hz * 1.035, 0.85, 0.032, { attack: 0.04, sustain: true, release: 0.4, wet: 0.5, pan: -0.22 + index * 0.22 });
    });
    this.noiseBurst(when, 0.5, 0.024, { filterType: 'bandpass', startHz: 900, endHz: 3200, q: 0.85, attack: 0.14, pan: 0, wet: 0.3 });
    this.duckMusic(3.2, 0.3);
  }

  public playPortApproach(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.01;
    const duration = 2.25;
    this.tone(when, 'sawtooth', 65.41, 65.41, duration, 0.06, { filterType: 'lowpass', filterStart: 190, filterEnd: 390, filterQ: 1.15, attack: 0.36, sustain: true, release: 1.05, wet: 0.45 });
    this.tone(when + 0.03, 'triangle', 98, 98, duration, 0.05, { filterType: 'lowpass', filterStart: 260, filterEnd: 520, filterQ: 1.0, attack: 0.4, sustain: true, release: 0.95, wet: 0.4 });
    this.tone(when, 'sine', 130.81, 130.81, duration, 0.026, { attack: 0.45, sustain: true, release: 0.9, wet: 0.35 });
    this.noiseBurst(when, duration * 0.82, 0.016, { filterType: 'lowpass', startHz: 330, endHz: 220, q: 0.8, attack: 0.38, sustain: true, release: 0.8, wet: 0.3 });
  }
  public playPortHarvest(index: number): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    const offsets = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
    const idx = Math.max(0, Math.floor(index));
    const hz = 293.66 * 2 ** (offsets[Math.min(offsets.length - 1, idx % offsets.length)] / 12) * (idx >= offsets.length ? 2 : 1);
    this.crystallineChime(when, hz, 0.66, 0.04, { wet: 0.62, pan: (idx % 3 - 1) * 0.24 });
    this.tone(when, 'sine', hz * 0.5, hz * 0.5, 0.36, 0.026, { attack: 0.008, wet: 0.35 });
    this.noiseBurst(when, 0.24, 0.014, { filterType: 'bandpass', startHz: 3600 + idx * 160, endHz: 5200, q: 1.1, attack: 0.01, wet: 0.25 });
    this.duckMusic(2.6, 0.22);
  }
  public delivery(index: number): void { this.playPortHarvest(index); }
  public playPortQuota(met: boolean, streak = 1): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.01;
    const s = clamp(Math.round(streak), 1, 3);
    if (!met) {
      this.noiseBurst(when, 0.52, 0.026, { filterType: 'bandpass', startHz: 720, endHz: 240, q: 0.7, attack: 0.07, sustain: true, release: 0.24, pan: -0.05 });
      this.tone(when, 'sine', 190, 118, 0.38, 0.018, { attack: 0.05, sustain: true, release: 0.18, pan: -0.05 });
      return;
    }
    const triad = [293.66, 369.99, 440];
    triad.forEach((hz, index) => {
      const pan = -0.26 + index * 0.26;
      this.tone(when + index * 0.025, 'sawtooth', hz, hz, 0.95, 0.036, { filterType: 'lowpass', filterStart: 520, filterEnd: 1800 + s * 240, filterQ: 1.05, attack: 0.055, sustain: true, release: 0.42, wet: 0.42, pan, detune: -5 });
      this.tone(when + index * 0.025, 'triangle', hz, hz, 0.9, 0.032, { attack: 0.045, sustain: true, release: 0.4, wet: 0.4, pan, detune: 6 });
    });
    if (s >= 2) this.crystallineChime(when + 0.08, 587.33, 0.9, 0.028, { wet: 0.62, pan: 0 });
    if (s >= 3) {
      this.crystallineChime(when + 0.14, 739.99, 0.95, 0.024, { wet: 0.62, pan: Math.random() < 0.5 ? -0.28 : 0.28 });
      this.tone(when, 'sine', 146.83, 146.83, 0.75, 0.03, { attack: 0.06, sustain: true, release: 0.35, wet: 0.4 });
    }
    this.noiseBurst(when, 0.35, 0.02, { filterType: 'bandpass', startHz: 4800, endHz: 6800, q: 0.8, attack: 0.04, wet: 0.3 });
    this.duckMusic(AUDIO.musicDuckDb + s * 0.5, 0.42);
  }
  public playWarning(severity = 0.5): void {
    if (!this.ready()) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastWarningAt < AUDIO.warningIntervalSeconds * 1000) return;
    this.lastWarningAt = nowMs;
    const s = clamp(severity, 0, 1);
    const when = this.context!.currentTime + 0.005;
    const base = 68 + s * 20;
    this.tone(when, 'sawtooth', base, base * 0.82, 0.56, 0.018 + 0.022 * s, { filterType: 'bandpass', filterStart: 245 + s * 85, filterEnd: 165, filterQ: 3.4, attack: 0.12, sustain: true, release: 0.28, vibratoHz: 6.5 + s * 4, vibratoCents: 16, wet: 0.2 });
    this.tone(when + 0.05, 'triangle', base * 1.5, base * 1.22, 0.44, 0.012 + 0.012 * s, { filterType: 'lowpass', filterStart: 290, filterEnd: 180, filterQ: 1.5, attack: 0.1, sustain: true, release: 0.2, pan: 0.12 });
    this.noiseBurst(when + 0.055, 0.38, 0.011 + 0.013 * s, { filterType: 'bandpass', startHz: 720 - s * 150, endHz: 420, q: 4.2, attack: 0.12, sustain: true, release: 0.18, pan: -0.14 + 0.28 * Math.random(), wet: 0.18 });
  }
  public playCapsize(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.005;
    this.duckMusic(6, 0.8);
    this.tone(when, 'sawtooth', 112, 31, 1.35, 0.07, { filterType: 'lowpass', filterStart: 500, filterEnd: 105, filterQ: 2.2, attack: 0.06, sustain: true, release: 0.72, vibratoHz: 4.3, vibratoCents: 28, wet: 0.35 });
    this.tone(when + 0.04, 'triangle', 75, 26, 1.5, 0.095, { attack: 0.04, sustain: true, release: 0.82 });
    this.tone(when + 0.08, 'sawtooth', 156, 48, 0.9, 0.034, { filterType: 'bandpass', filterStart: 480, filterEnd: 140, filterQ: 2.6, attack: 0.07, sustain: true, release: 0.45, pan: -0.18, wet: 0.3 });
    this.noiseBurst(when + 0.02, 1.15, 0.05, { filterType: 'bandpass', startHz: 540, endHz: 185, q: 2.4, attack: 0.08, sustain: true, release: 0.52, wet: 0.35 });
    this.anvilRing(when + 0.12, 196, 1.0, 0.026, { wet: 0.45 });
    this.noiseBurst(when + 0.28, 2.5, 0.044, { filterType: 'lowpass', startHz: 940, endHz: 170, q: 1.2, attack: 0.18, sustain: true, release: 1.35, wet: 0.25 });
    this.noiseBurst(when + 0.32, 1.9, 0.015, { filterType: 'highpass', startHz: 3000, endHz: 900, q: 0.8, attack: 0.26, release: 1.15, wet: 0.12, pan: 0.12 });
  }
  public fail(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.005;
    this.tone(when, 'sawtooth', 92, 30, 0.55, 0.075, { filterType: 'lowpass', filterStart: 380, filterEnd: 110, filterQ: 1.6, attack: 0.008, sustain: true, release: 0.28 });
    this.tone(when, 'sine', 62, 28, 0.6, 0.09, { attack: 0.006 });
    this.noiseBurst(when, 0.52, 0.045, { filterType: 'lowpass', startHz: 620, endHz: 150, q: 0.9, attack: 0.02, release: 0.35 });
    this.noiseBurst(when + 0.1, 1.1, 0.028, { filterType: 'lowpass', startHz: 700, endHz: 200, q: 0.8, attack: 0.15, release: 0.7, wet: 0.15 });
  }
  public sizzle(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    this.noiseBurst(when, 0.22, 0.022, { filterType: 'bandpass', startHz: 620, endHz: 240, q: 0.85, attack: 0.015 });
    this.tone(when, 'triangle', 190, 62, 0.18, 0.02, { attack: 0.01 });
  }
  public playUiClick(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.001;
    this.noiseBurst(when, 0.026, 0.03, { filterType: 'bandpass', startHz: 2600, endHz: 1800, q: 1.6, attack: 0.001 });
    this.fmRing(when, 920, 0.05, 0.022, { ratio: 1.73, index: 1.05 });
    this.tone(when, 'triangle', 190, 130, 0.032, 0.018, { attack: 0.001 });
  }
  public playHullUnlock(): void {
    if (!this.ready()) return;
    const when = this.context!.currentTime + 0.005;
    this.noiseBurst(when, 0.06, 0.036, { filterType: 'bandpass', startHz: 1800, endHz: 900, q: 1.4, attack: 0.002, wet: 0.15 });
    this.tone(when, 'triangle', 130, 58, 0.14, 0.075, { attack: 0.003 });
    this.crystallineChime(when + 0.07, 440, 0.8, 0.04, { wet: 0.6, pan: -0.12 });
    this.crystallineChime(when + 0.13, 659.25, 0.95, 0.036, { wet: 0.62, pan: 0.16 });
    this.duckMusic(2.4, 0.3);
  }

  private startScheduler(): void {
    if (!this.context || this.schedulerId !== undefined) return;
    this.nextNoteTime = this.context.currentTime + 0.06;
    this.stepIndex = 0;
    this.schedulerId = window.setInterval(() => this.schedulerTick(), 25);
  }
  private stopScheduler(): void {
    if (this.schedulerId === undefined) return;
    window.clearInterval(this.schedulerId);
    this.schedulerId = undefined;
  }
  private schedulerTick(): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') return;
    const horizon = ctx.currentTime + 0.12;
    if (this.nextNoteTime < ctx.currentTime - 0.25) this.nextNoteTime = ctx.currentTime + 0.05;
    let guard = 0;
    while (this.nextNoteTime < horizon && guard < 8) {
      this.scheduleStep(this.stepIndex, this.nextNoteTime, this.motion.sectorIndex);
      const bpm = AUDIO.sectorBpm[clamp(this.motion.sectorIndex, 0, 2)] ?? 96;
      this.nextNoteTime += 60 / bpm / 4;
      this.stepIndex = (this.stepIndex + 1) % 64;
      guard += 1;
    }
  }
  private scheduleStep(step: number, when: number, sectorIndex: number): void {
    const sector = clamp(Math.round(sectorIndex), 0, 2);
    const inBar = step % 16;
    const bar = Math.floor(step / 16);
    if (sector === 0) {
      if (inBar === 0 || inBar === 8) this.musicKick(when, inBar === 0 ? 0.075 : 0.06, 112, 42, 0.18);
      if (inBar % 4 === 0) {
        const roots = [38, 38, 41, 38, 38, 38, 39, 36];
        const midi = roots[(bar * 4 + inBar / 4) % roots.length];
        this.musicBass(when, midi, 0.52, 0.05, 180, false);
      }
      if (inBar === 4 || inBar === 12) {
        this.noiseBurst(when, 0.15, 0.022, { filterType: 'bandpass', startHz: 2800, endHz: 2300, q: 0.8, attack: 0.03, bus: 'drums', pan: inBar === 4 ? -0.12 : 0.12 });
      }
      if (inBar === 6 || inBar === 14) this.musicMetalTick(when, 0.02, inBar === 6 ? -0.28 : 0.28);
    } else if (sector === 1) {
      if (inBar === 0 || inBar === 3 || inBar === 8 || inBar === 11) this.musicKick(when, inBar === 0 || inBar === 8 ? 0.07 : 0.052, 118, 48, 0.14);
      const bassPattern: Array<number | null> = [38, null, 38, 39, null, 38, 41, null, 38, null, 45, 43, 39, null, 38, null];
      const note = bassPattern[(inBar + (bar % 2) * 3) % 16];
      if (note !== null) this.musicBass(when, note, 0.13, 0.043, 430, true);
      const hatAccent = inBar % 4 === 0 ? 0.024 : inBar % 2 === 0 ? 0.014 : 0.008;
      this.noiseBurst(when, inBar % 4 === 0 ? 0.045 : 0.028, hatAccent, { filterType: 'highpass', startHz: inBar % 4 === 0 ? 6200 : 7600, endHz: 9200, q: 0.7, attack: 0.001, bus: 'drums', pan: (inBar % 2 === 0 ? -1 : 1) * 0.16 });
      if (inBar === 2 || inBar === 6 || inBar === 10 || inBar === 14) this.musicMetalTick(when, 0.016, inBar % 4 === 2 ? -0.24 : 0.24);
    } else {
      if (inBar % 4 === 0) this.musicKick(when, 0.072, 128, 46, 0.13);
      if (inBar === 10) this.musicKick(when, 0.04, 112, 44, 0.1);
      const bassPattern = [38, 38, 38, 39, 38, 38, 41, 38, 38, 38, 39, 38, 41, 38, 39, 36];
      if (inBar % 2 === 0) this.musicBass(when, bassPattern[inBar], 0.1, 0.04, 520, true);
      if (inBar === 4 || inBar === 12) {
        this.noiseBurst(when, 0.09, 0.038, { filterType: 'bandpass', startHz: 1550, endHz: 820, q: 1.1, attack: 0.002, bus: 'drums', pan: 0.05 });
        this.fmRing(when, 240, 0.12, 0.022, { ratio: 1.61, index: 1.4, bus: 'drums', wet: 0 });
      }
      if (inBar % 4 === 2) this.musicAnvilTick(when, inBar === 6 || inBar === 14 ? 0.034 : 0.027, inBar % 8 === 2 ? -0.32 : 0.32);
      this.noiseBurst(when, 0.024, inBar % 4 === 0 ? 0.018 : 0.009, { filterType: 'highpass', startHz: 7600, endHz: 9400, q: 0.7, attack: 0.001, bus: 'drums', pan: inBar % 2 === 0 ? 0.12 : -0.12 });
    }
    const driveActive = this.motion.boostActive || this.motion.combo >= 2;
    if (driveActive && (inBar === 1 || inBar === 5 || inBar === 9 || inBar === 13)) {
      const arp = [62, 65, 69, 72];
      const midi = arp[((bar * 4 + Math.floor(inBar / 4)) % arp.length)];
      this.musicHarmonicDrive(when, midi, sector);
    }
    if (sector !== 2 && (inBar === 2 || inBar === 10)) this.musicMetalTick(when, 0.012, inBar === 2 ? -0.3 : 0.3);
  }
  private musicKick(when: number, gain: number, startHz: number, endHz: number, duration: number): void {
    this.tone(when, 'sine', startHz, endHz, duration, gain, { attack: 0.002, bus: 'drums' });
    this.tone(when, 'triangle', startHz * 0.75, endHz * 0.8, duration * 0.8, gain * 0.28, { attack: 0.003, bus: 'drums' });
    this.noiseBurst(when, 0.035, gain * 0.35, { filterType: 'lowpass', startHz: 220, endHz: 110, q: 0.8, attack: 0.001, bus: 'drums' });
  }
  private musicBass(when: number, midi: number, duration: number, gain: number, cutoff: number, pluck: boolean): void {
    const hz = midiToHz(midi);
    if (pluck) {
      this.tone(when, 'sawtooth', hz * 2, hz * 2, duration, gain, { filterType: 'lowpass', filterStart: cutoff, filterEnd: cutoff * 0.42, filterQ: 1.25, attack: 0.004, bus: 'bass' });
      this.tone(when, 'square', hz * 1.003, hz * 1.003, duration * 0.85, gain * 0.24, { filterType: 'lowpass', filterStart: cutoff * 0.8, filterEnd: cutoff * 0.35, filterQ: 1.0, attack: 0.005, bus: 'bass', pan: -0.08 });
    } else {
      this.tone(when, 'sawtooth', hz * 2, hz * 2, duration, gain * 0.32, { filterType: 'lowpass', filterStart: cutoff, filterEnd: cutoff * 0.55, filterQ: 1.0, attack: 0.025, sustain: true, release: 0.2, bus: 'bass' });
    }
    this.tone(when, 'sine', hz, hz, duration, gain * (pluck ? 0.95 : 0.9), { attack: 0.008, bus: 'bass' });
  }
  private musicMetalTick(when: number, gain: number, pan: number): void {
    this.fmRing(when, 820, 0.16, gain, { ratio: 2.41, index: 1.6, bus: 'drive', pan });
    this.noiseBurst(when, 0.06, gain * 0.6, { filterType: 'highpass', startHz: 5200, endHz: 7800, q: 0.8, attack: 0.002, bus: 'drive', pan });
  }
  private musicAnvilTick(when: number, gain: number, pan: number): void {
    this.fmRing(when, 620, 0.22, gain, { ratio: 1.83, index: 2.1, bus: 'drive', pan });
    this.fmRing(when, 1240, 0.24, gain * 0.55, { ratio: 1.41, index: 1.7, bus: 'drive', pan: pan - 0.08 });
    this.noiseBurst(when, 0.09, gain * 0.5, { filterType: 'bandpass', startHz: 2400, endHz: 1300, q: 1.2, attack: 0.002, bus: 'drive', pan });
  }
  private musicHarmonicDrive(when: number, midi: number, sectorIndex: number): void {
    const hz = midiToHz(midi);
    const cutoff = sectorIndex === 0 ? 900 : sectorIndex === 1 ? 1350 : 1750;
    this.tone(when, 'sawtooth', hz, hz, 0.14, 0.024, { filterType: 'lowpass', filterStart: cutoff, filterEnd: cutoff * 0.55, filterQ: 1.5, attack: 0.006, bus: 'drive', pan: (midi % 2 === 0 ? -0.16 : 0.16) });
    this.tone(when, 'triangle', hz * 2, hz * 2, 0.1, 0.012, { attack: 0.008, bus: 'drive' });
  }
}

export const audio = new AudioSynth();
