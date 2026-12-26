import type {
  AppSettings,
  BuzzerSoundId,
  HostAudioClip,
  TvAudioTelemetryPayload,
} from '@buzz/shared';
import { Howl, Howler } from 'howler';
import { listAssets, loadAssetsManifest } from './assetsManifest';

const MUTE_STORAGE_KEY = 'buzz_famille_muted';

export interface PlayTtsCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onUnavailable?: () => void;
  onAutoplayBlocked?: () => void;
  telemetryMeta?: {
    occurrenceKey: string;
    kind: 'host' | 'question' | 'sfx';
    lineId: string;
  };
}

export type BgMusicMode = 'off' | 'menu' | 'game' | 'final';

export type SfxKey =
  | 'correct'
  | 'wrong'
  | 'whoosh'
  | 'new_leader'
  | 'speed_king'
  | 'sweep'
  | 'clash_fahh'
  | 'tower_boost'
  | 'tower_drop'
  | 'tower_eliminated'
  | 'pie_splat'
  | 'point_steal';

const SFX_MATCHERS: Record<SfxKey, RegExp> = {
  correct: /^correct(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  wrong: /^wrong(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  whoosh: /^(?:whoosh|rank[-_]?whoosh)(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  new_leader: /^new[-_]?leader(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  speed_king: /^speed[-_]?king(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  sweep: /^sweep(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  clash_fahh: /^clash[-_]?fahh(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  tower_boost: /^tower[-_]?boost(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  tower_drop: /^tower[-_]?drop(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  tower_eliminated: /^tower[-_]?eliminated(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  pie_splat: /^pie[-_]?splat(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
  point_steal: /^point[-_]?steal(?:[-_].+)?\.(mp3|ogg|wav|m4a)$/i,
};

/** Compensation de niveau : les MP3 TTS sont normalisés à -16 LUFS, les oscillateurs WebAudio sont plus bas. */
const SFX_GAIN_BOOST = 2.1;
const BG_MUSIC_BASE_GAIN = 0.22;

class AudioEngine {
  private currentTts: Howl | null = null;
  private ttsPaused = false;
  private sequenceTimerId: number | null = null;
  private sequenceRunId = 0;
  private sequenceHowls: Howl[] = [];
  private preloadedCache = new Map<string, Howl>();
  private fallbackAudioContext: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer[]>();
  private sfxLoadStarted = false;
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
  private stingerDuckTimer: number | null = null;
  private telemetryReporter: ((payload: TvAudioTelemetryPayload) => void) | null = null;
  private activeVoiceMeta: {
    occurrenceKey: string;
    kind: 'host' | 'question' | 'sfx';
    lineId: string;
    startedAtMs: number | null;
  } | null = null;
  private readonly tabId = `tv-${Math.random().toString(36).slice(2, 10)}`;

  setTelemetryReporter(cb: ((payload: TvAudioTelemetryPayload) => void) | null): void {
    this.telemetryReporter = cb;
  }

  private reportTelemetry(
    meta: { occurrenceKey: string; kind: 'host' | 'question' | 'sfx'; lineId: string } | undefined,
    partial: Omit<TvAudioTelemetryPayload, 'occurrenceKey' | 'kind' | 'lineId' | 'eventAtMs' | 'tabId'>,
  ): void {
    if (!this.telemetryReporter || !meta) {
      return;
    }
    this.telemetryReporter({
      occurrenceKey: meta.occurrenceKey,
      kind: meta.kind,
      lineId: meta.lineId,
      tabId: this.tabId,
      eventAtMs: Date.now(),
      ...partial,
    });
  }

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

  /**
   * Tente de débloquer silencieusement l'AudioContext dès le chargement (réussit sans clic
   * sur PS4 Chrome kiosque avec --autoplay-policy=no-user-gesture-required).
   */
  async probeAutoplayUnlock(): Promise<boolean> {
    if (this.unlocked) {
      return true;
    }
    try {
      const ctx = this.getOrCreateAudioContext();
      if (!ctx) {
        return false;
      }
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
        ]);
      }
      if (ctx.state === 'running') {
        this.unlocked = true;
        this.syncBackgroundGain(true);
        this.ensureBackgroundLoop();
        void this.preloadSfxBuffers();
        this.notifyListeners();
        return true;
      }
    } catch {
      // autoplay requires a gesture on this browser
    }
    return false;
  }

  unlockAudio(): void {
    try {
      const ctx = this.getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (Howler.ctx && Howler.ctx !== ctx && Howler.ctx.state === 'suspended') {
        void Howler.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      this.syncBackgroundGain(true);
      this.ensureBackgroundLoop();
      void this.preloadSfxBuffers();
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

  /**
   * Unifie le contexte audio avec Howler.ctx afin d'éviter un double AudioContext
   * sur PS4 Linux (ALSA / PulseAudio), garantissant moins de latence et zéro glitch.
   */
  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    if (Howler.ctx) {
      return Howler.ctx;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    if (!this.fallbackAudioContext) {
      try {
        this.fallbackAudioContext = new Ctor();
        Howler.ctx = this.fallbackAudioContext;
      } catch {
        return null;
      }
    }
    return this.fallbackAudioContext;
  }

  async preloadSfxBuffers(): Promise<void> {
    if (this.sfxLoadStarted || typeof window === 'undefined') {
      return;
    }
    this.sfxLoadStarted = true;
    try {
      await loadAssetsManifest();
      const sfxFiles = listAssets('sfx');
      if (sfxFiles.length === 0) {
        return;
      }
      const ctx = this.getOrCreateAudioContext();
      if (!ctx) {
        return;
      }
      await Promise.all(
        (Object.entries(SFX_MATCHERS) as Array<[SfxKey, RegExp]>).map(async ([key, regex]) => {
          const matches = sfxFiles.filter((file) => regex.test(file));
          if (matches.length === 0) {
            return;
          }
          const decoded: AudioBuffer[] = [];
          for (const filename of matches) {
            try {
              const res = await fetch(`/assets/sfx/${encodeURIComponent(filename)}`);
              if (!res.ok) {
                continue;
              }
              const arr = await res.arrayBuffer();
              const buf = await ctx.decodeAudioData(arr);
              decoded.push(buf);
            } catch {
              // ignore individual broken sfx file
            }
          }
          if (decoded.length > 0) {
            this.sfxBuffers.set(key, decoded);
          }
        }),
      );
    } catch {
      // fallback synth remains available
    }
  }

  private playSfxBuffer(key: SfxKey, gainLevel = 0.85, playbackRate = 1): boolean {
    if (this.muted) {
      return false;
    }
    const buffers = this.sfxBuffers.get(key);
    if (!buffers || buffers.length === 0) {
      return false;
    }
    const ctx = this.getActiveAudioContext();
    if (!ctx) {
      return false;
    }
    const chosen = buffers[Math.floor(Math.random() * buffers.length)];
    if (!chosen) {
      return false;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = chosen;
      src.playbackRate.value = playbackRate;
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, Math.max(0.01, gainLevel * this.sfxVolume));
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      return true;
    } catch {
      return false;
    }
  }

  private temporaryDuck(durationMs: number): void {
    if (this.stingerDuckTimer !== null) {
      window.clearTimeout(this.stingerDuckTimer);
      this.stingerDuckTimer = null;
    }
    this.duckBackground(true);
    this.stingerDuckTimer = window.setTimeout(() => {
      this.stingerDuckTimer = null;
      if (!this.currentTts) {
        this.duckBackground(false);
      }
    }, durationMs);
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
      const boostedGain = Math.min(
        0.55,
        Math.max(0.0001, gainLevel * SFX_GAIN_BOOST * this.sfxVolume),
      );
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
    const ctx = this.getOrCreateAudioContext();
    if (!ctx || !this.bgMasterGain || this.bgMasterGain.context !== ctx) {
      return;
    }
    const now = ctx.currentTime;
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
    const stepMs = this.bgMode === 'final' ? 175 : this.bgMode === 'game' ? 260 : 285;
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

    // Mode Sprint Final : pulsation mineure tendue + tic-tac rythmique + accords dramatiques (100 % Web Audio original)
    if (this.bgMode === 'final') {
      const finalRoots = [110.0, 87.31, 98.0, 82.41]; // A2, F2, G2, E2
      const finalRoot = finalRoots[bar] ?? 110.0;
      // Basse staccato pulsante sur chaque croche
      const pulse =
        beatInBar === 4 ? finalRoot * 1.5 : beatInBar === 7 ? finalRoot * 1.189 : finalRoot;
      this.playBgVoice(
        ctx,
        master,
        pulse,
        0.14,
        'sawtooth',
        beatInBar % 2 === 0 ? 0.28 : 0.16,
        640,
      );
      // Tic-tac tendu aigu sur contre-temps
      this.playBgVoice(
        ctx,
        master,
        beatInBar % 2 === 0 ? 1760 : 2093,
        0.04,
        'square',
        beatInBar % 2 === 0 ? 0.045 : 0.03,
        2400,
      );
      // Nappe / accords ascendants dramatiques en début de mesure
      if (beatInBar === 0) {
        this.playBgVoice(ctx, master, finalRoot * 2, 0.72, 'triangle', 0.14, 1200);
        this.playBgVoice(ctx, master, finalRoot * 2.378, 0.72, 'triangle', 0.12, 1300);
        this.playBgVoice(ctx, master, finalRoot * 3, 0.72, 'sine', 0.11, 1600);
      } else if (beatInBar === 3 || beatInBar === 6) {
        this.playBgVoice(ctx, master, finalRoot * 4, 0.12, 'triangle', 0.13, 1800);
      }
      return;
    }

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
    const overlapDetected = this.activeVoiceMeta !== null;
    this.stopTts();
    this.ttsPaused = false;
    const meta = callbacks.telemetryMeta;
    this.reportTelemetry(meta, { status: 'received', overlapDetected });
    if (!filename) {
      this.reportTelemetry(meta, { status: 'unavailable', errorMessage: 'missing_filename' });
      callbacks.onUnavailable?.();
      return;
    }

    const safeName = encodeURIComponent(filename);
    let settled = false;
    let startedAtMs: number | null = null;
    const finishOnce = (
      status: TvAudioTelemetryPayload['status'],
      cb?: () => void,
      errorMessage?: string,
    ): void => {
      if (settled || this.currentTts !== howl) {
        return;
      }
      settled = true;
      const endedAtMs = Date.now();
      const actualDurationMs =
        startedAtMs !== null ? Math.max(0, endedAtMs - startedAtMs) : null;
      this.activeVoiceMeta = null;
      this.reportTelemetry(meta, {
        status,
        startedAtMs,
        endedAtMs,
        actualDurationMs,
        overlapDetected,
        errorMessage: errorMessage ?? null,
      });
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
      if (this.currentTts !== howl) return;
      startedAtMs = Date.now();
      if (meta) {
        this.activeVoiceMeta = { ...meta, startedAtMs };
      }
      this.reportTelemetry(meta, { status: 'started', startedAtMs, overlapDetected });
      this.unlocked = true;
      this.notifyListeners();
      this.duckBackground(true);
      callbacks.onStart?.();
    });
    howl.once('end', () => finishOnce('completed', callbacks.onEnd));
    howl.once('loaderror', () =>
      finishOnce('unavailable', callbacks.onUnavailable, 'loaderror'),
    );
    howl.once('playerror', () => {
      if (this.currentTts !== howl) return;
      this.markBlocked();
      finishOnce('blocked', callbacks.onAutoplayBlocked ?? callbacks.onUnavailable, 'playerror');
    });

    this.currentTts = howl;
    howl.volume(this.hostVolume);
    howl.stop();
    howl.play();
  }

  playHostSequence(
    clips: readonly HostAudioClip[],
    callbacks: PlayTtsCallbacks = {},
    elapsedMs = 0,
  ): void {
    const overlapDetected = this.activeVoiceMeta !== null;
    this.stopTts();
    this.ttsPaused = false;
    const meta = callbacks.telemetryMeta;
    const clipTelemetry = clips.map((clip) => ({
      url: clip.url,
      expectedDurationMs: clip.durationMs,
      gapAfterMs: clip.gapAfterMs ?? 0,
      actualDurationMs: null as number | null,
      startedAtMs: null as number | null,
      endedAtMs: null as number | null,
      status: 'received' as TvAudioTelemetryPayload['status'],
    }));
    this.reportTelemetry(meta, {
      status: 'received',
      overlapDetected,
      clips: clipTelemetry,
    });
    if (clips.length === 0) {
      this.reportTelemetry(meta, {
        status: 'unavailable',
        errorMessage: 'empty_sequence',
        clips: clipTelemetry,
      });
      callbacks.onUnavailable?.();
      return;
    }

    const runId = ++this.sequenceRunId;
    const howls = clips.map(
      (clip) =>
        new Howl({
          src: [clip.url],
          preload: true,
          html5: false,
          volume: this.hostVolume,
        }),
    );
    this.sequenceHowls = howls;

    let started = false;
    let settled = false;
    let sequenceStartedAtMs: number | null = null;

    const finishSequence = (
      status: TvAudioTelemetryPayload['status'],
      cb?: () => void,
      errorMessage?: string,
    ): void => {
      if (settled || this.sequenceRunId !== runId) {
        return;
      }
      settled = true;
      const endedAtMs = Date.now();
      const actualDurationMs =
        sequenceStartedAtMs !== null ? Math.max(0, endedAtMs - sequenceStartedAtMs) : null;
      this.activeVoiceMeta = null;
      this.reportTelemetry(meta, {
        status,
        startedAtMs: sequenceStartedAtMs,
        endedAtMs,
        actualDurationMs,
        overlapDetected,
        errorMessage: errorMessage ?? null,
        clips: clipTelemetry,
      });
      this.currentTts = null;
      this.duckBackground(false);
      for (const h of howls) {
        h.stop();
        h.unload();
      }
      if (this.sequenceHowls === howls) {
        this.sequenceHowls = [];
      }
      cb?.();
    };

    const playIndex = (idx: number): void => {
      if (this.sequenceRunId !== runId) {
        return;
      }
      const howl = howls[idx];
      const clip = clips[idx];
      const clipState = clipTelemetry[idx];
      if (!howl || !clip) {
        finishSequence('completed', callbacks.onEnd);
        return;
      }

      this.currentTts = howl;
      howl.volume(this.hostVolume);
      howl.off('play');
      howl.off('end');
      howl.off('loaderror');
      howl.off('playerror');

      howl.once('play', () => {
        if (this.sequenceRunId !== runId) return;
        const nowMs = Date.now();
        if (clipState) {
          clipState.startedAtMs = nowMs;
          clipState.status = 'started';
        }
        this.unlocked = true;
        this.notifyListeners();
        this.duckBackground(true);
        if (!started) {
          started = true;
          sequenceStartedAtMs = nowMs;
          if (meta) {
            this.activeVoiceMeta = { ...meta, startedAtMs: nowMs };
          }
          this.reportTelemetry(meta, {
            status: 'started',
            startedAtMs: nowMs,
            overlapDetected,
            clips: clipTelemetry,
          });
          callbacks.onStart?.();
        }
      });

      howl.once('end', () => {
        if (this.sequenceRunId !== runId) return;
        if (clipState) {
          const endMs = Date.now();
          clipState.endedAtMs = endMs;
          clipState.actualDurationMs =
            clipState.startedAtMs !== null ? Math.max(0, endMs - clipState.startedAtMs) : null;
          clipState.status = 'completed';
        }
        const nextIdx = idx + 1;
        if (nextIdx >= howls.length) {
          finishSequence('completed', callbacks.onEnd);
          return;
        }
        const gapMs = Math.max(0, clip.gapAfterMs ?? 0);
        if (gapMs > 0) {
          this.sequenceTimerId = window.setTimeout(() => {
            this.sequenceTimerId = null;
            playIndex(nextIdx);
          }, gapMs);
        } else {
          playIndex(nextIdx);
        }
      });

      howl.once('loaderror', () => {
        if (this.sequenceRunId !== runId) return;
        if (clipState) {
          clipState.status = 'unavailable';
        }
        const nextIdx = idx + 1;
        if (nextIdx < howls.length) {
          playIndex(nextIdx);
        } else {
          finishSequence(
            started ? 'completed' : 'unavailable',
            started ? callbacks.onEnd : callbacks.onUnavailable,
            started ? undefined : 'loaderror',
          );
        }
      });

      howl.once('playerror', () => {
        if (this.sequenceRunId !== runId) return;
        if (clipState) {
          clipState.status = 'blocked';
        }
        this.markBlocked();
        finishSequence('blocked', callbacks.onAutoplayBlocked ?? callbacks.onUnavailable, 'playerror');
      });

      if (elapsedMs > 0) {
        howl.seek(elapsedMs / 1000);
        elapsedMs = 0;
      }
      howl.play();
    };

    let index = 0;
    for (const clip of clips) {
      if (elapsedMs <= 0 || elapsedMs < clip.durationMs) break;
      elapsedMs -= clip.durationMs + (clip.gapAfterMs ?? 0);
      index++;
    }
    if (elapsedMs < 0) {
      this.sequenceTimerId = window.setTimeout(() => {
        this.sequenceTimerId = null;
        playIndex(index);
      }, -elapsedMs);
    } else playIndex(index);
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
    if (this.activeVoiceMeta) {
      const interrupted = this.activeVoiceMeta;
      this.activeVoiceMeta = null;
      const endedAtMs = Date.now();
      this.reportTelemetry(interrupted, {
        status: 'interrupted',
        startedAtMs: interrupted.startedAtMs,
        endedAtMs,
        actualDurationMs:
          interrupted.startedAtMs !== null
            ? Math.max(0, endedAtMs - interrupted.startedAtMs)
            : null,
      });
    }
    this.ttsPaused = false;
    this.sequenceRunId += 1;
    if (this.sequenceTimerId !== null) {
      window.clearTimeout(this.sequenceTimerId);
      this.sequenceTimerId = null;
    }
    if (this.sequenceHowls.length > 0) {
      const toDispose = this.sequenceHowls;
      this.sequenceHowls = [];
      for (const h of toDispose) {
        h.stop();
        h.unload();
      }
    }
    if (this.currentTts) {
      const interrupted = this.currentTts;
      this.currentTts = null;
      interrupted.stop();
      interrupted.unload();
    }
    this.duckBackground(false);
  }

  playClick(): void {
    this.playTone(540, 0.06, 'sine', 0.1, 0, 740);
  }

  playTick(): void {
    this.playTone(880, 0.045, 'square', 0.045);
  }

  playBuzzerLock(sound: BuzzerSoundId): void {
    if (this.muted || !this.sfxVolume) return;
    const tone = (
      from: number,
      to: number,
      length: number,
      offset = 0,
      wave: OscillatorType = 'triangle',
      gain = 0.07,
    ) => this.playTone(from, length, wave, gain, offset, to);
    switch (sound) {
      case 'klaxon':
        tone(342, 330, 0.24, 0, 'sawtooth', 0.045);
        tone(431, 416, 0.24);
        break;
      case 'cow':
        tone(96, 164, 0.18);
        tone(164, 92, 0.42, 0.13);
        tone(328, 184, 0.42, 0.13, 'sine', 0.04);
        break;
      case 'train':
        for (const offset of [0, 0.16]) {
          tone(640, 610, 0.16, offset, 'sine');
          tone(817, 775, 0.16, offset, 'sine');
        }
        break;
      case 'boing':
        tone(95, 740, 0.12);
        tone(740, 152, 0.27, 0.09);
        break;
      case 'laser':
        tone(1750, 70, 0.26, 0, 'sawtooth', 0.038);
        break;
      case 'bell':
        tone(850, 850, 0.55, 0, 'sine');
        tone(1830, 1830, 0.32, 0, 'sine', 0.036);
        tone(2915, 2915, 0.16, 0, 'sine', 0.02);
        break;
      case 'duck':
        tone(410, 710, 0.07, 0, 'square', 0.035);
        tone(690, 340, 0.16, 0.045, 'sawtooth', 0.045);
        break;
      case 'siren':
        tone(475, 975, 0.24);
        tone(975, 475, 0.23, 0.2);
        break;
    }
  }

  playScoreTick(): void {
    for (let i = 0; i < 6; i += 1) {
      this.playTone(520 + i * 75, 0.04, 'triangle', 0.075, i * 0.065);
    }
  }

  playRankWhoosh(): void {
    if (this.playSfxBuffer('whoosh', 0.8)) {
      return;
    }
    const ctx = this.getActiveAudioContext();
    if (!ctx) {
      return;
    }
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.36);

      filter.type = 'bandpass';
      filter.Q.value = 3;
      filter.frequency.setValueAtTime(300, now);
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.18);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.36);

      const peak = Math.min(0.45, 0.16 * SFX_GAIN_BOOST * this.sfxVolume);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      // ignore
    }
  }

  playNewLeader(): void {
    this.temporaryDuck(900);
    if (this.playSfxBuffer('new_leader', 0.9)) {
      return;
    }
    this.playTone(523.25, 0.11, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.11, 'triangle', 0.15, 0.09);
    this.playTone(783.99, 0.14, 'triangle', 0.16, 0.18);
    this.playTone(1046.5, 0.38, 'triangle', 0.19, 0.28);
  }

  playSpeedKing(): void {
    if (this.playSfxBuffer('speed_king', 0.85)) {
      return;
    }
    this.playTone(659.25, 0.07, 'sine', 0.14, 0, 987.77);
    this.playTone(987.77, 0.08, 'triangle', 0.14, 0.06, 1318.5);
    this.playTone(1318.5, 0.2, 'triangle', 0.15, 0.12);
  }

  playSweep(): void {
    if (this.playSfxBuffer('sweep', 0.85)) {
      return;
    }
    this.playTone(523.25, 0.22, 'triangle', 0.13, 0);
    this.playTone(659.25, 0.22, 'triangle', 0.13, 0.06);
    this.playTone(783.99, 0.26, 'triangle', 0.14, 0.12);
    this.playTone(1046.5, 0.34, 'sine', 0.15, 0.18);
  }

  /**
   * Stinger comique "FAAAAHHHHH !" lors des gros clashs de Rick :
   * lit `assets/sfx/clash-fahh*.mp3` si présent, sinon synthétise un double formant
   * descendant glissant façon mème Insta.
   */
  playClashFahh(): void {
    this.temporaryDuck(1300);
    if (this.playSfxBuffer('clash_fahh', 0.95)) {
      return;
    }
    const ctx = this.getActiveAudioContext();
    if (!ctx) {
      return;
    }
    try {
      const now = ctx.currentTime;
      const duration = 0.92;
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const f1 = ctx.createBiquadFilter();
      const f2 = ctx.createBiquadFilter();
      const master = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(245, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(118, now + duration);

      sub.type = 'triangle';
      sub.frequency.setValueAtTime(170, now);
      sub.frequency.exponentialRampToValueAtTime(62, now + duration);

      lfo.type = 'sine';
      lfo.frequency.value = 6.5;
      lfoGain.gain.value = 4.5;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      // Formant "A" -> "AH" descendant
      f1.type = 'bandpass';
      f1.Q.value = 3.2;
      f1.frequency.setValueAtTime(920, now);
      f1.frequency.exponentialRampToValueAtTime(520, now + duration);

      f2.type = 'bandpass';
      f2.Q.value = 4.5;
      f2.frequency.setValueAtTime(1650, now);
      f2.frequency.exponentialRampToValueAtTime(980, now + duration);

      const peak = Math.min(0.6, 0.24 * SFX_GAIN_BOOST * this.sfxVolume);
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(peak, now + 0.045);
      master.gain.setValueAtTime(peak * 0.85, now + 0.35);
      master.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(f1);
      osc.connect(f2);
      sub.connect(master);
      f1.connect(master);
      f2.connect(master);
      master.connect(ctx.destination);

      osc.start(now);
      sub.start(now);
      lfo.start(now);
      osc.stop(now + duration + 0.05);
      sub.stop(now + duration + 0.05);
      lfo.stop(now + duration + 0.05);
    } catch {
      // ignore
    }
  }

  playRoundIntro(): void {
    this.playTone(392, 0.14, 'triangle', 0.12, 0);
    this.playTone(523.25, 0.14, 'triangle', 0.12, 0.11);
    this.playTone(659.25, 0.25, 'triangle', 0.14, 0.22);
  }

  playCorrect(): void {
    if (this.playSfxBuffer('correct', 0.85)) {
      return;
    }
    this.playTone(523.25, 0.12, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.14, 0.09);
    this.playTone(783.99, 0.24, 'triangle', 0.16, 0.18);
  }

  playWrong(): void {
    if (this.playSfxBuffer('wrong', 0.85)) {
      return;
    }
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

  playFinalCountdownIntro(): void {
    this.temporaryDuck(1200);
    const notes = [220, 261.63, 329.63, 440, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.16, 'sawtooth', 0.08, idx * 0.09, freq * 1.04);
    });
    this.playTone(880, 0.45, 'triangle', 0.16, 0.56);
  }

  playTowerBoost(): void {
    if (this.playSfxBuffer('tower_boost', 0.85)) {
      return;
    }
    this.playTone(320, 0.28, 'triangle', 0.16, 0, 960);
    this.playTone(520, 0.32, 'sine', 0.13, 0.06, 1280);
  }

  playTowerDrop(): void {
    if (this.playSfxBuffer('tower_drop', 0.85)) {
      return;
    }
    this.playTone(280, 0.32, 'sawtooth', 0.11, 0, 105);
    this.playTone(180, 0.28, 'triangle', 0.12, 0.08, 78);
  }

  playTowerEliminated(): void {
    this.temporaryDuck(1100);
    if (this.playSfxBuffer('tower_eliminated', 0.95)) {
      return;
    }
    this.playTone(190, 0.52, 'sawtooth', 0.16, 0, 52);
    this.playTone(142, 0.6, 'square', 0.1, 0.04, 44);
    this.playTone(95, 0.55, 'triangle', 0.18, 0.12, 38);
  }

  playPieSplat(): void {
    this.temporaryDuck(800);
    if (this.playSfxBuffer('pie_splat', 0.95)) {
      return;
    }
    this.playTone(260, 0.09, 'sawtooth', 0.14, 0, 88);
    this.playTone(150, 0.18, 'square', 0.11, 0.04, 58);
    this.playTone(420, 0.14, 'triangle', 0.09, 0.02, 110);
  }

  playPointSteal(): void {
    this.temporaryDuck(800);
    if (this.playSfxBuffer('point_steal', 0.9)) {
      return;
    }
    this.playTone(587.33, 0.09, 'triangle', 0.14, 0, 880);
    this.playTone(783.99, 0.11, 'triangle', 0.15, 0.08, 1046.5);
    this.playTone(1046.5, 0.22, 'sine', 0.16, 0.16, 1318.5);
  }
}

export const audioEngine = new AudioEngine();
