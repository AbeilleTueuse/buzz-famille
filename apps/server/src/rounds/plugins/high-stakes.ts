import { MAX_PLAYERS, MIN_PLAYERS, WAGER_AMOUNTS, type Wager } from '@buzz/shared';
import type { RoundPlugin } from '../types.js';

export function createHighStakes(): RoundPlugin {
  const bets = new Map<string, Wager>();
  return {
    definition: {
      id: 'high-stakes',
      name: 'Faites vos jeux',
      shortDescription: 'Mise gagnée ou perdue. Attention au silence !',
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      defaultQuestionCount: 5,
      defaultTimeLimitSec: 15,
      hasActionPhase: false,
      supportsWager: true,
    },
    onRoundStart() {
      bets.clear();
    },
    onQuestionStart({ players }) {
      bets.clear();
      for (const p of players) bets.set(p.playerId, WAGER_AMOUNTS[0]);
    },
    setWager(id, amount) {
      bets.set(id, amount);
    },
    getPublicRoundState() {
      return { kind: 'high-stakes', wagers: Object.fromEntries(bets) };
    },
    onAnswer({ players }, input) {
      const stake = bets.get(input.playerId) ?? WAGER_AMOUNTS[0];
      const score = players.find((p) => p.playerId === input.playerId)?.score ?? 0;
      return {
        pointsDelta: input.isCorrect ? stake : -Math.min(score, stake),
        streakBonus: 0,
        newStreak: input.isCorrect ? input.currentStreak + 1 : 0,
        triggersActionPhase: false,
        metadata: { stake },
      };
    },
    dispose() {
      bets.clear();
    },
  };
}
