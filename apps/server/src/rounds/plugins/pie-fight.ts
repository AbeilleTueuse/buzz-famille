import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  PIE_FIGHT_CONFIG,
  type PieFightPlayerStatus,
  type PieFightRoundState,
  type RoundPublicState,
} from '@buzz/shared';
import type { RoundPlugin, RoundRuntimeContext } from '../types.js';

interface InternalPiePlayer {
  playerId: string;
  seatIndex: number;
  lives: number;
  maxLives: number;
  status: PieFightPlayerStatus;
  eliminatedOrder: number | null;
  placementBonus: number;
}

export function getPieFightPlacementTable(playerCount: number): readonly number[] {
  if (playerCount <= 1) {
    return [1000];
  }
  const clamped = Math.min(8, Math.max(2, playerCount)) as 2 | 3 | 4 | 5 | 6 | 7 | 8;
  return PIE_FIGHT_CONFIG.PLACEMENT_POINTS_BY_PLAYER_COUNT[clamped];
}

export function createPieFightRoundPlugin(): RoundPlugin {
  const playersById = new Map<string, InternalPiePlayer>();
  let eliminatedCounter = 0;
  let winnerPlayerId: string | null = null;
  let recentlyEliminatedIds: string[] = [];
  let roundActive = false;

  const getAliveEntries = (): InternalPiePlayer[] => {
    const alive: InternalPiePlayer[] = [];
    for (const entry of playersById.values()) {
      if (entry.status === 'alive' && entry.lives > 0) {
        alive.push(entry);
      }
    }
    return alive;
  };

  const getAliveCount = (): number => getAliveEntries().length;

  const buildPublicState = (): PieFightRoundState | null => {
    if (!roundActive || playersById.size === 0) {
      return null;
    }
    const sorted = Array.from(playersById.values()).sort((a, b) => a.seatIndex - b.seatIndex);
    return {
      kind: 'pie-fight',
      maxLives: PIE_FIGHT_CONFIG.INITIAL_LIVES,
      aliveCount: getAliveCount(),
      totalPlayers: sorted.length,
      winnerPlayerId,
      recentlyEliminatedIds: [...recentlyEliminatedIds],
      players: sorted.map((p) => ({
        playerId: p.playerId,
        lives: p.lives,
        maxLives: p.maxLives,
        status: p.status,
        eliminatedOrder: p.eliminatedOrder,
        placementBonus: p.placementBonus,
      })),
    };
  };

  return {
    definition: {
      id: 'pie-fight',
      name: "L'Entartage",
      shortDescription:
        '2 vies chacun ! Le plus rapide entarte un rival (-1 vie). 0 pt par question — le dernier debout rafle 1 000 pts !',
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      defaultQuestionCount: 20,
      defaultTimeLimitSec: 15,
      hasActionPhase: true,
      supportsWager: false,
      skipThemeSelection: true,
      unlimitedUntilWinner: true,
    },

    onRoundStart(context: RoundRuntimeContext): void {
      playersById.clear();
      eliminatedCounter = 0;
      winnerPlayerId = null;
      recentlyEliminatedIds = [];
      roundActive = true;

      for (const player of context.players) {
        playersById.set(player.playerId, {
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          lives: PIE_FIGHT_CONFIG.INITIAL_LIVES,
          maxLives: PIE_FIGHT_CONFIG.INITIAL_LIVES,
          status: 'alive',
          eliminatedOrder: null,
          placementBonus: 0,
        });
      }
    },

    onQuestionStart(): void {
      recentlyEliminatedIds = [];
    },

    canPlayerAnswer(playerId: string): boolean {
      if (!roundActive) {
        return true;
      }
      const entry = playersById.get(playerId);
      return Boolean(entry && entry.status === 'alive' && entry.lives > 0);
    },

    onAnswer(_context, input) {
      const entry = playersById.get(input.playerId);
      const isAlive = !roundActive || Boolean(entry && entry.status === 'alive' && entry.lives > 0);

      if (!isAlive || !input.isCorrect) {
        return {
          pointsDelta: 0,
          streakBonus: 0,
          newStreak: 0,
          triggersActionPhase: false,
        };
      }

      const isFastest = input.correctSpeedRank === 1;
      return {
        pointsDelta: 0,
        streakBonus: 0,
        newStreak: input.currentStreak + 1,
        triggersActionPhase:
          isFastest && (getAliveCount() > 1 || (playersById.size === 1 && getAliveCount() === 1)),
      };
    },

    createActionPrompt(_context, reveal) {
      const actorPlayerId = reveal.fastestCorrectPlayerId;
      if (!actorPlayerId) {
        return null;
      }
      const actorEntry = playersById.get(actorPlayerId);
      if (roundActive && (!actorEntry || actorEntry.status !== 'alive' || actorEntry.lives <= 0)) {
        return null;
      }

      const eligibleTargetIds = Array.from(playersById.values())
        .filter((p) => p.status === 'alive' && p.lives > 0)
        .sort((a, b) => a.seatIndex - b.seatIndex)
        .map((p) => p.playerId);

      if (eligibleTargetIds.length === 0) {
        return null;
      }

      return {
        kind: 'pie-throw',
        actorPlayerId,
        eligibleTargetIds,
        rouletteStepMs: 450,
        promptTitle: 'LANCE TA TARTE !',
        promptSubtitle: 'Vise juste… ou gare à ta tête !',
        pointsAmount: 0,
      };
    },

    resolveAction(_context, actorPlayerId, targetPlayerId) {
      const target = playersById.get(targetPlayerId);
      if (!target || target.status !== 'alive' || target.lives <= 0) {
        return null;
      }

      target.lives = Math.max(0, target.lives - 1);
      if (target.lives === 0) {
        target.status = 'eliminated';
        target.eliminatedOrder = ++eliminatedCounter;
        if (!recentlyEliminatedIds.includes(target.playerId)) {
          recentlyEliminatedIds.push(target.playerId);
        }
        const alive = getAliveEntries();
        if (alive.length === 1 && alive[0]) {
          winnerPlayerId = alive[0].playerId;
        }
      }

      return {
        actorPlayerId,
        targetPlayerId,
        actorPointsDelta: 0,
        targetPointsDelta: 0,
        actualPointsDelta: 0,
        targetEffect: 'pie_splat',
        eventType: 'PIE_THROW',
      };
    },

    shouldEndRoundEarly(): boolean {
      if (!roundActive) {
        return false;
      }
      if (playersById.size <= 1) {
        return getAliveCount() === 0;
      }
      return getAliveCount() <= 1;
    },

    getRoundEndPointBonuses(): Record<string, number> {
      const bonuses: Record<string, number> = {};
      if (!roundActive || playersById.size === 0) {
        return bonuses;
      }
      const table = getPieFightPlacementTable(playersById.size);
      const ranked = Array.from(playersById.values()).sort((a, b) => {
        const aAlive = a.status === 'alive' ? 1 : 0;
        const bAlive = b.status === 'alive' ? 1 : 0;
        if (aAlive !== bAlive) {
          return bAlive - aAlive;
        }
        if (aAlive === 1 && a.lives !== b.lives) {
          return b.lives - a.lives;
        }
        const orderDiff = (b.eliminatedOrder ?? 0) - (a.eliminatedOrder ?? 0);
        if (orderDiff !== 0) {
          return orderDiff;
        }
        return a.seatIndex - b.seatIndex;
      });

      ranked.forEach((entry, index) => {
        const bonus = table[index] ?? 0;
        entry.placementBonus = bonus;
        bonuses[entry.playerId] = bonus;
      });

      return bonuses;
    },

    getPublicRoundState(): RoundPublicState | null {
      return buildPublicState();
    },

    getRecentlyEliminatedPlayerIds(): string[] {
      return [...recentlyEliminatedIds];
    },

    dispose(): void {
      roundActive = false;
      playersById.clear();
      eliminatedCounter = 0;
      winnerPlayerId = null;
      recentlyEliminatedIds = [];
    },
  };
}

export const pieFightRoundPlugin: RoundPlugin = createPieFightRoundPlugin();
