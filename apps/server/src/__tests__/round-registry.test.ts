import { describe, expect, it } from 'vitest';
import { createDefaultRoundRegistry, RoundRegistry } from '../rounds/registry.js';
import type { RoundPlugin } from '../rounds/types.js';

describe('RoundRegistry', () => {
  it('registers the classic round by default and computes 500..1000 speed + streak scoring', () => {
    const registry = createDefaultRoundRegistry();

    expect(registry.has('classic')).toBe(true);
    expect(registry.listIds()).toContain('classic');

    const classic = registry.get('classic');
    expect(classic).toBeDefined();

    const context = {
      gameId: 'g-1',
      roundIndex: 0,
      questionIndex: 0,
      players: [],
      currentQuestion: null,
    };

    const instantCorrect = classic?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 2,
      responseTimeMs: 0,
      timeLimitMs: 10000,
      currentStreak: 0,
      isCorrect: true,
    });
    expect(instantCorrect?.pointsDelta).toBe(1000);
    expect(instantCorrect?.streakBonus).toBe(0);
    expect(instantCorrect?.newStreak).toBe(1);

    const slowStreakCorrect = classic?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 2,
      responseTimeMs: 10000,
      timeLimitMs: 10000,
      currentStreak: 2,
      isCorrect: true,
    });
    expect(slowStreakCorrect?.newStreak).toBe(3);
    expect(slowStreakCorrect?.streakBonus).toBe(100);
    expect(slowStreakCorrect?.pointsDelta).toBe(600);

    const wrongOutcome = classic?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 0,
      responseTimeMs: 1200,
      timeLimitMs: 10000,
      currentStreak: 3,
      isCorrect: false,
    });
    expect(wrongOutcome?.pointsDelta).toBe(0);
    expect(wrongOutcome?.newStreak).toBe(0);
    expect(wrongOutcome?.streakBonus).toBe(0);
  });

  it('registers custom round plugins and rejects duplicate IDs', () => {
    const registry = new RoundRegistry();
    const pieFightStub: RoundPlugin = {
      definition: {
        id: 'pie-fight',
        name: 'Bataille de tartes',
        shortDescription: 'Envoie une tarte à un adversaire après une bonne réponse.',
        minPlayers: 2,
        maxPlayers: 8,
        defaultQuestionCount: 5,
        defaultTimeLimitSec: 15,
        hasActionPhase: true,
        supportsWager: false,
      },
      onAnswer(_context, input) {
        return {
          pointsDelta: input.isCorrect ? 500 : 0,
          streakBonus: 0,
          newStreak: input.isCorrect ? input.currentStreak + 1 : 0,
          triggersActionPhase: input.isCorrect,
        };
      },
    };

    registry.register(pieFightStub);
    expect(registry.listDefinitions()).toHaveLength(1);
    expect(registry.get('pie-fight')?.definition.hasActionPhase).toBe(true);
    expect(() => registry.register(pieFightStub)).toThrow(/pie-fight/);
  });
});
