import { MAX_PLAYERS, MIN_PLAYERS, SPEED_BUZZER_TIER_POINTS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export function computeSpeedBuzzerPoints(correctSpeedRank: number): number {
  const tierIndex = Math.max(0, Math.floor(correctSpeedRank) - 1);
  return (
    SPEED_BUZZER_TIER_POINTS[tierIndex] ??
    SPEED_BUZZER_TIER_POINTS[SPEED_BUZZER_TIER_POINTS.length - 1] ??
    50
  );
}

export const speedBuzzerRoundPlugin: RoundPlugin = {
  definition: {
    id: 'speed-buzzer',
    name: 'Rapid-O-Buzzer',
    shortDescription:
      'Plus tu buzzes vite et juste, plus tu gagnes : 500, 350, 250, 175 pts !',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    defaultQuestionCount: 8,
    defaultTimeLimitSec: 12,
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

    const speedRank = Math.max(1, input.correctSpeedRank ?? 1);
    const tierPoints = computeSpeedBuzzerPoints(speedRank);
    const newStreak = input.currentStreak + 1;

    return {
      pointsDelta: tierPoints,
      streakBonus: 0,
      newStreak,
      triggersActionPhase: false,
      metadata: {
        questionIndex: context.questionIndex,
        speedRank,
        tierPoints,
      },
    };
  },
};
