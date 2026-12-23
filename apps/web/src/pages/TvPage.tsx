import {
  GAME_PRESETS,
  formatFrenchTypography,
  type GamePresetDescriptor,
  type NetworkInfo,
} from '@buzz/shared';
import confetti from 'canvas-confetti';
import gsap from 'gsap';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { ConsoleHomeView } from '../components/ConsoleHomeView';
import { QrPairingModal } from '../components/QrPairingModal';
import { audioEngine } from '../lib/audio';
import { useSocketConnection } from '../lib/socket';

const CHOICE_STYLES = [
  { key: 'A', bg: 'bg-buzz-coral', text: 'text-white' },
  { key: 'B', bg: 'bg-buzz-cyan', text: 'text-buzz-navy' },
  { key: 'C', bg: 'bg-buzz-yellow', text: 'text-buzz-navy' },
  { key: 'D', bg: 'bg-buzz-green', text: 'text-buzz-navy' },
] as const;

interface CircularTimerProps {
  phaseEndsAt: number | null;
  phaseStartedAt: number;
  paused: boolean;
  remainingMsWhenPaused: number | null;
  playTicks?: boolean;
}

function CircularTimer({
  phaseEndsAt,
  phaseStartedAt,
  paused,
  remainingMsWhenPaused,
  playTicks = false,
}: CircularTimerProps) {
  const [now, setNow] = useState(() => Date.now());
  const lastTickSecRef = useRef<number | null>(null);

  useEffect(() => {
    if (paused || !phaseEndsAt) {
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 80);
    return () => window.clearInterval(id);
  }, [paused, phaseEndsAt]);

  const totalMs = useMemo(() => {
    if (phaseEndsAt) {
      return Math.max(1000, phaseEndsAt - phaseStartedAt);
    }
    return 15000;
  }, [phaseEndsAt, phaseStartedAt]);

  const remainingMs = paused
    ? (remainingMsWhenPaused ?? 0)
    : phaseEndsAt
      ? Math.max(0, phaseEndsAt - now)
      : 0;

  const remainingSec = Math.ceil(remainingMs / 1000);
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));

  useEffect(() => {
    if (!playTicks || paused || remainingSec <= 0 || remainingSec > 5) {
      return;
    }
    if (lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      audioEngine.playTick();
    }
  }, [playTicks, paused, remainingSec]);

  useEffect(() => {
    lastTickSecRef.current = null;
  }, [phaseStartedAt]);

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);
  const urgent = remainingSec <= 5 && !paused;

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-surface shadow-cartoon">
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={radius} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="8" />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={paused ? '#FFD166' : urgent ? '#FF5A5F' : '#00C2FF'}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset] duration-100 ease-linear"
        />
      </svg>
      <span
        className={`absolute text-3xl font-black ${
          paused ? 'text-buzz-yellow' : urgent ? 'text-buzz-coral' : 'text-white'
        }`}
      >
        {paused ? 'II' : remainingSec}
      </span>
    </div>
  );
}

export function TvPage() {
  const connection = useSocketConnection('tv');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [muted, setMuted] = useState(() => audioEngine.isMuted());
  const [audioUnlocked, setAudioUnlocked] = useState(() => audioEngine.isAudioUnlocked());
  const [isHostSpeaking, setIsHostSpeaking] = useState(false);

  const lastPhaseRef = useRef<string | null>(null);
  const lastReadQuestionIdRef = useRef<string | null>(null);
  const lastReplayCounterRef = useRef<number>(0);
  const lastReadyControllerCountRef = useRef<number>(0);
  const lastSeatedCountRef = useRef<number>(0);
  const rankedCardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRankedTopsRef = useRef<Map<string, number>>(new Map());
  const lastRankedOrderKeyRef = useRef<string>('');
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
  const connectedControllers = useMemo(
    () => snapshot?.connectedControllers ?? [],
    [snapshot?.connectedControllers],
  );
  const readyControllers = useMemo(
    () => connectedControllers.filter((c) => c.status === 'ready'),
    [connectedControllers],
  );
  const phaseGroup =
    phase === 'QUESTION_READING' || phase === 'ANSWERING' || phase === 'REVEAL'
      ? 'QUESTION_STAGE'
      : phase;
  const players = useMemo(() => snapshot?.players ?? [], [snapshot?.players]);
  const rankedPlayers = useMemo(
    () =>
      [...players].sort(
        (a, b) =>
          a.rank - b.rank ||
          b.score - a.score ||
          b.correctCount - a.correctCount ||
          a.seatIndex - b.seatIndex,
      ),
    [players],
  );
  const rankedOrderKey = useMemo(
    () => rankedPlayers.map((p) => p.playerId).join(','),
    [rankedPlayers],
  );

  // Animation GSAP FLIP fluide à chaque changement de classement sur l'écran de question
  useLayoutEffect(() => {
    if (phaseGroup !== 'QUESTION_STAGE') {
      prevRankedTopsRef.current.clear();
      lastRankedOrderKeyRef.current = '';
      return;
    }

    const nextTops = new Map<string, number>();
    for (const player of rankedPlayers) {
      const el = rankedCardElsRef.current.get(player.playerId);
      if (el) {
        nextTops.set(player.playerId, el.offsetTop);
      }
    }

    if (lastRankedOrderKeyRef.current !== '' && lastRankedOrderKeyRef.current !== rankedOrderKey) {
      for (const player of rankedPlayers) {
        const el = rankedCardElsRef.current.get(player.playerId);
        const prevTop = prevRankedTopsRef.current.get(player.playerId);
        const nextTop = nextTops.get(player.playerId);
        if (el && prevTop !== undefined && nextTop !== undefined) {
          const deltaY = prevTop - nextTop;
          if (Math.abs(deltaY) > 1) {
            gsap.killTweensOf(el);
            gsap.fromTo(
              el,
              {
                y: deltaY,
                scale: deltaY > 0 ? 1.04 : 0.98,
                zIndex: deltaY > 0 ? 20 : 10,
              },
              {
                y: 0,
                scale: 1,
                duration: 0.65,
                ease: 'power3.out',
                clearProps: 'transform,zIndex',
              },
            );
          }
        }
      }
    }

    prevRankedTopsRef.current = nextTops;
    lastRankedOrderKeyRef.current = rankedOrderKey;
  }, [phaseGroup, rankedOrderKey, rankedPlayers]);

  useEffect(() => {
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

  // GSAP stage entrance
  useEffect(() => {
    if (!stageRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.from('.tv-phase-card', {
        scale: 0.94,
        y: 18,
        opacity: 0,
        duration: 0.42,
        ease: 'back.out(1.4)',
      });
    }, stageRef);
    return () => ctx.revert();
  }, [phaseGroup, snapshot?.currentQuestion?.id]);

  // Phase SFX & Confetti
  useEffect(() => {
    if (!snapshot || lastPhaseRef.current === snapshot.phase) {
      return;
    }
    lastPhaseRef.current = snapshot.phase;

    if (snapshot.phase === 'ROUND_INTRO') {
      audioEngine.playRoundIntro();
    } else if (snapshot.phase === 'REVEAL') {
      const anyCorrect = snapshot.reveal?.playerResults.some((r) => r.isCorrect) ?? false;
      if (anyCorrect) {
        audioEngine.playCorrect();
      } else {
        audioEngine.playWrong();
      }
    } else if (snapshot.phase === 'PODIUM_FINAL') {
      audioEngine.playFanfare();
      void confetti({ particleCount: 130, spread: 85, origin: { y: 0.55 } });
      const secondBurst = window.setTimeout(() => {
        void confetti({ particleCount: 90, spread: 100, origin: { x: 0.25, y: 0.6 } });
        void confetti({ particleCount: 90, spread: 100, origin: { x: 0.75, y: 0.6 } });
      }, 650);
      return () => window.clearTimeout(secondBurst);
    }
    return undefined;
  }, [snapshot]);

  // Synchronisation de l'état audio (déblocage autoplay & mute)
  useEffect(() => {
    return audioEngine.subscribe(() => {
      setAudioUnlocked(audioEngine.isAudioUnlocked());
      setMuted(audioEngine.isMuted());
    });
  }, []);

  // Préchargement du MP3 TTS de la question suivante
  useEffect(() => {
    if (snapshot?.nextTtsFilename) {
      audioEngine.preloadTts(snapshot.nextTtsFilename);
    }
  }, [snapshot?.nextTtsFilename]);

  // Automatic TTS playback during QUESTION_READING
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

  // Replay audio triggered by host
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

  // Stoppe immédiatement la voix TTS lorsqu'on quitte une question (skip / quit / scoreboard)
  useEffect(() => {
    if (
      phase === 'HOME_MENU' ||
      phase === 'LOBBY' ||
      phase === 'PODIUM_FINAL' ||
      phase === 'SCOREBOARD' ||
      phase === 'ROUND_INTRO'
    ) {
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

  // Petit son agréable façon Switch quand une manette est validée (ready) ou monte sur un pupitre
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

  // Sons de navigation console classiques (manette téléphone ET clavier/souris TV)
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
    if (prev.phase === 'LOBBY' && next.phase === 'LOBBY' && prev.lobbyFocusIndex !== next.lobbyFocusIndex) {
      audioEngine.playMenuMove();
      return;
    }
    if (prev.phase === 'PODIUM_FINAL' && next.phase === 'PODIUM_FINAL' && prev.focusIndex !== next.focusIndex) {
      audioEngine.playMenuMove();
    }
  }, [snapshot]);

  // Navigation clavier PC sur /tv (Flèches, Entrée, Échap, Q)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isTyping) {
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
  }, [connection, phase, snapshot?.menuState.qrModalOpen]);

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

  return (
    <div
      ref={stageRef}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-buzz-navy text-white"
    >
      {/* Décor studio : projecteurs et rideaux latéraux */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="tv-spotlight-left absolute -left-24 -top-24 h-[75vh] w-72 bg-gradient-to-b from-buzz-cyan/40 to-transparent blur-2xl" />
        <div className="tv-spotlight-right absolute -right-24 -top-24 h-[75vh] w-72 bg-gradient-to-b from-buzz-yellow/35 to-transparent blur-2xl" />
        <div className="tv-curtain-left absolute inset-y-0 left-0 hidden w-12 md:block xl:w-20" />
        <div className="tv-curtain-right absolute inset-y-0 right-0 hidden w-12 md:block xl:w-20" />
      </div>

      {/* Bandeau supérieur */}
      <header className="relative z-10 flex items-center justify-between px-4 py-3 md:px-16 xl:px-24">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl border-4 border-buzz-navy bg-gradient-to-r from-buzz-yellow via-amber-400 to-buzz-yellow px-4 py-1.5 shadow-cartoon">
            <span className="cartoon-outline text-xl font-black tracking-tight text-white md:text-2xl">
              BUZZ FAMILY
            </span>
          </div>
          {snapshot?.currentRound && (
            <span className="rounded-xl border-2 border-buzz-navy bg-buzz-violet px-3 py-1 text-xs font-black uppercase shadow-cartoon md:text-sm">
              {snapshot.currentRound.name}
            </span>
          )}
          {snapshot?.hostControls.paused && (
            <span className="animate-pulse rounded-xl border-2 border-buzz-navy bg-buzz-coral px-3 py-1 text-xs font-black uppercase shadow-cartoon">
              PAUSE
            </span>
          )}
          {isHostSpeaking && (
            <span className="flex items-center gap-1.5 rounded-xl border-2 border-buzz-navy bg-buzz-cyan px-3 py-1 text-xs font-black uppercase text-buzz-navy shadow-cartoon">
              <span>🎙️</span>
              <span className="hidden sm:inline">Animateur</span>
              <span className="flex h-3 items-end gap-0.5">
                <span className="eq-bar h-full w-0.5 rounded-full bg-buzz-navy" />
                <span
                  className="eq-bar h-full w-0.5 rounded-full bg-buzz-navy"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="eq-bar h-full w-0.5 rounded-full bg-buzz-navy"
                  style={{ animationDelay: '0.3s' }}
                />
              </span>
            </span>
          )}
        </div>

        {/* Barre d'outils discrète hôte + Appareils + QR + Mute + Stats */}
        <div className="flex items-center gap-2">
          {snapshot?.hostPlayerName &&
            (phase === 'HOME_MENU' || phase === 'LOBBY' || phase === 'PODIUM_FINAL') && (
              <span className="flex items-center gap-1.5 rounded-xl border-2 border-buzz-yellow/50 bg-buzz-yellow/15 px-3 py-1.5 text-xs font-black text-buzz-yellow">
                <span>{formatFrenchTypography(`Hôte : ${snapshot.hostPlayerName}`)}</span>
              </span>
            )}

          <button
            type="button"
            onClick={() => connection.toggleQrModal()}
            disabled={phase !== 'HOME_MENU' && phase !== 'LOBBY'}
            className="flex items-center gap-1.5 rounded-xl border-2 border-white/20 bg-black/35 px-3 py-1.5 text-xs font-bold hover:bg-white/15 disabled:opacity-50"
            title="Ouvrir/fermer le QR Code (touche Q)"
          >
            <span>📱</span>
            <span>
              {connectedControllers.length} connecté{connectedControllers.length > 1 ? 's' : ''}
            </span>
          </button>

          <span
            className={`h-3 w-3 rounded-full ${
              connection.status === 'connected' ? 'bg-buzz-green' : 'bg-buzz-coral'
            }`}
            title={`Socket.IO : ${connection.status}`}
          />
        </div>
      </header>

      {/* Bandeau de déblocage Autoplay navigateur */}
      {!audioUnlocked && !muted && (
        <div className="relative z-20 flex justify-center px-4 pb-1">
          <button
            type="button"
            onClick={handleUnlockAudio}
            className="animate-bounce rounded-2xl border-4 border-buzz-navy bg-buzz-yellow px-6 py-2 text-sm font-black text-buzz-navy shadow-cartoon transition hover:brightness-110"
          >
            Activer le son du plateau 🔊
          </button>
        </div>
      )}

      {/* Zone centrale de plateau TV */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-4 md:px-16 xl:px-24">
        {phase === 'HOME_MENU' && snapshot && (
          <ConsoleHomeView
            snapshot={snapshot}
            networkInfo={networkInfo}
            onSelectView={(view, focusIndex) => connection.selectMenuView({ view, focusIndex })}
            onEnterLobby={() => connection.selectMenuView({ enterLobby: true })}
            onOpenQr={() => connection.toggleQrModal(true)}
            onUpdateSettings={connection.updateSettings}
            onDeleteProfile={connection.deleteFamilyProfile}
            onUpdateAvatar={connection.updateFamilyAvatar}
          />
        )}

        {phase === 'LOBBY' && snapshot && (() => {
          const lobbyStep = snapshot.menuState.lobbyStep;
          const lobbyFocus = snapshot.menuState.lobbyFocusIndex;
          const selectedPresetId = snapshot.menuState.selectedPresetId;
          const activePreset =
            GAME_PRESETS.find((preset) => preset.id === selectedPresetId) ?? GAME_PRESETS[0];

          const selectPreset = (preset: GamePresetDescriptor): void => {
            const firstRoundId =
              snapshot.config.rounds[0]?.roundTypeId ??
              snapshot.availableRounds[0]?.id ??
              'classic';
            connection.updateConfig({
              rounds: [
                {
                  roundTypeId: firstRoundId,
                  questionCount: preset.questionCount,
                  timeLimitSec: preset.timeLimitSec,
                },
              ],
              soloTestMode: preset.soloTestMode,
              selectedCategories: snapshot.config.selectedCategories,
            });
          };

          if (lobbyStep === 'SELECT_PRESET') {
            return (
              <div className="tv-phase-card flex w-full max-w-2xl flex-col gap-5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
                <h1 className="cartoon-outline text-center text-4xl font-black text-white">
                  Type de <span className="text-buzz-yellow">partie</span>
                </h1>

                <div className="flex flex-col gap-3">
                  {GAME_PRESETS.map((preset, idx) => {
                    const focused = lobbyFocus === idx;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => selectPreset(preset)}
                        className={`flex w-full items-center justify-between gap-4 rounded-2xl border-4 border-buzz-navy px-6 py-4 text-left shadow-cartoon transition-all ${
                          focused
                            ? 'scale-[1.03] bg-buzz-yellow text-buzz-navy ring-4 ring-white'
                            : 'bg-black/25 text-white hover:bg-white/10'
                        }`}
                      >
                        <span className="text-2xl font-black">{preset.label}</span>
                        <span
                          className={`text-sm font-bold ${
                            focused ? 'text-buzz-navy/85' : 'text-buzz-yellow'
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

          const seatedIds = new Set(players.map((p) => p.playerId));
          const waitingControllers = readyControllers.filter(
            (c) => c.playerId && !seatedIds.has(c.playerId),
          );

          return (
            <div className="tv-phase-card flex w-full max-w-5xl flex-col gap-5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="cartoon-outline text-4xl font-black text-white">
                    Salon de <span className="text-buzz-yellow">partie</span>
                  </h1>
                  {activePreset && (
                    <span className="mt-1 inline-block rounded-full bg-buzz-cyan/20 px-3 py-0.5 text-xs font-black uppercase text-buzz-cyan">
                      {formatFrenchTypography(`${activePreset.label} · ${activePreset.detail}`)}
                    </span>
                  )}
                </div>
                <span className="rounded-xl border-2 border-white/15 bg-black/30 px-3 py-1 text-sm font-black text-buzz-cyan">
                  {players.length} / 8 joueurs
                </span>
              </div>

              {waitingControllers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-buzz-yellow/35 bg-buzz-yellow/10 px-4 py-2.5">
                  {waitingControllers.map((ctrl) => (
                    <span
                      key={ctrl.deviceId}
                      className="flex items-center gap-1.5 rounded-full border-2 border-buzz-navy py-0.5 pl-1 pr-3 text-xs font-black text-buzz-navy shadow"
                      style={{ backgroundColor: ctrl.color }}
                    >
                      <CharacterAvatar avatarId={ctrl.avatarId ?? 'char-1'} size={22} animated={false} />
                      <span>{ctrl.playerName ?? ctrl.label}</span>
                      {ctrl.isHost && (
                        <span className="rounded-full bg-buzz-navy px-1.5 py-0.5 text-[9px] font-black uppercase text-buzz-yellow">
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
                className={`w-full rounded-2xl border-4 border-buzz-navy px-5 py-4 text-center text-xl font-black uppercase shadow-cartoon transition-all ${
                  canStartFromTv
                    ? 'scale-[1.02] bg-buzz-green text-buzz-navy ring-4 ring-white hover:brightness-110'
                    : 'cursor-not-allowed bg-white/15 text-white/55'
                }`}
              >
                {canStartFromTv ? 'Lancer la partie' : 'En attente de joueurs'}
              </button>
            </div>
          );
        })()}

        {phase === 'ROUND_INTRO' && snapshot?.currentRound && (
          <div className="tv-phase-card flex flex-col items-center rounded-3xl border-4 border-buzz-navy bg-gradient-to-br from-buzz-violet to-indigo-900 px-12 py-10 text-center shadow-cartoon">
            <span className="rounded-full bg-buzz-yellow px-4 py-1 text-sm font-black uppercase text-buzz-navy">
              Manche {snapshot.roundIndex + 1} / {snapshot.totalRounds}
            </span>
            <h1 className="cartoon-outline mt-4 text-pretty text-6xl font-black text-white">
              {formatFrenchTypography(snapshot.currentRound.name)}
            </h1>
            <p className="mt-3 max-w-xl text-pretty text-lg font-semibold text-white/90">
              {formatFrenchTypography(snapshot.currentRound.shortDescription)}
            </p>
          </div>
        )}

        {phase === 'THEME_SELECT' && snapshot?.themeSelection && (
          <div className="tv-phase-card flex w-full max-w-5xl flex-col gap-5">
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-4 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 px-6 py-4 shadow-cartoon">
              <div className="flex min-w-0 items-center gap-4">
                <CharacterAvatar
                  avatarId={snapshot.themeSelection.chooserAvatarId}
                  pose={snapshot.themeSelection.selectedCategory ? 'happy' : 'thinking'}
                  size={78}
                />
                <h2 className="cartoon-outline text-pretty text-3xl font-black text-white md:text-4xl">
                  {snapshot.themeSelection.selectedCategory ? (
                    <>
                      Thème :{' '}
                      <span className="text-buzz-yellow">
                        {formatFrenchTypography(snapshot.themeSelection.selectedCategory)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-buzz-yellow">
                        {snapshot.themeSelection.chooserName}
                      </span>{' '}
                      choisit le thème !
                    </>
                  )}
                </h2>
              </div>

              <div
                className={`h-24 w-24 shrink-0 transition-opacity duration-300 ${
                  snapshot.themeSelection.selectedCategory
                    ? 'pointer-events-none invisible opacity-0'
                    : 'visible opacity-100'
                }`}
              >
                <CircularTimer
                  phaseEndsAt={snapshot.phaseEndsAt}
                  phaseStartedAt={snapshot.phaseStartedAt}
                  paused={snapshot.hostControls.paused}
                  remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {snapshot.themeSelection.categories.map((category, idx) => {
                const style = CHOICE_STYLES[idx] ?? CHOICE_STYLES[0];
                const selectedCat = snapshot.themeSelection?.selectedCategory ?? null;
                const isPicked = selectedCat === category;
                const dimClass =
                  selectedCat && !isPicked
                    ? 'opacity-30 grayscale-[40%]'
                    : isPicked
                      ? 'scale-[1.03] ring-4 ring-white'
                      : '';
                return (
                  <div
                    key={category}
                    className={`flex items-center justify-center rounded-2xl border-4 border-buzz-navy px-6 py-7 text-center shadow-cartoon transition-all duration-300 ${style.bg} ${style.text} ${dimClass}`}
                  >
                    <span className="text-pretty text-2xl font-black leading-tight md:text-3xl">
                      {formatFrenchTypography(category)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(phase === 'QUESTION_READING' || phase === 'ANSWERING' || phase === 'REVEAL') &&
          snapshot?.currentQuestion && (
            <div className="tv-phase-card flex h-full w-full max-w-6xl flex-col justify-center gap-5 py-2">
              <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_6rem] items-center gap-4 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 px-6 py-5 shadow-cartoon">
                <div className="min-w-0">
                  <h2 className="text-pretty text-2xl font-black leading-snug md:text-3xl lg:text-4xl">
                    {formatFrenchTypography(snapshot.currentQuestion.textScreen)}
                  </h2>
                </div>

                {/* Emplacement permanent (animation de lecture puis chrono, zéro layout shift) */}
                <div
                  className={`h-24 w-24 shrink-0 transition-opacity duration-300 ${
                    phase !== 'REVEAL'
                      ? 'visible opacity-100'
                      : 'pointer-events-none invisible opacity-0'
                  }`}
                  aria-hidden={phase === 'REVEAL'}
                >
                  {phase === 'QUESTION_READING' ? (
                    <div
                      className={`flex h-24 w-24 items-center justify-center gap-1.5 rounded-full border-4 border-buzz-navy bg-buzz-surface shadow-cartoon ${
                        snapshot.hostControls.paused ? 'opacity-60' : 'ring-4 ring-buzz-cyan/40'
                      }`}
                      aria-label="Lecture en cours"
                    >
                      {[0, 0.12, 0.24, 0.12, 0].map((delay, barIdx) => (
                        <span
                          key={barIdx}
                          className={`h-10 w-2 rounded-full ${
                            barIdx % 2 === 0 ? 'bg-buzz-cyan' : 'bg-buzz-yellow'
                          } ${snapshot.hostControls.paused ? '' : 'eq-bar'}`}
                          style={
                            snapshot.hostControls.paused
                              ? { transform: 'scaleY(0.35)' }
                              : { animationDelay: `${delay}s` }
                          }
                        />
                      ))}
                    </div>
                  ) : (
                    <CircularTimer
                      phaseEndsAt={snapshot.phaseEndsAt}
                      phaseStartedAt={snapshot.phaseStartedAt}
                      paused={snapshot.hostControls.paused}
                      remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
                      playTicks={phase === 'ANSWERING'}
                    />
                  )}
                </div>
              </div>

              {/* Grille façon Buzz! : 4 réponses verticales à gauche + joueurs classés à droite */}
              <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_minmax(17rem,0.85fr)] items-center gap-8 lg:gap-12">
                <div className="flex flex-col justify-center gap-3.5">
                  {snapshot.currentQuestion.choices.map((choice, idx) => {
                    const style = CHOICE_STYLES[idx] ?? CHOICE_STYLES[0];
                    const isReveal = phase === 'REVEAL' && snapshot.reveal !== null;
                    const isCorrect = isReveal && snapshot.reveal?.correctIndex === idx;
                    const voteCount = isReveal ? (snapshot.reveal?.choiceCounts[idx] ?? 0) : 0;

                    const dimClass =
                      phase === 'QUESTION_READING'
                        ? 'opacity-35 scale-[0.98]'
                        : isReveal && !isCorrect
                          ? 'opacity-35 grayscale-[40%]'
                          : isReveal && isCorrect
                            ? 'ring-4 ring-white scale-[1.02]'
                            : '';

                    return (
                      <div
                        key={style.key}
                        className={`relative flex items-center gap-4 rounded-2xl border-4 border-buzz-navy px-5 py-4 shadow-cartoon transition-all duration-300 ${style.bg} ${style.text} ${dimClass}`}
                      >
                        <span className="flex-1 text-pretty text-lg font-black leading-tight md:text-2xl">
                          {phase === 'QUESTION_READING' ? '• • •' : formatFrenchTypography(choice)}
                        </span>
                        {isReveal && (
                          <span className="rounded-xl bg-buzz-navy px-3 py-1 text-sm font-black text-white">
                            {isCorrect ? '✓ ' : ''}
                            {voteCount} vote{voteCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const playerCount = rankedPlayers.length;
                  const gapClass =
                    playerCount <= 4 ? 'gap-3' : playerCount <= 6 ? 'gap-2' : 'gap-1.5';
                  const padClass =
                    playerCount <= 4
                      ? 'px-4 py-2'
                      : playerCount <= 6
                        ? 'px-3.5 py-1.5'
                        : 'px-3 py-1';
                  const avatarSize = playerCount <= 4 ? 56 : playerCount <= 6 ? 46 : 38;
                  const nameClass =
                    playerCount <= 4
                      ? 'text-base md:text-lg'
                      : playerCount <= 6
                        ? 'text-sm md:text-base'
                        : 'text-xs md:text-sm';
                  const scoreClass =
                    playerCount <= 4
                      ? 'text-lg md:text-xl'
                      : playerCount <= 6
                        ? 'text-base md:text-lg'
                        : 'text-sm md:text-base';

                  return (
                    <div className={`relative flex flex-col justify-center ${gapClass}`}>
                      {rankedPlayers.map((player) => {
                        const buzzerGlow =
                          phase === 'ANSWERING' && player.hasAnswered
                            ? 'bg-buzz-green shadow-[0_0_14px_#06D6A0]'
                            : phase === 'REVEAL' && player.lastPointsDelta > 0
                              ? 'bg-buzz-green shadow-[0_0_16px_#06D6A0]'
                              : phase === 'REVEAL'
                                ? 'bg-buzz-coral'
                                : 'bg-white/25';

                        return (
                          <div
                            key={player.playerId}
                            ref={(el) => {
                              if (el) {
                                rankedCardElsRef.current.set(player.playerId, el);
                              } else {
                                rankedCardElsRef.current.delete(player.playerId);
                              }
                            }}
                            className={`flex items-center justify-between gap-3 rounded-2xl border-4 border-buzz-navy bg-buzz-surface/95 shadow-cartoon ${padClass} ${
                              player.connected ? '' : 'opacity-45 grayscale'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`h-3 w-3 shrink-0 rounded-full border border-buzz-navy transition ${buzzerGlow}`}
                                />
                                <span className={`truncate font-black text-white ${nameClass}`}>
                                  {player.name}
                                </span>
                                {player.streak >= 2 && (
                                  <span className="shrink-0 rounded-full border border-buzz-navy bg-buzz-yellow px-1.5 py-0.5 text-[10px] font-black leading-none text-buzz-navy">
                                    🔥 {player.streak}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 pl-5">
                                <span className={`font-black leading-none text-buzz-yellow ${scoreClass}`}>
                                  {player.score}
                                </span>
                                {phase === 'REVEAL' && (
                                  <span
                                    className={`rounded-full border border-buzz-navy px-2 py-0.5 text-[11px] font-black leading-none ${
                                      player.lastPointsDelta > 0
                                        ? 'bg-buzz-green text-buzz-navy'
                                        : 'bg-buzz-coral text-white'
                                    }`}
                                  >
                                    {player.lastPointsDelta > 0 ? `+${player.lastPointsDelta}` : '0'}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div
                              className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-buzz-navy p-0.5"
                              style={{ backgroundColor: player.podiumColor }}
                            >
                              <CharacterAvatar
                                avatarId={player.avatarId}
                                pose={player.pose}
                                effects={player.activeEffects}
                                size={avatarSize}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

        {phase === 'SCOREBOARD' && (
          <div className="tv-phase-card w-full max-w-3xl rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
            <h2 className="cartoon-outline text-center text-4xl font-black text-buzz-yellow">
              Classement intermédiaire
            </h2>
            <div className="mt-5 space-y-2.5">
              {rankedPlayers.map((player) => (
                <div
                  key={player.playerId}
                  className="flex items-center gap-4 rounded-2xl border-2 border-white/15 bg-black/30 px-4 py-2.5"
                >
                  <span className="w-10 text-center text-2xl font-black text-buzz-cyan">
                    #{player.rank}
                  </span>
                  <CharacterAvatar
                    avatarId={player.avatarId}
                    pose={player.rank === 1 ? 'happy' : 'idle'}
                    size={52}
                    animated={false}
                  />
                  <span className="flex-1 text-xl font-black">{player.name}</span>
                  <span className="rounded-xl bg-buzz-yellow px-4 py-1.5 text-xl font-black text-buzz-navy">
                    {player.score} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {phase === 'PODIUM_FINAL' && (
          <div className="tv-phase-card flex w-full max-w-5xl flex-col items-center gap-5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
            <h1 className="cartoon-outline text-center text-5xl font-black text-buzz-yellow">
              🏆 Podium Final 🏆
            </h1>

            <div className="flex w-full items-end justify-center gap-4 pt-4">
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
                    <div key={player.playerId} className="flex w-44 flex-col items-center">
                      <CharacterAvatar
                        avatarId={player.avatarId}
                        pose={isFirst ? 'happy' : 'idle'}
                        effects={isFirst ? ['crown'] : []}
                        size={isFirst ? 104 : 84}
                      />
                      <span className="mt-1 truncate text-lg font-black">{player.name}</span>
                      <div
                        className={`mt-2 flex w-full flex-col items-center justify-center rounded-t-2xl border-4 border-b-0 border-buzz-navy shadow-cartoon ${heightClass} ${barColor}`}
                      >
                        <span className="text-3xl">{medal}</span>
                        <span className="text-xl font-black">{player.score} pts</span>
                      </div>
                    </div>
                  );
                })}
            </div>

            {snapshot && snapshot.awards.length > 0 && (
              <div className="grid w-full gap-3 sm:grid-cols-3">
                {snapshot.awards.map((award) => (
                  <div
                    key={award.id}
                    className="flex items-center gap-3 rounded-2xl border-2 border-buzz-yellow/40 bg-black/30 p-3"
                  >
                    <CharacterAvatar avatarId={award.avatarId} pose="happy" size={48} animated={false} />
                    <div className="min-w-0">
                      <div className="text-xs font-black uppercase text-buzz-yellow">
                        {award.title}
                      </div>
                      <div className="truncate font-black">{award.playerName}</div>
                      <div className="text-xs font-bold text-buzz-cyan">{award.valueLabel}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={connection.resetGame}
                className={`rounded-2xl border-4 border-buzz-navy bg-buzz-green px-6 py-2.5 text-lg font-black text-buzz-navy shadow-cartoon hover:brightness-110 ${
                  snapshot?.menuState.focusIndex === 0 ? 'scale-105 ring-4 ring-white' : ''
                }`}
              >
                Nouvelle partie
              </button>
              <button
                type="button"
                onClick={() => connection.selectMenuView({ returnHome: true })}
                className={`rounded-2xl border-4 border-buzz-navy bg-buzz-yellow px-6 py-2.5 text-lg font-black text-buzz-navy shadow-cartoon hover:brightness-110 ${
                  snapshot?.menuState.focusIndex === 1 ? 'scale-105 ring-4 ring-white' : ''
                }`}
              >
                Menu principal
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Rangée des pupitres joueurs (masquée dans HOME_MENU, pendant les questions et pendant le choix du type de partie) */}
      {phase !== 'HOME_MENU' &&
        phaseGroup !== 'QUESTION_STAGE' &&
        !(phase === 'LOBBY' && snapshot?.menuState.lobbyStep === 'SELECT_PRESET') && (
      <footer className="relative z-10 px-4 pb-3 pt-2 md:px-16 xl:px-24">
        {players.length > 0 ? (
          <div className={`grid gap-2.5 md:gap-3 ${gridColsClass}`}>
            {players.map((player) => {
              const accent = player.podiumColor;
              const buzzerGlow =
                phase === 'ANSWERING' && player.hasAnswered
                  ? 'bg-buzz-green shadow-[0_0_16px_#06D6A0]'
                  : phase === 'REVEAL' && player.lastPointsDelta > 0
                    ? 'bg-buzz-green shadow-[0_0_18px_#06D6A0]'
                    : phase === 'REVEAL'
                      ? 'bg-buzz-coral'
                      : 'bg-white/25';

              return (
                <div
                  key={player.playerId}
                  className={`relative flex flex-col items-center rounded-t-2xl border-4 border-b-0 border-buzz-navy bg-buzz-surface/95 px-2 pb-2 pt-3 shadow-cartoon transition ${
                    player.connected ? '' : 'opacity-45 grayscale'
                  }`}
                >
                  {/* Bulle delta points en REVEAL */}
                  {phase === 'REVEAL' && (
                    <span
                      className={`absolute -top-3 right-2 rounded-full border-2 border-buzz-navy px-2 py-0.5 text-xs font-black shadow ${
                        player.lastPointsDelta > 0
                          ? 'bg-buzz-green text-buzz-navy'
                          : 'bg-buzz-coral text-white'
                      }`}
                    >
                      {player.lastPointsDelta > 0 ? `+${player.lastPointsDelta}` : '0'}
                    </span>
                  )}

                  {/* Badge hôte dans le LOBBY */}
                  {phase === 'LOBBY' && player.isHost && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-buzz-navy bg-buzz-yellow px-2 py-0.5 text-[10px] font-black uppercase text-buzz-navy shadow">
                      Hôte
                    </span>
                  )}

                  {/* Badge série */}
                  {player.streak >= 2 && (
                    <span className="absolute -top-3 left-2 rounded-full border-2 border-buzz-navy bg-buzz-yellow px-1.5 py-0.5 text-[10px] font-black text-buzz-navy">
                      🔥 {player.streak}
                    </span>
                  )}

                  <CharacterAvatar
                    avatarId={player.avatarId}
                    pose={player.pose}
                    effects={player.activeEffects}
                    size={isCompactDesks ? 54 : 74}
                  />

                  {/* Buzzer sur le dessus du pupitre */}
                  <div
                    className={`mt-1 h-2.5 w-10 rounded-full border-2 border-buzz-navy transition ${buzzerGlow}`}
                  />

                  {/* Plaque nom + score */}
                  <div
                    className="mt-1.5 w-full rounded-xl border-2 border-buzz-navy px-2 py-1 text-center"
                    style={{ backgroundColor: accent }}
                  >
                    <div className="truncate text-xs font-black text-buzz-navy md:text-sm">
                      {player.isHost ? '★ ' : ''}
                      {player.name}
                    </div>
                  </div>
                  <div className="mt-0.5 text-sm font-black text-buzz-yellow md:text-lg">
                    {player.score}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex justify-center pb-2">
            <span className="rounded-full bg-black/30 px-4 py-1 text-xs font-semibold text-white/60">
              En attente de joueurs sur /play…
            </span>
          </div>
        )}
      </footer>
      )}

      {/* Overlay Pause centré pendant une partie */}
      {snapshot?.hostControls.paused &&
        phase !== 'HOME_MENU' &&
        phase !== 'LOBBY' &&
        phase !== 'PODIUM_FINAL' && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-4 rounded-3xl border-4 border-buzz-yellow bg-buzz-surface/95 px-12 py-8 text-center shadow-cartoon">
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

      {/* Modal QR Code d'appairage */}
      {snapshot?.menuState.qrModalOpen && (phase === 'HOME_MENU' || phase === 'LOBBY') && (
        <QrPairingModal networkInfo={networkInfo} controllers={connectedControllers} />
      )}
    </div>
  );
}
