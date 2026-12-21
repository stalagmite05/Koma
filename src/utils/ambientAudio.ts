export type AmbientSoundId = 'off' | 'rain' | 'fireplace' | 'brown';

export const AMBIENT_SOUNDS: { id: AmbientSoundId; label: string; desc: string }[] = [
  { id: 'off', label: 'Off', desc: 'Silence' },
  { id: 'rain', label: 'Soft Rain', desc: 'Gentle window rainfall' },
  { id: 'fireplace', label: 'Fireplace', desc: 'Warm low rumble & crackle' },
  { id: 'brown', label: 'Brown Noise', desc: 'Deep smooth focus sound' },
];

class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private crackleTimer: number | null = null;
  private activeSound: AmbientSoundId = 'off';

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.25;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (type === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 2.8;
      }
    }
    return buffer;
  }

  public stop(): void {
    if (this.crackleTimer !== null) {
      window.clearInterval(this.crackleTimer);
      this.crackleTimer = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // already stopped
      }
      this.sourceNode = null;
    }
    this.activeSound = 'off';
  }

  public setVolume(volume: number): void {
    if (!this.masterGain || !this.ctx) return;
    const clamped = Math.max(0, Math.min(1, volume));
    this.masterGain.gain.setTargetAtTime(clamped * 0.65, this.ctx.currentTime, 0.08);
  }

  public play(sound: AmbientSoundId, volume: number): void {
    this.stop();
    if (sound === 'off') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.activeSound = sound;
    this.setVolume(volume);

    const src = ctx.createBufferSource();
    src.loop = true;

    if (sound === 'rain') {
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 380;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 3200;
      src.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(this.masterGain);
    } else if (sound === 'fireplace') {
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 420;
      src.connect(lowpass);
      lowpass.connect(this.masterGain);

      // Gentle occasional crackles
      this.crackleTimer = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || this.activeSound !== 'fireplace') return;
        if (Math.random() > 0.42) return;
        const popLen = Math.floor(this.ctx.sampleRate * (0.015 + Math.random() * 0.03));
        const popBuf = this.ctx.createBuffer(1, popLen, this.ctx.sampleRate);
        const d = popBuf.getChannelData(0);
        for (let i = 0; i < popLen; i++) {
          d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (popLen * 0.2));
        }
        const popSrc = this.ctx.createBufferSource();
        popSrc.buffer = popBuf;
        const popGain = this.ctx.createGain();
        popGain.gain.value = 0.08 + Math.random() * 0.14;
        const popFilter = this.ctx.createBiquadFilter();
        popFilter.type = 'bandpass';
        popFilter.frequency.value = 1200 + Math.random() * 2200;
        popSrc.connect(popFilter);
        popFilter.connect(popGain);
        popGain.connect(this.masterGain);
        popSrc.start();
      }, 280);
    } else {
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 600;
      src.connect(lowpass);
      lowpass.connect(this.masterGain);
    }

    src.start();
    this.sourceNode = src;
  }
}

export const ambientAudio = new AmbientAudioEngine();
