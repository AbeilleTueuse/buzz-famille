import {
  formatFrenchTypography,
  type FinalCountdownRoundState,
  type FinalCountdownTowerState,
  type GameStateSnapshot,
  type PlayerAnswerSummary,
  type PlayerInGame,
} from '@buzz/shared';
import gsap from 'gsap';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { audioEngine } from '../lib/audio';
import { tvFx } from '../lib/fxCanvas';
import { BuzzCountdownTimer } from './BuzzCountdownTimer';
import { CharacterAvatar } from './CharacterAvatar';
import { RickHost } from './RickHost';
import type { TvQuestionStageProps } from './TvQuestionStage';

const CHOICE_STYLES = [
  { key: 'A', bg: 'bg-buzz-coral', text: 'text-white' },
  { key: 'B', bg: 'bg-buzz-cyan', text: 'text-buzz-navy' },
  { key: 'C', bg: 'bg-buzz-yellow', text: 'text-buzz-navy' },
  { key: 'D', bg: 'bg-buzz-green', text: 'text-buzz-navy' },
] as const;

function getPillarBgColor(
  tower: FinalCountdownTowerState,
  altitudeMs: number,
  isReveal: boolean,
): string {
  if (tower.status === 'eliminated') {
    return '#334155';
  }
  if (isReveal) {
    if (tower.lastOutcome === 'boost' || tower.lastOutcome === 'saved') {
      return '#06D6A0';
    }
    if (tower.lastOutcome === 'drop') {
      return '#FF3B4E';
    }
  }
  if (tower.status === 'frozen') {
    return '#00C2FF';
  }
  const ratio = tower.maxAltitudeMs > 0 ? altitudeMs / tower.maxAltitudeMs : 0;
  if (ratio <= 0.2) {
    return '#FF3B4E';
  }
  if (ratio <= 0.42) {
    return '#F59E0B';
  }
  return '#FFD166';
}

function formatAltitudeSec(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return `${sec.toFixed(1).replace('.', ',')}s`;
}

function getSprintState(snapshot: GameStateSnapshot): FinalCountdownRoundState | null {
  return snapshot.roundState?.kind === 'final-countdown' ? snapshot.roundState : null;
}

/**
 * Scène Sprint Final (final-countdown) fidèle à Buzz! PS3 :
 * - Tours élévatrices 2.5D animées EXCLUSIVEMENT en GPU (`translate3d` + `scaleY`, 0 `height`, 0 `blur`).
 * - Boucle `requestAnimationFrame` unique pilotant directement les refs DOM (0 re-render React en chute).
 * - Crash en direct + boost 1er juste + pénalité faux + Rick qui clash ("FAAAAHHHHH !").
 */
export function TvFinalCountdownStage({ snapshot, isHostSpeaking }: TvQuestionStageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shaftWrapRef = useRef<HTMLDivElement | null>(null);
  const pillarElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const headElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const timeElsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const trackHeightRef = useRef<number>(360);
  const prevAnsweredIdsRef = useRef<Set<string>>(new Set());
  const seenEliminatedRef = useRef<Set<string>>(new Set());
  const latestRevealDataRef = useRef<{
    reveal: GameStateSnapshot['reveal'];
    sprint: FinalCountdownRoundState | null;
    players: PlayerInGame[];
    towersByPlayerId: Map<string, FinalCountdownTowerState>;
  }>({
    reveal: null,
    sprint: null,
    players: [],
    towersByPlayerId: new Map(),
  });

  const phase = snapshot.phase;
  const question = snapshot.currentQuestion;
  const reveal = phase === 'REVEAL' ? snapshot.reveal : null;
  const isReveal = phase === 'REVEAL' && reveal !== null;
  const sprint = getSprintState(snapshot);
  const players = snapshot.players;

  const towersByPlayerId = useMemo(() => {
    const map = new Map<string, FinalCountdownTowerState>();
    if (sprint) {
      for (const t of sprint.towers) {
        map.set(t.playerId, t);
      }
    }
    return map;
  }, [sprint]);

  const resultsByPlayerId = useMemo(() => {
    const map = new Map<string, PlayerAnswerSummary>();
    if (reveal) {
      for (const r of reveal.playerResults) {
        map.set(r.playerId, r);
      }
    }
    return map;
  }, [reveal]);

  latestRevealDataRef.current = { reveal, sprint, players, towersByPlayerId };
  const revealKey = isReveal && reveal ? `${reveal.questionId}-${snapshot.phaseStartedAt}` : null;

  const applyTowerVisual = useCallback(
    (
      playerId: string,
      tower: FinalCountdownTowerState,
      altitudeMs: number,
      revealMode = false,
    ): void => {
      const ratio = Math.max(0, Math.min(1, altitudeMs / Math.max(1, tower.maxAltitudeMs)));
      const travelPx = Math.max(80, trackHeightRef.current - 126);
      const yPx = -Math.round(ratio * travelPx);

      const pillar = pillarElsRef.current.get(playerId);
      if (pillar) {
        pillar.style.transform = `translate3d(0,0,0) scaleY(${ratio.toFixed(4)})`;
        pillar.style.backgroundColor = getPillarBgColor(tower, altitudeMs, revealMode);
      }

      const head = headElsRef.current.get(playerId);
      if (head) {
        head.style.transform = `translate3d(0, ${yPx}px, 0)`;
      }

      const label = timeElsRef.current.get(playerId);
      if (label) {
        label.textContent = tower.status === 'eliminated' ? 'OUT' : formatAltitudeSec(altitudeMs);
      }
    },
    [],
  );

  // Mesure la hauteur du puits des tours (resize-safe, sans écraser les tweens de REVEAL)
  useEffect(() => {
    const measure = (): void => {
      const h = shaftWrapRef.current?.clientHeight ?? 0;
      if (h > 100) {
        trackHeightRef.current = h;
      }
      if (!sprint || isReveal || sprint.isDraining) {
        return;
      }
      for (const t of sprint.towers) {
        applyTowerVisual(t.playerId, t, t.altitudeMs, false);
      }
    };
    measure();
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, [players.length, isReveal, sprint, applyTowerVisual]);

  // Sons de buzzer temps réel pendant ANSWERING
  useEffect(() => {
    if (phase !== 'ANSWERING') {
      prevAnsweredIdsRef.current.clear();
      return;
    }
    for (const player of players) {
      if (player.hasAnswered && !prevAnsweredIdsRef.current.has(player.playerId)) {
        prevAnsweredIdsRef.current.add(player.playerId);
        audioEngine.playBuzzerLock(player.answerOrder ?? prevAnsweredIdsRef.current.size);
      }
    }
  }, [phase, players]);

  // Détection crash en live (pendant ANSWERING ou REVEAL) -> onde de choc + son crash sur la colonne exacte
  useEffect(() => {
    if (!sprint) {
      return;
    }
    const newlyCrashed = sprint.recentlyEliminatedIds.filter(
      (id) => !seenEliminatedRef.current.has(id),
    );
    if (newlyCrashed.length === 0) {
      return;
    }
    for (const pid of newlyCrashed) {
      seenEliminatedRef.current.add(pid);
      const colIdx = players.findIndex((p) => p.playerId === pid);
      const colFrac = players.length > 0 ? (colIdx + 0.5) / players.length : 0.5;
      // Le puits des tours occupe environ les 7/12 droits de l'écran (x ≈ 0.44 -> 0.96)
      const normX = 0.44 + colFrac * 0.52;
      tvFx.burstClashShock(normX, 0.8);
    }
    audioEngine.playTowerEliminated();
  }, [sprint, players]);

  // Entrée échelonnée des choix à chaque question (useLayoutEffect = 0 flash pré-peinture)
  const questionId = question?.id ?? null;
  useLayoutEffect(() => {
    if (!questionId || !rootRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.buzz-choice-bar',
        { x: -24, opacity: 0 },
        {
          x: 0,
          opacity: 1,
          duration: 0.3,
          stagger: 0.045,
          ease: 'power2.out',
          overwrite: 'auto',
          clearProps: 'transform,opacity',
        },
      );
    }, rootRef);
    return () => ctx.revert();
  }, [questionId]);

  // Boucle RAF unique pendant la descente en direct (0 re-render React, immunisé contre le clock skew)
  useEffect(() => {
    if (!sprint || !sprint.isDraining || !sprint.drainStartedAtMs || snapshot.hostControls.paused) {
      if (sprint && !isReveal) {
        for (const t of sprint.towers) {
          applyTowerVisual(t.playerId, t, t.altitudeMs);
        }
      }
      return;
    }

    const initialElapsedMs = Math.max(0, snapshot.serverTimestamp - sprint.drainStartedAtMs);
    const localStartPerfMs = performance.now();
    const drainRate = sprint.drainRate;
    let rafId = 0;

    const tick = (): void => {
      const elapsedMs = initialElapsedMs + Math.max(0, performance.now() - localStartPerfMs);
      for (const tower of sprint.towers) {
        if (tower.status === 'alive') {
          const liveAlt = Math.max(0, tower.altitudeMs - elapsedMs * drainRate);
          applyTowerVisual(tower.playerId, tower, liveAlt);
        } else {
          applyTowerVisual(tower.playerId, tower, tower.altitudeMs);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [sprint, isReveal, snapshot.hostControls.paused, snapshot.serverTimestamp, applyTowerVisual]);

  // Chorégraphie REVEAL : tween numérique des tours (boosts turbo / chutes lourdes) + FX + stingers Rick
  useEffect(() => {
    if (!revealKey || !rootRef.current) {
      return;
    }
    const {
      reveal: activeReveal,
      sprint: activeSprint,
      players: activePlayers,
      towersByPlayerId: activeTowers,
    } = latestRevealDataRef.current;
    if (!activeReveal || !activeSprint) {
      return;
    }

    const ctx = gsap.context(() => {
      let playedBoost = false;
      let playedDrop = false;

      for (let i = 0; i < activePlayers.length; i += 1) {
        const player = activePlayers[i];
        if (!player) {
          continue;
        }
        const tower = activeTowers.get(player.playerId);
        if (!tower) {
          continue;
        }

        const startAlt = Math.max(
          0,
          Math.min(tower.maxAltitudeMs, tower.altitudeMs - tower.lastDeltaMs),
        );
        const endAlt = tower.altitudeMs;
        const colFrac = (i + 0.5) / Math.max(1, activePlayers.length);
        const normX = 0.44 + colFrac * 0.52;
        const endRatio = Math.max(0, Math.min(1, endAlt / Math.max(1, tower.maxAltitudeMs)));
        const normY = 0.84 - endRatio * 0.5;

        const isBoost = tower.lastOutcome === 'boost';
        const isDrop = tower.lastOutcome === 'drop' || tower.lastOutcome === 'eliminated';

        if (Math.abs(endAlt - startAlt) > 1) {
          const counter = { alt: startAlt };
          applyTowerVisual(player.playerId, tower, startAlt, true);
          gsap.to(counter, {
            alt: endAlt,
            duration: isBoost ? 0.62 : isDrop ? 0.52 : 0.42,
            ease: isBoost ? 'back.out(1.6)' : isDrop ? 'power3.in' : 'power2.out',
            onUpdate: () => applyTowerVisual(player.playerId, tower, counter.alt, true),
            onComplete: () => applyTowerVisual(player.playerId, tower, endAlt, true),
          });
        } else {
          applyTowerVisual(player.playerId, tower, endAlt, true);
        }

        if (isBoost) {
          if (!playedBoost) {
            playedBoost = true;
            audioEngine.playTowerBoost();
          }
          tvFx.burstSpeedSparks(normX, normY, '#FFD166', 26);
        } else if (tower.lastOutcome === 'drop' && !playedDrop) {
          playedDrop = true;
          audioEngine.playTowerDrop();
        }
      }

      if (activeSprint.winnerPlayerId) {
        const winIdx = activePlayers.findIndex((p) => p.playerId === activeSprint.winnerPlayerId);
        const winFrac = activePlayers.length > 0 ? (winIdx + 0.5) / activePlayers.length : 0.5;
        const winX = 0.44 + winFrac * 0.52;
        audioEngine.playNewLeader();
        tvFx.burstConfetti(winX, 0.34, 80, ['#FFD166', '#FDE047', '#FFFFFF', '#06D6A0']);
      } else if (activeReveal.hostReaction.stinger === 'fahh') {
        audioEngine.playClashFahh();
      } else if (!playedBoost && activeReveal.playerResults.some((r) => r.isCorrect)) {
        audioEngine.playCorrect();
      } else if (!playedBoost && !playedDrop) {
        audioEngine.playWrong();
      }
    }, rootRef);

    return () => ctx.revert();
  }, [revealKey, applyTowerVisual]);

  if (!question) {
    return null;
  }

  const aliveCount = sprint?.aliveCount ?? players.length;
  const totalCount = sprint?.totalPlayers ?? players.length;
  const drainRate = sprint?.drainRate ?? 1;
  const speedBadgeClass =
    drainRate >= 1.7
      ? 'bg-red-500 text-white'
      : drainRate >= 1.3
        ? 'bg-amber-400 text-buzz-navy'
        : 'bg-buzz-green text-buzz-navy';

  const hostMood = isReveal
    ? reveal.hostReaction.mood
    : isHostSpeaking
      ? 'speaking'
      : phase === 'ANSWERING'
        ? 'shocked'
        : 'speaking';

  const isCompact = players.length >= 6;

  return (
    <div ref={rootRef} className="flex h-full min-h-0 w-full max-w-[112rem] flex-col gap-3 py-1">
      {/* Bandeau Jumbotron Sprint Final en Or */}
      <section className="buzz-panel-surface buzz-bevel-card grid shrink-0 grid-cols-[minmax(0,1fr)_7.25rem] items-center gap-5 rounded-3xl border-4 border-buzz-yellow px-7 py-3.5 shadow-cartoon">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wide lg:text-sm">
            <span className="rounded-lg border-2 border-buzz-navy bg-buzz-yellow px-3 py-0.5 text-buzz-navy">
              🏆 SPRINT FINAL · OR
            </span>
            <span className={`rounded-lg border-2 border-buzz-navy px-2.5 py-0.5 tabular-nums ${speedBadgeClass}`}>
              Vitesse ×{drainRate.toFixed(1).replace('.', ',')}
            </span>
            <span className="rounded-lg bg-white/15 px-2.5 py-0.5 text-white tabular-nums">
              {aliveCount}/{totalCount} en lice
            </span>
            <span className="rounded-lg bg-black/35 px-2.5 py-0.5 text-buzz-yellow">
              {formatFrenchTypography(question.category)}
            </span>
          </div>
          <h2 className="line-clamp-2 text-pretty text-2xl font-black leading-tight text-white md:text-3xl lg:text-4xl">
            {formatFrenchTypography(question.textScreen)}
          </h2>
        </div>

        <div
          className={`flex h-28 w-28 shrink-0 items-center justify-center transition-opacity duration-300 ${
            phase !== 'REVEAL' ? 'visible opacity-100' : 'pointer-events-none invisible opacity-0'
          }`}
          aria-hidden={phase === 'REVEAL'}
        >
          {phase === 'QUESTION_READING' ? (
            <div
              className={`flex h-28 w-28 items-center justify-center gap-2 rounded-full border-4 border-buzz-navy bg-buzz-surface shadow-cartoon ${
                snapshot.hostControls.paused ? 'opacity-60' : ''
              }`}
              aria-label="Lecture en cours"
            >
              {[0, 0.12, 0.24, 0.12, 0].map((delay, barIdx) => (
                <span
                  key={barIdx}
                  className={`h-12 w-2.5 rounded-full ${
                    barIdx % 2 === 0 ? 'bg-buzz-coral' : 'bg-buzz-yellow'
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
            <BuzzCountdownTimer
              phaseEndsAt={snapshot.phaseEndsAt}
              phaseStartedAt={snapshot.phaseStartedAt}
              paused={snapshot.hostControls.paused}
              remainingMsWhenPaused={snapshot.remainingMsWhenPaused}
              playTicks={phase === 'ANSWERING'}
              size={112}
            />
          )}
        </div>
      </section>

      {/* Zone principale : 4 réponses + Rick (5 cols) | Tours élévatrices 2.5D (7 cols) */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-stretch gap-4 lg:gap-5">
        {/* COLONNE GAUCHE : 4 réponses 2.5D + Rick compact */}
        <section className="col-span-5 flex min-h-0 flex-col gap-2.5">
          <div className="flex min-h-0 flex-1 flex-col justify-center gap-3 py-2.5 lg:py-3.5">
            {question.choices.map((choice, idx) => {
              const style = CHOICE_STYLES[idx] ?? CHOICE_STYLES[0];
              const isCorrect = isReveal && reveal.correctIndex === idx;
              const voteCount = isReveal ? (reveal.choiceCounts[idx] ?? 0) : 0;
              const voters = isReveal
                ? reveal.playerResults
                    .filter((r) => r.choiceIndex === idx)
                    .map((r) => players.find((p) => p.playerId === r.playerId))
                    .filter((p): p is PlayerInGame => Boolean(p))
                : [];

              const stateClass =
                phase === 'QUESTION_READING'
                  ? 'opacity-40 scale-[0.98]'
                  : isReveal && !isCorrect
                    ? 'opacity-35 scale-[0.97]'
                    : isReveal && isCorrect
                      ? 'scale-[1.03] z-10'
                      : '';

              return (
                <div key={style.key} className="buzz-choice-bar flex min-h-0 flex-1">
                  <div
                    className={`relative flex h-full w-full items-center gap-3 overflow-hidden rounded-3xl border-4 border-buzz-navy px-5 py-2.5 ring-2 ring-inset ring-white/30 shadow-cartoon transition-[transform,opacity] duration-300 ${style.bg} ${style.text} ${stateClass}`}
                  >
                    {isCorrect && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[1.25rem] border-4 border-yellow-200"
                      />
                    )}
                    <span className="flex-1 text-pretty text-xl font-black leading-tight lg:text-2xl">
                      {phase === 'QUESTION_READING' ? '• • •' : formatFrenchTypography(choice)}
                    </span>
                    {isReveal && (
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="rounded-lg bg-buzz-navy px-2.5 py-0.5 text-sm font-black text-white tabular-nums">
                          {isCorrect ? '✓ ' : ''}
                          {voteCount}
                        </span>
                        {voters.length > 0 && (
                          <div className="flex items-center gap-1">
                            {voters.map((voter) => (
                              <span
                                key={voter.playerId}
                                className="h-3.5 w-3.5 rounded-full border-2 border-buzz-navy"
                                style={{ backgroundColor: voter.podiumColor }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Barre compacte Rick Host */}
          <div className="buzz-panel-surface flex shrink-0 items-center gap-3 rounded-2xl border-4 border-buzz-navy px-4 py-2 shadow-cartoon">
            <RickHost
              mood={hostMood}
              speaking={isHostSpeaking}
              stinger={isReveal ? reveal.hostReaction.stinger : 'none'}
              size={76}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-black uppercase tracking-wider text-buzz-yellow">
                Rick · Commentaires en direct
              </div>
              <div className="line-clamp-2 text-base font-black leading-snug text-white lg:text-lg">
                {isReveal
                  ? reveal.hostReaction.line
                  : phase === 'ANSWERING'
                    ? 'Vos tours descendent ! Répondez vite pour remonter !'
                    : 'Écoutez bien… la gravité ne fait pas de cadeau !'}
              </div>
            </div>
          </div>
        </section>

        {/* COLONNE DROITE : Puits des tours élévatrices 2.5D (60 FPS GPU-only) */}
        <section className="buzz-panel-surface buzz-tower-shaft relative col-span-7 flex min-h-0 flex-col overflow-hidden rounded-3xl border-4 border-buzz-navy px-4 pt-3 shadow-cartoon">
          {/* Repères d'altitude horizontaux statiques */}
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-between px-5 text-[10px] font-black uppercase tracking-widest text-buzz-yellow/80">
            <span>▲ Sommet 30s · Finale en Or</span>
            <span>Sprint Final — Buzz! 2.5D</span>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-[48%] border-t-2 border-dashed border-white/15"
          />

          {/* Puits des colonnes joueurs */}
          <div
            ref={shaftWrapRef}
            className="relative mt-4 grid min-h-0 flex-1 items-end gap-2.5 pb-1"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, players.length)}, minmax(0, 1fr))`,
              contain: 'layout paint',
            }}
          >
            {players.map((player) => {
              const tower = towersByPlayerId.get(player.playerId);
              const result = resultsByPlayerId.get(player.playerId);
              const isEliminated = tower?.status === 'eliminated';
              const isWinner = sprint?.winnerPlayerId === player.playerId;

              const avatarPose = isWinner
                ? 'happy'
                : isEliminated
                  ? 'shocked'
                  : isReveal && tower?.lastOutcome === 'boost'
                    ? 'happy'
                    : isReveal && tower?.lastOutcome === 'drop'
                      ? 'shocked'
                      : tower && tower.altitudeMs / tower.maxAltitudeMs <= 0.28
                        ? 'shocked'
                        : tower?.status === 'frozen'
                          ? 'idle'
                          : 'thinking';

              const outcomeBadge = isWinner
                ? { text: '👑 GAGNANT !', cls: 'bg-buzz-yellow text-buzz-navy' }
                : isEliminated
                  ? {
                      text: `💀 OUT #${player.rank}`,
                      cls: 'bg-red-600 text-white',
                    }
                  : isReveal && tower?.lastOutcome === 'boost'
                    ? {
                        text: `🚀 +${(tower.lastDeltaMs / 1000).toFixed(1).replace('.', ',')}s`,
                        cls: 'bg-buzz-yellow text-buzz-navy',
                      }
                    : isReveal && tower?.lastOutcome === 'saved'
                      ? {
                          text: `🛡️ +${(tower.lastDeltaMs / 1000).toFixed(1).replace('.', ',')}s`,
                          cls: 'bg-buzz-green text-buzz-navy',
                        }
                      : isReveal && tower?.lastOutcome === 'drop'
                        ? {
                            text: `💥 ${(tower.lastDeltaMs / 1000).toFixed(1).replace('.', ',')}s`,
                            cls: 'bg-buzz-coral text-white',
                          }
                        : phase === 'ANSWERING' && tower?.status === 'frozen'
                          ? { text: '🛡️ FIGÉ', cls: 'bg-buzz-cyan text-buzz-navy' }
                          : null;

              const votedColor =
                isReveal && result && result.choiceIndex !== null
                  ? (CHOICE_STYLES[result.choiceIndex]?.bg ?? 'bg-white/20')
                  : null;

              return (
                <div
                  key={player.playerId}
                  className="relative flex h-full min-w-0 flex-col items-center justify-end"
                >
                  {/* Pilier hydraulique 2.5D ancré en bas (transform: scaleY uniquement) */}
                  <div
                    ref={(el) => {
                      if (el) {
                        pillarElsRef.current.set(player.playerId, el);
                      } else {
                        pillarElsRef.current.delete(player.playerId);
                      }
                    }}
                    className={`buzz-tower-pillar absolute bottom-0 w-[68%] rounded-t-lg border-x-4 border-buzz-navy ${
                      isEliminated ? 'opacity-30' : 'opacity-95'
                    }`}
                    style={{
                      height: 'calc(100% - 126px)',
                      willChange: 'transform',
                    }}
                  />

                  {/* Tête de tour mobile (transform: translate3d uniquement) */}
                  <div
                    ref={(el) => {
                      if (el) {
                        headElsRef.current.set(player.playerId, el);
                      } else {
                        headElsRef.current.delete(player.playerId);
                      }
                    }}
                    className={`relative z-10 flex w-full flex-col items-center ${
                      isEliminated ? 'opacity-50' : ''
                    }`}
                    style={{ willChange: 'transform' }}
                  >
                    {/* Badge d'action flottant */}
                    <div className="mb-1 flex h-6 items-center justify-center">
                      {outcomeBadge && (
                        <span
                          className={`whitespace-nowrap rounded-full border-2 border-buzz-navy px-2 py-0.5 text-[10px] font-black uppercase tabular-nums ${outcomeBadge.cls}`}
                        >
                          {outcomeBadge.text}
                        </span>
                      )}
                    </div>

                    {/* Avatar sur la nacelle */}
                    <CharacterAvatar
                      avatarId={player.avatarId}
                      pose={avatarPose}
                      effects={isWinner ? ['crown', 'confetti'] : []}
                      size={isCompact ? 54 : 68}
                    />

                    {/* Plateforme 2.5D (verte si juste, rouge si faux au REVEAL façon Buzz!) + Nom + Altitude */}
                    <div
                      className={`buzz-bevel-card -mt-1 flex w-full flex-col items-center rounded-xl border-4 px-1.5 py-1 text-center shadow-cartoon ${
                        isEliminated
                          ? 'border-red-500'
                          : isReveal && result?.isCorrect
                            ? 'border-emerald-200'
                            : isReveal && result && !result.isCorrect
                              ? 'border-red-200'
                              : 'border-buzz-navy'
                      }`}
                      style={{
                        backgroundColor: isEliminated
                          ? '#334155'
                          : isReveal && result?.isCorrect
                            ? '#06D6A0'
                            : isReveal && result && !result.isCorrect
                              ? '#FF3B4E'
                              : player.podiumColor,
                      }}
                    >
                      <div className="flex w-full items-center justify-center gap-1">
                        {votedColor && (
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full border border-buzz-navy ${votedColor}`}
                          />
                        )}
                        <span
                          className={`truncate font-black leading-none ${
                            isEliminated || (isReveal && result && !result.isCorrect)
                              ? 'text-white'
                              : 'text-buzz-navy'
                          } ${isCompact ? 'text-xs' : 'text-sm'}`}
                        >
                          {player.name}
                        </span>
                      </div>
                      <span
                        ref={(el) => {
                          if (el) {
                            timeElsRef.current.set(player.playerId, el);
                          } else {
                            timeElsRef.current.delete(player.playerId);
                          }
                        }}
                        className={`mt-0.5 rounded-md bg-buzz-navy px-2 py-0.5 font-mono text-xs font-black leading-none tabular-nums ${
                          isEliminated ? 'text-red-400' : 'text-buzz-yellow'
                        }`}
                      >
                        {tower
                          ? isEliminated
                            ? 'OUT'
                            : formatAltitudeSec(tower.altitudeMs)
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Zone rouge danger au sol (ÉLIMINATION) */}
          <div className="buzz-danger-stripes -mx-4 flex shrink-0 items-center justify-center border-t-4 border-red-400 py-1.5 text-center">
            <span className="cartoon-outline text-xs font-black uppercase tracking-[0.2em] text-yellow-300 lg:text-sm">
              ⚠ SOL = ÉLIMINATION IMMÉDIATE ⚠
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
