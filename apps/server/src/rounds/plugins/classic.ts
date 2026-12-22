import { MAX_PLAYERS, MIN_PLAYERS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const classicRoundPlugin: RoundPlugin = {
  definition: {
    id: 'classic',
    name: 'Classique',
    shortDescription:
      'QCM à 4 réponses : 500 à 1 000 pts selon la vitesse + bonus de série (streak).',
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
        streakBonus: 0,
        newStreak: 0,
        triggersActionPhase: false,
      };
    }

    const safeTimeLimitMs = Math.max(1000, input.timeLimitMs);
    const clampedTimeMs = Math.max(0, Math.min(input.responseTimeMs, safeTimeLimitMs));
    const speedRatio = (safeTimeLimitMs - clampedTimeMs) / safeTimeLimitMs;
    const speedPoints = Math.round(500 + speedRatio * 500);

    const newStreak = input.currentStreak + 1;
    const streakBonus = newStreak >= 2 ? Math.min((newStreak - 1) * 50, 250) : 0;

    return {
      pointsDelta: speedPoints + streakBonus,
      streakBonus,
      newStreak,
      triggersActionPhase: false,
      metadata: {
        questionIndex: context.questionIndex,
        speedPoints,
        streakBonus,
      },
    };
  },
};
