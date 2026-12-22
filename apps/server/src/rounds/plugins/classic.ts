import { MAX_PLAYERS, MIN_PLAYERS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const classicRoundPlugin: RoundPlugin = {
  definition: {
    id: 'classic',
    name: 'Classique',
    shortDescription: 'QCM à 4 réponses : points fixes pour une bonne réponse avec bonus rapidité.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    defaultQuestionCount: 5,
    defaultTimeLimitSec: 15,
    hasActionPhase: false,
    supportsWager: false,
  },
  onAnswer(context, input) {
    if (!input.isCorrect) {
      return {
        pointsDelta: 0,
        triggersActionPhase: false,
      };
    }

    const basePoints = 250;
    const maxTimeMs = classicRoundPlugin.definition.defaultTimeLimitSec * 1000;
    const clampedTimeMs = Math.max(0, Math.min(input.responseTimeMs, maxTimeMs));
    const speedBonus = Math.round(((maxTimeMs - clampedTimeMs) / maxTimeMs) * 100);

    return {
      pointsDelta: basePoints + speedBonus,
      triggersActionPhase: false,
      metadata: {
        questionIndex: context.questionIndex,
        speedBonus,
      },
    };
  },
};
