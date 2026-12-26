import { closingTime } from '../stage3d/sequence';
import { FitText, QuizPanels } from './TvChoice';
import { CHOICE_STYLES, rankRows } from './choiceLabels';
import { type GameStateSnapshot, type PlayerAnswerSummary } from '@buzz/shared';
import gsap from 'gsap';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../lib/audio';
import { getTvRoundStageConfig } from '../stages/registry';

import { StagePortrait } from './StagePortrait';
import { RickHost } from './RickHost';

export interface TvQuestionStageProps {
  snapshot: GameStateSnapshot;
  isHostSpeaking: boolean;
  stage3dOverlay?: boolean;
}

export function TvQuestionStage({
  snapshot,
  isHostSpeaking,
  stage3dOverlay = false,
}: TvQuestionStageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rankCardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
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
        audioEngine.playBuzzerLock(player.buzzerSoundId);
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
  const orderedPlayers = useMemo(
    () => rankRows(players, isReveal && !useNewOrder, resultsByPlayer),
    [players, isReveal, useNewOrder, resultsByPlayer],
  );
  // Entrée échelonnée des choix à l'apparition de la question (useLayoutEffect = 0 flash pré-peinture)
  const questionId = question?.id ?? null;
  useLayoutEffect(() => {
    if (
      !questionId ||
      !rootRef.current ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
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

  const paused = snapshot.hostControls.paused;
  const pausedReveal = useRef<string | null>(null);
  const timing = useRef(snapshot);
  timing.current = snapshot;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useLayoutEffect(() => {
    if (!revealKey || !rootRef.current) return;
    const { reveal: activeReveal, stageConfig: activeStageConfig } = latestRevealDataRef.current;
    if (!activeReveal) return;
    const snap = timing.current;
    const remaining = (snap.phaseEndsAt ?? snap.serverTimestamp) - snap.serverTimestamp;
    const finish = () => {
      setRevealStage(3);
      setUseNewOrder(true);
      setScoreCounting(false);
      prevTopsRef.current.clear();
    };
    if (paused) pausedReveal.current = revealKey;
    if (
      pausedReveal.current === revealKey ||
      remaining < 2000 ||
      snap.serverTimestamp - snap.phaseStartedAt > 400
    ) {
      revealTriggeredKeyRef.current = revealKey;
      finish();
      return;
    }
    const playFx = revealTriggeredKeyRef.current !== revealKey;
    revealTriggeredKeyRef.current = revealKey;
    if (playFx) {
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
    }
    if (reduced) {
      finish();
      return;
    }
    // Schedule semantic state from elapsed server time. GSAP's lag smoothing
    // can otherwise delay the verdict until the next question on slow frames.
    const age = Math.max(0, snap.serverTimestamp - snap.phaseStartedAt);
    setRevealStage(0);
    setUseNewOrder(false);
    const verdictTimer = window.setTimeout(()=>setRevealStage(1),Math.max(0,320-age));
    const gainTimer = window.setTimeout(()=>{
      setRevealStage(2);
      if (activeReveal.playerResults.some((r) => r.score !== r.previousScore)) {
        setScoreCounting(true);
        audioEngine.playScoreTick();
      }
    }, Math.max(0,700-age));
    const orderTimer = window.setTimeout(()=>{
          const tops = new Map<string, number>();
          for (const [id, el] of rankCardElsRef.current)
            tops.set(id, el.getBoundingClientRect().top);
          prevTopsRef.current = tops;
          if (activeReveal.playerResults.some((r) => r.rankDelta !== 0))
            audioEngine.playRankWhoosh();
          if (activeReveal.isNewLeader) audioEngine.playNewLeader();
          setScoreCounting(false);
          setRevealStage(3);
          setUseNewOrder(true);
    },Math.max(0,1250-age));
    return ()=>{
      clearTimeout(verdictTimer);
      clearTimeout(gainTimer);
      clearTimeout(orderTimer);
    };
  }, [revealKey, paused, reduced]);

  // Application de l'animation FLIP physique GPU-only (translate3d + scale, 0 box-shadow animé)
  useLayoutEffect(() => {
    if (
      paused ||
      reduced ||
      !useNewOrder ||
      !revealKey ||
      prevTopsRef.current.size === 0 ||
      !rootRef.current
    ) {
      return;
    }

    const prevTops = prevTopsRef.current;
    prevTopsRef.current = new Map();

    const nextTops = new Map<string, number>();
    for (const [id, el] of rankCardElsRef.current) nextTops.set(id, el.getBoundingClientRect().top);
    const animatedEls: HTMLDivElement[] = [];
    const ctx = gsap.context(() => {
      for (const [playerId, el] of rankCardElsRef.current.entries()) {
        const prevTop = prevTops.get(playerId);
        if (prevTop === undefined) {
          continue;
        }
        const nextTop = nextTops.get(playerId) ?? prevTop;
        const deltaY = prevTop - nextTop;
        if (Math.abs(deltaY) > 1) {
          animatedEls.push(el);
          gsap.killTweensOf(el);
          gsap.fromTo(
            el,
            {
              y: deltaY,
              force3D: true,
              zIndex: deltaY > 0 ? 25 : 5,
            },
            {
              y: 0,
              scale: 1,
              duration: 0.62,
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
  }, [useNewOrder, revealKey, paused, reduced]);

  // Conserver le délai entre deux snapshots, sinon la sortie est rejouée à chaque vote.
  const endIn = useMemo(
    () => (revealKey ? closingTime(timing.current, timing.current.serverTimestamp) : null),
    [revealKey],
  );
  if (!question) {
    return null;
  }

  const bomb = snapshot.roundState?.kind === 'pass-the-bomb' ? snapshot.roundState : null;
  const state = snapshot.roundState;
  const speed = ['speed-buzzer', 'stop-the-clock'].includes(snapshot.currentRound?.id ?? '');
  const verdict = !!reveal && revealStage >= 1;
  return (
    <div
      ref={rootRef}
      className={endIn === null ? 'quiz-stage' : 'quiz-stage closing-round'}
      style={
        endIn === null
          ? undefined
          : ({
              '--exit-in': endIn - 1400 + 'ms',
              animationPlayState: paused ? 'paused' : 'running',
            } as React.CSSProperties)
      }
    >
      <QuizPanels snapshot={snapshot} verdict={verdict} />
      {!stage3dOverlay && (
        <div className="absolute bottom-[13%] left-1/2 -translate-x-1/2">
          <RickHost
            mood={reveal?.hostReaction.mood ?? 'speaking'}
            speaking={isHostSpeaking}
            line={verdict ? reveal.hostReaction.line : null}
            stinger={reveal?.hostReaction.stinger ?? 'none'}
            size={175}
            showDesk
          />
        </div>
      )}
      <section
        className={'quiz-scores' + (players.length > 5 ? ' crowded' : '')}
        aria-label="Classement"
      >
        {orderedPlayers.map((player) => {
          const id = player.playerId;
          const r = resultsByPlayer.get(id);
          const pie =
            state?.kind === 'pie-fight' ? state.players.find((p) => p.playerId === id) : null;
          const holder = bomb?.holderId === id;
          const judged = verdict && r && (!bomb || (holder && bomb.exploded));
          const choice = r?.choiceIndex != null ? CHOICE_STYLES[r.choiceIndex] : null;
          const tint = judged ? (r.isCorrect ? '#43ff43' : '#ff3434') : undefined;
          const gain = judged && revealStage >= 2 && r.pointsEarned !== 0;
          const showTime =
            speed && revealStage >= 2 && judged && r.isCorrect && r.responseTimeMs != null;
          const badge = judged ? (
            gain ? (
              <span className="quiz-reward">
                <b>
                  {r.pointsEarned > 0 ? '+' : ''}
                  {r.pointsEarned}
                </b>
                {showTime && (
                  <small>
                    {snapshot.currentRound?.id === 'speed-buzzer' && r.speedRank
                      ? '#' + r.speedRank + ' · '
                      : ''}
                    {(r.responseTimeMs! / 1000).toFixed(2)}s
                  </small>
                )}
              </span>
            ) : r.isCorrect ? (
              '✓'
            ) : (
              '✕'
            )
          ) : holder ? (
            bomb.lastFailed ? (
              '❌'
            ) : (
              '💣'
            )
          ) : state?.kind === 'high-stakes' ? (
            <span>
              MISE
              <br />
              {state.wagers[id] ?? '—'}
            </span>
          ) : pie ? (
            '♥'.repeat(pie.lives) || '×'
          ) : speed ? (
            <span>
              ⏱<br />
              {player.hasAnswered ? '✓' : '—'}
            </span>
          ) : player.hasAnswered ? (
            '✓'
          ) : null;
          return (
            <div
              key={id}
              className="quiz-row"
              ref={(el) => {
                if (el) rankCardElsRef.current.set(id, el);
                else rankCardElsRef.current.delete(id);
              }}
            >
              {badge !== null && (
                <div
                  className={'quiz-status' + (judged && !gain && !showTime ? ' verdict' : '')}
                  style={{
                    borderColor: choice?.hex ?? (speed ? '#ffe629' : undefined),
                    color: gain ? 'white' : tint,
                  }}
                >
                  {badge}
                </div>
              )}
              <div className="quiz-score">
                <FitText text={player.name} className="h-1/2 justify-center leading-none" />
                <span
                  className="flex h-1/2 items-center justify-center tabular-nums"
                  data-counting={scoreCounting}
                >
                  {player.score}
                </span>
              </div>
              <div className="quiz-portrait" style={{ borderColor: tint }}>
                <StagePortrait
                  avatarId={player.avatarId}
                  mood={
                    pie?.status === 'eliminated'
                      ? 'impact'
                      : judged
                        ? r.isCorrect
                          ? 'joy'
                          : 'defeat'
                        : 'idle'
                  }
                />
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
