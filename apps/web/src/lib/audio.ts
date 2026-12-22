import { Howl, Howler } from 'howler';

const MUTE_STORAGE_KEY = 'buzz_famille_muted';

class AudioEngine {
  private currentTts: Howl | null = null;
  private audioContext: AudioContext | null = null;
  private muted: boolean;

  constructor() {
    this.muted = this.readInitialMuted();
    Howler.mute(this.muted);
  }

  private readInitialMuted(): boolean {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private getAudioContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') {
      return null;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    if (!this.audioContext) {
      try {
        this.audioContext = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.audioContext.state === 'suspended') {
      void this.audioContext.resume().catch(() => {});
    }
    return this.audioContext;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.14,
    startOffsetSec = 0,
    slideToFreq?: number,
  ): void {
    const ctx = this.getAudioContext();
    if (!ctx) {
      return;
    }
    try {
      const now = ctx.currentTime + startOffsetSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideToFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideToFreq), now + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore WebAudio restriction errors silently
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(muted);
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
    } catch {
      // ignore
    }
  }

  playTts(filename: string | null, onEnd?: () => void, onUnavailable?: () => void): void {
    this.stopTts();
    if (!filename) {
      onUnavailable?.();
      return;
    }

    const safeName = encodeURIComponent(filename);
    let settled = false;
    const finishOnce = (cb?: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      cb?.();
    };

    this.currentTts = new Howl({
      src: [`/audio/tts/${safeName}`],
      html5: true,
      onend: () => finishOnce(onEnd),
      onloaderror: () => finishOnce(onUnavailable ?? onEnd),
      onplayerror: () => finishOnce(onUnavailable ?? onEnd),
    });
    this.currentTts.play();
  }

  stopTts(): void {
    if (this.currentTts) {
      this.currentTts.stop();
      this.currentTts.unload();
      this.currentTts = null;
    }
  }

  playClick(): void {
    this.playTone(540, 0.06, 'sine', 0.1, 0, 740);
  }

  playTick(): void {
    this.playTone(880, 0.045, 'square', 0.045);
  }

  playRoundIntro(): void {
    this.playTone(392, 0.14, 'triangle', 0.12, 0);
    this.playTone(523.25, 0.14, 'triangle', 0.12, 0.11);
    this.playTone(659.25, 0.25, 'triangle', 0.14, 0.22);
  }

  playCorrect(): void {
    this.playTone(523.25, 0.12, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.14, 0.09);
    this.playTone(783.99, 0.24, 'triangle', 0.16, 0.18);
  }

  playWrong(): void {
    this.playTone(230, 0.18, 'sawtooth', 0.09, 0, 175);
    this.playTone(170, 0.28, 'sawtooth', 0.09, 0.16, 120);
  }

  playFanfare(): void {
    this.playTone(523.25, 0.14, 'triangle', 0.14, 0);
    this.playTone(523.25, 0.1, 'triangle', 0.14, 0.14);
    this.playTone(523.25, 0.1, 'triangle', 0.14, 0.25);
    this.playTone(659.25, 0.22, 'triangle', 0.16, 0.36);
    this.playTone(783.99, 0.45, 'triangle', 0.18, 0.54);
  }
}

export const audioEngine = new AudioEngine();
