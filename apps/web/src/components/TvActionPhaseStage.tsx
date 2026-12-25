import { useRoulette } from '../lib/useRoulette';
import { transferFacts } from '../stage3d/roundFacts';
import { formatFrenchTypography, type GameStateSnapshot } from '@buzz/shared';
import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audio';
import { tvFx } from '../lib/fxCanvas';
import { BuzzCountdownTimer } from './BuzzCountdownTimer';
import { CharacterAvatar } from './CharacterAvatar';
import { RickHost } from './RickHost';

interface TvActionPhaseStageProps {
  snapshot: GameStateSnapshot;
  stage3dOverlay?: boolean;
}

/**
 * Scène dédiée aux phases d'action (L'Entartage & Voleur de points).
 * 100 % GPU (`translate3d` / `scale` / `opacity`), zéro `blur`, zéro `backdrop-filter`, zéro `drop-shadow`.
 */
export function TvActionPhaseStage({ snapshot, stage3dOverlay = false }: TvActionPhaseStageProps) {
  const action = snapshot.actionPhase;
  const resolvedId = action?.resolvedTargetId ?? null;
  const eventKey = resolvedId
    ? snapshot.gameId +
      '-' +
      snapshot.roundIndex +
      '-' +
      snapshot.questionIndex +
      '-' +
      snapshot.phaseStartedAt +
      '-' +
      resolvedId
    : null;
  const late = snapshot.serverTimestamp - snapshot.phaseStartedAt > 300;
  const lastFxKeyRef = useRef<string | null>(null);
  const latestDataRef = useRef({
    action,
    players: snapshot.players,
    roundState: snapshot.roundState,
    roundIndex: snapshot.roundIndex,
    questionIndex: snapshot.questionIndex,
  });
  latestDataRef.current = {
    action,
    players: snapshot.players,
    roundState: snapshot.roundState,
    roundIndex: snapshot.roundIndex,
    questionIndex: snapshot.questionIndex,
  };

  useEffect(() => {
    if (!resolvedId) {
      lastFxKeyRef.current = null;
      return;
    }
    const {
      action: currentAction,
      players,
      roundState,
      roundIndex,
      questionIndex,
    } = latestDataRef.current;
    if (!currentAction) {
      return;
    }
    if (late) return;
    const fxKey = eventKey;
    if (lastFxKeyRef.current === fxKey) {
      return;
    }
    lastFxKeyRef.current = fxKey;

    const targetIdx = players.findIndex((p) => p.playerId === resolvedId);
    const colFrac =
      players.length > 0 && targetIdx >= 0 ? (targetIdx + 0.5) / players.length : 0.68;
    const normX = Math.max(0.42, Math.min(0.92, 0.42 + colFrac * 0.48));

    if (currentAction.kind === 'pie-throw') {
      audioEngine.playPieSplat();
      tvFx.burstClashShock(normX, 0.52);
      tvFx.burstConfetti(normX, 0.46, 36, ['#FFFFFF', '#FDE68A', '#F472B6']);
      const targetPie =
        roundState?.kind === 'pie-fight'
          ? roundState.players.find((p) => p.playerId === resolvedId)
          : null;
      const playRareFahh =
        targetPie?.status === 'eliminated' && (questionIndex + roundIndex) % 2 === 0;
      if (playRareFahh) {
        const timeout = window.setTimeout(() => {
          audioEngine.playClashFahh();
        }, 280);
        return () => window.clearTimeout(timeout);
      }
    } else {
      audioEngine.playPointSteal();
      tvFx.burstSpeedSparks(normX, 0.48, '#FFD166', 36);
      tvFx.burstConfetti(0.24, 0.48, 28, ['#FFD166', '#06D6A0', '#FFFFFF']);
    }
  }, [resolvedId, eventKey, late]);

  const cursor = useRoulette(snapshot);
  if (!action) {
    return null;
  }

  const isPie = action.kind === 'pie-throw';
  const isResolved = action.resolvedTargetId !== null;
  const pieState = snapshot.roundState?.kind === 'pie-fight' ? snapshot.roundState : null;
  const resolvedTargetPie =
    pieState && action.resolvedTargetId
      ? (pieState.players.find((p) => p.playerId === action.resolvedTargetId) ?? null)
      : null;
  const isTargetEliminated = resolvedTargetPie?.status === 'eliminated';
  const showRareFahh =
    isResolved &&
    isPie &&
    isTargetEliminated &&
    (snapshot.questionIndex + snapshot.roundIndex) % 2 === 0;
  const pieWinnerName = pieState?.winnerPlayerId
    ? (snapshot.players.find((p) => p.playerId === pieState.winnerPlayerId)?.name ?? null)
    : null;
  const payment = transferFacts(snapshot);
  const victimLost = payment?.debit ?? 0;
  const eligiblePlayers = snapshot.players.filter((p) =>
    action.eligibleTargetIds.includes(p.playerId),
  );
  const actor = snapshot.players.find((p) => p.playerId === action.actorPlayerId) ?? null;

  const badgeClass = isPie ? 'bg-pink-400 text-buzz-navy' : 'bg-amber-400 text-buzz-navy';
  const accentBorder = isPie ? 'border-pink-400' : 'border-buzz-yellow';

  const selfHit = isPie && action.actorPlayerId === action.resolvedTargetId;
  const rickLine = selfHit
    ? 'Bravo ' +
      action.actorName +
      ' ! Service à domicile. −1 vie' +
      (isTargetEliminated ? ' · Éliminé !' : '')
    : isResolved
      ? isPie
        ? pieWinnerName
          ? `🏆 ${pieWinnerName} remporte L'Entartage (+1 000 pts) !`
          : isTargetEliminated
            ? showRareFahh
              ? `SPLAAATCH ! ${action.resolvedTargetName} est ÉLIMINÉ ! FAAAAHHHHH !`
              : `SPLAAATCH ! ${action.resolvedTargetName} est ÉLIMINÉ  !`
            : `SPLAAATCH ! ${action.resolvedTargetName} perd 1 vie (❤️ ${resolvedTargetPie?.lives ?? 0} restante) !`
        : [
            action.resolvedTargetName + ' −' + victimLost,
            payment?.bank ? 'Banque +' + payment.bank : null,
            action.actorName + ' +' + action.actualPointsDelta + ' pts',
          ]
            .filter(Boolean)
            .join('   ·   ')
      : isPie
        ? `${action.actorName} vise ${snapshot.players.find((p) => p.playerId === cursor)?.name ?? '…'} !`
        : `${action.actorName}, choisis ton rival !`;

  const gridCols =
    eligiblePlayers.length <= 2
      ? 'grid-cols-2'
      : eligiblePlayers.length <= 4
        ? 'grid-cols-2'
        : 'grid-cols-3';

  if (stage3dOverlay) {
    return (
      <div className="pointer-events-none flex h-full min-h-0 w-full max-w-[104rem] flex-col justify-between py-2">
        {/* Bandeau compact en haut pour laisser la scène 3D pleinement visible */}
        <section
          className={`buzz-panel-surface buzz-bevel-card grid shrink-0 grid-cols-[minmax(0,1fr)_5.75rem] items-center gap-4 rounded-3xl border-4 ${accentBorder} px-6 py-3 shadow-cartoon`}
        >
          <div className="min-w-0">
            <div className="mb-0.5 flex flex-wrap items-center gap-2 text-xs font-black uppercase">
              <span className={`rounded-lg border-2 border-buzz-navy px-2.5 py-0.5 ${badgeClass}`}>
                {isPie ? "🥧 L'ENTARTAGE · 3D" : '💰 VOLEUR DE POINTS · 3D'}
              </span>
              <span className="rounded-lg bg-black/40 px-2.5 py-0.5 text-buzz-yellow">
                {action.actorName}
                {isResolved && action.resolvedTargetName ? ` → ${action.resolvedTargetName}` : ''}
              </span>
            </div>
            <h2 className="cartoon-outline text-2xl font-black leading-tight text-white lg:text-4xl">
              {isResolved
                ? isPie
                  ? selfHit
                    ? 'AUTO-ENTARTAGE !'
                    : `${action.resolvedTargetName} entarté !`
                  : `+${action.actualPointsDelta} pts pour ${action.actorName} !`
                : formatFrenchTypography(action.promptTitle)}
            </h2>
            <p className="text-xl font-black text-buzz-yellow tabular-nums">
              {formatFrenchTypography(rickLine)}
            </p>
          </div>
          <div className="flex h-20 w-20 shrink-0 items-center justify-center">
            {!isResolved ? (
              <BuzzCountdownTimer
                phaseEndsAt={snapshot.phaseEndsAt}
                phaseStartedAt={snapshot.phaseStartedAt}
                paused={snapshot.hostControls.paused}
                remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
                playTicks
                size={80}
              />
            ) : (
              <span
                className={`buzz-impact-pop flex h-16 w-16 items-center justify-center rounded-full border-4 border-buzz-navy text-3xl shadow-cartoon ${badgeClass}`}
                aria-hidden="true"
              >
                {isPie ? '🥧' : '💰'}
              </span>
            )}
          </div>
        </section>

        {/* Barre compacte inférieure (vies / cibles / résultat) */}
        <section className="flex flex-wrap items-center justify-center gap-3 pb-1">
          <div className="flex items-center gap-2 rounded-2xl border-2 border-buzz-yellow bg-[#050A18]/88 px-4 py-1.5 text-sm font-black text-white">
            <span className={`rounded px-2 py-0.5 text-[10px] uppercase ${badgeClass}`}>
              {isPie ? 'Lanceur' : 'Voleur'}
            </span>
            <span>{action.actorName}</span>
          </div>

          {eligiblePlayers.map((target) => {
            const isVictim = action.resolvedTargetId === target.playerId;
            const targetPie = pieState?.players.find((p) => p.playerId === target.playerId) ?? null;
            const targetEliminated = targetPie?.status === 'eliminated';
            return (
              <div
                key={target.playerId}
                style={
                  cursor === target.playerId
                    ? { outline: '5px solid #FFD166', backgroundColor: '#653c00' }
                    : undefined
                }
                className={`flex items-center gap-2 rounded-2xl border-2 px-4 py-1.5 text-sm font-black text-white ${
                  isVictim
                    ? isPie
                      ? 'border-pink-400 bg-pink-950/90'
                      : 'border-buzz-yellow bg-amber-950/90'
                    : 'border-white/20 bg-[#050A18]/85'
                }`}
              >
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: target.podiumColor }}
                />
                <span>{target.name}</span>
                {isPie && targetPie ? (
                  <span className="text-xs">
                    {targetEliminated ? '💀 OUT' : '❤️'.repeat(targetPie.lives)}
                  </span>
                ) : (
                  <span className="font-mono text-xs tabular-nums text-buzz-yellow">
                    {target.score} pts
                  </span>
                )}
                {isVictim && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                      isPie
                        ? targetEliminated
                          ? 'bg-buzz-coral text-white'
                          : 'bg-pink-400 text-buzz-navy'
                        : 'bg-buzz-coral text-white'
                    }`}
                  >
                    {isPie ? (targetEliminated ? 'ÉLIMINÉ' : '-1 VIE') : `-${victimLost}`}
                  </span>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  return (
    <div className="tv-phase-card flex h-full min-h-0 w-full max-w-[104rem] flex-col gap-5 py-2">
      {/* Bandeau action */}
      <section
        className={`buzz-panel-surface buzz-bevel-card grid shrink-0 grid-cols-[minmax(0,1fr)_7.25rem] items-center gap-5 rounded-3xl border-4 ${accentBorder} px-8 py-4 shadow-cartoon`}
      >
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2.5 text-sm font-black uppercase">
            <span className={`rounded-lg border-2 border-buzz-navy px-3 py-0.5 ${badgeClass}`}>
              {isPie ? "🥧 L'ENTARTAGE" : '💰 VOLEUR DE POINTS'}
            </span>
            {isResolved && action.autoSelected && (
              <span className="rounded-lg bg-white/15 px-2.5 py-0.5 text-white">
                Sélection auto
              </span>
            )}
          </div>
          <h2 className="cartoon-outline text-4xl font-black leading-tight text-white lg:text-5xl">
            {isResolved
              ? isPie
                ? selfHit
                  ? 'AUTO-ENTARTAGE !'
                  : `${action.resolvedTargetName} entarté !`
                : `+${action.actualPointsDelta} pts pour ${action.actorName} !`
              : formatFrenchTypography(action.promptTitle)}
          </h2>
          <p className="mt-1 text-lg font-bold text-buzz-yellow lg:text-xl">
            {formatFrenchTypography(
              isResolved ? rickLine : `${action.actorName} — ${action.promptSubtitle}`,
            )}
          </p>
        </div>

        <div className="flex h-28 w-28 shrink-0 items-center justify-center">
          {!isResolved ? (
            <BuzzCountdownTimer
              phaseEndsAt={snapshot.phaseEndsAt}
              phaseStartedAt={snapshot.phaseStartedAt}
              paused={snapshot.hostControls.paused}
              remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
              playTicks
              size={112}
            />
          ) : (
            <span
              className={`buzz-impact-pop flex h-24 w-24 items-center justify-center rounded-full border-4 border-buzz-navy text-5xl shadow-cartoon ${badgeClass}`}
              aria-hidden="true"
            >
              {isPie ? '🥧' : '💰'}
            </span>
          )}
        </div>
      </section>

      {/* Zone centrale : Attaquant + Rick (4 cols) | Cibles (8 cols) */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-stretch gap-5">
        {/* Attaquant */}
        <section className="buzz-panel-surface buzz-bevel-card col-span-4 flex flex-col items-center justify-between rounded-3xl border-4 border-buzz-navy p-6 text-center shadow-cartoon">
          <span
            className={`rounded-full border-2 border-buzz-navy px-4 py-1 text-xs font-black uppercase ${badgeClass}`}
          >
            {isPie ? 'Lanceur de tarte' : 'Voleur du tour'}
          </span>

          <div className="flex flex-col items-center gap-2">
            <CharacterAvatar
              avatarId={action.actorAvatarId}
              pose="happy"
              effects={isResolved ? ['confetti'] : []}
              size={128}
            />
            <div className="cartoon-outline text-3xl font-black text-buzz-yellow lg:text-4xl">
              {action.actorName}
            </div>
            {actor && (
              <div className="rounded-xl bg-black/35 px-4 py-1 text-xl font-black tabular-nums text-white">
                {actor.score} pts · #{actor.rank}
              </div>
            )}
            {!isResolved && (
              <div
                className={`mt-1 rounded-2xl border-2 border-buzz-navy px-4 py-2 text-base font-black uppercase shadow-cartoon ${badgeClass}`}
              >
                {formatFrenchTypography(
                  isPie ? '🥧 Buzz au bon moment !' : '📱 Choisis ta cible !',
                )}
              </div>
            )}
          </div>

          <div className="flex w-full items-center gap-3 rounded-2xl border-2 border-white/15 bg-black/30 px-3 py-2 text-left">
            <RickHost
              mood={isResolved ? (isPie ? 'clash' : 'celebrate') : 'sarcastic'}
              size={64}
              showDesk={false}
              stinger={showRareFahh ? 'fahh' : 'none'}
            />
            <p className="line-clamp-2 text-sm font-bold leading-snug text-white/90">
              {formatFrenchTypography(rickLine)}
            </p>
          </div>
        </section>

        {/* Grille des cibles éligibles */}
        <section className={`col-span-8 grid min-h-0 ${gridCols} items-center gap-4`}>
          {eligiblePlayers.map((target) => {
            const isVictim = action.resolvedTargetId === target.playerId;
            const dimmed = isResolved && !isVictim;
            const targetPie = pieState?.players.find((p) => p.playerId === target.playerId) ?? null;
            const targetEliminated = targetPie?.status === 'eliminated';

            return (
              <div
                key={target.playerId}
                style={
                  cursor === target.playerId
                    ? { outline: '5px solid #FFD166', backgroundColor: '#653c00' }
                    : undefined
                }
                className={`buzz-panel-surface buzz-bevel-card relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-3xl border-4 p-5 text-center shadow-cartoon transition-[transform,opacity] duration-200 ${
                  isVictim
                    ? isPie
                      ? 'scale-[1.04] border-pink-400 bg-pink-950/60'
                      : 'scale-[1.04] border-buzz-yellow bg-amber-950/60'
                    : dimmed
                      ? 'border-buzz-navy opacity-40'
                      : 'border-white/25'
                }`}
              >
                {/* Projectile animé GPU uniquement sur la victime */}
                {isVictim && isPie && (
                  <span
                    className="buzz-pie-fly pointer-events-none absolute text-7xl"
                    aria-hidden="true"
                  >
                    🥧
                  </span>
                )}

                <CharacterAvatar
                  avatarId={target.avatarId}
                  pose={isVictim ? 'shocked' : isResolved ? 'idle' : 'thinking'}
                  effects={isVictim && isPie ? ['pie_splat'] : []}
                  size={isVictim ? 112 : 92}
                />

                <div
                  className="w-full rounded-xl border-2 border-buzz-navy px-3 py-1"
                  style={{ backgroundColor: target.podiumColor }}
                >
                  <div className="truncate text-2xl font-black text-buzz-navy">{target.name}</div>
                </div>

                {isPie && targetPie ? (
                  <div className="flex items-center gap-2 text-lg font-black">
                    {targetEliminated ? (
                      <span className="text-buzz-coral">💀 Hors jeu</span>
                    ) : (
                      <span className="text-white">
                        {'❤️'.repeat(targetPie.lives)}
                        {targetPie.lives === 1 ? ' Dernière vie !' : ''}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-lg font-black tabular-nums">
                    <span className="text-buzz-cyan">#{target.rank}</span>
                    <span className="text-white">{target.score} pts</span>
                  </div>
                )}

                {isVictim && (
                  <span
                    className={`buzz-impact-pop rounded-full border-2 border-buzz-navy px-4 py-1 text-base font-black uppercase tabular-nums ${
                      isPie
                        ? targetEliminated
                          ? 'bg-buzz-coral text-white'
                          : 'bg-pink-400 text-buzz-navy'
                        : 'bg-buzz-coral text-white'
                    }`}
                  >
                    {isPie
                      ? targetEliminated
                        ? '💀 ÉLIMINÉ !'
                        : `-1 VIE ! (❤️ ${targetPie?.lives ?? 0} restante)`
                      : victimLost > 0
                        ? `VOLÉ ! -${victimLost} pts`
                        : 'CAISSE VIDE !'}
                  </span>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
