import { MAX_PLAYERS, MIN_PLAYERS, POINT_STEALER_CONFIG } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const pointStealerRoundPlugin: RoundPlugin = {
  definition: {
    id: 'point-stealer',
    name: 'Voleur de points',
    shortDescription:
      'Le plus rapide à répondre juste vole jusqu’à 400 pts au joueur de son choix !',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    defaultQuestionCount: 5,
    defaultTimeLimitSec: 15,
    hasActionPhase: true,
    supportsWager: false,
  },

  onAnswer(context, input) {
    if (!input.isCorrect) {
      return {
        pointsDelta: 0,
        streakBonus: 0,
        newStreak: 0,
        triggersActionPhase: false,
      };
    }

    const isFastest = input.correctSpeedRank === 1;
    if (isFastest) {
      if (context.players.length <= 1) {
        return {
          pointsDelta: POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
          streakBonus: 0,
          newStreak: input.currentStreak + 1,
          triggersActionPhase: false,
          metadata: {
            questionIndex: context.questionIndex,
            fallbackBankBonus: POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
          },
        };
      }
      return {
        pointsDelta: 0,
        streakBonus: 0,
        newStreak: input.currentStreak + 1,
        triggersActionPhase: true,
        metadata: {
          questionIndex: context.questionIndex,
          pendingSteal: true,
        },
      };
    }

    return {
      pointsDelta: POINT_STEALER_CONFIG.OTHER_CORRECT_POINTS,
      streakBonus: 0,
      newStreak: input.currentStreak + 1,
      triggersActionPhase: false,
      metadata: {
        questionIndex: context.questionIndex,
        otherCorrectPoints: POINT_STEALER_CONFIG.OTHER_CORRECT_POINTS,
      },
    };
  },

  createActionPrompt(context, reveal) {
    const actorPlayerId = reveal.fastestCorrectPlayerId;
    if (!actorPlayerId) {
      return null;
    }
    const eligibleTargetIds = context.players
      .filter((p) => p.playerId !== actorPlayerId)
      .map((p) => p.playerId);

    if (eligibleTargetIds.length === 0) {
      return null;
    }

    return {
      kind: 'point-steal',
      actorPlayerId,
      eligibleTargetIds,
      promptTitle: 'VOLE DES POINTS !',
      promptSubtitle: `Choisis à qui piquer jusqu’à ${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts`,
      pointsAmount: POINT_STEALER_CONFIG.STEAL_AMOUNT,
    };
  },

  resolveAction(context, actorPlayerId, targetPlayerId) {
    const target = context.players.find((p) => p.playerId === targetPlayerId);
    if (!target || targetPlayerId === actorPlayerId) {
      return null;
    }
    const stolen = Math.min(POINT_STEALER_CONFIG.STEAL_AMOUNT, Math.max(0, target.score));
    if (stolen > 0) {
      return {
        actorPlayerId,
        targetPlayerId,
        actorPointsDelta: stolen,
        targetPointsDelta: -stolen,
        actualPointsDelta: stolen,
        eventType: 'POINT_STEAL',
      };
    }
    return {
      actorPlayerId,
      targetPlayerId,
      actorPointsDelta: POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
      targetPointsDelta: 0,
      actualPointsDelta: POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
      eventType: 'POINT_STEAL',
    };
  },
};
