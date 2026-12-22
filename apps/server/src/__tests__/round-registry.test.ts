import { describe, expect, it } from 'vitest';
import { createDefaultRoundRegistry, RoundRegistry } from '../rounds/registry.js';
import type { RoundPlugin } from '../rounds/types.js';

describe('RoundRegistry', () => {
  it('registers the classic stub round by default and computes answer points', () => {
    const registry = createDefaultRoundRegistry();

    expect(registry.has('classic')).toBe(true);
    expect(registry.listIds()).toContain('classic');

    const classic = registry.get('classic');
    expect(classic).toBeDefined();

    const correctOutcome = classic?.onAnswer(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players: [],
        currentQuestion: null,
      },
      {
        playerId: 'p-1',
        choiceIndex: 2,
        responseTimeMs: 0,
        isCorrect: true,
      },
    );

    expect(correctOutcome?.pointsDelta).toBe(350);
    expect(correctOutcome?.triggersActionPhase).toBe(false);

    const wrongOutcome = classic?.onAnswer(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players: [],
        currentQuestion: null,
      },
      {
        playerId: 'p-1',
        choiceIndex: 0,
        responseTimeMs: 1200,
        isCorrect: false,
      },
    );

    expect(wrongOutcome?.pointsDelta).toBe(0);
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
          pointsDelta: input.isCorrect ? 200 : 0,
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
