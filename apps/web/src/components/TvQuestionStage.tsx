import {
  formatFrenchTypography,
  type GameStateSnapshot,
  type PlayerAnswerSummary,
  type PlayerInGame,
} from '@buzz/shared';
import gsap from 'gsap';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../lib/audio';
import { getTvRoundStageConfig } from '../stages/registry';
import { BuzzCountdownTimer } from './BuzzCountdownTimer';
import { CharacterAvatar } from './CharacterAvatar';
import { RickHost } from './RickHost';

export interface TvQuestionStageProps {
  snapshot: GameStateSnapshot;
  isHostSpeaking: boolean;
}

const CHOICE_STYLES = [
  { key: 'A', bg: 'bg-buzz-coral', text: 'text-white', hex: '#FF5A5F' },
  { key: 'B', bg: 'bg-buzz-cyan', text: 'text-buzz-navy', hex: '#00C2FF' },
  { key: 'C', bg: 'bg-buzz-yellow', text: 'text-buzz-navy', hex: '#FFD166' },
  { key: 'D', bg: 'bg-buzz-green', text: 'text-buzz-navy', hex: '#06D6A0' },
] as const;

export function TvQuestionStage({ snapshot, isHostSpeaking }: TvQuestionStageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rankCardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const scoreSpanElsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const prevAnsweredIdsRef = useRef<Set<string>>(new Set());
  const revealTriggeredKeyRef = useRef<string | null>(null);
  const latestRevealDataRef = useRef<{
    reveal: GameStateSnapshot['reveal'];
    stageConfig: ReturnType<typeof getTvRoundStageConfig>;
  }>({
    reveal: null,
    stageConfig: getTvRoundStageConfig(null),
  });

  const phase = snapshot.phase;
  const question = snapshot.currentQuestion;
  const reveal = phase === 'REVEAL' ? snapshot.reveal : null;
  const isReveal = phase === 'REVEAL' && reveal !== null;
  const stageConfig = getTvRoundStageConfig(snapshot.currentRound?.id);
  const revealKey = isReveal && reveal ? `${reveal.questionId}-${snapshot.phaseStartedAt}` : null;

  latestRevealDataRef.current = { reveal, stageConfig };

  // 0 = pré-reveal (ordre précédent), 1 = pastilles révélées, 2 = comptage scores, 3 = échange FLIP + badges
  const [revealStage, setRevealStage] = useState<0 | 1 | 2 | 3>(0);
  const [useNewOrder, setUseNewOrder] = useState(false);
  const [scoreCounting, setScoreCounting] = useState(false);

  const players = snapshot.players;
  const isCompact = players.length >= 7;

  const resultsByPlayer = useMemo(() => {
    const map = new Map<string, PlayerAnswerSummary>();
    if (reveal) {
      for (const r of reveal.playerResults) {
        map.set(r.playerId, r);
      }
    }
    return map;
  }, [reveal]);

  // Sons de verrouillage buzzer temps réel pendant ANSWERING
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

  // Réinitialisation hors REVEAL
  useEffect(() => {
    if (!isReveal) {
      setRevealStage(0);
      setUseNewOrder(false);
      setScoreCounting(false);
      revealTriggeredKeyRef.current = null;
      prevTopsRef.current.clear();
    }
  }, [isReveal, question?.id]);

  // Ordre du classement : previousRank en Temps 0..2, puis rank réel au Temps 3 (déclenche FLIP GPU)
  const orderedPlayers = useMemo<PlayerInGame[]>(() => {
    const copy = [...players];
    if (isReveal && !useNewOrder) {
      copy.sort((a, b) => {
        const resA = resultsByPlayer.get(a.playerId);
        const resB = resultsByPlayer.get(b.playerId);
        const prevA = resA?.previousRank ?? a.previousRank;
        const prevB = resB?.previousRank ?? b.previousRank;
        return prevA - prevB || a.seatIndex - b.seatIndex;
      });
      return copy;
    }
    copy.sort(
      (a, b) =>
        a.rank - b.rank ||
        b.score - a.score ||
        b.correctCount - a.correctCount ||
        a.seatIndex - b.seatIndex,
    );
    return copy;
  }, [players, isReveal, useNewOrder, resultsByPlayer]);

  // Entrée échelonnée des choix à l'apparition de la question (useLayoutEffect = 0 flash pré-peinture)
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
          duration: 0.34,
          stagger: 0.055,
          ease: 'power2.out',
          overwrite: 'auto',
          clearProps: 'transform,opacity',
        },
      );
    }, rootRef);
    return () => ctx.revert();
  }, [questionId]);

  // Chorégraphie Buzz! PS3 en 3 temps lors de l'entrée en REVEAL
  useEffect(() => {
    if (!revealKey || !rootRef.current) {
      return;
    }
    const { reveal: activeReveal, stageConfig: activeStageConfig } = latestRevealDataRef.current;
    if (!activeReveal) {
      return;
    }
    if (revealTriggeredKeyRef.current === revealKey) {
      return;
    }
    revealTriggeredKeyRef.current = revealKey;

    // Force l'affichage initial des scores à previousScore directement sur le DOM (0 re-render)
    for (const r of activeReveal.playerResults) {
      const span = scoreSpanElsRef.current.get(r.playerId);
      if (span) {
        span.textContent = String(r.previousScore);
      }
    }

    const ctx = gsap.context(() => {
      // Temps 1 (0.0s -> 0.55s) : révélation pastilles + FX + stinger Rick (fahh / sweep / speed_king)
      setRevealStage(1);
      activeStageConfig.triggerRevealFx(activeReveal);

      if (activeReveal.hostReaction.stinger === 'fahh') {
        audioEngine.playClashFahh();
      } else if (activeReveal.hostReaction.stinger === 'sweep') {
        audioEngine.playSweep();
      } else if (activeReveal.hostReaction.stinger === 'speed_king') {
        audioEngine.playSpeedKing();
      } else if (activeReveal.playerResults.some((r) => r.isCorrect)) {
        audioEngine.playCorrect();
      } else {
        audioEngine.playWrong();
      }

      gsap.fromTo(
        '.buzz-vote-pill',
        { rotationY: -90, scale: 0.85 },
        {
          rotationY: 0,
          scale: 1,
          duration: 0.38,
          stagger: 0.05,
          ease: 'back.out(1.6)',
          overwrite: 'auto',
          clearProps: 'transform',
        },
      );

      // Temps 2 (0.55s -> 1.25s) : comptage fluide des scores sur les refs DOM (0 re-render React)
      gsap.delayedCall(0.55, () => {
        setRevealStage(2);
        const anyScoreChanged = activeReveal.playerResults.some(
          (r) => r.score !== r.previousScore,
        );
        if (anyScoreChanged) {
          setScoreCounting(true);
          audioEngine.playScoreTick();
        }
        for (const r of activeReveal.playerResults) {
          if (r.score === r.previousScore) {
            continue;
          }
          const counter = { val: r.previousScore };
          const span = scoreSpanElsRef.current.get(r.playerId);
          gsap.to(counter, {
            val: r.score,
            duration: 0.66,
            ease: 'power2.out',
            onUpdate: () => {
              if (span) {
                span.textContent = String(Math.round(counter.val));
              }
            },
            onComplete: () => {
              if (span) {
                span.textContent = String(r.score);
              }
            },
          });
        }
      });

      // Temps 3 (1.25s -> 2.4s) : capture des positions avant réordonnancement FLIP GPU
      gsap.delayedCall(1.25, () => {
        setScoreCounting(false);
        const tops = new Map<string, number>();
        for (const [pid, el] of rankCardElsRef.current.entries()) {
          tops.set(pid, el.offsetTop);
        }
        prevTopsRef.current = tops;

        const someoneMoved = activeReveal.playerResults.some((r) => r.rankDelta !== 0);
        if (someoneMoved) {
          audioEngine.playRankWhoosh();
        }
        if (activeReveal.isNewLeader) {
          audioEngine.playNewLeader();
        }

        setRevealStage(3);
        setUseNewOrder(true);
      });
    }, rootRef);

    return () => ctx.revert();
  }, [revealKey]);

  // Application de l'animation FLIP physique GPU-only (translate3d + scale, 0 box-shadow animé)
  useLayoutEffect(() => {
    if (!useNewOrder || !revealKey || prevTopsRef.current.size === 0 || !rootRef.current) {
      return;
    }

    const prevTops = prevTopsRef.current;
    prevTopsRef.current = new Map();

    const animatedEls: HTMLDivElement[] = [];
    const ctx = gsap.context(() => {
      for (const [playerId, el] of rankCardElsRef.current.entries()) {
        const prevTop = prevTops.get(playerId);
        if (prevTop === undefined) {
          continue;
        }
        const nextTop = el.offsetTop;
        const deltaY = prevTop - nextTop;
        if (Math.abs(deltaY) > 1) {
          animatedEls.push(el);
          gsap.killTweensOf(el);
          gsap.fromTo(
            el,
            {
              y: deltaY,
              scale: deltaY > 0 ? 1.05 : 0.97,
              zIndex: deltaY > 0 ? 25 : 5,
            },
            {
              y: 0,
              scale: 1,
              duration: 0.72,
              ease: 'power3.out',
              overwrite: 'auto',
              clearProps: 'transform,zIndex',
            },
          );
        }
      }
    }, rootRef);

    return () => {
      for (const el of animatedEls) {
        gsap.killTweensOf(el);
      }
      ctx.revert();
    };
  }, [useNewOrder, revealKey]);

  if (!question) {
    return null;
  }

  const answeredCount = players.filter((p) => p.hasAnswered).length;
  const hostMood = isReveal
    ? reveal.hostReaction.mood
    : phase === 'QUESTION_READING' && isHostSpeaking
      ? 'speaking'
      : 'idle';

  const heroPlayer = isReveal
    ? reveal.newLeaderId && reveal.isNewLeader
      ? (players.find((p) => p.playerId === reveal.newLeaderId) ?? null)
      : reveal.questionWinnerId
        ? (players.find((p) => p.playerId === reveal.questionWinnerId) ?? null)
        : null
    : null;

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-0 w-full max-w-[112rem] flex-col gap-3 py-1"
    >
      {/* ZONE 1 : Bandeau Jumbotron supérieur 1080p + chrono canvas RAF */}
      <section className="buzz-panel-surface buzz-bevel-card grid shrink-0 grid-cols-[minmax(0,1fr)_7.25rem] items-center gap-5 rounded-3xl border-4 border-buzz-navy px-7 py-4 shadow-cartoon">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wide lg:text-sm">
            <span className={`rounded-lg border-2 border-buzz-navy px-3 py-0.5 ${stageConfig.badgeClass}`}>
              {stageConfig.badgeLabel}
            </span>
            <span className="rounded-lg bg-white/15 px-2.5 py-0.5 text-white tabular-nums">
              {snapshot.currentRound?.unlimitedUntilWinner
                ? `Q${question.questionNumber}`
                : `Q${question.questionNumber}/${question.totalQuestionsInRound}`}
            </span>
            <span className="rounded-lg bg-black/35 px-2.5 py-0.5 text-buzz-yellow">
              {formatFrenchTypography(question.category)}
            </span>
            {phase === 'QUESTION_READING' && (
              <span className="rounded-lg bg-buzz-cyan px-2.5 py-0.5 text-buzz-navy">
                {isHostSpeaking ? '🎙️ Écoute Rick…' : 'Préparez-vous…'}
              </span>
            )}
          </div>
          <h2 className="line-clamp-2 text-pretty text-2xl font-black leading-tight text-white md:text-3xl lg:text-4xl">
            {formatFrenchTypography(question.textScreen)}
          </h2>
        </div>

        {/* Emplacement fixe (zéro layout shift entre READING / ANSWERING / REVEAL) */}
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

      {/* ZONES 2, 3, 4 : 4 Réponses (5 cols) | Rick & Infos (3 cols) | Classement FLIP (4 cols) */}
      <div className="grid min-h-0 flex-1 grid-cols-12 items-stretch gap-4 lg:gap-5">
        {/* ZONE 2 : 4 barres de réponses verticales (rendu/couleurs 100 % identiques aux buzzers mobiles) */}
        <section className="col-span-5 flex min-h-0 flex-col justify-center gap-4 py-5 lg:gap-5 lg:py-7">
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
                  className={`relative flex h-full w-full items-center gap-4 overflow-hidden rounded-3xl border-4 border-buzz-navy px-6 py-3 ring-2 ring-inset ring-white/30 shadow-cartoon transition-[transform,opacity] duration-300 ${style.bg} ${style.text} ${stateClass}`}
                >
                  {/* Calque doré GPU-only (opacity) sur la bonne réponse en REVEAL */}
                  {isCorrect && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[1.25rem] border-4 border-yellow-200"
                    />
                  )}

                  <span className="flex-1 text-pretty text-2xl font-black leading-tight lg:text-3xl">
                    {phase === 'QUESTION_READING' ? '• • •' : formatFrenchTypography(choice)}
                  </span>

                  {isReveal && (
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="rounded-xl bg-buzz-navy px-3.5 py-1 text-base font-black text-white tabular-nums">
                        {isCorrect ? '✓ ' : ''}
                        {voteCount} vote{voteCount > 1 ? 's' : ''}
                      </span>
                      {voters.length > 0 && (
                        <div className="flex items-center gap-1">
                          {voters.map((voter) => (
                            <span
                              key={voter.playerId}
                              title={voter.name}
                              className="h-4 w-4 rounded-full border-2 border-buzz-navy"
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
        </section>

        {/* ZONE 3 : Scène centrale 2.5D — Animateur Rick + échelle Rapid-O-Buzzer */}
        <section className="buzz-panel-surface relative col-span-3 flex min-h-0 flex-col items-center justify-end overflow-hidden rounded-3xl border-4 border-buzz-navy px-3 pt-3 shadow-cartoon">
          {/* Compteur de buzz ou échelle des points vitesse */}
          <div className="relative z-10 mb-auto flex w-full flex-col items-center gap-2">
            <span className="rounded-full border-2 border-buzz-navy bg-black/45 px-4 py-1 text-xs font-black uppercase tracking-wider text-buzz-cyan tabular-nums lg:text-sm">
              {phase === 'ANSWERING'
                ? `${answeredCount} / ${players.length} buzz`
                : isReveal && heroPlayer
                  ? reveal.isNewLeader
                    ? `👑 ${heroPlayer.name}`
                    : `⚡ ${heroPlayer.name}`
                  : 'Plateau en direct'}
            </span>

            {stageConfig.showSpeedLadder && stageConfig.speedTierPoints && !isReveal && (
              <div className="flex flex-wrap justify-center gap-1.5">
                {stageConfig.speedTierPoints.slice(0, Math.min(4, Math.max(2, players.length))).map((pts, i) => (
                  <span
                    key={pts}
                    className={`rounded-lg border-2 border-buzz-navy px-2 py-0.5 text-xs font-black tabular-nums ${
                      i === 0
                        ? 'bg-buzz-yellow text-buzz-navy'
                        : i === 1
                          ? 'bg-slate-200 text-buzz-navy'
                          : 'bg-white/15 text-white'
                    }`}
                  >
                    #{i + 1} · {pts}
                  </span>
                ))}
              </div>
            )}
          </div>

          <RickHost
            mood={hostMood}
            speaking={phase === 'QUESTION_READING' && isHostSpeaking}
            line={isReveal ? reveal.hostReaction.line : null}
            stinger={isReveal ? reveal.hostReaction.stinger : 'none'}
            size={isReveal ? 148 : 168}
            showDesk
          />
        </section>

        {/* ZONE 4 : Classement permanent trié façon Buzz! PS3 avec FLIP GPU */}
        <section
          className={`relative col-span-4 flex min-h-0 flex-col justify-center overflow-hidden ${
            isCompact ? 'gap-1.5' : 'gap-2.5'
          }`}
          style={{ contain: 'layout paint' }}
        >
          {orderedPlayers.map((player) => {
            const result = resultsByPlayer.get(player.playerId);
            const pieState =
              snapshot.roundState?.kind === 'pie-fight'
                ? (snapshot.roundState.players.find((p) => p.playerId === player.playerId) ?? null)
                : null;
            const isEliminatedInPie = pieState?.status === 'eliminated';
            const showVoteReveal = isReveal && revealStage >= 1 && result !== undefined;
            const showDeltaBadge =
              isReveal && revealStage >= 3 && result !== undefined && result.rankDelta !== 0;
            const displayRank =
              isReveal && !useNewOrder ? (result?.previousRank ?? player.previousRank) : player.rank;
            const isCardNewLeader =
              isReveal && revealStage >= 3 && reveal.isNewLeader && reveal.newLeaderId === player.playerId;

            const votedStyle =
              showVoteReveal && result.choiceIndex !== null
                ? (CHOICE_STYLES[result.choiceIndex] ?? null)
                : null;

            const buzzDotClass =
              phase === 'ANSWERING' && player.hasAnswered
                ? 'bg-buzz-green'
                : showVoteReveal && result.isCorrect
                  ? 'bg-buzz-green'
                  : showVoteReveal
                    ? 'bg-buzz-coral'
                    : 'bg-white/25';

            return (
              <div
                key={player.playerId}
                ref={(el) => {
                  if (el) {
                    rankCardElsRef.current.set(player.playerId, el);
                  } else {
                    rankCardElsRef.current.delete(player.playerId);
                  }
                }}
                className={`buzz-panel-surface relative flex items-center gap-3 rounded-2xl border-4 border-buzz-navy shadow-cartoon ${
                  isCompact ? 'px-3 py-1.5' : 'px-4 py-2.5'
                } ${isCardNewLeader ? 'border-buzz-yellow' : ''} ${
                  !player.connected || isEliminatedInPie ? 'opacity-45' : ''
                }`}
              >
                {/* Ruban Nouveau Leader */}
                {isCardNewLeader && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-buzz-navy bg-buzz-yellow px-3 py-0.5 text-[11px] font-black uppercase text-buzz-navy">
                    👑 NOUVEAU LEADER !
                  </span>
                )}

                {/* Pastille vote / points / ordre de buzz */}
                <div
                  className={`buzz-vote-pill flex shrink-0 flex-col items-center justify-center rounded-xl border-2 border-buzz-navy font-black leading-none ${
                    isCompact ? 'h-10 w-16 text-xs' : 'h-12 w-20 text-sm'
                  } ${
                    showVoteReveal
                      ? result.isCorrect
                        ? 'bg-buzz-green text-buzz-navy'
                        : 'bg-buzz-coral text-white'
                      : phase === 'ANSWERING' && player.hasAnswered
                        ? 'bg-buzz-cyan text-buzz-navy'
                        : 'bg-black/35 text-white/35'
                  }`}
                  style={
                    showVoteReveal && votedStyle
                      ? { borderColor: votedStyle.hex, borderWidth: 3 }
                      : undefined
                  }
                >
                  {showVoteReveal ? (
                    <>
                      <span className="tabular-nums">{stageConfig.formatRevealPoints(result)}</span>
                      {result.isCorrect && result.responseTimeMs !== null && stageConfig.showSpeedLadder && (
                        <span className="mt-0.5 text-[10px] font-bold opacity-85 tabular-nums">
                          {(result.responseTimeMs / 1000).toFixed(2)}s
                        </span>
                      )}
                    </>
                  ) : phase === 'ANSWERING' && player.hasAnswered ? (
                    <span>{stageConfig.formatBuzzPill(player)}</span>
                  ) : (
                    <span>—</span>
                  )}
                </div>

                {/* Rang + Nom + Score animé en direct */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-black tabular-nums ${
                        displayRank === 1
                          ? 'bg-buzz-yellow text-buzz-navy'
                          : 'bg-black/40 text-buzz-cyan'
                      }`}
                    >
                      #{displayRank}
                    </span>
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${buzzDotClass}`}
                      aria-hidden="true"
                    />
                    <span
                      className={`truncate font-black text-white ${
                        isCompact ? 'text-sm' : 'text-lg lg:text-xl'
                      }`}
                    >
                      {player.name}
                    </span>
                    {player.streak >= 2 && !isEliminatedInPie && (
                      <span className="shrink-0 rounded-full bg-buzz-yellow px-1.5 py-0.5 text-[10px] font-black text-buzz-navy">
                        🔥{player.streak}
                      </span>
                    )}
                    {pieState && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                          isEliminatedInPie
                            ? 'bg-buzz-coral text-white'
                            : 'bg-black/45 text-white'
                        }`}
                      >
                        {isEliminatedInPie ? '💀 ÉLIMINÉ' : '❤️'.repeat(pieState.lives)}
                      </span>
                    )}
                    {showDeltaBadge && result && (
                      <span
                        className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                          result.rankDelta > 0
                            ? 'bg-buzz-green text-buzz-navy'
                            : 'bg-buzz-coral text-white'
                        }`}
                      >
                        {result.rankDelta > 0 ? `▲+${result.rankDelta}` : `▼${result.rankDelta}`}
                      </span>
                    )}
                  </div>

                  <div
                    className={`font-black tabular-nums leading-tight transition-colors duration-200 ${
                      isCompact ? 'text-base' : 'text-2xl'
                    } ${scoreCounting ? 'text-lime-300' : 'text-buzz-yellow'}`}
                  >
                    <span
                      ref={(el) => {
                        if (el) {
                          scoreSpanElsRef.current.set(player.playerId, el);
                        } else {
                          scoreSpanElsRef.current.delete(player.playerId);
                        }
                      }}
                    >
                      {isReveal && revealStage < 2
                        ? (result?.previousScore ?? player.previousScore)
                        : player.score}
                    </span>{' '}
                    <span className="text-xs font-bold uppercase text-white/55">pts</span>
                  </div>
                </div>

                {/* Portrait compact */}
                <div
                  className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-buzz-navy p-0.5 ${
                    isCompact ? 'h-10 w-10' : 'h-14 w-14'
                  }`}
                  style={{ backgroundColor: player.podiumColor }}
                >
                  <CharacterAvatar
                    avatarId={player.avatarId}
                    pose={player.pose}
                    effects={player.activeEffects}
                    size={isCompact ? 36 : 50}
                    animated={false}
                  />
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
