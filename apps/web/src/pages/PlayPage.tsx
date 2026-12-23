import { DEFAULT_CHARACTERS, formatFrenchTypography, type PlayerProfile } from '@buzz/shared';
import { useEffect, useMemo, useState } from 'react';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { LobbyConfigurator } from '../components/LobbyConfigurator';
import { RemoteControllerView } from '../components/RemoteControllerView';
import { useSocketConnection } from '../lib/socket';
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
  const [nameInput, setNameInput] = useState('');
  const [familyNameInput, setFamilyNameInput] = useState('');
  const [selectedAvatarDraft, setSelectedAvatarDraft] = useState<string>(
    DEFAULT_CHARACTERS[0]?.id ?? 'char-1',
  );
  const [localChoiceIndex, setLocalChoiceIndex] = useState<number | null>(null);
  const [showHostDrawer, setShowHostDrawer] = useState(false);

  const snapshot = connection.gameState;
  const session = connection.session;
  const phase = snapshot?.phase ?? 'HOME_MENU';
  const myController = useMemo(
    () =>
      snapshot?.connectedControllers.find((c) => c.deviceId === connection.deviceId) ?? null,
    [snapshot?.connectedControllers, connection.deviceId],
  );
  const me = session
    ? snapshot?.players.find((p) => p.playerId === session.playerId) ?? null
    : null;
  const isHost = Boolean(me?.isHost || (session && snapshot?.hostPlayerId === session.playerId));

  const takenAvatars = useMemo(
    () =>
      new Set(
        (snapshot?.players ?? [])
          .filter((p) => p.playerId !== session?.playerId)
          .map((p) => p.avatarId),
      ),
    [snapshot?.players, session?.playerId],
  );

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
        }
      } catch {
        // silent
      }
    };
    void loadProfiles();
    return () => {
      active = false;
    };
  }, [session, snapshot?.menuState.familyRevision]);

  // Reset du choix verrouillé à chaque nouvelle question
  useEffect(() => {
    setLocalChoiceIndex(null);
  }, [snapshot?.currentQuestion?.id]);

  // Auto-sélectionne le premier avatar libre si celui choisi est pris
  useEffect(() => {
    if (!session && takenAvatars.has(selectedAvatarDraft)) {
      const firstFree = DEFAULT_CHARACTERS.find((c) => !takenAvatars.has(c.id));
      if (firstFree) {
        setSelectedAvatarDraft(firstFree.id);
      }
    }
  }, [session, takenAvatars, selectedAvatarDraft]);

  const handleCreateAndJoin = (e: React.FormEvent): void => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      return;
    }
    navigator.vibrate?.(25);
    connection.joinPlayer({
      name: trimmed,
      avatarId: selectedAvatarDraft,
    });
  };

  const handleCreateFamilyProfile = (e: React.FormEvent): void => {
    e.preventDefault();
    const trimmed = familyNameInput.trim();
    if (!trimmed) {
      return;
    }
    navigator.vibrate?.(20);
    connection.createFamilyProfile(trimmed, selectedAvatarDraft);
    setFamilyNameInput('');
  };

  const handlePickExistingProfile = (profile: PlayerProfile): void => {
    navigator.vibrate?.(25);
    const preferredAvatar = !takenAvatars.has(profile.avatarId)
      ? profile.avatarId
      : selectedAvatarDraft;
    connection.joinPlayer({
      playerId: profile.id,
      avatarId: preferredAvatar,
    });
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
        ? 'Salon de partie'
        : 'En jeu';

  const isMenuOrQr = phase === 'HOME_MENU' || Boolean(snapshot?.menuState.qrModalOpen);
  const showFamilyProfileInput =
    phase === 'HOME_MENU' &&
    snapshot?.menuState.activeView === 'FAMILY' &&
    snapshot.menuState.profileInputTargetDeviceId === connection.deviceId;

  return (
    <main className="play-safe-area fixed inset-0 mx-auto flex h-dvh w-full max-w-md flex-col gap-2.5 overflow-hidden overscroll-none">
      {/* En-tête compacte mobile */}
      <header className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-white/15 bg-buzz-surface/90 px-3 py-1.5 shadow-cartoon">
        <div className="flex min-w-0 items-center gap-2">
          {me && !isMenuOrQr ? (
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
                <div className="truncate text-sm font-black">
                  {myController?.label ?? 'Buzz Play'}
                </div>
                <div className="truncate text-[10px] font-bold uppercase text-buzz-cyan">
                  {currentViewLabel}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {(phase === 'HOME_MENU' || phase === 'LOBBY') && (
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
          {isHost && snapshot && phase !== 'HOME_MENU' && phase !== 'LOBBY' && phase !== 'PODIUM_FINAL' && (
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

      {/* Tiroir discret contrôles hôte */}
      {isHost && showHostDrawer && snapshot && (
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

      {/* ÉCRAN 0 : Saisie temporaire d'un nouveau profil depuis LA FAMILLE */}
      {showFamilyProfileInput && (
        <form
          onSubmit={handleCreateFamilyProfile}
          className="flex min-h-0 flex-1 flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 shadow-cartoon"
        >
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-black text-buzz-cyan">Nouveau profil famille</h1>
            <button
              type="button"
              onClick={connection.cancelProfileInput}
              className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold"
            >
              Annuler
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/70">Prénom</label>
              <input
                type="text"
                maxLength={24}
                autoFocus
                value={familyNameInput}
                onChange={(e) => setFamilyNameInput(e.target.value)}
                placeholder="Ex. Mamie, Jules…"
                className="mt-1 w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2.5 text-base font-bold text-white outline-none focus:border-buzz-yellow"
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DEFAULT_CHARACTERS.map((char) => (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => setSelectedAvatarDraft(char.id)}
                  className={`flex flex-col items-center rounded-2xl border-2 p-1 ${
                    selectedAvatarDraft === char.id
                      ? 'border-buzz-yellow bg-buzz-yellow/20'
                      : 'border-white/10 bg-black/20'
                  }`}
                >
                  <CharacterAvatar avatarId={char.id} size={36} animated={false} />
                  <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                    {char.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={!familyNameInput.trim()}
            className="w-full shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-green py-2.5 text-base font-black text-buzz-navy shadow-cartoon disabled:opacity-45"
          >
            Créer le profil
          </button>
        </form>
      )}

      {/* ÉCRAN 0B : Télécommande universelle Console (HOME_MENU ou Modal QR ouvert) */}
      {!showFamilyProfileInput && isMenuOrQr && snapshot && (
        <section className="flex min-h-0 flex-1 flex-col rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-4 shadow-cartoon">
          <RemoteControllerView
            onNavigate={connection.navigateMenu}
            qrModalOpen={snapshot.menuState.qrModalOpen}
            canCloseQrModal={snapshot.connectedControllers.length > 0}
          />
        </section>
      )}

      {/* ÉCRAN 1 : Connexion profil dans le LOBBY */}
      {!isMenuOrQr && phase === 'LOBBY' && !session && (
        <form
          onSubmit={handleCreateAndJoin}
          className="flex min-h-0 flex-1 flex-col gap-2.5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-3.5 shadow-cartoon"
        >
          <div className="flex shrink-0 items-center justify-between">
            <h1 className="text-lg font-black text-buzz-yellow">Rejoindre la partie</h1>
            <button
              type="button"
              onClick={() => connection.selectMenuView({ returnHome: true })}
              className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/80"
            >
              ← Menu
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/70">
                Ton prénom
              </label>
              <input
                type="text"
                maxLength={24}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ex. Léa, Lucas, Papa…"
                className="mt-1 w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-buzz-yellow sm:text-base"
              />
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase text-white/70">
                Choisis ton personnage
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {DEFAULT_CHARACTERS.map((char) => {
                  const isTaken = takenAvatars.has(char.id);
                  const isSelected = selectedAvatarDraft === char.id;
                  return (
                    <button
                      key={char.id}
                      type="button"
                      disabled={isTaken}
                      onClick={() => setSelectedAvatarDraft(char.id)}
                      className={`flex flex-col items-center rounded-2xl border-2 p-1 transition ${
                        isTaken
                          ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-30 grayscale'
                          : isSelected
                            ? 'scale-[1.03] border-buzz-yellow bg-buzz-yellow/20'
                            : 'border-white/10 bg-black/20 hover:bg-white/10'
                      }`}
                    >
                      <CharacterAvatar avatarId={char.id} size={36} animated={false} />
                      <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                        {char.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {existingProfiles.length > 0 && (
              <div>
                <h2 className="mb-1.5 text-[11px] font-black uppercase text-buzz-cyan">
                  Ou choisis un profil existant
                </h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {existingProfiles.map((profile) => (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handlePickExistingProfile(profile)}
                      className="flex items-center gap-2 rounded-2xl border-2 border-white/10 bg-black/25 p-1.5 text-left hover:border-buzz-cyan"
                    >
                      <CharacterAvatar avatarId={profile.avatarId} size={30} animated={false} />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-black">{profile.name}</div>
                        <div className="text-[10px] text-white/60">{profile.stats.wins} vict.</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!nameInput.trim() || connection.status !== 'connected'}
            className="w-full shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-green py-2.5 text-base font-black text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45 sm:text-lg"
          >
            {formatFrenchTypography('Entrer sur le plateau !')}
          </button>
        </form>
      )}

      {/* ÉCRAN 2 : Lobby joueur (+ configurateur si hôte) */}
      {!isMenuOrQr && session && phase === 'LOBBY' && snapshot && (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          <section className="shrink-0 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-3 shadow-cartoon">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black uppercase text-buzz-yellow">Ton personnage</h2>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => connection.selectMenuView({ returnHome: true })}
                  className="rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/75"
                >
                  Menu
                </button>
                <button
                  type="button"
                  onClick={connection.leavePlayer}
                  className="rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/75"
                >
                  Quitter
                </button>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {DEFAULT_CHARACTERS.map((char) => {
                const isMine = me?.avatarId === char.id;
                const isTaken = takenAvatars.has(char.id);
                return (
                  <button
                    key={char.id}
                    type="button"
                    disabled={isTaken}
                    onClick={() => connection.selectAvatar(char.id)}
                    className={`flex flex-col items-center rounded-2xl border-2 p-1 transition ${
                      isMine
                        ? 'scale-[1.03] border-buzz-yellow bg-buzz-yellow/25'
                        : isTaken
                          ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-30 grayscale'
                          : 'border-white/10 bg-black/20'
                    }`}
                  >
                    <CharacterAvatar avatarId={char.id} size={34} animated={false} />
                    <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                      {char.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {isHost ? (
            <section className="flex min-h-0 flex-1 flex-col rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-3 shadow-cartoon">
              <h2 className="mb-2 shrink-0 text-sm font-black text-buzz-green">
                Configuration de la partie (Hôte)
              </h2>
              <LobbyConfigurator
                config={snapshot.config}
                availableRounds={snapshot.availableRounds}
                playerCount={snapshot.players.length}
                onUpdateConfig={connection.updateConfig}
                onStartGame={connection.startGame}
                compact
                lockedFooter
              />
            </section>
          ) : (
            <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
              <p className="text-lg font-black text-buzz-cyan">
                {formatFrenchTypography('Tu es prêt !')}
              </p>
              <p className="mt-1 text-sm text-white/75">
                Regarde la TV en attendant que l&apos;hôte lance la partie…
              </p>
            </section>
          )}
        </div>
      )}

      {/* ÉCRAN 3 : Lecture / Intro / Scoreboard */}
      {!isMenuOrQr &&
        session &&
        (phase === 'ROUND_INTRO' || phase === 'QUESTION_READING' || phase === 'SCOREBOARD') && (
          <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
            <CharacterAvatar avatarId={me?.avatarId ?? 'char-1'} pose="thinking" size={92} />
            <h2 className="mt-3 text-[clamp(1.2rem,5vw,1.6rem)] font-black leading-tight text-buzz-yellow">
              {phase === 'ROUND_INTRO'
                ? formatFrenchTypography(snapshot?.currentRound?.name ?? 'Nouvelle manche')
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
        )}

      {/* ÉCRAN 4 : Buzzers tactiles A / B / C / D */}
      {!isMenuOrQr && session && phase === 'ANSWERING' && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {localChoiceIndex !== null || me?.hasAnswered ? (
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
                  disabled={snapshot?.hostControls.paused}
                  className={`flex h-full min-h-0 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy p-2.5 shadow-cartoon transition active:translate-y-0.5 active:brightness-95 disabled:opacity-45 sm:p-4 ${btn.bg} ${btn.text}`}
                >
                  <span className="text-[clamp(2rem,9vw,3.25rem)] font-black leading-none">
                    {btn.key}
                  </span>
                  <span className="mt-1.5 line-clamp-3 text-pretty text-center text-[clamp(0.75rem,3.4vw,0.95rem)] font-extrabold leading-tight opacity-95">
                    {formatFrenchTypography(snapshot?.currentQuestion?.choices[btn.idx] ?? '')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ÉCRAN 5 : Révélation */}
      {!isMenuOrQr && session && phase === 'REVEAL' && (
        <section
          className={`flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-buzz-navy p-5 text-center shadow-cartoon ${
            myRevealResult?.isCorrect ? 'bg-buzz-green text-buzz-navy' : 'bg-buzz-coral text-white'
          }`}
        >
          <CharacterAvatar
            avatarId={me?.avatarId ?? 'char-1'}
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

      {/* ÉCRAN 6 : Podium final */}
      {!isMenuOrQr && session && phase === 'PODIUM_FINAL' && (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
          <CharacterAvatar
            avatarId={me?.avatarId ?? 'char-1'}
            pose={me?.rank === 1 ? 'happy' : 'idle'}
            effects={me?.rank === 1 ? ['crown'] : []}
            size={92}
          />
          <h2 className="text-[clamp(1.4rem,6vw,1.9rem)] font-black text-buzz-yellow">
            {formatFrenchTypography(
              me?.rank === 1 ? '🏆 Victoire !' : `#${me?.rank ?? '?'} au classement`,
            )}
          </h2>
          <p className="text-2xl font-black text-buzz-cyan">
            {formatFrenchTypography(`${me?.score ?? 0} pts`)}
          </p>
          {isHost && (
            <div className="mt-1 flex w-full shrink-0 gap-2">
              <button
                type="button"
                onClick={() => connection.selectMenuView({ returnHome: true })}
                className="rounded-2xl border-4 border-buzz-navy bg-white/15 px-4 py-2.5 text-sm font-black text-white shadow-cartoon"
              >
                Menu
              </button>
              <button
                type="button"
                onClick={connection.resetGame}
                className="flex-1 rounded-2xl border-4 border-buzz-navy bg-buzz-green py-2.5 text-base font-black text-buzz-navy shadow-cartoon sm:text-lg"
              >
                Rejouer
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
