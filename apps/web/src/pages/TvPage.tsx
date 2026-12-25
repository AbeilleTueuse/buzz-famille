import { compareStandings } from '../stage3d/roundFacts';
import {
  GAME_PRESETS,
  formatFrenchTypography,
  type GamePresetDescriptor,
  type NetworkInfo,
} from '@buzz/shared';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { BuzzStudioBackdrop, type StudioMood } from '../components/BuzzStudioBackdrop';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { ConsoleHomeView } from '../components/ConsoleHomeView';
import { QrPairingModal } from '../components/QrPairingModal';
import { RickHost } from '../components/RickHost';
import { TvActionPhaseStage } from '../components/TvActionPhaseStage';
import { TvFxCanvas } from '../components/TvFxCanvas';
import { loadAssetsManifest } from '../lib/assetsManifest';
import { audioEngine } from '../lib/audio';
import { tvFx } from '../lib/fxCanvas';
import { useSocketConnection } from '../lib/socket';
import { resolveEffectiveStage3DOptions } from '../stage3d/config';
import { getTvRoundStageConfig } from '../stages/registry';

const LazyStage3DExperience = lazy(() => import('../stage3d/Stage3DExperience'));

const CHOICE_STYLES = [
  { key: 'A', bg: 'bg-buzz-coral', text: 'text-white' },
  { key: 'B', bg: 'bg-buzz-cyan', text: 'text-buzz-navy' },
  { key: 'C', bg: 'bg-buzz-yellow', text: 'text-buzz-navy' },
  { key: 'D', bg: 'bg-buzz-green', text: 'text-buzz-navy' },
] as const;

const PRESET_ACCENTS = [
  { bg: 'bg-buzz-yellow text-buzz-navy', border: 'border-l-buzz-yellow' },
  { bg: 'bg-buzz-green text-buzz-navy', border: 'border-l-buzz-green' },
  { bg: 'bg-pink-400 text-buzz-navy', border: 'border-l-pink-400' },
  { bg: 'bg-amber-400 text-buzz-navy', border: 'border-l-amber-400' },
  { bg: 'bg-buzz-cyan text-buzz-navy', border: 'border-l-buzz-cyan' },
  { bg: 'bg-buzz-coral text-white', border: 'border-l-buzz-coral' },
  { bg: 'bg-buzz-violet text-white', border: 'border-l-buzz-violet' },
] as const;

function FpsDiagnosticBadge() {
  const spanRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let frames = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const loop = (now: number): void => {
      frames += 1;
      const elapsed = now - lastTime;
      if (elapsed >= 500) {
        const fps = Math.round((frames * 1000) / elapsed);
        if (spanRef.current) {
          spanRef.current.textContent = `${fps} FPS`;
          spanRef.current.style.color = fps >= 55 ? '#06D6A0' : fps >= 40 ? '#FFD166' : '#FF5A5F';
        }
        frames = 0;
        lastTime = now;
      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <span
      ref={spanRef}
      className="fixed bottom-2 right-3 z-50 rounded-lg border border-white/20 bg-black/75 px-2.5 py-1 font-mono text-xs font-black tabular-nums text-buzz-green"
    >
      -- FPS
    </span>
  );
}

export function TvPage() {
  const connection = useSocketConnection('tv');
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [muted, setMuted] = useState(() => audioEngine.isMuted());
  const [audioUnlocked, setAudioUnlocked] = useState(() => audioEngine.isAudioUnlocked());
  const [isHostSpeaking, setIsHostSpeaking] = useState(false);
  const stage3dOptions = useMemo(() => {
    const search = typeof window === 'undefined' ? '' : window.location.search;
    return resolveEffectiveStage3DOptions(search, connection.tvDisplay);
  }, [connection.tvDisplay]);

  const [webglFailed, setWebglFailed] = useState(false);
  useEffect(() => {
    setWebglFailed(false);
  }, [stage3dOptions.enabled, stage3dOptions.quality]);

  const live3D = stage3dOptions.enabled && !webglFailed;
  const [localFpsOverride, setLocalFpsOverride] = useState<boolean | null>(null);
  useEffect(() => {
    setLocalFpsOverride(null);
  }, [stage3dOptions.showFps]);
  const showFpsHud = localFpsOverride ?? stage3dOptions.showFps;

  const lastPhaseRef = useRef<string | null>(null);
  const lastReadQuestionIdRef = useRef<string | null>(null);
  const lastPlayedHostCueIdRef = useRef<string | null>(null);
  const lastReplayCounterRef = useRef<number>(0);
  const lastReadyControllerCountRef = useRef<number>(0);
  const lastSeatedCountRef = useRef<number>(0);
  const lastNavStateRef = useRef<{
    focusIndex: number;
    lobbyFocusIndex: number;
    activeView: string;
    qrModalOpen: boolean;
    lobbyStep: string;
    phase: string;
    settingsSavedAt: number | null;
    paused: boolean;
    selectedTheme: string | null;
  } | null>(null);

  const snapshot = connection.gameState;
  const phase = snapshot?.phase ?? 'HOME_MENU';
  const menuSnap = snapshot;
  const menuPhase = phase;
  const menuControllers = useMemo(
    () => menuSnap?.connectedControllers ?? [],
    [menuSnap?.connectedControllers],
  );
  const menuReadyControllers = useMemo(
    () => menuControllers.filter((c) => c.status === 'ready'),
    [menuControllers],
  );
  const menuPlayers = useMemo(() => menuSnap?.players ?? [], [menuSnap?.players]);
  const connectedControllers = useMemo(
    () => snapshot?.connectedControllers ?? [],
    [snapshot?.connectedControllers],
  );
  const readyControllers = useMemo(
    () => connectedControllers.filter((c) => c.status === 'ready'),
    [connectedControllers],
  );
  const gameplay = ['QUESTION_READING', 'ANSWERING', 'REVEAL', 'ACTION_PHASE'].includes(phase);
  const phaseGroup =
    phase === 'QUESTION_READING' || phase === 'ANSWERING' || phase === 'REVEAL'
      ? 'QUESTION_STAGE'
      : phase;
  const players = useMemo(() => snapshot?.players ?? [], [snapshot?.players]);
  const rankedPlayers = useMemo(() => [...players].sort(compareStandings), [players]);

  const currentStageConfig = getTvRoundStageConfig(snapshot?.currentRound?.id);

  // Détermine l'ambiance lumineuse du plateau 2.5D (transition opacity GPU-only)
  const studioMood: StudioMood = useMemo(() => {
    if (phase === 'PODIUM_FINAL') {
      return 'gold';
    }
    if (phase === 'REVEAL' && snapshot?.reveal) {
      if (snapshot.reveal.hostReaction.stinger === 'fahh') {
        return 'clash';
      }
      if (snapshot.reveal.isNewLeader) {
        return 'gold';
      }
      if (snapshot.reveal.playerResults.some((r) => r.isCorrect)) {
        return 'correct';
      }
      return 'clash';
    }
    if (phaseGroup === 'QUESTION_STAGE' || phase === 'ROUND_INTRO') {
      return currentStageConfig.studioMood;
    }
    return 'default';
  }, [phase, phaseGroup, snapshot?.reveal, currentStageConfig.studioMood]);

  // Charge le manifeste des assets une fois au montage (évite 100 % des 404) + infos réseau
  useEffect(() => {
    void loadAssetsManifest();
    let active = true;
    const loadNetwork = async (): Promise<void> => {
      try {
        const res = await fetch('/api/network-info');
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as NetworkInfo;
        if (active) {
          setNetworkInfo(data);
        }
      } catch {
        // ignore transient error
      }
    };
    void loadNetwork();
    return () => {
      active = false;
    };
  }, []);

  // SFX de transition de phase & célébration podium via TvFxCanvas (zéro DOM confetti)
  useEffect(() => {
    if (!snapshot || lastPhaseRef.current === snapshot.phase) {
      return;
    }
    lastPhaseRef.current = snapshot.phase;

    if (snapshot.phase === 'ROUND_INTRO') {
      tvFx.clear();
      const stageCfg = getTvRoundStageConfig(snapshot.currentRound?.id);
      if (stageCfg.onIntroAudio) {
        stageCfg.onIntroAudio();
      } else {
        audioEngine.playRoundIntro();
      }
    } else if (snapshot.phase === 'PODIUM_FINAL') {
      audioEngine.playFanfare();
      tvFx.burstPodiumCelebration();
    } else if (snapshot.phase === 'HOME_MENU' || snapshot.phase === 'LOBBY') {
      tvFx.clear();
    }
  }, [snapshot]);

  // Synchronisation de l'état audio + tentative silencieuse d'autoplay (zéro bandeau intrusive)
  useEffect(() => {
    const unsubscribe = audioEngine.subscribe(() => {
      setAudioUnlocked(audioEngine.isAudioUnlocked());
      setMuted(audioEngine.isMuted());
    });
    void audioEngine.probeAutoplayUnlock();

    const unlockOnce = (): void => {
      if (!audioEngine.isAudioUnlocked()) {
        audioEngine.unlockAudio();
      }
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
    window.addEventListener('keydown', unlockOnce, { passive: true, once: true });

    return () => {
      unsubscribe();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  // Musique de fond plateau TV (ambiance menu vs jeu vs Sprint Final, coupure propre au démontage)
  useEffect(() => {
    const mode =
      phase === 'HOME_MENU' || phase === 'LOBBY' || phase === 'PODIUM_FINAL'
        ? 'menu'
        : currentStageConfig.musicMode;
    audioEngine.setBackgroundMode(mode, Boolean(snapshot?.hostControls.paused));
  }, [phase, snapshot?.hostControls.paused, currentStageConfig.musicMode]);

  useEffect(() => {
    return () => {
      audioEngine.stopBackgroundMusic();
      tvFx.clear();
    };
  }, []);

  // Préchargement du MP3 TTS de la question suivante
  useEffect(() => {
    if (snapshot?.nextTtsFilename) {
      audioEngine.preloadTts(snapshot.nextTtsFilename);
    }
  }, [snapshot?.nextTtsFilename]);

  // Lecture automatique du TTS pendant QUESTION_READING
  useEffect(() => {
    if (!snapshot || snapshot.phase !== 'QUESTION_READING' || !snapshot.currentQuestion) {
      if (snapshot?.phase !== 'QUESTION_READING') {
        lastReadQuestionIdRef.current = null;
      }
      return;
    }
    const q = snapshot.currentQuestion;
    if (lastReadQuestionIdRef.current === q.id) {
      return;
    }
    lastReadQuestionIdRef.current = q.id;

    if (q.ttsFilename && !muted) {
      audioEngine.playTts(q.ttsFilename, {
        onStart: () => setIsHostSpeaking(true),
        onEnd: () => {
          setIsHostSpeaking(false);
          connection.notifyQuestionAudioEnded(q.id);
        },
        onUnavailable: () => {
          setIsHostSpeaking(false);
        },
        onAutoplayBlocked: () => {
          setIsHostSpeaking(false);
        },
      });
    }
  }, [snapshot, muted, connection]);

  // Lecture automatique des commentaires audio de Rick (prénom + réplique)
  const hostAudioCue = snapshot?.hostAudioCue ?? null;
  const hostAudioCueId = hostAudioCue?.id ?? null;
  const hostAudioCueRef = useRef(hostAudioCue);
  hostAudioCueRef.current = hostAudioCue;

  useEffect(() => {
    if (!hostAudioCueId) {
      lastPlayedHostCueIdRef.current = null;
      return;
    }
    if (lastPlayedHostCueIdRef.current === hostAudioCueId) {
      return;
    }
    lastPlayedHostCueIdRef.current = hostAudioCueId;

    const cue = hostAudioCueRef.current;
    if (!cue || cue.clips.length === 0 || muted) {
      return;
    }

    audioEngine.playHostSequence(cue.clips, {
      onStart: () => setIsHostSpeaking(true),
      onEnd: () => setIsHostSpeaking(false),
      onUnavailable: () => setIsHostSpeaking(false),
      onAutoplayBlocked: () => setIsHostSpeaking(false),
    });
  }, [hostAudioCueId, muted]);

  // Relecture audio déclenchée par l'hôte
  useEffect(() => {
    const replay = connection.audioReplay;
    if (!replay || replay.replayCounter <= lastReplayCounterRef.current) {
      return;
    }
    lastReplayCounterRef.current = replay.replayCounter;
    if (replay.ttsFilename && !muted) {
      audioEngine.playTts(replay.ttsFilename, {
        onStart: () => setIsHostSpeaking(true),
        onEnd: () => {
          setIsHostSpeaking(false);
          if (snapshot?.phase === 'QUESTION_READING') {
            connection.notifyQuestionAudioEnded(replay.questionId);
          }
        },
        onUnavailable: () => setIsHostSpeaking(false),
        onAutoplayBlocked: () => setIsHostSpeaking(false),
      });
    } else if (!muted) {
      audioEngine.playRoundIntro();
    }
  }, [connection.audioReplay, muted, snapshot?.phase, connection]);

  // Synchronise la pause / reprise de la voix TTS avec la pause du jeu
  const isPaused = Boolean(snapshot?.hostControls.paused);
  useEffect(() => {
    if (isPaused) {
      audioEngine.pauseTts();
      setIsHostSpeaking(false);
    } else if (audioEngine.resumeTts()) {
      setIsHostSpeaking(true);
    }
  }, [isPaused]);

  // Stoppe immédiatement la voix TTS lorsqu'on retourne au menu/salon ou change de manche sans commentaire
  useEffect(() => {
    if (phase === 'HOME_MENU' || phase === 'LOBBY' || phase === 'ROUND_INTRO') {
      audioEngine.stopTts();
      setIsHostSpeaking(false);
    }
  }, [phase]);

  // Synchronise les paramètres audio persistés en SQLite
  useEffect(() => {
    if (snapshot?.settings) {
      audioEngine.applySettings(snapshot.settings);
    }
  }, [snapshot?.settings]);

  // Son d'arrivée d'une manette ou d'un joueur
  useEffect(() => {
    if (readyControllers.length > lastReadyControllerCountRef.current) {
      audioEngine.playControllerJoin();
    }
    lastReadyControllerCountRef.current = readyControllers.length;
  }, [readyControllers.length]);

  useEffect(() => {
    if (phase === 'LOBBY' && players.length > lastSeatedCountRef.current) {
      audioEngine.playControllerJoin();
    }
    lastSeatedCountRef.current = players.length;
  }, [phase, players.length]);

  // Sons de navigation console
  useEffect(() => {
    if (!snapshot) {
      return;
    }
    const next = {
      focusIndex: snapshot.menuState.focusIndex,
      lobbyFocusIndex: snapshot.menuState.lobbyFocusIndex,
      activeView: snapshot.menuState.activeView,
      qrModalOpen: snapshot.menuState.qrModalOpen,
      lobbyStep: snapshot.menuState.lobbyStep,
      phase: snapshot.phase,
      settingsSavedAt: snapshot.menuState.settingsSavedAt,
      paused: snapshot.hostControls.paused,
      selectedTheme: snapshot.themeSelection?.selectedCategory ?? null,
    };
    const prev = lastNavStateRef.current;
    lastNavStateRef.current = next;
    if (!prev) {
      return;
    }

    if (prev.selectedTheme === null && next.selectedTheme !== null) {
      audioEngine.playMenuConfirm();
      return;
    }
    if (prev.paused !== next.paused) {
      audioEngine.playPause(next.paused);
      return;
    }
    if (prev.settingsSavedAt !== next.settingsSavedAt && next.settingsSavedAt !== null) {
      audioEngine.playToggle();
      return;
    }
    if (prev.qrModalOpen !== next.qrModalOpen) {
      if (next.qrModalOpen) {
        audioEngine.playMenuConfirm();
      } else {
        audioEngine.playMenuBack();
      }
      return;
    }
    if (prev.phase === 'HOME_MENU' && next.phase === 'LOBBY') {
      audioEngine.playMenuConfirm();
      return;
    }
    if (prev.phase === 'LOBBY' && next.phase === 'HOME_MENU') {
      audioEngine.playMenuBack();
      return;
    }
    if (prev.phase === 'LOBBY' && next.phase === 'LOBBY' && prev.lobbyStep !== next.lobbyStep) {
      if (next.lobbyStep === 'SEATING') {
        audioEngine.playMenuConfirm();
      } else {
        audioEngine.playMenuBack();
      }
      return;
    }
    if (prev.phase === 'HOME_MENU' && next.phase === 'HOME_MENU') {
      if (prev.activeView !== next.activeView) {
        if (next.activeView === 'HOME') {
          audioEngine.playMenuBack();
        } else {
          audioEngine.playMenuConfirm();
        }
        return;
      }
      if (prev.focusIndex !== next.focusIndex) {
        audioEngine.playMenuMove();
        return;
      }
    }
    if (
      prev.phase === 'LOBBY' &&
      next.phase === 'LOBBY' &&
      prev.lobbyFocusIndex !== next.lobbyFocusIndex
    ) {
      audioEngine.playMenuMove();
      return;
    }
    if (
      prev.phase === 'PODIUM_FINAL' &&
      next.phase === 'PODIUM_FINAL' &&
      prev.focusIndex !== next.focusIndex
    ) {
      audioEngine.playMenuMove();
    }
  }, [snapshot]);

  // Raccourcis clavier sur /tv (Flèches, Entrée, Échap, Q = QR Code, F = FPS diagnostic)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (isTyping) {
        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        setLocalFpsOverride((prev) => !(prev ?? stage3dOptions.showFps));
        return;
      }

      if (event.key === 'q' || event.key === 'Q') {
        event.preventDefault();
        connection.toggleQrModal();
        return;
      }

      const navActive =
        Boolean(snapshot?.menuState.qrModalOpen) ||
        phase === 'HOME_MENU' ||
        phase === 'LOBBY' ||
        phase === 'PODIUM_FINAL';

      if (event.key === 'ArrowUp' && navActive) {
        event.preventDefault();
        connection.navigateMenu('up');
      } else if (event.key === 'ArrowDown' && navActive) {
        event.preventDefault();
        connection.navigateMenu('down');
      } else if (event.key === 'ArrowLeft' && navActive) {
        event.preventDefault();
        connection.navigateMenu('left');
      } else if (event.key === 'ArrowRight' && navActive) {
        event.preventDefault();
        connection.navigateMenu('right');
      } else if (event.key === 'Enter' && navActive) {
        event.preventDefault();
        connection.navigateMenu('ok');
      } else if (event.key === 'Escape') {
        if (snapshot?.menuState.qrModalOpen) {
          event.preventDefault();
          connection.toggleQrModal(false);
        } else if (phase === 'HOME_MENU' || phase === 'LOBBY' || phase === 'PODIUM_FINAL') {
          event.preventDefault();
          connection.navigateMenu('back');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connection, phase, snapshot?.menuState.qrModalOpen, stage3dOptions.showFps]);

  const handleUnlockAudio = (): void => {
    audioEngine.unlockAudio();
    audioEngine.playClick();
  };

  const isCompactDesks = players.length > 6;
  const gridColsClass =
    players.length <= 2
      ? 'grid-cols-2'
      : players.length === 3
        ? 'grid-cols-3'
        : players.length === 4
          ? 'grid-cols-4'
          : players.length === 5
            ? 'grid-cols-5'
            : players.length === 6
              ? 'grid-cols-6'
              : 'grid-cols-4 sm:grid-cols-8';

  const canStartFromTv =
    phase === 'LOBBY' &&
    snapshot !== null &&
    players.length >= (snapshot.config.soloTestMode ? 1 : 2);

  if (stage3dOptions.enabled && stage3dOptions.benchmark) {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-buzz-navy text-white">
        <Suspense fallback={<BuzzStudioBackdrop mood="default" />}>
          <LazyStage3DExperience
            quality={stage3dOptions.quality}
            benchmark
            benchmarkRunId={stage3dOptions.benchmarkRunId}
            showFps={showFpsHud}
            snapshot={null}
            studioMood="default"
            isHostSpeaking={false}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-buzz-navy text-white">
      {/* Décor studio : 3D lazy-loadée uniquement si activée (?stage3d=1 ou /admin), sinon 2.5D GPU-only */}
      {live3D ? (
        <Suspense fallback={<BuzzStudioBackdrop mood={studioMood} />}>
          <LazyStage3DExperience
            quality={stage3dOptions.quality}
            onFailure={setWebglFailed}
            benchmark={false}
            benchmarkRunId={stage3dOptions.benchmarkRunId}
            showFps={showFpsHud}
            snapshot={snapshot}
            studioMood={studioMood}
            isHostSpeaking={isHostSpeaking}
          />
        </Suspense>
      ) : (
        <BuzzStudioBackdrop mood={studioMood} />
      )}

      {/* Unique canvas GPU plein écran pour confettis, étincelles & ondes clash */}
      <TvFxCanvas />

      {/* Bandeau supérieur */}
      <header
        className={
          gameplay
            ? 'absolute inset-x-1 top-1 z-30 flex justify-between'
            : 'relative z-10 flex items-center justify-between px-6 py-3 md:px-16 xl:px-24'
        }
      >
        <div className="flex items-center gap-3.5">
          {!gameplay && (
            <>
              {' '}
              <div className="buzz-bevel-card rounded-2xl border-4 border-buzz-navy bg-gradient-to-r from-buzz-yellow via-amber-400 to-buzz-yellow px-5 py-1.5 shadow-cartoon">
                <span className="cartoon-outline text-2xl font-black tracking-tight text-white md:text-3xl">
                  BUZZ FAMILY
                </span>
              </div>
              {snapshot?.currentRound && (
                <span
                  className={`rounded-xl border-2 border-buzz-navy px-4 py-1 text-sm font-black uppercase shadow-cartoon md:text-base ${currentStageConfig.badgeClass}`}
                >
                  {snapshot.currentRound.name}
                </span>
              )}
            </>
          )}
          {snapshot?.hostControls.paused && (
            <span className="rounded-xl border-2 border-buzz-navy bg-buzz-coral px-4 py-1 text-sm font-black uppercase shadow-cartoon md:text-base">
              PAUSE
            </span>
          )}
          {!gameplay && isHostSpeaking && (
            <span className="flex items-center gap-2 rounded-xl border-2 border-buzz-navy bg-buzz-cyan px-3.5 py-1 text-sm font-black uppercase text-buzz-navy shadow-cartoon">
              <span>🎙️</span>
              <span className="hidden sm:inline">Rick</span>
              <span className="flex h-3.5 items-end gap-0.5">
                <span className="eq-bar h-full w-1 rounded-full bg-buzz-navy" />
                <span
                  className="eq-bar h-full w-1 rounded-full bg-buzz-navy"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="eq-bar h-full w-1 rounded-full bg-buzz-navy"
                  style={{ animationDelay: '0.3s' }}
                />
              </span>
            </span>
          )}
        </div>

        {/* Barre d'outils discrète hôte + Appareils + QR */}
        <div className="flex items-center gap-3">
          {!audioUnlocked && !muted && (
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="flex items-center gap-1.5 rounded-xl border-2 border-buzz-yellow bg-buzz-yellow/20 px-3 py-1.5 text-sm font-black text-buzz-yellow hover:bg-buzz-yellow/35"
              title="Activer le son du plateau"
            >
              <span>🔇</span>
              <span>Son</span>
            </button>
          )}
        </div>
      </header>

      {/* Zone centrale de plateau TV */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-6 md:px-16 xl:px-24">
        {menuPhase === 'HOME_MENU' && menuSnap && (
          <ConsoleHomeView
            key="home-menu"
            snapshot={menuSnap}
            networkInfo={networkInfo}
            onSelectView={(view, focusIndex) => connection.selectMenuView({ view, focusIndex })}
            onEnterLobby={() => connection.selectMenuView({ enterLobby: true })}
            onOpenQr={() => connection.toggleQrModal(true)}
            onUpdateSettings={connection.updateSettings}
            onDeleteProfile={connection.deleteFamilyProfile}
            onUpdateAvatar={connection.updateFamilyAvatar}
          />
        )}

        {menuPhase === 'LOBBY' &&
          menuSnap &&
          (() => {
            const lobbyStep = menuSnap.menuState.lobbyStep;
            const lobbyFocus = menuSnap.menuState.lobbyFocusIndex;
            const selectedPresetId = menuSnap.menuState.selectedPresetId;
            const activePreset =
              GAME_PRESETS.find((preset) => preset.id === selectedPresetId) ?? GAME_PRESETS[0];

            const selectPreset = (preset: GamePresetDescriptor): void => {
              connection.updateConfig({
                rounds: preset.rounds.map((round) => ({ ...round })),
                soloTestMode: preset.soloTestMode,
                selectedCategories: menuSnap.config.selectedCategories,
              });
            };

            if (lobbyStep === 'SELECT_PRESET') {
              return (
                <div
                  key="lobby-preset"
                  className="tv-phase-card buzz-panel-surface flex w-full max-w-4xl flex-col gap-5 rounded-3xl border-4 border-buzz-navy p-8 shadow-cartoon"
                >
                  <h1 className="cartoon-outline text-center text-5xl font-black text-white lg:text-6xl">
                    Type de <span className="text-buzz-yellow">partie</span>
                  </h1>

                  <div className="flex flex-col gap-3">
                    {GAME_PRESETS.map((preset, idx) => {
                      const focused = lobbyFocus === idx;
                      const accent =
                        PRESET_ACCENTS[idx % PRESET_ACCENTS.length] ?? PRESET_ACCENTS[0];
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            if (preset.id === 'custom') {
                              connection.selectMenuView({ openCustomRounds: true });
                            } else {
                              selectPreset(preset);
                            }
                          }}
                          className={`buzz-bevel-card flex w-full items-center justify-between gap-6 rounded-2xl border-4 border-buzz-navy px-8 py-4 text-left shadow-cartoon transition-[transform,opacity] duration-150 ${
                            focused
                              ? `scale-[1.03] border-white ${accent.bg}`
                              : `border-l-[12px] ${accent.border} bg-black/35 text-white opacity-90 hover:opacity-100`
                          }`}
                        >
                          <span className="py-0.5 text-2xl font-black lg:text-3xl">
                            {preset.label}
                          </span>
                          <span
                            className={`text-base font-bold lg:text-lg ${
                              focused ? 'opacity-85' : 'text-buzz-yellow'
                            }`}
                          >
                            {formatFrenchTypography(preset.detail)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            if (lobbyStep === 'CUSTOM_ROUNDS') {
              const selectableRounds = menuSnap.availableRounds.filter((r) => r.id !== 'classic');
              const selectedIds = menuSnap.menuState.customRoundIds;
              const validateFocused = lobbyFocus === selectableRounds.length;

              return (
                <div
                  key="lobby-custom-rounds"
                  className="tv-phase-card buzz-panel-surface flex w-full max-w-4xl flex-col gap-4 rounded-3xl border-4 border-buzz-navy p-7 shadow-cartoon"
                >
                  <div className="text-center">
                    <h1 className="cartoon-outline text-4xl font-black text-white lg:text-5xl">
                      Partie <span className="text-buzz-yellow">personnalisée</span>
                    </h1>
                    <p className="mt-1 text-base font-bold text-buzz-cyan lg:text-lg">
                      {formatFrenchTypography('Choisis les manches de ta soirée')}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {selectableRounds.map((round, idx) => {
                      const focused = lobbyFocus === idx;
                      const checked = selectedIds.includes(round.id);
                      const accent =
                        PRESET_ACCENTS[idx % PRESET_ACCENTS.length] ?? PRESET_ACCENTS[0];
                      return (
                        <button
                          key={round.id}
                          type="button"
                          onClick={() => connection.selectMenuView({ toggleCustomRound: round.id })}
                          className={`buzz-bevel-card flex w-full items-center gap-4 rounded-2xl border-4 px-6 py-3 text-left shadow-cartoon transition-[transform,opacity] duration-150 ${
                            focused
                              ? `scale-[1.02] border-white ${accent.bg}`
                              : checked
                                ? `border-buzz-yellow bg-black/45 text-white`
                                : `border-buzz-navy bg-black/25 text-white/65 opacity-80 hover:opacity-100`
                          }`}
                        >
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2 border-buzz-navy text-lg font-black ${
                              checked
                                ? 'bg-buzz-green text-buzz-navy'
                                : 'bg-black/40 text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xl font-black lg:text-2xl">{round.name}</div>
                            <div
                              className={`truncate text-sm font-semibold ${
                                focused ? 'opacity-85' : 'text-white/75'
                              }`}
                            >
                              {formatFrenchTypography(round.shortDescription)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => connection.selectMenuView({ confirmCustomRounds: true })}
                    className={`buzz-bevel-card mt-1 w-full rounded-2xl border-4 border-buzz-navy bg-buzz-green px-6 py-4 text-center text-2xl font-black uppercase text-buzz-navy shadow-cartoon transition-transform duration-150 ${
                      validateFocused ? 'scale-[1.03] border-white' : 'opacity-90'
                    }`}
                  >
                    {`Valider et ouvrir le salon (${selectedIds.length} ${
                      selectedIds.length > 1 ? 'manches' : 'manche'
                    })`}
                  </button>
                </div>
              );
            }

            const seatedIds = new Set(menuPlayers.map((p) => p.playerId));
            const waitingControllers = menuReadyControllers.filter(
              (c) => c.playerId && !seatedIds.has(c.playerId),
            );

            return (
              <div
                key="lobby-seating"
                className="tv-phase-card buzz-panel-surface flex w-full max-w-6xl flex-col gap-6 rounded-3xl border-4 border-buzz-navy p-8 shadow-cartoon"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="cartoon-outline text-5xl font-black text-white lg:text-6xl">
                      Salon de <span className="text-buzz-yellow">partie</span>
                    </h1>
                    {activePreset && (
                      <span className="mt-2 inline-block rounded-full bg-buzz-cyan/20 px-4 py-1 text-base font-black uppercase text-buzz-cyan">
                        {formatFrenchTypography(`${activePreset.label} · ${activePreset.detail}`)}
                      </span>
                    )}
                  </div>
                  <span className="rounded-xl border-2 border-white/15 bg-black/35 px-5 py-2 text-xl font-black tabular-nums text-buzz-cyan">
                    {menuPlayers.length} / 8 joueurs
                  </span>
                </div>

                {waitingControllers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-buzz-yellow/35 bg-buzz-yellow/10 px-5 py-3">
                    {waitingControllers.map((ctrl) => (
                      <span
                        key={ctrl.deviceId}
                        className="flex items-center gap-2 rounded-full border-2 border-buzz-navy py-1 pl-1.5 pr-4 text-base font-black text-buzz-navy"
                        style={{ backgroundColor: ctrl.color }}
                      >
                        <CharacterAvatar
                          avatarId={ctrl.avatarId ?? 'char-1'}
                          size={32}
                          animated={false}
                        />
                        <span>{ctrl.playerName ?? ctrl.label}</span>
                        {ctrl.isHost && (
                          <span className="rounded-full bg-buzz-navy px-2 py-0.5 text-xs font-black uppercase text-buzz-yellow">
                            Hôte
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!canStartFromTv}
                  onClick={connection.startGame}
                  className={`buzz-bevel-card w-full rounded-2xl border-4 border-buzz-navy px-6 py-5 text-center text-3xl font-black uppercase shadow-cartoon transition-transform duration-150 ${
                    canStartFromTv
                      ? 'scale-[1.02] border-white bg-buzz-green text-buzz-navy'
                      : 'cursor-not-allowed bg-white/15 text-white/55'
                  }`}
                >
                  {canStartFromTv ? 'Lancer la partie' : 'En attente de joueurs'}
                </button>
              </div>
            );
          })()}

        {phase === 'PLAYER_INTRO' && snapshot?.playerIntro && (() => {
          const intro = snapshot.playerIntro;
          const cue = snapshot.hostAudioCue;
          const accentHex = intro.currentPlayerId ? '#FFD166' : '#00C2FF';
          return (
            <div
              key={`player-intro-${intro.stepIndex}-${intro.currentPlayerId ?? 'welcome'}`}
              className="tv-phase-card relative w-full max-w-5xl overflow-hidden rounded-3xl border-[3px] bg-gradient-to-b from-[#23355f]/95 via-[#131e3b]/95 to-[#0a1124]/95 shadow-[0_18px_40px_rgba(4,8,22,0.65)]"
              style={{ borderColor: accentHex }}
            >
              <div
                aria-hidden="true"
                className="h-2 w-full"
                style={{ backgroundColor: accentHex }}
              />
              <div className="flex flex-col items-center gap-7 px-10 pb-8 pt-7 text-left md:flex-row md:items-center md:px-12">
                <div className="flex shrink-0 flex-col items-center">
                  <div
                    className="flex h-44 w-44 items-center justify-center rounded-full border-4 bg-gradient-to-b from-[#2b3f73] to-[#0c142b]"
                    style={{ borderColor: accentHex }}
                  >
                    {intro.currentPlayerAvatarId ? (
                      <CharacterAvatar
                        avatarId={intro.currentPlayerAvatarId}
                        pose={cue?.mood === 'clash' ? 'shocked' : 'happy'}
                        size={140}
                      />
                    ) : (
                      <RickHost
                        mood={cue?.mood ?? 'celebrate'}
                        speaking={isHostSpeaking}
                        size={142}
                        showPortal={false}
                        showDesk={false}
                      />
                    )}
                  </div>
                  <span className="mt-2 rounded-full bg-black/50 px-3.5 py-0.5 text-xs font-black uppercase tracking-widest text-buzz-yellow">
                    {intro.currentPlayerId
                      ? `Candidat ${intro.stepIndex} / ${intro.totalSteps - 1}`
                      : 'Rick · Animateur'}
                  </span>
                </div>

                <div className="flex min-w-0 flex-1 flex-col items-center text-center md:items-start md:text-left">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="rounded-full px-4 py-1 text-sm font-black uppercase tracking-wider text-[#0c142b]"
                      style={{ backgroundColor: accentHex }}
                    >
                      {intro.archetypeLabel ?? 'Présentation du plateau'}
                    </span>
                    {intro.statHighlights.map((stat) => (
                      <span
                        key={stat}
                        className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-white/90"
                      >
                        {stat}
                      </span>
                    ))}
                  </div>

                  <h2 className="mt-3 text-4xl font-black tracking-tight text-white md:text-5xl">
                    {intro.currentPlayerName ?? 'Bienvenue dans Buzz Famille !'}
                  </h2>

                  {cue && (
                    <div className="mt-4 w-full rounded-2xl border border-white/15 bg-black/35 px-5 py-4 text-xl font-bold leading-snug text-white/95 shadow-inner">
                      « {formatFrenchTypography(cue.textScreen)} »
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {phase === 'ROUND_INTRO' && snapshot?.currentRound && (() => {
          const introDurationMs = Math.max(
            1000,
            (snapshot.phaseEndsAt ?? snapshot.phaseStartedAt + 5200) - snapshot.phaseStartedAt,
          );
          const hostLine =
            currentStageConfig.introHostLines[
              (snapshot.roundIndex + snapshot.players.length) %
                Math.max(1, currentStageConfig.introHostLines.length)
            ] ?? currentStageConfig.introTagline;
          return (
            <div
              key={`round-intro-${snapshot.roundIndex}`}
              className="tv-phase-card relative w-full max-w-5xl overflow-hidden rounded-3xl border-[3px] bg-gradient-to-b from-[#23355f]/95 via-[#131e3b]/95 to-[#0a1124]/95 shadow-[0_18px_40px_rgba(4,8,22,0.65)]"
              style={{ borderColor: currentStageConfig.introAccentHex }}
            >
              {/* Liseré néon supérieur aux couleurs de la manche */}
              <div
                aria-hidden="true"
                className="h-2 w-full"
                style={{ backgroundColor: currentStageConfig.introAccentHex }}
              />

              <div className="flex flex-col items-center gap-7 px-10 pb-8 pt-7 text-left md:flex-row md:items-center md:px-12">
                {/* Rick présentateur */}
                <div className="flex shrink-0 flex-col items-center">
                  <div
                    className="flex h-44 w-44 items-center justify-center rounded-full border-4 bg-gradient-to-b from-[#2b3f73] to-[#0c142b]"
                    style={{ borderColor: currentStageConfig.introAccentHex }}
                  >
                    <RickHost mood="speaking" speaking size={142} showPortal={false} showDesk={false} />
                  </div>
                  <span className="mt-2 rounded-full bg-black/50 px-3.5 py-0.5 text-xs font-black uppercase tracking-widest text-buzz-cyan">
                    Rick
                  </span>
                </div>

                {/* Bandeau titre & réplique piquante prête pour doublage */}
                <div className="flex min-w-0 flex-1 flex-col items-center text-center md:items-start md:text-left">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="rounded-full px-4 py-1 text-sm font-black uppercase tracking-wider text-[#0c142b]"
                      style={{ backgroundColor: currentStageConfig.introAccentHex }}
                    >
                      Manche {snapshot.roundIndex + 1} / {snapshot.totalRounds}
                    </span>
                    <span className="text-2xl" aria-hidden="true">
                      {currentStageConfig.introIcon}
                    </span>
                  </div>

                  <h1 className="mt-3 text-pretty text-5xl font-black uppercase tracking-tight text-white lg:text-6xl">
                    {formatFrenchTypography(snapshot.currentRound.name)}
                  </h1>

                  {/* Bulle piquante de Rick */}
                  <p className="mt-3 max-w-2xl rounded-2xl border border-white/15 bg-[#091022]/85 px-5 py-3 text-pretty text-xl font-bold leading-snug text-buzz-yellow lg:text-2xl">
                    « {formatFrenchTypography(hostLine)} »
                  </p>

                  {/* Puces de règles ultra lisibles à 3 mètres */}
                  <div className="mt-4 flex flex-wrap justify-center gap-2 md:justify-start">
                    {currentStageConfig.introRulesPills.map((pill) => (
                      <span
                        key={pill}
                        className="rounded-xl border border-white/20 bg-white/10 px-4 py-1.5 text-base font-black text-white"
                      >
                        {formatFrenchTypography(pill)}
                      </span>
                    ))}
                    {currentStageConfig.showSpeedLadder &&
                      currentStageConfig.speedTierPoints &&
                      currentStageConfig.speedTierPoints.slice(0, 3).map((pts, i) => (
                        <span
                          key={pts}
                          className="rounded-xl border border-buzz-cyan/40 bg-buzz-cyan/15 px-3.5 py-1.5 text-base font-black tabular-nums text-buzz-cyan"
                        >
                          #{i + 1} · {pts}
                        </span>
                      ))}
                  </div>
                </div>
              </div>

              {/* Barre temporelle GPU (scaleX) annonçant le départ de la manche */}
              <div className="h-2 w-full bg-white/10">
                <div
                  className="round-intro-progress h-full w-full origin-left"
                  style={{
                    backgroundColor: currentStageConfig.introAccentHex,
                    animationDuration: `${introDurationMs}ms`,
                  }}
                />
              </div>
            </div>
          );
        })()}

        {phase === 'THEME_SELECT' && snapshot?.themeSelection && (
          <div
            key={`theme-select-${snapshot.roundIndex}`}
            className="tv-phase-card flex w-full max-w-[92rem] flex-col gap-6"
          >
            <div className="buzz-panel-surface flex items-center justify-center gap-6 rounded-3xl border-4 border-buzz-navy px-8 py-5 shadow-cartoon">
              <CharacterAvatar
                avatarId={snapshot.themeSelection.chooserAvatarId}
                pose={snapshot.themeSelection.selectedCategory ? 'happy' : 'thinking'}
                size={96}
              />
              <h2 className="cartoon-outline text-pretty text-4xl font-black text-white md:text-5xl lg:text-6xl">
                {snapshot.themeSelection.selectedCategory ? (
                  <>
                    Thème :{' '}
                    <span className="text-buzz-yellow">
                      {formatFrenchTypography(snapshot.themeSelection.selectedCategory)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-buzz-yellow">{snapshot.themeSelection.chooserName}</span>{' '}
                    choisit le thème !
                  </>
                )}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {snapshot.themeSelection.categories.map((category, idx) => {
                const style = CHOICE_STYLES[idx] ?? CHOICE_STYLES[0];
                const selectedCat = snapshot.themeSelection?.selectedCategory ?? null;
                const isPicked = selectedCat === category;
                const dimClass =
                  selectedCat && !isPicked
                    ? 'opacity-30 scale-[0.97]'
                    : isPicked
                      ? 'scale-[1.03] border-white'
                      : '';
                return (
                  <div
                    key={category}
                    className={`buzz-bevel-card flex items-center justify-center rounded-3xl border-4 border-buzz-navy px-8 py-10 text-center shadow-cartoon transition-[transform,opacity] duration-300 ${style.bg} ${style.text} ${dimClass}`}
                  >
                    <span className="text-pretty text-3xl font-black leading-tight md:text-4xl lg:text-5xl">
                      {formatFrenchTypography(category)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {phaseGroup === 'QUESTION_STAGE' &&
          snapshot &&
          (() => {
            const StageComponent = currentStageConfig.QuestionStageComponent;
            return (
              <StageComponent
                snapshot={snapshot}
                isHostSpeaking={isHostSpeaking}
                stage3dOverlay={live3D}
              />
            );
          })()}

        {phase === 'ACTION_PHASE' && snapshot?.actionPhase && (
          <TvActionPhaseStage
            key={`action-${snapshot.roundIndex}-${snapshot.questionIndex}`}
            snapshot={snapshot}
            stage3dOverlay={live3D}
          />
        )}

        {phase === 'SCOREBOARD' && (
          <div
            key={`scoreboard-${snapshot?.roundIndex ?? 0}`}
            className="tv-phase-card buzz-panel-surface w-full max-w-5xl rounded-3xl border-4 border-buzz-navy p-8 shadow-cartoon"
          >
            <h2 className="cartoon-outline text-center text-5xl font-black text-buzz-yellow">
              Classement intermédiaire
            </h2>
            <div className="mt-6 space-y-3">
              {rankedPlayers.map((player, idx) => {
                const pieBonus =
                  snapshot?.roundState?.kind === 'pie-fight'
                    ? (snapshot.roundState.players.find((p) => p.playerId === player.playerId)
                        ?.placementBonus ?? null)
                    : null;
                return (
                  <div
                    key={player.playerId}
                    className={`flex items-center gap-5 rounded-2xl border-2 border-l-8 bg-black/35 px-6 py-2.5 ${
                      idx === 0
                        ? 'border-buzz-yellow border-l-buzz-yellow'
                        : idx === 1
                          ? 'border-white/15 border-l-buzz-cyan'
                          : idx === 2
                            ? 'border-white/15 border-l-buzz-green'
                            : 'border-white/15 border-l-buzz-violet'
                    }`}
                  >
                    <span className="w-12 text-center text-3xl font-black tabular-nums text-buzz-cyan">
                      #{player.rank}
                    </span>
                    <CharacterAvatar
                      avatarId={player.avatarId}
                      pose={player.rank === 1 ? 'happy' : 'idle'}
                      size={58}
                      animated={false}
                    />
                    <span className="flex-1 text-2xl font-black md:text-3xl">{player.name}</span>
                    {pieBonus !== null && (
                      <span
                        className={`rounded-xl border-2 border-buzz-navy px-3.5 py-1 text-base font-black tabular-nums ${
                          pieBonus >= 1000
                            ? 'bg-buzz-yellow text-buzz-navy'
                            : pieBonus > 0
                              ? 'bg-pink-400 text-buzz-navy'
                              : 'bg-white/15 text-white/75'
                        }`}
                      >
                        {pieBonus >= 1000
                          ? `🏆 +${pieBonus} pts`
                          : pieBonus > 0
                            ? `+${pieBonus} pts`
                            : '0 pt'}
                      </span>
                    )}
                    <span className="rounded-xl bg-buzz-yellow px-5 py-1.5 text-2xl font-black tabular-nums text-buzz-navy md:text-3xl">
                      {player.score} pts
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {phase === 'PODIUM_FINAL' && (
          <div
            key="podium-final"
            className={
              live3D
                ? 'tv-phase-card flex h-full w-full flex-col items-center justify-between py-4'
                : 'tv-phase-card buzz-panel-surface flex w-full max-w-6xl flex-col items-center gap-5 rounded-3xl border-4 border-buzz-navy p-7 shadow-cartoon'
            }
          >
            {live3D ? (
              <div className="rounded-3xl bg-buzz-navy/95 px-8 py-3 text-center font-black">
                <h1 className="text-4xl text-buzz-yellow">🏆 {rankedPlayers[0]?.name}</h1>
                <p className="text-xl">
                  {rankedPlayers
                    .slice(0, 3)
                    .map((p) => '#' + p.rank + ' ' + p.name + ' · ' + p.score + ' pts')
                    .join('   /   ')}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-center gap-6">
                  <RickHost mood="celebrate" size={118} showPortal showDesk={false} />
                  <h1 className="cartoon-outline text-center text-6xl font-black text-buzz-yellow">
                    🏆 Podium Final 🏆
                  </h1>
                </div>

                <div className="flex w-full items-end justify-center gap-6 pt-2">
                  {[rankedPlayers[1], rankedPlayers[0], rankedPlayers[2]]
                    .filter((p): p is NonNullable<typeof p> => Boolean(p))
                    .map((player) => {
                      const isFirst = player.rank === 1;
                      const isSecond = player.rank === 2;
                      const heightClass = isFirst ? 'h-40' : isSecond ? 'h-28' : 'h-20';
                      const medal = isFirst ? '🥇' : isSecond ? '🥈' : '🥉';
                      const barColor = isFirst
                        ? 'bg-buzz-yellow text-buzz-navy'
                        : isSecond
                          ? 'bg-slate-200 text-buzz-navy'
                          : 'bg-amber-600 text-white';

                      return (
                        <div key={player.playerId} className="flex w-56 flex-col items-center">
                          <CharacterAvatar
                            avatarId={player.avatarId}
                            pose={isFirst ? 'happy' : 'idle'}
                            effects={isFirst ? ['crown'] : []}
                            size={isFirst ? 120 : 96}
                          />
                          <span className="mt-1 truncate text-2xl font-black">{player.name}</span>
                          <div
                            className={`buzz-bevel-card mt-2 flex w-full flex-col items-center justify-center rounded-t-2xl border-4 border-b-0 border-buzz-navy shadow-cartoon ${heightClass} ${barColor}`}
                          >
                            <span className="text-4xl">{medal}</span>
                            <span className="text-2xl font-black tabular-nums">
                              {player.score} pts
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>

                {snapshot && snapshot.awards.length > 0 && (
                  <div className="grid w-full gap-4 sm:grid-cols-3">
                    {snapshot.awards.map((award) => (
                      <div
                        key={award.id}
                        className="flex items-center gap-4 rounded-2xl border-2 border-buzz-yellow/40 bg-black/35 p-3.5"
                      >
                        <CharacterAvatar
                          avatarId={award.avatarId}
                          pose="happy"
                          size={56}
                          animated={false}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-black uppercase text-buzz-yellow">
                            {award.title}
                          </div>
                          <div className="truncate text-xl font-black">{award.playerName}</div>
                          <div className="text-base font-bold tabular-nums text-buzz-cyan">
                            {award.valueLabel}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="flex flex-wrap justify-center gap-4">
              <button
                type="button"
                onClick={connection.resetGame}
                className={`buzz-bevel-card rounded-2xl border-4 border-buzz-navy bg-buzz-green px-8 py-3 text-2xl font-black text-buzz-navy shadow-cartoon transition-transform duration-150 ${
                  snapshot?.menuState.focusIndex === 0 ? 'scale-105 border-white' : ''
                }`}
              >
                Nouvelle partie
              </button>
              <button
                type="button"
                onClick={() => connection.selectMenuView({ returnHome: true })}
                className={`buzz-bevel-card rounded-2xl border-4 border-buzz-navy bg-buzz-yellow px-8 py-3 text-2xl font-black text-buzz-navy shadow-cartoon transition-transform duration-150 ${
                  snapshot?.menuState.focusIndex === 1 ? 'scale-105 border-white' : ''
                }`}
              >
                Menu principal
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Rangée des pupitres joueurs (masquée dans HOME_MENU, QUESTION_STAGE, ACTION_PHASE, SELECT_PRESET et mode 3D) */}
      {!live3D &&
        menuPhase !== 'HOME_MENU' &&
        phaseGroup !== 'QUESTION_STAGE' &&
        phase !== 'ACTION_PHASE' &&
        !(menuPhase === 'LOBBY' && menuSnap?.menuState.lobbyStep === 'SELECT_PRESET') && (
          <footer className="relative z-10 px-4 pb-2 pt-1.5 md:px-14 xl:px-16">
            {players.length > 0 ? (
              <div className={`grid gap-2.5 md:gap-3 ${gridColsClass}`}>
                {players.map((player) => {
                  const accent = player.podiumColor;
                  return (
                    <div
                      key={player.playerId}
                      className={`buzz-panel-surface relative flex flex-col items-center rounded-t-2xl border-4 border-b-0 border-buzz-navy px-2 pb-2 pt-2.5 shadow-cartoon ${
                        player.connected ? '' : 'opacity-45'
                      }`}
                    >
                      {phase === 'LOBBY' && player.isHost && (
                        <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-buzz-navy bg-buzz-yellow px-2 py-0.5 text-[10px] font-black uppercase text-buzz-navy">
                          Hôte
                        </span>
                      )}

                      <CharacterAvatar
                        avatarId={player.avatarId}
                        pose={player.pose}
                        effects={player.activeEffects}
                        size={isCompactDesks ? 58 : 78}
                      />

                      <div className="mt-1 h-2.5 w-12 rounded-full border-2 border-buzz-navy bg-white/25" />

                      <div
                        className="mt-1.5 w-full rounded-xl border-2 border-buzz-navy px-2.5 py-1 text-center"
                        style={{ backgroundColor: accent }}
                      >
                        <div className="truncate text-base font-black text-buzz-navy md:text-lg">
                          {player.isHost ? '★ ' : ''}
                          {player.name}
                        </div>
                      </div>
                      <div className="mt-0.5 text-lg font-black tabular-nums text-buzz-yellow md:text-xl">
                        {player.score}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex justify-center pb-2">
                <span className="rounded-full bg-black/35 px-4 py-1 text-xs font-semibold text-white/65">
                  En attente de joueurs sur /play…
                </span>
              </div>
            )}
          </footer>
        )}

      {/* Bulle commentaire de Rick synchronisée sur les transitions (thème, action, classement, podium) */}
      {hostAudioCue &&
        (phase === 'SCOREBOARD' ||
          phase === 'PODIUM_FINAL' ||
          (phase === 'THEME_SELECT' && Boolean(snapshot?.themeSelection?.selectedCategory)) ||
          (phase === 'ACTION_PHASE' && Boolean(snapshot?.actionPhase?.resolvedTargetId))) && (
          <div className="pointer-events-none fixed bottom-6 left-1/2 z-30 w-[min(92vw,54rem)] -translate-x-1/2">
            <div
              key={hostAudioCue.id}
              className="tv-phase-card flex items-center gap-4 rounded-2xl border-2 border-buzz-cyan/70 bg-[#0b132b]/95 px-5 py-3 shadow-[0_12px_32px_rgba(4,8,22,0.75)]"
            >
              <RickHost
                mood={hostAudioCue.mood}
                speaking={isHostSpeaking}
                size={56}
                showPortal={false}
                showDesk={false}
              />
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-black uppercase tracking-widest text-buzz-cyan">
                  Rick
                </span>
                <p className="text-lg font-bold leading-snug text-white md:text-xl">
                  « {formatFrenchTypography(hostAudioCue.textScreen)} »
                </p>
              </div>
            </div>
          </div>
        )}

      {/* Overlay Pause centré sans backdrop-blur coûteux sur PS4 Linux */}
      {snapshot?.hostControls.paused &&
        phase !== 'HOME_MENU' &&
        phase !== 'LOBBY' &&
        phase !== 'PODIUM_FINAL' && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#050A18]/88 p-4">
            <div className="buzz-panel-surface flex flex-col items-center gap-4 rounded-3xl border-4 border-buzz-yellow px-12 py-8 text-center shadow-cartoon">
              <RickHost mood="sarcastic" size={110} />
              <h2 className="cartoon-outline text-5xl font-black uppercase text-buzz-yellow">
                Pause
              </h2>
              {snapshot.hostControls.pausedBy && (
                <p className="text-sm font-bold text-white/80">
                  {formatFrenchTypography(`Mis en pause par ${snapshot.hostControls.pausedBy}`)}
                </p>
              )}
            </div>
          </div>
        )}

      {/* Modal QR Code d'appairage (instantané, sans rideaux ; clic extérieur = retour) */}
      {snapshot?.menuState.qrModalOpen && (phase === 'HOME_MENU' || phase === 'LOBBY') && (
        <QrPairingModal
          networkInfo={networkInfo}
          controllers={connectedControllers}
          onClose={() => connection.toggleQrModal(false)}
        />
      )}

      {/* HUD diagnostic FPS optionnel en 2.5D (en mode 3D, Stage3DTelemetryHud prend le relais) */}
      {showFpsHud && !live3D && <FpsDiagnosticBadge />}
    </div>
  );
}
