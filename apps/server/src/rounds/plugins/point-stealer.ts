import { MAX_PLAYERS, MIN_PLAYERS, POINT_STEALER_CONFIG } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const pointStealerRoundPlugin: RoundPlugin = {
  definition: {
    id: 'point-stealer',
    name: 'Voleur de points',
    shortDescription:
      '0 pt sur bonne réponse ! Le plus rapide vole 300 pts au joueur de son choix !',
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
          pointsDelta: POINT_STEALER_CONFIG.STEAL_AMOUNT,
          streakBonus: 0,
          newStreak: input.currentStreak + 1,
          triggersActionPhase: false,
          metadata: {
            questionIndex: context.questionIndex,
            fallbackBankBonus: POINT_STEALER_CONFIG.STEAL_AMOUNT,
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
      promptTitle: `VOLE ${POINT_STEALER_CONFIG.STEAL_AMOUNT} PTS !`,
      promptSubtitle: `Choisis à qui piquer ${POINT_STEALER_CONFIG.STEAL_AMOUNT} pts`,
      pointsAmount: POINT_STEALER_CONFIG.STEAL_AMOUNT,
    };
  },

  resolveAction(context, actorPlayerId, targetPlayerId) {
    const target = context.players.find((p) => p.playerId === targetPlayerId);
    if (!target || targetPlayerId === actorPlayerId) {
      return null;
    }
    const victimLoss = Math.min(POINT_STEALER_CONFIG.VICTIM_LOSS_AMOUNT, Math.max(0, target.score));
    const actorGain = POINT_STEALER_CONFIG.STEAL_AMOUNT;
    return {
      actorPlayerId,
      targetPlayerId,
      actorPointsDelta: actorGain,
      targetPointsDelta: -victimLoss,
      actualPointsDelta: actorGain,
      eventType: 'POINT_STEAL',
    };
  },
};
