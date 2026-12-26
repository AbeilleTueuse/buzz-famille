import { MAX_PLAYERS, MIN_PLAYERS } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export function createPassTheBomb(): RoundPlugin {
  let seats: string[] = [];
  let holderId = '';
  let previousHolderId: string | null = null;
  let changedAt = 0;
  let lastFailed = false;
  let turnId = '';
  let exploded = false;
  let deadline: number | null = null;
  return {
    definition: {
      id: 'pass-the-bomb',
      name: 'Chaud devant',
      shortDescription:
        'Seul le porteur joue. Bonne réponse, passe à droite ! Explosion, −300 pts.',
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      defaultQuestionCount: 3,
      defaultTimeLimitSec: 22,
      skipThemeSelection: true,
      hasActionPhase: false,
      supportsWager: false,
    },
    waitForDeadline: true,
    onRoundStart({ players }) {
      seats = [...players].sort((a, b) => a.seatIndex - b.seatIndex).map((p) => p.playerId);
      holderId = '';
      exploded = false;
    },
    onQuestionStart({ questionIndex }) {
      holderId = seats[questionIndex % seats.length]!;
      deadline = null;
      previousHolderId = null;
      lastFailed = exploded = false;
      turnId = crypto.randomUUID();
      changedAt = Date.now();
    },
    canPlayerAnswer: (id) => id === holderId,
    timedTurns: {
      id: () => turnId,
      answerWindowMs(now) {
        // Horloge serveur hors pauses. Une erreur ne recharge jamais la mèche.
        deadline ??= now + 22_000 + Math.floor(Math.random() * 8001);
        if (!lastFailed) deadline = Math.max(deadline, now + 2000);
        return Math.max(0, deadline - now);
      },
      advance(correct, now) {
        previousHolderId = holderId;
        if (correct) holderId = seats[(seats.indexOf(holderId) + 1) % seats.length]!;
        lastFailed = !correct;
        changedAt = now;
        turnId = crypto.randomUUID();
      },
      finish(expired) {
        exploded = expired;
        return expired ? 'BOUM ! La bombe a explosé !' : 'Bombe désamorcée !';
      },
    },
    getPublicRoundState() {
      return holderId
        ? {
            kind: 'pass-the-bomb',
            holderId,
            previousHolderId,
            lastFailed,
            turnId,
            changedAt,
            exploded,
          }
        : null;
    },
    onAnswer({ players }, input) {
      const hit = exploded && input.playerId === holderId;
      const score = players.find((p) => p.playerId === input.playerId)?.score ?? 0;
      return {
        pointsDelta: hit ? -Math.min(300, score) : 0,
        streakBonus: 0,
        newStreak: hit ? 0 : input.currentStreak,
        triggersActionPhase: false,
        metadata: { hit },
      };
    },
    dispose() {
      seats = [];
      holderId = '';
      exploded = false;
    },
  };
}
