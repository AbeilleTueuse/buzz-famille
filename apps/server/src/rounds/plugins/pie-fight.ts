import { MAX_PLAYERS, MIN_PLAYERS, PIE_FIGHT_CONFIG } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const pieFightRoundPlugin: RoundPlugin = {
  definition: {
    id: 'pie-fight',
    name: "L'Entartage",
    shortDescription:
      'Réponds juste le plus vite pour lancer une tarte (-300 pts) sur un adversaire !',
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

    return {
      pointsDelta: PIE_FIGHT_CONFIG.CORRECT_POINTS,
      streakBonus: 0,
      newStreak: input.currentStreak + 1,
      triggersActionPhase: isFastest && context.players.length > 1,
      metadata: {
        questionIndex: context.questionIndex,
        fixedPoints: PIE_FIGHT_CONFIG.CORRECT_POINTS,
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
      kind: 'pie-throw',
      actorPlayerId,
      eligibleTargetIds,
      promptTitle: 'LANCE TA TARTE !',
      promptSubtitle: `Choisis un adversaire (-${PIE_FIGHT_CONFIG.PIE_PENALTY_POINTS} pts)`,
      pointsAmount: PIE_FIGHT_CONFIG.PIE_PENALTY_POINTS,
    };
  },

  resolveAction(context, actorPlayerId, targetPlayerId) {
    const target = context.players.find((p) => p.playerId === targetPlayerId);
    if (!target || targetPlayerId === actorPlayerId) {
      return null;
    }
    const loss = Math.min(PIE_FIGHT_CONFIG.PIE_PENALTY_POINTS, Math.max(0, target.score));
    return {
      actorPlayerId,
      targetPlayerId,
      actorPointsDelta: 0,
      targetPointsDelta: -loss,
      actualPointsDelta: -loss,
      targetEffect: 'pie_splat',
      eventType: 'PIE_THROW',
    };
  },
};
