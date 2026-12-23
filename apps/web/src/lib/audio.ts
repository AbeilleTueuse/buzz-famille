import type { AppSettings } from '@buzz/shared';
import { Howl, Howler } from 'howler';

const MUTE_STORAGE_KEY = 'buzz_famille_muted';

export interface PlayTtsCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onUnavailable?: () => void;
  onAutoplayBlocked?: () => void;
}

class AudioEngine {
  private currentTts: Howl | null = null;
  private ttsPaused = false;
  private preloadedCache = new Map<string, Howl>();
  private audioContext: AudioContext | null = null;
  private bgMusic: Howl | null = null;
  private bgNormalVolume = 0.25;
  private bgDuckedVolume = 0.06;
  private hostVolume = 1;
  private sfxVolume = 0.85;
  private muted: boolean;
  private unlocked = false;
  private listeners = new Set<() => void>();

  constructor() {
    this.muted = this.readInitialMuted();
    Howler.mute(this.muted);
    this.unlocked = this.checkInitialUnlocked();
  }

  private readInitialMuted(): boolean {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private checkInitialUnlocked(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    const howlerCtx = Howler.ctx;
    if (howlerCtx && howlerCtx.state === 'running') {
      return true;
    }
    return false;
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isAudioUnlocked(): boolean {
    return this.unlocked;
  }

  unlockAudio(): void {
    try {
      const ctx = this.getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (Howler.ctx && Howler.ctx.state === 'suspended') {
        void Howler.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      this.notifyListeners();
    } catch {
      // ignore unlock errors
    }
  }

  private markBlocked(): void {
    if (this.unlocked) {
      this.unlocked = false;
      this.notifyListeners();
    }
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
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
    return this.audioContext;
  }

  private getActiveAudioContext(): AudioContext | null {
    if (this.muted) {
      return null;
    }
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.14,
    startOffsetSec = 0,
    slideToFreq?: number,
  ): void {
    const ctx = this.getActiveAudioContext();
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
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainLevel * this.sfxVolume), now + 0.015);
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
    this.notifyListeners();
  }

  applySettings(settings: AppSettings): void {
    this.hostVolume = Math.max(0, Math.min(1, settings.hostVolume));
    this.bgNormalVolume = Math.max(0, Math.min(1, settings.musicVolume));
    this.bgDuckedVolume = this.bgNormalVolume * 0.24;
    this.sfxVolume = Math.max(0, Math.min(1, settings.sfxVolume));
    this.muted = settings.muted;
    Howler.mute(settings.muted);
    if (this.currentTts) {
      this.currentTts.volume(this.hostVolume);
    }
    if (this.bgMusic) {
      this.bgMusic.volume(this.currentTts ? this.bgDuckedVolume : this.bgNormalVolume);
    }
    this.notifyListeners();
  }

  playControllerJoin(): void {
    this.playTone(587.33, 0.09, 'sine', 0.14, 0, 783.99);
    this.playTone(880, 0.18, 'triangle', 0.13, 0.08);
  }

  playMenuMove(): void {
    this.playTone(520, 0.038, 'sine', 0.075, 0, 660);
  }

  playMenuConfirm(): void {
    this.playTone(587.33, 0.08, 'triangle', 0.12, 0);
    this.playTone(880, 0.14, 'triangle', 0.14, 0.06);
  }

  playMenuBack(): void {
    this.playTone(480, 0.075, 'sine', 0.1, 0);
    this.playTone(330, 0.12, 'sine', 0.09, 0.055);
  }

  playToggle(): void {
    this.playTone(660, 0.05, 'triangle', 0.09, 0, 780);
  }

  playPause(paused: boolean): void {
    if (paused) {
      this.playTone(660, 0.09, 'triangle', 0.11, 0);
      this.playTone(523.25, 0.15, 'triangle', 0.11, 0.08);
    } else {
      this.playTone(523.25, 0.09, 'triangle', 0.11, 0);
      this.playTone(659.25, 0.15, 'triangle', 0.12, 0.08);
    }
  }

  duckBackground(active: boolean): void {
    if (!this.bgMusic) {
      return;
    }
    const target = active ? this.bgDuckedVolume : this.bgNormalVolume;
    this.bgMusic.fade(this.bgMusic.volume(), target, active ? 180 : 380);
  }

  preloadTts(filename: string | null): void {
    if (!filename || this.preloadedCache.has(filename)) {
      return;
    }
    const safeName = encodeURIComponent(filename);
    const howl = new Howl({
      src: [`/audio/tts/${safeName}`],
      preload: true,
      html5: false,
      onloaderror: () => {
        this.preloadedCache.delete(filename);
      },
    });
    this.preloadedCache.set(filename, howl);

    // Garde un cache léger des 5 derniers fichiers préchargés
    if (this.preloadedCache.size > 5) {
      const oldestKey = this.preloadedCache.keys().next().value;
      if (oldestKey && oldestKey !== filename) {
        const oldHowl = this.preloadedCache.get(oldestKey);
        oldHowl?.unload();
        this.preloadedCache.delete(oldestKey);
      }
    }
  }

  playTts(filename: string | null, callbacks: PlayTtsCallbacks = {}): void {
    this.stopTts();
    this.ttsPaused = false;
    if (!filename) {
      callbacks.onUnavailable?.();
      return;
    }

    const safeName = encodeURIComponent(filename);
    let settled = false;
    const finishOnce = (cb?: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      this.duckBackground(false);
      cb?.();
    };

    const cached = this.preloadedCache.get(filename);
    if (cached) {
      this.preloadedCache.delete(filename);
    }

    const howl =
      cached ??
      new Howl({
        src: [`/audio/tts/${safeName}`],
        preload: true,
        html5: false,
      });

    howl.off('play');
    howl.off('end');
    howl.off('loaderror');
    howl.off('playerror');

    howl.once('play', () => {
      this.unlocked = true;
      this.notifyListeners();
      this.duckBackground(true);
      callbacks.onStart?.();
    });
    howl.once('end', () => finishOnce(callbacks.onEnd));
    howl.once('loaderror', () => finishOnce(callbacks.onUnavailable));
    howl.once('playerror', () => {
      this.markBlocked();
      finishOnce(callbacks.onAutoplayBlocked ?? callbacks.onUnavailable);
    });

    this.currentTts = howl;
    howl.volume(this.hostVolume);
    howl.stop();
    howl.play();
  }

  pauseTts(): boolean {
    if (this.currentTts && this.currentTts.playing()) {
      this.currentTts.pause();
      this.ttsPaused = true;
      this.duckBackground(false);
      return true;
    }
    return false;
  }

  resumeTts(): boolean {
    if (this.currentTts && this.ttsPaused) {
      this.ttsPaused = false;
      this.duckBackground(true);
      this.currentTts.play();
      return true;
    }
    return false;
  }

  stopTts(): void {
    this.ttsPaused = false;
    if (this.currentTts) {
      this.currentTts.stop();
      this.currentTts.unload();
      this.currentTts = null;
    }
    this.duckBackground(false);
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
