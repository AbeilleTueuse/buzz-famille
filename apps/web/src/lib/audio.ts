import type { AppSettings } from '@buzz/shared';
import { Howl, Howler } from 'howler';

const MUTE_STORAGE_KEY = 'buzz_famille_muted';

export interface PlayTtsCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onUnavailable?: () => void;
  onAutoplayBlocked?: () => void;
}

export type BgMusicMode = 'off' | 'menu' | 'game';

/** Compensation de niveau : les MP3 TTS sont normalisés à -16 LUFS, les oscillateurs WebAudio sont plus bas. */
const SFX_GAIN_BOOST = 2.1;
const BG_MUSIC_BASE_GAIN = 0.22;

class AudioEngine {
  private currentTts: Howl | null = null;
  private ttsPaused = false;
  private preloadedCache = new Map<string, Howl>();
  private audioContext: AudioContext | null = null;
  private bgMasterGain: GainNode | null = null;
  private bgMode: BgMusicMode = 'off';
  private bgStep = 0;
  private bgTimerId: number | null = null;
  private bgDucked = false;
  private bgPaused = false;
  private bgNormalVolume = 0.35;
  private hostVolume = 0.6;
  private sfxVolume = 1;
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
      this.syncBackgroundGain(true);
      this.ensureBackgroundLoop();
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
      const boostedGain = Math.min(0.55, Math.max(0.0001, gainLevel * SFX_GAIN_BOOST * this.sfxVolume));
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(boostedGain, now + 0.015);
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
    this.syncBackgroundGain(false);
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
    this.sfxVolume = Math.max(0, Math.min(1, settings.sfxVolume));
    this.muted = settings.muted;
    Howler.mute(settings.muted);
    if (this.currentTts) {
      this.currentTts.volume(this.hostVolume);
    }
    this.syncBackgroundGain(false);
    this.ensureBackgroundLoop();
    this.notifyListeners();
  }

  setBackgroundMode(mode: BgMusicMode, paused = false): void {
    const modeChanged = this.bgMode !== mode;
    this.bgMode = mode;
    this.bgPaused = paused;
    if (mode === 'off') {
      this.stopBackgroundMusic();
      return;
    }
    if (modeChanged && this.bgTimerId !== null) {
      window.clearInterval(this.bgTimerId);
      this.bgTimerId = null;
    }
    this.ensureBackgroundLoop();
    this.syncBackgroundGain(false);
  }

  stopBackgroundMusic(): void {
    if (this.bgTimerId !== null) {
      window.clearInterval(this.bgTimerId);
      this.bgTimerId = null;
    }
    this.bgMode = 'off';
    this.syncBackgroundGain(true);
  }

  private getOrCreateBgMasterGain(ctx: AudioContext): GainNode {
    if (!this.bgMasterGain || this.bgMasterGain.context !== ctx) {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.connect(ctx.destination);
      this.bgMasterGain = gain;
    }
    return this.bgMasterGain;
  }

  private computeTargetBgGain(): number {
    if (this.muted || !this.unlocked || this.bgMode === 'off' || this.bgNormalVolume <= 0) {
      return 0;
    }
    const base = this.bgNormalVolume * BG_MUSIC_BASE_GAIN;
    if (this.bgDucked) {
      return base * 0.22;
    }
    if (this.bgPaused) {
      return base * 0.35;
    }
    return base;
  }

  private syncBackgroundGain(immediate: boolean): void {
    if (!this.audioContext || !this.bgMasterGain) {
      return;
    }
    const now = this.audioContext.currentTime;
    const target = this.computeTargetBgGain();
    try {
      this.bgMasterGain.gain.cancelScheduledValues(now);
      if (immediate) {
        this.bgMasterGain.gain.setValueAtTime(target, now);
      } else {
        this.bgMasterGain.gain.setTargetAtTime(target, now, this.bgDucked ? 0.08 : 0.22);
      }
    } catch {
      // ignore WebAudio scheduling errors
    }
  }

  private ensureBackgroundLoop(): void {
    if (typeof window === 'undefined') {
      return;
    }
    if (this.bgMode === 'off' || !this.unlocked) {
      return;
    }
    if (this.bgTimerId !== null) {
      return;
    }
    const stepMs = this.bgMode === 'game' ? 260 : 285;
    this.playBackgroundStep();
    this.bgTimerId = window.setInterval(() => {
      this.playBackgroundStep();
    }, stepMs);
  }

  private playBgVoice(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    durationSec: number,
    type: OscillatorType,
    level: number,
    cutoffHz = 1400,
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  }

  private playBackgroundStep(): void {
    if (this.muted || !this.unlocked || this.bgMode === 'off' || this.bgNormalVolume <= 0) {
      return;
    }
    const ctx = this.getOrCreateAudioContext();
    if (!ctx || ctx.state !== 'running') {
      return;
    }

    const master = this.getOrCreateBgMasterGain(ctx);
    const step = this.bgStep % 32;
    this.bgStep = (this.bgStep + 1) % 32;

    // Progression plateau TV chaleureuse en Do majeur / La mineur / Fa majeur / Sol majeur
    const bar = Math.floor(step / 8);
    const beatInBar = step % 8;

    const bassRoots = [130.81, 110.0, 87.31, 98.0]; // C3, A2, F2, G2
    const chordTriads: ReadonlyArray<readonly [number, number, number]> = [
      [261.63, 329.63, 392.0], // C4 E4 G4
      [220.0, 261.63, 329.63], // A3 C4 E4
      [174.61, 220.0, 261.63], // F3 A3 C4
      [196.0, 246.94, 293.66], // G3 B3 D4
    ];

    const root = bassRoots[bar] ?? 130.81;
    const triad = chordTriads[bar] ?? chordTriads[0];

    // Basse ronde sur les temps forts + rebond léger
    if (beatInBar === 0 || beatInBar === 3 || beatInBar === 6) {
      const bassFreq = beatInBar === 3 ? root * 1.5 : root;
      this.playBgVoice(ctx, master, bassFreq, 0.34, 'triangle', 0.48, 420);
    }

    // Nappe d'accords Rhodes douce en début de mesure
    if (beatInBar === 0 && triad) {
      for (const note of triad) {
        this.playBgVoice(ctx, master, note, 1.55, 'sine', 0.14, 1100);
      }
    }

    // Petit motif mélodique pétillant en mode jeu (et plus discret dans les menus)
    if (triad && (this.bgMode === 'game' ? beatInBar % 2 === 1 : beatInBar === 4)) {
      const melodyIdx = (beatInBar + bar) % 3;
      const note = (triad[melodyIdx] ?? 261.63) * 2;
      this.playBgVoice(
        ctx,
        master,
        note,
        this.bgMode === 'game' ? 0.2 : 0.28,
        'triangle',
        this.bgMode === 'game' ? 0.13 : 0.08,
        1500,
      );
    }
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
    this.bgDucked = active;
    this.syncBackgroundGain(false);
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
