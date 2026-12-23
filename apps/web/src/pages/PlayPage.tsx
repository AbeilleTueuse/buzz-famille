import { formatFrenchTypography, type PlayerProfile } from '@buzz/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { ProfileIdentifyView } from '../components/ProfileIdentifyView';
import { RemoteControllerView } from '../components/RemoteControllerView';
import { WaitingHostView } from '../components/WaitingHostView';
import { readRememberedPlayerId, useSocketConnection } from '../lib/socket';
import { useWakeLock } from '../lib/useWakeLock';

const BUZZER_BUTTONS = [
  { key: 'A', idx: 0, bg: 'bg-buzz-coral', text: 'text-white' },
  { key: 'B', idx: 1, bg: 'bg-buzz-cyan', text: 'text-buzz-navy' },
  { key: 'C', idx: 2, bg: 'bg-buzz-yellow', text: 'text-buzz-navy' },
  { key: 'D', idx: 3, bg: 'bg-buzz-green', text: 'text-buzz-navy' },
] as const;

export function PlayPage() {
  useWakeLock(true);
  const connection = useSocketConnection('player');

  const [existingProfiles, setExistingProfiles] = useState<PlayerProfile[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [localChoiceIndex, setLocalChoiceIndex] = useState<number | null>(null);
  const [showHostDrawer, setShowHostDrawer] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [hostPromotedToast, setHostPromotedToast] = useState(false);
  const wasReadyRef = useRef(false);
  const prevIsHostRef = useRef(false);

  const snapshot = connection.gameState;
  const phase = snapshot?.phase ?? 'HOME_MENU';
  const myController = useMemo(
    () =>
      snapshot?.connectedControllers.find((c) => c.deviceId === connection.deviceId) ?? null,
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
    const promoted = wasReadyRef.current && isControllerReady && !prevIsHostRef.current && isHostController;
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
  }, [snapshot?.currentQuestion?.id]);

  // Ferme l'édition locale quand la partie démarre
  useEffect(() => {
    if (phase !== 'HOME_MENU' && phase !== 'LOBBY' && phase !== 'PODIUM_FINAL') {
      setEditingProfile(false);
    }
  }, [phase]);

  const handleIdentify = (payload: {
    playerId?: string;
    name?: string;
    avatarId?: string;
  }): void => {
    connection.identifyController(payload);
    setEditingProfile(false);
  };

  const handleAnswer = (choiceIndex: number): void => {
    if (localChoiceIndex !== null || me?.hasAnswered || phase !== 'ANSWERING') {
      return;
    }
    navigator.vibrate?.(35);
    setLocalChoiceIndex(choiceIndex);
    connection.submitAnswer(choiceIndex);
  };

  const myRevealResult =
    phase === 'REVEAL' && me
      ? snapshot?.reveal?.playerResults.find((r) => r.playerId === me.playerId) ?? null
      : null;

  const isRemoteMode =
    phase === 'HOME_MENU' ||
    Boolean(snapshot?.menuState.qrModalOpen) ||
    phase === 'LOBBY' ||
    phase === 'PODIUM_FINAL';

  const isActiveGameMode = !isRemoteMode;
  const readyControllersCount =
    snapshot?.connectedControllers.filter((c) => c.status === 'ready').length ?? 0;

  const waitingStatusLabel = snapshot?.menuState.qrModalOpen
    ? 'Appairage en cours'
    : phase === 'HOME_MENU'
      ? snapshot?.menuState.activeView === 'FAMILY'
        ? 'La Famille'
        : snapshot?.menuState.activeView === 'TROPHIES'
          ? 'Salle des trophées'
          : snapshot?.menuState.activeView === 'SETTINGS'
            ? 'Paramètres'
            : 'Menu principal'
      : phase === 'PODIUM_FINAL'
        ? 'Podium final'
        : 'Salon de partie';

  const currentViewLabel = snapshot?.menuState.qrModalOpen
    ? 'Modal QR Code'
    : phase === 'HOME_MENU'
      ? snapshot?.menuState.activeView === 'FAMILY'
        ? 'La Famille'
        : snapshot?.menuState.activeView === 'TROPHIES'
          ? 'Salle des Trophées'
          : snapshot?.menuState.activeView === 'SETTINGS'
            ? 'Paramètres'
            : 'Menu Principal'
      : phase === 'LOBBY'
        ? isHostController
          ? me
            ? 'Lobby — Pilote la TV'
            : 'Appuie sur OK pour rejoindre'
          : me
            ? 'Sur le plateau'
            : 'Salon de partie'
        : phase === 'PODIUM_FINAL'
          ? 'Podium final'
          : 'En jeu';

  const showIdentifyScreen = !isControllerReady || editingProfile;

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
                  <span className="truncate">{myController?.playerName ?? myController?.label}</span>
                  {isHostController && (
                    <span className="shrink-0 rounded-full bg-buzz-yellow px-1.5 py-0.5 text-[9px] font-black uppercase text-buzz-navy">
                      Hôte
                    </span>
                  )}
                  <span className="text-[10px] text-white/60">✎</span>
                </div>
                <div className="truncate text-[10px] font-bold uppercase text-buzz-cyan">
                  {currentViewLabel}
                </div>
              </div>
            </button>
          ) : me && isActiveGameMode ? (
            <>
              <CharacterAvatar
                avatarId={me.avatarId}
                pose={me.pose}
                size={34}
                animated={false}
              />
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
                <div className="truncate text-sm font-black">Buzz Play</div>
                <div className="truncate text-[10px] font-bold uppercase text-buzz-cyan">
                  {showIdentifyScreen ? 'Identification' : currentViewLabel}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!showIdentifyScreen && isHostController && (phase === 'HOME_MENU' || phase === 'LOBBY') && (
            <button
              type="button"
              onClick={() => {
                navigator.vibrate?.(15);
                connection.toggleQrModal();
              }}
              aria-label="Afficher ou masquer le QR Code"
              className={`rounded-xl border px-2.5 py-1 text-xs font-black ${
                snapshot?.menuState.qrModalOpen
                  ? 'border-buzz-yellow bg-buzz-yellow text-buzz-navy'
                  : 'border-white/20 bg-white/10 text-white'
              }`}
            >
              QR
            </button>
          )}
          {isHost && snapshot && isActiveGameMode && (
            <button
              type="button"
              onClick={() => setShowHostDrawer((v) => !v)}
              className="rounded-xl border border-buzz-yellow/50 bg-buzz-yellow/20 px-2.5 py-1 text-xs font-black text-buzz-yellow"
            >
              Hôte
            </button>
          )}
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              connection.status === 'connected' ? 'bg-buzz-green' : 'bg-buzz-coral'
            }`}
          />
        </div>
      </header>

      {/* Notification de promotion d'hôte */}
      {hostPromotedToast && (
        <div className="shrink-0 animate-bounce rounded-2xl border-2 border-buzz-navy bg-buzz-yellow px-3 py-1.5 text-center text-xs font-black text-buzz-navy shadow-cartoon">
          {formatFrenchTypography('👑 Tu es maintenant l’hôte !')}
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

      {/* Tiroir discret contrôles hôte en partie */}
      {isHost && showHostDrawer && snapshot && isActiveGameMode && (
        <div className="flex shrink-0 flex-wrap gap-1.5 rounded-2xl border-2 border-buzz-yellow/40 bg-black/40 p-2">
          <button
            type="button"
            onClick={() =>
              connection.sendHostControl(snapshot.hostControls.paused ? 'resume' : 'pause')
            }
            className="flex-1 rounded-xl bg-buzz-yellow px-2.5 py-1.5 text-xs font-black text-buzz-navy"
          >
            {snapshot.hostControls.paused ? '▶ Reprendre' : '⏸ Pause'}
          </button>
          <button
            type="button"
            onClick={() => connection.sendHostControl('skip')}
            className="flex-1 rounded-xl bg-buzz-cyan px-2.5 py-1.5 text-xs font-black text-buzz-navy"
          >
            ⏭ Passer
          </button>
          {snapshot.hostControls.canReplayAudio && (
            <button
              type="button"
              onClick={() => connection.sendHostControl('replay_audio')}
              className="flex-1 rounded-xl bg-buzz-violet px-2.5 py-1.5 text-xs font-black text-white"
            >
              🔊 Relire
            </button>
          )}
        </div>
      )}

      {/* Chargement initial */}
      {!snapshot || !profilesLoaded ? (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 text-center shadow-cartoon">
          <p className="animate-pulse text-base font-black text-buzz-cyan">
            Connexion au plateau TV…
          </p>
        </section>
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
        /* MODE 1 : MANETTE (Hôte unique) ou VUE D'ATTENTE (Non-hôtes) */
        <section className="flex min-h-0 flex-1 flex-col rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-4 shadow-cartoon">
          {isHostController ? (
            <RemoteControllerView
              onNavigate={connection.navigateMenu}
              qrModalOpen={snapshot.menuState.qrModalOpen}
              canCloseQrModal={readyControllersCount > 0}
              seatPromptOnly={phase === 'LOBBY' && !snapshot.menuState.qrModalOpen && !me}
              modeHint={
                snapshot.menuState.qrModalOpen
                  ? 'Appuyez sur OK pour accéder au menu TV'
                  : phase === 'LOBBY'
                    ? me
                      ? 'Lobby — Pilote la TV avec la croix'
                      : 'Appuie sur OK pour monter sur le plateau'
                    : phase === 'PODIUM_FINAL'
                      ? 'Podium — Choisis Rejouer ou Menu principal sur la TV'
                      : 'Utilise la croix pour piloter l’écran TV'
              }
            />
          ) : (
            <WaitingHostView
              hostPlayerName={snapshot.hostPlayerName}
              phase={snapshot.menuState.qrModalOpen ? 'HOME_MENU' : phase}
              statusLabel={waitingStatusLabel}
              avatarId={myController?.avatarId ?? 'char-1'}
              isSeated={Boolean(me)}
              onToggleSeat={connection.toggleLobbySeat}
            />
          )}
        </section>
      ) : !me ? (
        /* Spectateur si manette connectée pendant une manche déjà lancée */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar
            avatarId={myController?.avatarId ?? 'char-1'}
            pose="idle"
            size={84}
          />
          <h2 className="mt-3 text-xl font-black text-buzz-yellow">Manche en cours</h2>
          <p className="mt-1.5 text-sm text-white/75">
            {formatFrenchTypography(
              'Regarde la TV ! Tu pourras monter sur le plateau à la prochaine partie.',
            )}
          </p>
        </section>
      ) : phase === 'ROUND_INTRO' || phase === 'QUESTION_READING' || phase === 'SCOREBOARD' ? (
        /* MODE 2A : Lecture / Intro / Scoreboard */
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar avatarId={me.avatarId} pose="thinking" size={92} />
          <h2 className="mt-3 text-[clamp(1.2rem,5vw,1.6rem)] font-black leading-tight text-buzz-yellow">
            {phase === 'ROUND_INTRO'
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
      ) : phase === 'ANSWERING' ? (
        /* MODE 2B : Buzzers tactiles A / B / C / D */
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {localChoiceIndex !== null || me.hasAnswered ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-cyan text-3xl font-black text-buzz-navy shadow-cartoon">
                ✓
              </div>
              <h2 className="mt-3 text-[clamp(1.25rem,5vw,1.6rem)] font-black text-buzz-yellow">
                {formatFrenchTypography('Réponse verrouillée !')}
              </h2>
              <p className="mt-1 text-sm text-white/75">
                {localChoiceIndex !== null
                  ? `Tu as choisi ${BUZZER_BUTTONS[localChoiceIndex]?.key ?? '?'}.`
                  : 'En attente des autres joueurs…'}
              </p>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2.5">
              {BUZZER_BUTTONS.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleAnswer(btn.idx)}
                  disabled={snapshot.hostControls.paused}
                  className={`flex h-full min-h-0 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy p-2.5 shadow-cartoon transition active:translate-y-0.5 active:brightness-95 disabled:opacity-45 sm:p-4 ${btn.bg} ${btn.text}`}
                >
                  <span className="text-[clamp(2rem,9vw,3.25rem)] font-black leading-none">
                    {btn.key}
                  </span>
                  <span className="mt-1.5 line-clamp-3 text-pretty text-center text-[clamp(0.75rem,3.4vw,0.95rem)] font-extrabold leading-tight opacity-95">
                    {formatFrenchTypography(snapshot.currentQuestion?.choices[btn.idx] ?? '')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        /* MODE 2C : Révélation (REVEAL) / ACTION_PHASE */
        <section
          className={`flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy p-5 text-center shadow-cartoon ${
            myRevealResult?.isCorrect ? 'bg-buzz-green text-buzz-navy' : 'bg-buzz-coral text-white'
          }`}
        >
          <CharacterAvatar
            avatarId={me.avatarId}
            pose={myRevealResult?.isCorrect ? 'happy' : 'shocked'}
            size={92}
          />
          <h2 className="mt-3 text-[clamp(1.5rem,6vw,2rem)] font-black">
            {formatFrenchTypography(myRevealResult?.isCorrect ? 'Bravo !' : 'Raté !')}
          </h2>
          <p className="mt-1.5 text-xl font-black">
            {formatFrenchTypography(
              myRevealResult && myRevealResult.pointsEarned > 0
                ? `+${myRevealResult.pointsEarned} pts`
                : '+0 pt',
            )}
          </p>
          {myRevealResult && myRevealResult.streakBonus > 0 && (
            <span className="mt-2 rounded-full bg-buzz-navy px-3 py-1 text-xs font-black text-buzz-yellow">
              🔥 Bonus série +{myRevealResult.streakBonus}
            </span>
          )}
        </section>
      )}
    </main>
  );
}
