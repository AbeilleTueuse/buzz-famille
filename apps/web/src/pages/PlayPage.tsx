import { FitText } from '../components/TvChoice';
import { WAGER_AMOUNTS, type GameStateSnapshot, type Wager } from '@buzz/shared';
import { BuzzCountdownTimer } from '../components/BuzzCountdownTimer';
import { CHOICE_STYLES } from '../components/choiceLabels';
import { useRoulette } from '../lib/useRoulette';
import { POINT_STEALER_CONFIG, formatFrenchTypography, type PlayerProfile } from '@buzz/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { ProfileIdentifyView } from '../components/ProfileIdentifyView';
import { RemoteControllerView } from '../components/RemoteControllerView';
import { JoinPodiumView, WaitingHostView } from '../components/WaitingHostView';
import { resolvePlayBackAction, type PlayBackContext } from '../lib/playBackNavigation';
import { readRememberedPlayerId, useSocketConnection } from '../lib/socket';
import { useFullscreen } from '../lib/useFullscreen';
import { useScreenWakeLock } from '../hooks/useScreenWakeLock';

const BUZZER_BUTTONS = CHOICE_STYLES.map((choice, idx) => ({
  ...choice,
  idx,
  text: 'text-white',
}));

function StakePicker({
  snapshot,
  id,
  choose,
}: {
  snapshot: GameStateSnapshot;
  id: string;
  choose: (amount: Wager, questionId: string) => void;
}) {
  const state = snapshot.roundState,
    question = snapshot.currentQuestion;
  if (state?.kind !== 'high-stakes' || !question) return null;
  return (
    <div className="flex w-full shrink-0 items-center gap-2 font-black">
      Mise
      {WAGER_AMOUNTS.map((amount) => (
        <button
          type="button"
          key={amount}
          aria-pressed={state.wagers[id] === amount}
          disabled={snapshot.hostControls.paused}
          className="flex-1 rounded-xl border-2 border-white/60 bg-buzz-navy py-3 aria-pressed:bg-buzz-yellow aria-pressed:text-buzz-navy"
          onClick={() => choose(amount, question.id)}
        >
          {amount}
        </button>
      ))}
    </div>
  );
}
export function PlayPage() {
  useScreenWakeLock(true);
  const fullscreen = useFullscreen();
  const connection = useSocketConnection('player');

  const [existingProfiles, setExistingProfiles] = useState<PlayerProfile[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [localChoiceIndex, setLocalChoiceIndex] = useState<number | null>(null);
  const [localActionTargetId, setLocalActionTargetId] = useState<string | null>(null);
  const [actionSecondsLeft, setActionSecondsLeft] = useState<number | null>(null);
  const [showPauseMenu, setShowPauseMenu] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [hostPromotedToast, setHostPromotedToast] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showFullscreenTip, setShowFullscreenTip] = useState(false);
  const [showDisconnectedOverlay, setShowDisconnectedOverlay] = useState(false);
  const [ps4PowerAvailable, setPs4PowerAvailable] = useState(false);
  const [powerModalStep, setPowerModalStep] = useState<
    'closed' | 'confirm1' | 'confirm2' | 'sending' | 'sent' | 'error'
  >('closed');
  const [powerErrorMsg, setPowerErrorMsg] = useState<string | null>(null);
  const wasReadyRef = useRef(false);
  const prevIsHostRef = useRef(false);
  const isLeavingRef = useRef(false);
  const showLeaveConfirmRef = useRef(false);
  const lastVibratedActionKeyRef = useRef<string | null>(null);

  const snapshot = connection.gameState;
  const bomb = snapshot?.roundState?.kind === 'pass-the-bomb' ? snapshot.roundState : null;
  const holderName = snapshot?.players.find((p) => p.playerId === bomb?.holderId)?.name;
  const cursor = useRoulette(snapshot);
  const phase = snapshot?.phase ?? 'HOME_MENU';
  const myController = useMemo(
    () => snapshot?.connectedControllers.find((c) => c.deviceId === connection.deviceId) ?? null,
    [snapshot?.connectedControllers, connection.deviceId],
  );

  // Joueur assis sur un pupitre correspondant à cette manette
  const me = useMemo(() => {
    if (!snapshot) {
      return null;
    }
    if (myController?.playerId) {
      return snapshot.players.find((p) => p.playerId === myController.playerId) ?? null;
    }
    if (connection.session) {
      return snapshot.players.find((p) => p.playerId === connection.session?.playerId) ?? null;
    }
    return null;
  }, [snapshot, myController?.playerId, connection.session]);

  const isControllerReady = myController?.status === 'ready';
  const isHostController = Boolean(myController?.isHost);
  const isHost = Boolean(isHostController || (!snapshot?.hostControllerId && me?.isHost));

  // Notification fluide lorsqu'un joueur non-hôte devient automatiquement le nouvel hôte
  useEffect(() => {
    const promoted =
      wasReadyRef.current && isControllerReady && !prevIsHostRef.current && isHostController;
    wasReadyRef.current = isControllerReady;
    prevIsHostRef.current = isHostController;
    if (!promoted) {
      return;
    }
    navigator.vibrate?.([25, 40, 25]);
    setHostPromotedToast(true);
    const timer = window.setTimeout(() => setHostPromotedToast(false), 3500);
    return () => window.clearTimeout(timer);
  }, [isControllerReady, isHostController]);

  const rememberedProfile = useMemo(() => {
    const candidateId = myController?.playerId ?? readRememberedPlayerId();
    if (!candidateId) {
      return null;
    }
    return existingProfiles.find((p) => p.id === candidateId) ?? null;
  }, [myController?.playerId, existingProfiles]);

  // Verrouille le scroll global, le pull-to-refresh et le double-tap zoom uniquement sur /play
  useEffect(() => {
    document.documentElement.classList.add('play-viewport-locked');
    document.body.classList.add('play-viewport-locked');
    return () => {
      document.documentElement.classList.remove('play-viewport-locked');
      document.body.classList.remove('play-viewport-locked');
    };
  }, []);

  // Charge les profils familiaux existants
  useEffect(() => {
    let active = true;
    const loadProfiles = async (): Promise<void> => {
      try {
        const res = await fetch('/api/players');
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as { players: PlayerProfile[] };
        if (active) {
          setExistingProfiles(data.players);
          setProfilesLoaded(true);
        }
      } catch {
        if (active) {
          setProfilesLoaded(true);
        }
      }
    };
    void loadProfiles();
    return () => {
      active = false;
    };
  }, [snapshot?.menuState.familyRevision, isControllerReady]);

  // Reset du choix verrouillé à chaque nouvelle question
  useEffect(() => {
    setLocalChoiceIndex(null);
  }, [snapshot?.currentQuestion?.id, bomb?.turnId]);

  // Réarmer une saisie locale jamais confirmée si le réseau coupe pendant le tap.
  useEffect(() => {
    if (connection.status !== 'connected' || snapshot?.hostControls.paused) {
      if (!me?.hasAnswered) setLocalChoiceIndex(null);
      if (!snapshot?.actionPhase?.resolvedTargetId) setLocalActionTargetId(null);
    }
  }, [
    connection.status,
    snapshot?.hostControls.paused,
    me?.hasAnswered,
    snapshot?.actionPhase?.resolvedTargetId,
  ]);
  // Reset du choix d'action à chaque nouvelle phase d'action ou résolution
  useEffect(() => {
    setLocalActionTargetId(null);
  }, [phase, snapshot?.phaseStartedAt, snapshot?.actionPhase?.resolvedTargetId]);

  // Vibration d'alerte lorsque le joueur devient acteur d'une action spéciale
  useEffect(() => {
    const ap = phase === 'ACTION_PHASE' ? snapshot?.actionPhase : null;
    if (!ap || ap.resolvedTargetId !== null || !me || me.playerId !== ap.actorPlayerId) {
      if (phase !== 'ACTION_PHASE') {
        lastVibratedActionKeyRef.current = null;
      }
      return;
    }
    const actionKey = `${snapshot?.roundIndex ?? 0}-${snapshot?.questionIndex ?? 0}-${ap.actorPlayerId}`;
    if (lastVibratedActionKeyRef.current !== actionKey) {
      lastVibratedActionKeyRef.current = actionKey;
      navigator.vibrate?.([45, 70, 45]);
    }
  }, [phase, snapshot?.actionPhase, snapshot?.roundIndex, snapshot?.questionIndex, me]);

  // Compte à rebours live pendant la phase d'action
  useEffect(() => {
    const ap = phase === 'ACTION_PHASE' ? snapshot?.actionPhase : null;
    if (!ap || ap.resolvedTargetId !== null) {
      setActionSecondsLeft(null);
      return;
    }
    const receivedAt = performance.now();
    const updateCountdown = (): void => {
      if (snapshot?.hostControls.paused) {
        setActionSecondsLeft(Math.ceil((snapshot.remainingMsWhenPaused ?? 0) / 1000));
        return;
      }
      if (snapshot?.phaseEndsAt) {
        setActionSecondsLeft(
          Math.max(
            0,
            Math.ceil(
              (snapshot.phaseEndsAt - snapshot.serverTimestamp - (performance.now() - receivedAt)) /
                1000,
            ),
          ),
        );
        return;
      }
      setActionSecondsLeft(null);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 250);
    return () => window.clearInterval(timer);
  }, [
    phase,
    snapshot?.actionPhase,
    snapshot?.serverTimestamp,
    snapshot?.phaseEndsAt,
    snapshot?.hostControls.paused,
    snapshot?.remainingMsWhenPaused,
  ]);

  // Ferme l'édition locale quand la partie démarre et le menu pause hors partie active
  useEffect(() => {
    if (phase !== 'HOME_MENU' && phase !== 'LOBBY' && phase !== 'PODIUM_FINAL') {
      setEditingProfile(false);
    } else {
      setShowPauseMenu(false);
      setConfirmQuit(false);
    }
  }, [phase]);

  const handleIdentify = (payload: {
    playerId?: string;
    name?: string;
    avatarId?: string;
    buzzerSoundId?: import('@buzz/shared').BuzzerSoundId | null;
  }): void => {
    connection.identifyController(payload);
    setEditingProfile(false);
  };

  const handleAnswer = (choiceIndex: number): void => {
    if (
      connection.status !== 'connected' ||
      snapshot?.hostControls.paused ||
      localChoiceIndex !== null ||
      me?.hasAnswered ||
      phase !== 'ANSWERING'
    ) {
      return;
    }
    navigator.vibrate?.(35);
    setLocalChoiceIndex(choiceIndex);
    connection.submitAnswer(choiceIndex, bomb?.turnId);
  };

  const handleActionTarget = (targetPlayerId: string): void => {
    if (
      localActionTargetId !== null ||
      snapshot?.hostControls.paused ||
      phase !== 'ACTION_PHASE' ||
      !snapshot?.actionPhase ||
      snapshot.actionPhase.resolvedTargetId !== null
    ) {
      return;
    }
    navigator.vibrate?.(40);
    setLocalActionTargetId(targetPlayerId);
    connection.submitAction(snapshot.actionPhase.rouletteTargets ? undefined : targetPlayerId);
  };

  const myRevealResult =
    phase === 'REVEAL' && me
      ? (snapshot?.reveal?.playerResults.find((r) => r.playerId === me.playerId) ?? null)
      : null;

  const myTower =
    snapshot?.roundState?.kind === 'final-countdown' && me
      ? (snapshot.roundState.towers.find((t) => t.playerId === me.playerId) ?? null)
      : null;
  const isEliminatedInSprint =
    myTower?.status === 'eliminated' &&
    (phase === 'QUESTION_READING' || phase === 'ANSWERING' || phase === 'REVEAL');

  const pieRoundState = snapshot?.roundState?.kind === 'pie-fight' ? snapshot.roundState : null;
  const myPieState =
    pieRoundState && me
      ? (pieRoundState.players.find((p) => p.playerId === me.playerId) ?? null)
      : null;
  const isEliminatedInPie =
    myPieState?.status === 'eliminated' &&
    (phase === 'QUESTION_READING' ||
      phase === 'ANSWERING' ||
      phase === 'REVEAL' ||
      (phase === 'ACTION_PHASE' && snapshot?.actionPhase?.resolvedTargetId !== me?.playerId));

  const isRemoteMode =
    phase === 'HOME_MENU' ||
    Boolean(snapshot?.menuState.qrModalOpen) ||
    phase === 'LOBBY' ||
    phase === 'PODIUM_FINAL';

  const isActiveGameMode = !isRemoteMode;
  const tvClientsCount = snapshot?.connectedClients.tv ?? 0;

  // Vérifie si un agent d'extinction PS4 Linux est joignable (masqué automatiquement sur PC)
  useEffect(() => {
    if (!isHostController || !isRemoteMode || connection.status !== 'connected') {
      setPs4PowerAvailable(false);
      return;
    }
    let active = true;
    const checkPower = async (): Promise<void> => {
      try {
        const res = await fetch('/api/system/power-status');
        if (!res.ok) {
          if (active) setPs4PowerAvailable(false);
          return;
        }
        const data = (await res.json()) as { available?: boolean };
        if (active) {
          setPs4PowerAvailable(Boolean(data.available));
        }
      } catch {
        if (active) setPs4PowerAvailable(false);
      }
    };
    void checkPower();
    return () => {
      active = false;
    };
  }, [isHostController, isRemoteMode, connection.status, tvClientsCount]);

  const handleConfirmPs4Poweroff = async (): Promise<void> => {
    navigator.vibrate?.([30, 40, 30]);
    setPowerModalStep('sending');
    setPowerErrorMsg(null);
    try {
      const res = await fetch('/api/system/poweroff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: connection.deviceId ?? undefined }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setPowerErrorMsg(data?.message ?? 'Impossible d’éteindre la PS4.');
        setPowerModalStep('error');
        return;
      }
      setPowerModalStep('sent');
    } catch {
      setPowerErrorMsg('Erreur réseau : impossible de joindre le serveur.');
      setPowerModalStep('error');
    }
  };
  useEffect(() => {
    if (connection.status === 'connected') {
      setShowDisconnectedOverlay(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowDisconnectedOverlay(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [connection.status]);

  const readyControllersCount =
    snapshot?.connectedControllers.filter((c) => c.status === 'ready').length ?? 0;

  const currentViewLabel = snapshot?.menuState.qrModalOpen
    ? 'QR Code'
    : phase === 'HOME_MENU'
      ? snapshot?.menuState.activeView === 'FAMILY'
        ? 'Famille'
        : snapshot?.menuState.activeView === 'TROPHIES'
          ? 'Statistiques'
          : snapshot?.menuState.activeView === 'SETTINGS'
            ? 'Paramètres'
            : 'Accueil'
      : phase === 'LOBBY'
        ? snapshot?.menuState.lobbyStep === 'SELECT_PRESET'
          ? 'Type de partie'
          : snapshot?.menuState.lobbyStep === 'CUSTOM_ROUNDS'
            ? 'Choix des manches'
            : 'Salon'
        : phase === 'PODIUM_FINAL'
          ? 'Podium'
          : 'En jeu';

  const canGoBackOnRemote =
    Boolean(snapshot) &&
    (Boolean(snapshot?.menuState.qrModalOpen) ||
      !(phase === 'HOME_MENU' && snapshot?.menuState.activeView === 'HOME'));

  const showIdentifyScreen = !isControllerReady || editingProfile;

  const ensureHistoryGuard = (): void => {
    const currentState = window.history.state as { buzzPlayGuard?: boolean } | null;
    if (currentState?.buzzPlayGuard === true) {
      return;
    }
    const nextState = { ...(currentState ?? {}), buzzPlayGuard: true };
    window.history.pushState(nextState, '', window.location.href);
  };

  const backContextRef = useRef<{
    ctx: PlayBackContext;
    navigateMenu: typeof connection.navigateMenu;
    toggleLobbySeat: typeof connection.toggleLobbySeat;
  }>({
    ctx: {
      showFullscreenTip: false,
      showPauseMenu: false,
      confirmQuit: false,
      showIdentifyScreen: true,
      editingProfile: false,
      isControllerReady: false,
      isRemoteMode: true,
      isHostController: false,
      phase: 'HOME_MENU',
      lobbyStep: 'SELECT_PRESET',
      qrModalOpen: false,
      isSeated: false,
      canGoBackOnRemote: false,
      readyControllersCount: 0,
    },
    navigateMenu: connection.navigateMenu,
    toggleLobbySeat: connection.toggleLobbySeat,
  });

  backContextRef.current = {
    ctx: {
      showFullscreenTip,
      showPauseMenu,
      confirmQuit,
      showIdentifyScreen,
      editingProfile,
      isControllerReady,
      isRemoteMode,
      isHostController,
      phase,
      lobbyStep: snapshot?.menuState.lobbyStep ?? 'SELECT_PRESET',
      qrModalOpen: Boolean(snapshot?.menuState.qrModalOpen),
      isSeated: Boolean(me),
      canGoBackOnRemote,
      readyControllersCount,
    },
    navigateMenu: connection.navigateMenu,
    toggleLobbySeat: connection.toggleLobbySeat,
  };

  showLeaveConfirmRef.current = showLeaveConfirm;

  // Intercepte le bouton retour matériel du téléphone + avertissement avant de quitter la page
  useEffect(() => {
    ensureHistoryGuard();

    const onPointerDown = (): void => {
      if (!showLeaveConfirmRef.current && !isLeavingRef.current) {
        ensureHistoryGuard();
      }
    };

    const onPopState = (): void => {
      if (isLeavingRef.current || showLeaveConfirmRef.current) {
        return;
      }

      const { ctx, navigateMenu, toggleLobbySeat } = backContextRef.current;
      const action = resolvePlayBackAction(ctx);

      if (action === 'confirm_leave') {
        navigator.vibrate?.(15);
        setShowLeaveConfirm(true);
        return;
      }

      ensureHistoryGuard();
      navigator.vibrate?.(15);

      switch (action) {
        case 'close_fullscreen_tip':
          setShowFullscreenTip(false);
          break;
        case 'cancel_quit_confirm':
          setConfirmQuit(false);
          break;
        case 'close_pause_menu':
          setShowPauseMenu(false);
          break;
        case 'cancel_profile_edit':
          setEditingProfile(false);
          break;
        case 'navigate_back':
          navigateMenu('back');
          break;
        case 'unseat_lobby':
          toggleLobbySeat(false);
          break;
      }
    };

    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (isLeavingRef.current) {
        return;
      }
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  const handleToggleFullscreen = async (): Promise<void> => {
    navigator.vibrate?.(15);
    const ok = await fullscreen.toggleFullscreen();
    if (!ok && !fullscreen.isSupported) {
      setShowFullscreenTip(true);
    }
  };

  const handleStayOnPage = (): void => {
    navigator.vibrate?.(15);
    setShowLeaveConfirm(false);
    ensureHistoryGuard();
  };

  const handleLeavePage = (): void => {
    navigator.vibrate?.(25);
    isLeavingRef.current = true;
    setShowLeaveConfirm(false);
    window.history.back();
    window.setTimeout(() => {
      window.close();
    }, 120);
  };

  return (
    <main className="play-safe-area fixed inset-0 mx-auto flex h-dvh w-full max-w-md flex-col gap-2.5 overflow-hidden overscroll-none">
      {/* En-tête compacte mobile */}
      <header className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-white/15 bg-buzz-surface/90 px-3 py-1.5 shadow-cartoon">
        <div className="flex min-w-0 items-center gap-2">
          {isControllerReady && !showIdentifyScreen && isRemoteMode ? (
            <button
              type="button"
              onClick={() => {
                navigator.vibrate?.(15);
                setEditingProfile(true);
              }}
              aria-label="Changer de profil ou modifier mon avatar"
              className="flex min-w-0 items-center gap-2 rounded-xl pr-2 text-left transition hover:bg-white/10"
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-buzz-navy"
                style={{ backgroundColor: myController?.color ?? '#00C2FF' }}
              >
                <CharacterAvatar
                  avatarId={myController?.avatarId ?? 'char-1'}
                  size={30}
                  animated={false}
                />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5 text-sm font-black">
                  <span className="truncate">
                    {myController?.playerName ?? myController?.label}
                  </span>
                  {isHostController && (
                    <span className="shrink-0 rounded-full bg-buzz-yellow px-1.5 py-0.5 text-[9px] font-black uppercase text-buzz-navy">
                      Hôte
                    </span>
                  )}
                </div>
                <div className="truncate text-[10px] font-bold uppercase text-buzz-cyan">
                  {currentViewLabel}
                </div>
              </div>
            </button>
          ) : me && isActiveGameMode ? (
            <>
              <CharacterAvatar avatarId={me.avatarId} pose={me.pose} size={34} animated={false} />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-sm font-black">
                  {isHost ? '★ ' : ''}
                  {me.name}
                </div>
                <div className="text-[11px] font-bold text-buzz-yellow">
                  {me.score} pts · #{me.rank}
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              {myController && (
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-buzz-navy"
                  style={{ backgroundColor: myController.color }}
                />
              )}
              <div className="min-w-0 leading-tight">
                <div className="truncate text-sm font-black">Buzz Family</div>
                <div className="truncate text-[10px] font-bold uppercase text-buzz-cyan">
                  {showIdentifyScreen ? 'Identification' : currentViewLabel}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isHostController && isRemoteMode && ps4PowerAvailable && (
            <button
              type="button"
              onClick={() => {
                navigator.vibrate?.(20);
                setPowerErrorMsg(null);
                setPowerModalStep('confirm1');
              }}
              aria-label="Éteindre la PS4"
              title="Éteindre la PS4"
              className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-buzz-coral/60 bg-buzz-coral/20 text-buzz-coral transition hover:bg-buzz-coral/35 active:translate-y-0.5"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2v10" />
                <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
              </svg>
            </button>
          )}
          {snapshot && isActiveGameMode && (
            <button
              type="button"
              onClick={() => {
                navigator.vibrate?.(15);
                setConfirmQuit(false);
                setShowPauseMenu((v) => !v);
              }}
              className="rounded-xl border-2 border-white/25 bg-white/10 px-3 py-1 text-xs font-black uppercase text-white hover:bg-white/20"
            >
              Menu
            </button>
          )}
          {!fullscreen.isStandalone && (
            <button
              type="button"
              onClick={() => {
                void handleToggleFullscreen();
              }}
              aria-label={
                fullscreen.isFullscreen ? 'Quitter le plein écran' : 'Passer en plein écran'
              }
              title={fullscreen.isFullscreen ? 'Quitter le plein écran' : 'Passer en plein écran'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-white/20 bg-white/10 text-white transition hover:bg-white/20 active:translate-y-0.5"
            >
              {fullscreen.isFullscreen ? (
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9 4v5H4" />
                  <path d="M15 4v5h5" />
                  <path d="M9 20v-5H4" />
                  <path d="M15 20v-5h5" />
                </svg>
              ) : (
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 9V4h5" />
                  <path d="M20 9V4h-5" />
                  <path d="M4 15v5h5" />
                  <path d="M20 15v5h-5" />
                </svg>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Notification de promotion d'hôte */}
      {hostPromotedToast && (
        <div className="shrink-0 animate-bounce rounded-2xl border-2 border-buzz-navy bg-buzz-yellow px-3 py-1.5 text-center text-xs font-black text-buzz-navy shadow-cartoon">
          {formatFrenchTypography('Tu es maintenant l’hôte !')}
        </div>
      )}

      {/* Message d'erreur serveur */}
      {connection.lastError && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-buzz-coral bg-buzz-coral/25 px-3 py-1.5 text-xs font-bold text-white">
          <span className="min-w-0 flex-1 truncate">{connection.lastError.message}</span>
          <button
            type="button"
            onClick={connection.clearError}
            className="shrink-0 rounded bg-black/25 px-2 py-0.5"
          >
            OK
          </button>
        </div>
      )}

      {/* Modal de confirmation avant de quitter la page via le bouton retour */}
      {showLeaveConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={handleStayOnPage}
        >
          <div
            className="flex w-full max-w-sm flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-xl font-black uppercase text-buzz-yellow">
              {formatFrenchTypography('Quitter Buzz Family ?')}
            </h2>
            <p className="text-sm font-semibold text-white/80">
              {formatFrenchTypography(
                isActiveGameMode
                  ? 'Tu vas être déconnecté de la partie en cours.'
                  : 'Tu vas quitter la manette.',
              )}
            </p>
            <div className="mt-1 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleStayOnPage}
                className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-2.5 text-sm font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5"
              >
                Rester
              </button>
              <button
                type="button"
                onClick={handleLeavePage}
                className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
              >
                Quitter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal double confirmation d'extinction propre de la PS4 */}
      {powerModalStep !== 'closed' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => {
            if (powerModalStep !== 'sending') {
              setPowerModalStep('closed');
            }
          }}
        >
          <div
            className="flex w-full max-w-sm flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon"
            onClick={(e) => e.stopPropagation()}
          >
            {powerModalStep === 'confirm1' && (
              <>
                <h2 className="text-xl font-black uppercase text-buzz-yellow">
                  {formatFrenchTypography('Éteindre la console maintenant ?')}
                </h2>
                <p className="text-sm font-semibold text-white/80">
                  {formatFrenchTypography(
                    'Chrome se fermera proprement avant l’extinction complète de la PS4.',
                  )}
                </p>
                <div className="mt-1 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPowerModalStep('closed')}
                    className="rounded-2xl border-4 border-buzz-navy bg-white/15 py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.vibrate?.(25);
                      setPowerModalStep('confirm2');
                    }}
                    className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                  >
                    Éteindre la PS4
                  </button>
                </div>
              </>
            )}

            {powerModalStep === 'confirm2' && (
              <>
                <h2 className="text-xl font-black uppercase text-buzz-coral">
                  {formatFrenchTypography('Confirmer l’extinction ?')}
                </h2>
                <p className="text-sm font-semibold text-white/80">
                  {formatFrenchTypography('Cette action éteint immédiatement la PS4 Linux.')}
                </p>
                <div className="mt-1 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPowerModalStep('closed')}
                    className="rounded-2xl border-4 border-buzz-navy bg-white/15 py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleConfirmPs4Poweroff();
                    }}
                    className="rounded-2xl border-4 border-buzz-navy bg-red-600 py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                  >
                    Confirmer l’extinction
                  </button>
                </div>
              </>
            )}

            {powerModalStep === 'sending' && (
              <p className="py-4 text-base font-black text-buzz-yellow">
                {formatFrenchTypography('Envoi de l’ordre d’extinction…')}
              </p>
            )}

            {powerModalStep === 'sent' && (
              <>
                <h2 className="text-xl font-black uppercase text-buzz-green">
                  {formatFrenchTypography('Extinction lancée')}
                </h2>
                <p className="text-sm font-semibold text-white/80">
                  {formatFrenchTypography(
                    'La PS4 ferme Chrome et va s’éteindre dans quelques secondes.',
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setPowerModalStep('closed')}
                  className="mt-1 rounded-2xl border-4 border-buzz-navy bg-buzz-cyan py-2.5 text-sm font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5"
                >
                  Fermer
                </button>
              </>
            )}

            {powerModalStep === 'error' && (
              <>
                <h2 className="text-xl font-black uppercase text-buzz-coral">
                  {formatFrenchTypography('Extinction impossible')}
                </h2>
                <p className="text-sm font-semibold text-white/80">
                  {formatFrenchTypography(powerErrorMsg ?? 'PS4 injoignable.')}
                </p>
                <button
                  type="button"
                  onClick={() => setPowerModalStep('closed')}
                  className="mt-1 rounded-2xl border-4 border-buzz-navy bg-white/15 py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                >
                  Fermer
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Aide plein écran pour navigateurs mobiles sans Fullscreen API (ex. Safari iOS) */}
      {showFullscreenTip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowFullscreenTip(false)}
        >
          <div
            className="flex w-full max-w-sm flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-xl font-black uppercase text-buzz-yellow">
              {formatFrenchTypography('Plein écran')}
            </h2>
            <p className="text-sm font-semibold text-white/80">
              {formatFrenchTypography(
                'Sur iPhone, utilise le bouton Partager de Safari puis « Sur l’écran d’accueil » pour jouer en plein écran.',
              )}
            </p>
            <button
              type="button"
              onClick={() => setShowFullscreenTip(false)}
              className="mt-1 rounded-2xl border-4 border-buzz-navy bg-buzz-cyan py-2.5 text-sm font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5"
            >
              Compris
            </button>
          </div>
        </div>
      )}

      {/* Alerte visible en cas de perte de connexion prolongée (> 2 s) */}
      {showDisconnectedOverlay && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="disconnect-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm"
        >
          <div className="flex w-full max-w-sm flex-col items-center gap-3.5 rounded-3xl border-4 border-buzz-coral bg-buzz-surface p-6 text-center shadow-cartoon">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-coral/20 text-buzz-coral">
              <svg
                className="h-7 w-7"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="2" y1="2" x2="22" y2="22" />
                <path d="M8.5 16.5a5 5 0 0 1 7 0" />
                <path d="M2 8.82a15 15 0 0 1 4.17-2.65" />
                <path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" />
                <path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" />
                <path d="M5 12.859a10 10 0 0 1 5.17-2.69" />
                <line x1="12" y1="20" x2="12.01" y2="20" />
              </svg>
            </div>
            <h2 id="disconnect-title" className="text-xl font-black uppercase text-buzz-coral">
              Connexion perdue
            </h2>
            <p className="text-sm font-semibold text-white/80">
              {formatFrenchTypography(
                'Reconnexion automatique en cours… Si cela ne revient pas, recharge la page.',
              )}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-1 w-full rounded-2xl border-4 border-buzz-navy bg-buzz-yellow py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5"
            >
              Recharger la page
            </button>
          </div>
        </div>
      )}

      {/* Menu pause universel en partie (accessible à tous les joueurs) */}
      {showPauseMenu && snapshot && isActiveGameMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => {
            setConfirmQuit(false);
            setShowPauseMenu(false);
          }}
        >
          <div
            className="flex w-full max-w-sm flex-col gap-2.5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 shadow-cartoon"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-center text-2xl font-black uppercase text-buzz-yellow">Menu</h2>

            <button
              type="button"
              onClick={() => {
                navigator.vibrate?.(15);
                if (snapshot.hostControls.paused) {
                  connection.sendHostControl('resume');
                  setShowPauseMenu(false);
                } else {
                  connection.sendHostControl('pause');
                }
              }}
              className="rounded-2xl border-4 border-buzz-navy bg-buzz-yellow py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5"
            >
              {snapshot.hostControls.paused ? 'Reprendre' : 'Mettre en pause'}
            </button>

            {snapshot.hostControls.canReplayAudio && (
              <button
                type="button"
                onClick={() => {
                  navigator.vibrate?.(15);
                  connection.sendHostControl('replay_audio');
                  setShowPauseMenu(false);
                }}
                className="rounded-2xl border-4 border-buzz-navy bg-buzz-violet py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
              >
                Relire la question
              </button>
            )}

            <div className="mt-4 border-t border-white/15 pt-4">
              {!confirmQuit ? (
                <button
                  type="button"
                  onClick={() => {
                    navigator.vibrate?.(15);
                    setConfirmQuit(true);
                  }}
                  className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-2.5 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
                >
                  Quitter la partie
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2 rounded-2xl border-2 border-buzz-coral bg-buzz-coral/20 p-2">
                  <button
                    type="button"
                    onClick={() => setConfirmQuit(false)}
                    className="rounded-xl bg-white/15 py-2 text-xs font-black uppercase text-white"
                  >
                    Non
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.vibrate?.(25);
                      connection.sendHostControl('quit');
                      setShowPauseMenu(false);
                      setConfirmQuit(false);
                    }}
                    className="rounded-xl bg-buzz-coral py-2 text-xs font-black uppercase text-white"
                  >
                    Oui, quitter
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Chargement initial */}
      {!snapshot || !profilesLoaded ? (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 text-center shadow-cartoon">
          <p className="animate-pulse text-base font-black text-buzz-cyan">
            Connexion au plateau TV…
          </p>
        </section>
      ) : me &&
        (snapshot.hostControls.waitingForReconnect || connection.status !== 'connected') &&
        !isRemoteMode ? (
        <div className="m-auto text-center text-2xl font-black text-buzz-yellow" role="status">
          Pause · Reconnexion en cours…
        </div>
      ) : showIdentifyScreen ? (
        /* EXCEPTION UNIQUE : Écran d'identification / édition de profil */
        <ProfileIdentifyView
          deviceId={connection.deviceId}
          profiles={existingProfiles}
          connectedControllers={snapshot.connectedControllers}
          rememberedProfile={rememberedProfile}
          connected={connection.status === 'connected'}
          startInEditor={editingProfile}
          allowCancel={editingProfile && isControllerReady}
          onCancel={() => setEditingProfile(false)}
          onIdentify={handleIdentify}
        />
      ) : isRemoteMode ? (
        /* MODE 1 : MANETTE (Hôte unique), BOUTON UNIFIÉ (LOBBY non assis), ou ATTENTE (Non-hôtes) */
        <section className="flex min-h-0 flex-1 flex-col rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-4 shadow-cartoon">
          {phase === 'LOBBY' &&
          snapshot.menuState.lobbyStep === 'SEATING' &&
          !snapshot.menuState.qrModalOpen &&
          !me ? (
            <JoinPodiumView
              avatarId={myController?.avatarId ?? 'char-1'}
              onJoin={() => connection.toggleLobbySeat(true)}
              onBack={isHostController ? () => connection.navigateMenu('back') : undefined}
            />
          ) : isHostController ? (
            <RemoteControllerView
              onNavigate={connection.navigateMenu}
              qrModalOpen={snapshot.menuState.qrModalOpen}
              canCloseQrModal={readyControllersCount > 0}
              canGoBack={canGoBackOnRemote}
            />
          ) : (
            <WaitingHostView
              hostPlayerName={snapshot.hostPlayerName}
              phase={snapshot.menuState.qrModalOpen ? 'HOME_MENU' : phase}
              avatarId={myController?.avatarId ?? 'char-1'}
              isSeated={Boolean(me)}
              onToggleSeat={connection.toggleLobbySeat}
            />
          )}
        </section>
      ) : !me ? (
        /* Spectateur si manette connectée pendant une manche déjà lancée */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar avatarId={myController?.avatarId ?? 'char-1'} pose="idle" size={84} />
          <h2 className="mt-3 text-xl font-black text-buzz-yellow">Manche en cours</h2>
          <p className="mt-1.5 text-sm text-white/75">
            {formatFrenchTypography(
              'Regarde la TV ! Tu pourras monter sur le plateau à la prochaine partie.',
            )}
          </p>
        </section>
      ) : phase === 'THEME_SELECT' && snapshot.themeSelection ? (
        /* MODE 2 : Sélection aléatoire du thème de la manche */
        me.playerId === snapshot.themeSelection.chooserPlayerId ? (
          snapshot.themeSelection.selectedCategory ? (
            <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
              <CharacterAvatar avatarId={me.avatarId} pose="happy" size={92} />
              <h2 className="text-2xl font-black text-buzz-yellow">
                {formatFrenchTypography(snapshot.themeSelection.selectedCategory)}
              </h2>
            </section>
          ) : (
            <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              <h2 className="shrink-0 text-center text-xl font-black uppercase text-buzz-yellow">
                Choisis le thème
              </h2>
              <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-3">
                {snapshot.themeSelection.categories.map((category, idx) => {
                  const btn = BUZZER_BUTTONS[idx] ?? BUZZER_BUTTONS[0]!;
                  return (
                    <button
                      key={category}
                      type="button"
                      disabled={snapshot.hostControls.paused}
                      onClick={() => {
                        navigator.vibrate?.(30);
                        connection.selectTheme(idx);
                      }}
                      className={`flex h-full min-h-0 w-full items-center justify-center rounded-3xl border-4 border-buzz-navy p-3 text-center ring-2 ring-inset ring-white/30 shadow-cartoon transition active:translate-y-0.5 active:brightness-95 disabled:opacity-45 ${btn.bg} ${btn.text}`}
                    >
                      <span className="text-pretty text-[clamp(1rem,4.5vw,1.35rem)] font-black leading-tight">
                        {formatFrenchTypography(category)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )
        ) : (
          <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
            <CharacterAvatar
              avatarId={snapshot.themeSelection.chooserAvatarId}
              pose="thinking"
              size={96}
            />
            <h2 className="text-[clamp(1.2rem,5vw,1.55rem)] font-black leading-snug text-buzz-yellow">
              {formatFrenchTypography(
                snapshot.themeSelection.selectedCategory
                  ? snapshot.themeSelection.selectedCategory
                  : `${snapshot.themeSelection.chooserName} choisit le thème`,
              )}
            </h2>
            {!snapshot.themeSelection.selectedCategory && (
              <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-cyan" />
                <span
                  className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-yellow"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-green"
                  style={{ animationDelay: '0.3s' }}
                />
              </div>
            )}
          </section>
        )
      ) : isEliminatedInSprint ? (
        /* Écran d'élimination du Sprint Final */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-coral bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar avatarId={me.avatarId} pose="shocked" size={96} />
          <h2 className="text-[clamp(1.4rem,6vw,2rem)] font-black uppercase text-buzz-coral">
            Éliminé !
          </h2>
          <span className="rounded-full bg-buzz-navy px-4 py-1 text-sm font-black text-buzz-yellow tabular-nums">
            Rang final : #{me.rank}
          </span>
          <p className="text-sm text-white/80">
            {formatFrenchTypography('Ta tour a touché le sol ! Regarde la finale sur la TV !')}
          </p>
        </section>
      ) : isEliminatedInPie ? (
        /* Écran d'élimination de L'Entartage */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-pink-400 bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar
            avatarId={me.avatarId}
            pose="shocked"
            effects={['pie_splat']}
            size={96}
          />
          <h2 className="text-[clamp(1.4rem,6vw,2rem)] font-black uppercase text-pink-300">
            🥧 Éliminé !
          </h2>
          <span className="rounded-full bg-buzz-navy px-4 py-1 text-sm font-black text-buzz-yellow">
            2 tartes reçues — hors jeu !
          </span>
          <p className="text-sm text-white/80">
            {formatFrenchTypography('Regarde la suite sur la TV !')}
          </p>
        </section>
      ) : phase === 'PLAYER_INTRO' ||
        phase === 'ROUND_INTRO' ||
        phase === 'QUESTION_READING' ||
        phase === 'SCOREBOARD' ? (
        /* MODE 2A : Lecture / Intro / Scoreboard */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          {phase === 'QUESTION_READING' && (
            <StakePicker snapshot={snapshot} id={me.playerId} choose={connection.submitWager} />
          )}
          <CharacterAvatar avatarId={me.avatarId} pose="thinking" size={92} />
          <h2 className="mt-3 text-[clamp(1.2rem,5vw,1.6rem)] font-black leading-tight text-buzz-yellow">
            {phase === 'PLAYER_INTRO'
              ? formatFrenchTypography(
                  snapshot.playerIntro?.currentPlayerId === me.playerId
                    ? 'À toi la vedette !'
                    : 'Présentation des candidats…',
                )
              : phase === 'ROUND_INTRO'
                ? formatFrenchTypography(snapshot.currentRound?.name ?? 'Nouvelle manche')
                : phase === 'QUESTION_READING'
                  ? 'Écoute la question…'
                  : formatFrenchTypography('Regarde le classement !')}
          </h2>
          <p className="mt-1.5 text-sm text-white/75">
            {phase === 'QUESTION_READING'
              ? 'Les boutons arrivent dans un instant.'
              : 'Ton écran TV affiche la suite.'}
          </p>
        </section>
      ) : bomb && phase === 'REVEAL' ? (
        <div className="m-auto text-center text-3xl font-black">
          {bomb.exploded ? (
            <>
              💥 BOUM !<br />
              {holderName} ·{' '}
              {
                snapshot.reveal?.playerResults.find((r) => r.playerId === bomb.holderId)
                  ?.pointsEarned
              }{' '}
              pts
            </>
          ) : (
            'Bombe désamorcée'
          )}
        </div>
      ) : bomb && phase === 'ANSWERING' && bomb.holderId !== me.playerId ? (
        <div className="m-auto flex flex-col items-center gap-6 text-center text-3xl font-black text-buzz-yellow">
          💣 Bombe chez {holderName} !
          <BuzzCountdownTimer
            phaseEndsAt={snapshot.phaseEndsAt}
            phaseStartedAt={snapshot.phaseStartedAt}
            serverTimestamp={snapshot.serverTimestamp}
            paused={snapshot.hostControls.paused}
            remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
            size={112}
          />
        </div>
      ) : phase === 'ANSWERING' ? (
        /* MODE 2B : 4 buzzers tactiles couleur pure */
        <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          {snapshot.currentRound?.id === 'stop-the-clock' && (
            <div className="flex shrink-0 items-center justify-center gap-4 text-2xl font-black">
              Stop Chrono
              <BuzzCountdownTimer
                phaseEndsAt={snapshot.phaseEndsAt}
                phaseStartedAt={snapshot.phaseStartedAt}
                serverTimestamp={snapshot.serverTimestamp}
                paused={snapshot.hostControls.paused}
                remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
                size={86}
              />
            </div>
          )}
          {bomb && (
            <div
              key={bomb.turnId}
              className="flex items-center justify-center gap-2 text-center text-lg font-black text-buzz-yellow"
            >
              {bomb.lastFailed ? '❌ Raté ! Réessaie !' : '💣 À toi de passer !'}
              <BuzzCountdownTimer
                phaseEndsAt={snapshot.phaseEndsAt}
                phaseStartedAt={snapshot.phaseStartedAt}
                serverTimestamp={snapshot.serverTimestamp}
                paused={snapshot.hostControls.paused}
                remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
                size={64}
              />
            </div>
          )}
          {!me.hasAnswered && localChoiceIndex === null && (
            <StakePicker snapshot={snapshot} id={me.playerId} choose={connection.submitWager} />
          )}
          {myTower && (
            <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-buzz-yellow bg-buzz-navy/85 px-3 py-1.5 text-xs font-black">
              <span className="uppercase text-buzz-yellow">🏆 Sprint Final · Or</span>
              <span className="font-mono text-buzz-yellow tabular-nums">
                {myTower.status === 'frozen'
                  ? '🛡️ Figé'
                  : myTower.status === 'eliminated'
                    ? 'Éliminé'
                    : 'En descente'}
              </span>
            </div>
          )}
          {myPieState && (
            <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-pink-400 bg-buzz-navy/85 px-3 py-1.5 text-xs font-black">
              <span className="uppercase text-pink-300">🥧 L'Entartage</span>
              <span className="text-white">
                {'❤️'.repeat(myPieState.lives)}
                {myPieState.lives === 1 ? ' Dernière vie !' : ''}
              </span>
            </div>
          )}
          {localChoiceIndex !== null || me.hasAnswered ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-full border-4 border-buzz-navy text-3xl font-black shadow-cartoon ${
                  localChoiceIndex !== null
                    ? `${BUZZER_BUTTONS[localChoiceIndex]?.bg ?? 'bg-buzz-cyan'} ${BUZZER_BUTTONS[localChoiceIndex]?.text ?? 'text-buzz-navy'}`
                    : 'bg-buzz-cyan text-buzz-navy'
                }`}
              >
                ✓
              </div>
              <h2 className="mt-3 text-[clamp(1.25rem,5vw,1.6rem)] font-black text-buzz-yellow">
                {formatFrenchTypography('Réponse verrouillée !')}
              </h2>
              <p className="mt-1 text-sm text-white/75">À vous les autres !</p>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-4 gap-3">
              {BUZZER_BUTTONS.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  aria-label={`Réponse ${btn.key}`}

                  onClick={() => handleAnswer(btn.idx)}
                  disabled={snapshot.hostControls.paused}
                  className={`quiz-answer h-full w-full active:translate-y-0.5 disabled:opacity-45 ${btn.bg}`}
                >
                  <FitText
                    className="h-full flex-1 justify-center text-center text-2xl font-bold leading-tight"
                    text={snapshot.currentQuestion?.choices[btn.idx] ?? ''}
                  />
                </button>
              ))}
            </div>
          )}
        </section>
      ) : phase === 'ACTION_PHASE' ? (
        /* MODE 2D : Action spéciale (Entartage / Voleur de points) */
        (() => {
          const ap = snapshot.actionPhase;
          if (!ap) {
            return (
              <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
                <p className="animate-pulse text-base font-black text-buzz-yellow">
                  {formatFrenchTypography('Préparation de l’action…')}
                </p>
              </section>
            );
          }

          const isPie = ap.kind === 'pie-throw';
          const isActor = me.playerId === ap.actorPlayerId;
          const isVictim = ap.resolvedTargetId === me.playerId;

          if (ap.resolvedTargetId !== null) {
            const resolvedTarget =
              snapshot.players.find((p) => p.playerId === ap.resolvedTargetId) ?? null;
            const victimLost = resolvedTarget ? Math.max(0, -resolvedTarget.lastPointsDelta) : 0;
            const targetPieState = pieRoundState?.players.find(
              (p) => p.playerId === ap.resolvedTargetId,
            );
            const isTargetEliminated = targetPieState?.status === 'eliminated';
            const remainingLives = targetPieState?.lives ?? 0;

            const heading =
              isPie && isActor && isVictim
                ? 'Auto-entartage !'
                : isVictim
                  ? isPie
                    ? isTargetEliminated
                      ? '💀 Éliminé !'
                      : 'Entarté !'
                    : victimLost > 0
                      ? `Volé par ${ap.actorName} !`
                      : 'Caisse vide !'
                  : isActor
                    ? isPie
                      ? isTargetEliminated
                        ? `${ap.resolvedTargetName} éliminé !`
                        : 'En plein dans le mille !'
                      : 'Coup de maître !'
                    : isPie
                      ? `${ap.resolvedTargetName} entarté !`
                      : `${ap.actorName} vole ${ap.resolvedTargetName} !`;

            const pillText = isVictim
              ? isPie
                ? isTargetEliminated
                  ? '0 vie restante'
                  : `❤️ ${remainingLives} vie restante`
                : victimLost > 0
                  ? `-${victimLost} pts`
                  : '0 pt perdu'
              : isActor
                ? isPie
                  ? isTargetEliminated
                    ? '💀 Hors jeu !'
                    : `${ap.resolvedTargetName} : ❤️ ${remainingLives} vie`
                  : victimLost >= POINT_STEALER_CONFIG.STEAL_AMOUNT
                    ? `+${ap.actualPointsDelta} pts volés à ${ap.resolvedTargetName}`
                    : victimLost > 0
                      ? `+${ap.actualPointsDelta} pts (dont ${victimLost} à ${ap.resolvedTargetName})`
                      : `+${ap.actualPointsDelta} pts (bonus banque)`
                : isPie
                  ? isTargetEliminated
                    ? '💀 Éliminé !'
                    : `❤️ ${remainingLives} vie restante`
                  : victimLost > 0
                    ? `+${ap.actualPointsDelta} pts (-${victimLost})`
                    : `Banque +${ap.actualPointsDelta} pts`;

            return (
              <section
                className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy p-5 text-center shadow-cartoon ${
                  isVictim
                    ? 'bg-buzz-coral text-white'
                    : isActor
                      ? 'bg-buzz-green text-buzz-navy'
                      : 'bg-buzz-surface text-white'
                }`}
              >
                <span className="text-6xl" aria-hidden="true">
                  {isPie ? (isTargetEliminated ? '💀' : '🥧') : '💰'}
                </span>
                <h2 className="text-[clamp(1.4rem,6vw,2rem)] font-black uppercase">
                  {formatFrenchTypography(heading)}
                </h2>
                <span className="rounded-full bg-buzz-navy px-4 py-1 text-sm font-black tabular-nums text-buzz-yellow">
                  {formatFrenchTypography(pillText)}
                </span>
              </section>
            );
          }

          if (isActor && ap.rouletteTargets) {
            const name = snapshot.players.find((p) => p.playerId === cursor)?.name;
            return (
              <section className="flex flex-1 flex-col gap-3 text-center font-black">
                <p className="text-xl">
                  {actionSecondsLeft} s · {cursor === me.playerId ? '⚠️ TOI !' : name}
                </p>
                <button
                  type="button"
                  disabled={snapshot.hostControls.paused || localActionTargetId !== null || !cursor}
                  onClick={() => handleActionTarget(ap.actorPlayerId)}
                  className="flex-1 touch-manipulation rounded-3xl border-4 border-white bg-[#FF5A5F] px-4 text-4xl font-black text-[#10152B] ring-2 ring-white/30 active:translate-y-1 disabled:opacity-60"
                >
                  🥧 LANCER LA TARTE !
                </button>
                <p>Attention au retour de crème !</p>
              </section>
            );
          }
          if (isActor) {
            const targets = snapshot.players
              .filter((p) => ap.eligibleTargetIds.includes(p.playerId))
              .sort((a, b) => a.rank - b.rank || b.score - a.score || a.seatIndex - b.seatIndex);
            return (
              <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
                <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-buzz-yellow bg-buzz-navy/85 px-3 py-2">
                  <div className="min-w-0 text-left">
                    <h2 className="truncate text-lg font-black uppercase text-buzz-yellow">
                      {isPie ? '🥧 ' : '💰 '}
                      {formatFrenchTypography(ap.promptTitle)}
                    </h2>
                    <p className="truncate text-xs font-bold text-white/80">
                      {formatFrenchTypography(ap.promptSubtitle)}
                    </p>
                  </div>
                  {actionSecondsLeft !== null && (
                    <span className="shrink-0 rounded-xl border-2 border-buzz-yellow bg-buzz-yellow/15 px-2.5 py-1 font-mono text-sm font-black tabular-nums text-buzz-yellow">
                      ⏱ {actionSecondsLeft} s
                    </span>
                  )}
                </div>
                <div
                  className={`grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto ${
                    targets.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {targets.map((target) => {
                    const isSelected = localActionTargetId === target.playerId;
                    const targetPie = pieRoundState?.players.find(
                      (p) => p.playerId === target.playerId,
                    );
                    const targetLives = targetPie?.lives ?? 2;
                    const isFatalPie = isPie && targetLives <= 1;
                    const previewVictimLoss = Math.min(
                      POINT_STEALER_CONFIG.VICTIM_LOSS_AMOUNT,
                      Math.max(0, target.score),
                    );
                    const ctaLabel = isPie
                      ? isFatalPie
                        ? '💀 Éliminer ! (-1 vie)'
                        : '🥧 Entarter (-1 vie)'
                      : previewVictimLoss >= POINT_STEALER_CONFIG.STEAL_AMOUNT
                        ? `💰 Voler ${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts`
                        : previewVictimLoss > 0
                          ? `💰 Piquer ${previewVictimLoss} (+${POINT_STEALER_CONFIG.STEAL_AMOUNT})`
                          : `🏦 Banque (+${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts)`;

                    return (
                      <button
                        key={target.playerId}
                        type="button"
                        disabled={snapshot.hostControls.paused || localActionTargetId !== null}
                        onClick={() => handleActionTarget(target.playerId)}
                        className={`flex flex-col items-center gap-1.5 rounded-3xl border-4 bg-buzz-surface p-2.5 text-center shadow-cartoon ring-2 ring-inset transition active:translate-y-0.5 active:brightness-95 disabled:opacity-55 ${
                          isSelected
                            ? isPie
                              ? 'border-pink-400 ring-pink-400'
                              : 'border-buzz-yellow ring-buzz-yellow'
                            : 'border-buzz-navy ring-white/20'
                        }`}
                      >
                        <CharacterAvatar
                          avatarId={target.avatarId}
                          pose="shocked"
                          size={targets.length <= 4 ? 52 : 42}
                          animated={false}
                        />
                        <span
                          className="w-full truncate rounded-xl border-2 border-buzz-navy px-2 py-0.5 text-sm font-black text-buzz-navy"
                          style={{ backgroundColor: target.podiumColor }}
                        >
                          {target.name}
                        </span>
                        {isPie ? (
                          <span className="text-[11px] font-black text-white/90">
                            {'❤️'.repeat(targetLives)}
                            {targetLives === 1 ? ' Dernière vie !' : ''}
                          </span>
                        ) : (
                          <span className="text-[11px] font-black tabular-nums text-white/85">
                            #{target.rank} · {target.score} pts
                          </span>
                        )}
                        <span
                          className={`w-full rounded-xl border-2 border-buzz-navy px-2 py-1 text-[11px] font-black uppercase tabular-nums ${
                            isPie
                              ? isFatalPie
                                ? 'bg-buzz-coral text-white'
                                : 'bg-pink-400 text-buzz-navy'
                              : 'bg-buzz-yellow text-buzz-navy'
                          }`}
                        >
                          {ctaLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          }

          return (
            <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
              <CharacterAvatar avatarId={ap.actorAvatarId} pose="happy" size={96} />
              <h2 className="text-[clamp(1.25rem,5vw,1.65rem)] font-black text-buzz-yellow">
                {formatFrenchTypography(
                  isPie ? `${ap.actorName} prépare sa tarte…` : `${ap.actorName} choisit sa cible…`,
                )}
              </h2>
              {actionSecondsLeft !== null && (
                <span className="rounded-full bg-buzz-navy px-3.5 py-1 font-mono text-sm font-black tabular-nums text-buzz-cyan">
                  ⏱ {actionSecondsLeft} s
                </span>
              )}
              <p className="text-sm text-white/75">
                {formatFrenchTypography('Croise les doigts et regarde la TV !')}
              </p>
            </section>
          );
        })()
      ) : phase === 'REVEAL' && snapshot.reveal ? (
        /* MODE 2C : Révélation (REVEAL) */
        (() => {
          const isActionRound = Boolean(snapshot.currentRound?.hasActionPhase);
          const isPieRound = snapshot.currentRound?.id === 'pie-fight';
          const isStealRound = snapshot.currentRound?.id === 'point-stealer';
          const aliveCountForPie = pieRoundState?.aliveCount ?? snapshot.players.length;
          const canTriggerAction = isPieRound ? aliveCountForPie > 1 : snapshot.players.length > 1;
          const willTriggerActionForMe =
            isActionRound &&
            canTriggerAction &&
            Boolean(myRevealResult?.isCorrect) &&
            myRevealResult?.speedRank === 1;
          const missedActionSpeedRank =
            isActionRound &&
            canTriggerAction &&
            Boolean(myRevealResult?.isCorrect) &&
            Boolean(myRevealResult?.speedRank && myRevealResult.speedRank > 1);

          return (
            <section
              className={`flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy p-5 text-center shadow-cartoon ${
                myRevealResult?.isCorrect
                  ? 'bg-buzz-green text-buzz-navy'
                  : 'bg-buzz-coral text-white'
              }`}
            >
              <CharacterAvatar
                avatarId={me.avatarId}
                pose={myRevealResult?.isCorrect ? 'happy' : 'shocked'}
                size={92}
              />
              <h2 className="mt-3 text-[clamp(1.5rem,6vw,2rem)] font-black">
                {formatFrenchTypography(
                  myTower
                    ? myRevealResult?.isCorrect
                      ? 'Bonne réponse !'
                      : 'Raté !'
                    : myRevealResult?.isCorrect
                      ? isActionRound && myRevealResult.speedRank !== 1
                        ? 'Bonne réponse !'
                        : 'Bravo !'
                      : 'Raté !',
                )}
              </h2>
              {!myTower && !isActionRound && (
                <p className="mt-1.5 text-xl font-black">
                  {formatFrenchTypography(
                    myRevealResult && myRevealResult.pointsEarned > 0
                      ? `+${myRevealResult.pointsEarned} pts`
                      : myRevealResult?.pointsEarned
                        ? myRevealResult.pointsEarned + ' pts'
                        : '0 pt',
                  )}
                </p>
              )}
              {isStealRound && willTriggerActionForMe && (
                <span className="mt-2 rounded-full border-2 border-buzz-navy bg-buzz-yellow px-4 py-1 text-sm font-black uppercase text-buzz-navy shadow-cartoon">
                  {formatFrenchTypography(
                    `💰 À toi de voler ${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts !`,
                  )}
                </span>
              )}
              {isPieRound && willTriggerActionForMe && (
                <span className="mt-2 rounded-full border-2 border-buzz-navy bg-pink-400 px-4 py-1 text-sm font-black uppercase text-buzz-navy shadow-cartoon">
                  {formatFrenchTypography('🥧 À toi de lancer la tarte !')}
                </span>
              )}
              {missedActionSpeedRank && (
                <span className="mt-2 rounded-full bg-buzz-navy/90 px-3.5 py-1 text-xs font-black text-buzz-yellow">
                  {formatFrenchTypography(
                    isPieRound
                      ? 'Seul le #1 le plus rapide lance la tarte !'
                      : `Seul le #1 le plus rapide vole ${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts !`,
                  )}
                </span>
              )}
              {myRevealResult && myRevealResult.streakBonus > 0 && (
                <span className="mt-2 rounded-full bg-buzz-navy px-3 py-1 text-xs font-black text-buzz-yellow">
                  🔥 Bonus série +{myRevealResult.streakBonus}
                </span>
              )}
              {myRevealResult && myRevealResult.isCorrect && myRevealResult.speedRank && (
                <span className="mt-2 rounded-full bg-buzz-navy px-3.5 py-1 text-xs font-black text-buzz-cyan tabular-nums">
                  ⚡ #{myRevealResult.speedRank}
                  {myRevealResult.speedRank === 1 ? ' le plus rapide' : ''}
                  {myRevealResult.responseTimeMs !== null
                    ? ` · ${(myRevealResult.responseTimeMs / 1000).toFixed(2).replace('.', ',')} s`
                    : ''}
                </span>
              )}
              {myRevealResult &&
                typeof myRevealResult.towerDeltaMs === 'number' &&
                myRevealResult.towerDeltaMs !== 0 && (
                  <span className="mt-2 rounded-full bg-buzz-navy px-3.5 py-1 text-sm font-black text-buzz-yellow tabular-nums">
                    {myRevealResult.towerDeltaMs > 0
                      ? myRevealResult.speedRank === 1
                        ? '🚀 +'
                        : '✓ +'
                      : '💥 '}
                    {(myRevealResult.towerDeltaMs / 1000).toFixed(1).replace('.', ',')} s d’altitude
                  </span>
                )}
            </section>
          );
        })()
      ) : (
        /* Fallback neutre (jamais d'écran rouge "Raté !" hors révélation) */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          <p className="animate-pulse text-base font-black text-buzz-cyan">
            {formatFrenchTypography('Synchronisation avec le plateau…')}
          </p>
        </section>
      )}
    </main>
  );
}
