import { MAX_PLAYERS, MIN_PLAYERS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export const stopTheClock: RoundPlugin = {
  definition: {
    id: 'stop-the-clock',
    name: 'Stop Chrono',
    shortDescription: 'De 500 à 100 points. Vite et juste !',
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    defaultQuestionCount: 5,
    defaultTimeLimitSec: 10,
    hasActionPhase: false,
    supportsWager: false,
  },
  onAnswer(_context, input) {
    const ratio = Math.max(
      0,
      Math.min(1, 1 - input.responseTimeMs / Math.max(1, input.timeLimitMs)),
    );
    return {
      pointsDelta: input.isCorrect ? 100 + Math.round(400 * ratio) : 0,
      streakBonus: 0,
      newStreak: input.isCorrect ? input.currentStreak + 1 : 0,
      triggersActionPhase: false,
    };
  },
};
