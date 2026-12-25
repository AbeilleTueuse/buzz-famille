import {
  FINAL_COUNTDOWN_CONFIG,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type FinalCountdownRoundState,
  type FinalCountdownTowerOutcome,
  type FinalCountdownTowerStatus,
  type RoundPublicState,
} from '@buzz/shared';
import type { RoundLiveCallbacks, RoundPlugin, RoundRuntimeContext } from '../types.js';

interface InternalTower {
  playerId: string;
  seatIndex: number;
  altitudeMs: number;
  previousAltitudeMs: number;
  maxAltitudeMs: number;
  status: FinalCountdownTowerStatus;
  eliminatedOrder: number | null;
  lastDeltaMs: number;
  lastOutcome: FinalCountdownTowerOutcome;
}

export function computeInitialTowerAltitudeMs(score: number, maxScore: number): number {
  if (maxScore <= 0) {
    return FINAL_COUNTDOWN_CONFIG.DEFAULT_EQUAL_START_MS;
  }
  const raw = Math.round((Math.max(0, score) / maxScore) * FINAL_COUNTDOWN_CONFIG.LEADER_START_MS);
  return Math.max(
    FINAL_COUNTDOWN_CONFIG.ZERO_SCORE_FLOOR_MS,
    Math.min(FINAL_COUNTDOWN_CONFIG.MAX_ALTITUDE_MS, raw),
  );
}

export function createFinalCountdownRoundPlugin(): RoundPlugin {
  let towersByPlayerId = new Map<string, InternalTower>();
  let drainRate: number = FINAL_COUNTDOWN_CONFIG.BASE_DRAIN_RATE;
  let isDraining = false;
  let drainAnchorMs: number | null = null;
  let liveCallbacks: RoundLiveCallbacks | null = null;
  let crashTimer: NodeJS.Timeout | null = null;
  let eliminatedCounter = 0;
  let winnerPlayerId: string | null = null;
  let recentlyEliminatedIds: string[] = [];
  let roundActive = false;

  const clearCrashTimer = (): void => {
    if (crashTimer) {
      clearTimeout(crashTimer);
      crashTimer = null;
    }
  };

  const getAliveTowers = (): InternalTower[] => {
    const alive: InternalTower[] = [];
    for (const t of towersByPlayerId.values()) {
      if (t.status !== 'eliminated') {
        alive.push(t);
      }
    }
    return alive;
  };

  const getDrainingTowers = (): InternalTower[] => {
    const draining: InternalTower[] = [];
    for (const t of towersByPlayerId.values()) {
      if (t.status === 'alive') {
        draining.push(t);
      }
    }
    return draining;
  };

  const computeWinnerIfEnded = (): boolean => {
    const totalPlayers = towersByPlayerId.size;
    if (totalPlayers === 0) {
      return false;
    }
    const survivors = getAliveTowers();
    const ended = totalPlayers === 1 ? survivors.length === 0 : survivors.length <= 1;
    if (!ended) {
      winnerPlayerId = null;
      return false;
    }

    if (survivors.length === 1 && survivors[0]) {
      winnerPlayerId = survivors[0].playerId;
      return true;
    }

    // Égalité d'élimination simultanée : la plus haute altitude précédente l'emporte
    const sortedEliminated = Array.from(towersByPlayerId.values()).sort(
      (a, b) =>
        (b.eliminatedOrder ?? 0) - (a.eliminatedOrder ?? 0) ||
        b.previousAltitudeMs - a.previousAltitudeMs ||
        a.seatIndex - b.seatIndex,
    );
    winnerPlayerId = sortedEliminated[0]?.playerId ?? null;
    return true;
  };

  const flushDrain = (nowMs: number): string[] => {
    if (!isDraining || drainAnchorMs === null) {
      return [];
    }
    const elapsedMs = Math.max(0, nowMs - drainAnchorMs);
    drainAnchorMs = nowMs;
    if (elapsedMs <= 0) {
      return [];
    }

    const dropMs = elapsedMs * drainRate;
    const newlyEliminated: string[] = [];

    for (const tower of towersByPlayerId.values()) {
      if (tower.status !== 'alive') {
        continue;
      }
      tower.altitudeMs = Math.max(0, Math.round(tower.altitudeMs - dropMs));
      if (tower.altitudeMs <= 0) {
        tower.altitudeMs = 0;
        tower.status = 'eliminated';
        tower.eliminatedOrder = ++eliminatedCounter;
        tower.lastOutcome = 'eliminated';
        tower.lastDeltaMs = 0;
        newlyEliminated.push(tower.playerId);
        if (!recentlyEliminatedIds.includes(tower.playerId)) {
          recentlyEliminatedIds.push(tower.playerId);
        }
      }
    }

    return newlyEliminated;
  };

  const scheduleNextCrashTimer = (): void => {
    clearCrashTimer();
    if (!isDraining) {
      return;
    }
    const draining = getDrainingTowers();
    if (draining.length === 0) {
      return;
    }

    let minRealMsToZero = Number.POSITIVE_INFINITY;
    for (const tower of draining) {
      const realMs = tower.altitudeMs / drainRate;
      if (realMs < minRealMsToZero) {
        minRealMsToZero = realMs;
      }
    }

    if (!Number.isFinite(minRealMsToZero)) {
      return;
    }

    const waitMs = Math.max(15, Math.ceil(minRealMsToZero) + 5);
    crashTimer = setTimeout(() => {
      crashTimer = null;
      if (!isDraining) {
        return;
      }
      const now = Date.now();
      const crashed = flushDrain(now);
      if (crashed.length > 0) {
        const ended = computeWinnerIfEnded();
        if (ended) {
          isDraining = false;
          drainAnchorMs = null;
          liveCallbacks?.onLiveStateChange({ forceReveal: true });
          return;
        }
        scheduleNextCrashTimer();
        liveCallbacks?.onLiveStateChange();
      } else {
        scheduleNextCrashTimer();
      }
    }, waitMs);
  };

  const stopDraining = (): void => {
    clearCrashTimer();
    isDraining = false;
    drainAnchorMs = null;
  };

  const buildPublicState = (): FinalCountdownRoundState | null => {
    if (!roundActive || towersByPlayerId.size === 0) {
      return null;
    }
    const sortedTowers = Array.from(towersByPlayerId.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex,
    );
    return {
      kind: 'final-countdown',
      maxAltitudeMs: FINAL_COUNTDOWN_CONFIG.MAX_ALTITUDE_MS,
      drainRate,
      isDraining,
      drainStartedAtMs: isDraining ? drainAnchorMs : null,
      aliveCount: getAliveTowers().length,
      totalPlayers: sortedTowers.length,
      winnerPlayerId,
      recentlyEliminatedIds: [...recentlyEliminatedIds],
      towers: sortedTowers.map((t) => ({
        playerId: t.playerId,
        altitudeMs: Math.round(t.altitudeMs),
        previousAltitudeMs: Math.round(t.previousAltitudeMs),
        maxAltitudeMs: t.maxAltitudeMs,
        status: t.status,
        eliminatedOrder: t.eliminatedOrder,
        lastDeltaMs: Math.round(t.lastDeltaMs),
        lastOutcome: t.lastOutcome,
      })),
    };
  };

  const plugin: RoundPlugin = {
    noQuestionDeadline: true,
    definition: {
      id: 'final-countdown',
      name: 'Sprint Final',
      shortDescription:
        'Épreuve en or : tes points fixent ta hauteur proportionnelle. Dernier joueur debout remporte la soirée !',
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      defaultQuestionCount: 15,
      defaultTimeLimitSec: 12,
      hasActionPhase: false,
      supportsWager: false,
      skipThemeSelection: true,
    },

    onRoundStart(context: RoundRuntimeContext): void {
      stopDraining();
      liveCallbacks = null;
      towersByPlayerId = new Map<string, InternalTower>();
      eliminatedCounter = 0;
      winnerPlayerId = null;
      recentlyEliminatedIds = [];
      drainRate = FINAL_COUNTDOWN_CONFIG.BASE_DRAIN_RATE;
      roundActive = true;

      const maxScore = context.players.reduce((max, p) => Math.max(max, p.score), 0);
      for (const player of context.players) {
        const startAlt = computeInitialTowerAltitudeMs(player.score, maxScore);
        towersByPlayerId.set(player.playerId, {
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          altitudeMs: startAlt,
          previousAltitudeMs: startAlt,
          maxAltitudeMs: FINAL_COUNTDOWN_CONFIG.MAX_ALTITUDE_MS,
          status: 'alive',
          eliminatedOrder: null,
          lastDeltaMs: 0,
          lastOutcome: 'none',
        });
      }
    },

    onQuestionStart(context: RoundRuntimeContext): void {
      stopDraining();
      recentlyEliminatedIds = [];
      drainRate = Math.min(
        FINAL_COUNTDOWN_CONFIG.MAX_DRAIN_RATE,
        Number(
          (
            FINAL_COUNTDOWN_CONFIG.BASE_DRAIN_RATE +
            context.questionIndex * FINAL_COUNTDOWN_CONFIG.DRAIN_RATE_STEP
          ).toFixed(2),
        ),
      );

      for (const tower of towersByPlayerId.values()) {
        tower.previousAltitudeMs = tower.altitudeMs;
        tower.lastDeltaMs = 0;
        tower.lastOutcome = 'none';
        if (tower.status !== 'eliminated') {
          tower.status = 'alive';
        }
      }
    },

    onAnsweringStart(_context: RoundRuntimeContext, callbacks: RoundLiveCallbacks): void {
      liveCallbacks = callbacks;
      isDraining = true;
      drainAnchorMs = callbacks.startedAtMs;
      scheduleNextCrashTimer();
    },

    onAnsweringPause(paused: boolean, nowMs: number): void {
      if (!roundActive) {
        return;
      }
      if (paused) {
        if (isDraining) {
          flushDrain(nowMs);
        }
        clearCrashTimer();
        isDraining = false;
        drainAnchorMs = null;
      } else if (!computeWinnerIfEnded()) {
        isDraining = true;
        drainAnchorMs = nowMs;
        scheduleNextCrashTimer();
      }
    },

    onPlayerAnswerSubmitted(playerId: string, _responseTimeMs: number, nowMs: number): void {
      if (isDraining) {
        flushDrain(nowMs);
      }
      const tower = towersByPlayerId.get(playerId);
      if (tower && tower.status === 'alive') {
        tower.status = 'frozen';
      }
      scheduleNextCrashTimer();
    },

    canPlayerAnswer(playerId: string): boolean {
      const tower = towersByPlayerId.get(playerId);
      if (!tower) {
        return true;
      }
      return tower.status !== 'eliminated';
    },

    onAnswer(context, input) {
      if (isDraining) {
        flushDrain(Date.now());
      }
      const tower = towersByPlayerId.get(input.playerId);
      if (!tower) {
        return {
          pointsDelta: 0,
          streakBonus: 0,
          newStreak: 0,
          triggersActionPhase: false,
        };
      }

      if (tower.status === 'eliminated') {
        return {
          pointsDelta: 0,
          streakBonus: 0,
          newStreak: 0,
          triggersActionPhase: false,
          metadata: {
            questionIndex: context.questionIndex,
            towerDeltaMs: tower.lastDeltaMs,
            eliminated: true,
          },
        };
      }

      const beforeAlt = tower.altitudeMs;

      if (input.isCorrect) {
        const isFastest = input.correctSpeedRank === 1;
        const boostMs = isFastest
          ? FINAL_COUNTDOWN_CONFIG.FASTEST_BOOST_MS
          : FINAL_COUNTDOWN_CONFIG.CORRECT_BOOST_MS;
        tower.altitudeMs = Math.min(tower.maxAltitudeMs, Math.round(beforeAlt + boostMs));
        tower.lastDeltaMs = Math.round(tower.altitudeMs - beforeAlt);
        tower.lastOutcome = isFastest ? 'boost' : 'saved';
        tower.status = 'frozen';

        return {
          pointsDelta: 0,
          streakBonus: 0,
          newStreak: input.currentStreak + 1,
          triggersActionPhase: false,
          metadata: {
            questionIndex: context.questionIndex,
            towerDeltaMs: tower.lastDeltaMs,
            eliminated: false,
          },
        };
      }

      // Mauvaise réponse ou timeout -> chute pénalité
      tower.altitudeMs = Math.max(0, Math.round(beforeAlt - FINAL_COUNTDOWN_CONFIG.WRONG_DROP_MS));
      tower.lastDeltaMs = Math.round(tower.altitudeMs - beforeAlt);

      if (tower.altitudeMs <= 0) {
        tower.altitudeMs = 0;
        tower.status = 'eliminated';
        tower.eliminatedOrder = ++eliminatedCounter;
        tower.lastOutcome = 'eliminated';
        if (!recentlyEliminatedIds.includes(tower.playerId)) {
          recentlyEliminatedIds.push(tower.playerId);
        }
      } else {
        tower.lastOutcome = 'drop';
        tower.status = 'frozen';
      }

      return {
        pointsDelta: 0,
        streakBonus: 0,
        newStreak: 0,
        triggersActionPhase: false,
        metadata: {
          questionIndex: context.questionIndex,
          towerDeltaMs: tower.lastDeltaMs,
          eliminated: tower.status === 'eliminated',
        },
      };
    },

    onReveal(): void {
      stopDraining();
      computeWinnerIfEnded();
    },

    onRoundEnd(): void {
      stopDraining();
      computeWinnerIfEnded();
      liveCallbacks = null;
    },

    shouldEndRoundEarly(): boolean {
      if (!roundActive) {
        return false;
      }
      return computeWinnerIfEnded();
    },

    getPublicRoundState(): RoundPublicState | null {
      return buildPublicState();
    },

    getFinalRankingOrder(): string[] | null {
      if (!roundActive || towersByPlayerId.size === 0) {
        return null;
      }
      return Array.from(towersByPlayerId.values())
        .sort((a, b) => {
          const aElim = a.status === 'eliminated';
          const bElim = b.status === 'eliminated';
          if (aElim !== bElim) {
            return aElim ? 1 : -1;
          }
          if (!aElim && !bElim) {
            if (b.altitudeMs !== a.altitudeMs) {
              return b.altitudeMs - a.altitudeMs;
            }
          } else if ((b.eliminatedOrder ?? 0) !== (a.eliminatedOrder ?? 0)) {
            return (b.eliminatedOrder ?? 0) - (a.eliminatedOrder ?? 0);
          }
          if (b.previousAltitudeMs !== a.previousAltitudeMs) {
            return b.previousAltitudeMs - a.previousAltitudeMs;
          }
          return a.seatIndex - b.seatIndex;
        })
        .map((t) => t.playerId);
    },

    getRecentlyEliminatedPlayerIds(): string[] {
      return [...recentlyEliminatedIds];
    },

    dispose(): void {
      stopDraining();
      liveCallbacks = null;
      roundActive = false;
      towersByPlayerId.clear();
      recentlyEliminatedIds = [];
      winnerPlayerId = null;
      eliminatedCounter = 0;
    },
  };

  return plugin;
}
