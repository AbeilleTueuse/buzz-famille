import { MAX_PLAYERS, MIN_PLAYERS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const POINT_BUILDER_POINTS = 250;

export const pointBuilderRoundPlugin: RoundPlugin = {
  definition: {
    id: 'point-builder',
    name: "Accumul' points",
    shortDescription:
      '8 questions pour lancer la partie : +250 pts par bonne réponse, 15 s par question.',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    defaultQuestionCount: 8,
    defaultTimeLimitSec: 15,
    hasActionPhase: false,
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

    const newStreak = input.currentStreak + 1;

    return {
      pointsDelta: POINT_BUILDER_POINTS,
      streakBonus: 0,
      newStreak,
      triggersActionPhase: false,
      metadata: {
        questionIndex: context.questionIndex,
        fixedPoints: POINT_BUILDER_POINTS,
      },
    };
  },
};
