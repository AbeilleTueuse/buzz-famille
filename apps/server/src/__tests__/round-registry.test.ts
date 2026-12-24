import { GAME_PRESETS } from '@buzz/shared';
import { describe, expect, it } from 'vitest';
import { createDefaultRoundRegistry, RoundRegistry } from '../rounds/registry.js';
import type { RoundPlugin } from '../rounds/types.js';

describe('RoundRegistry', () => {
  it('registers point-builder (Accumul\' points) first with fixed 250 points and 8 questions / 15s', () => {
    const registry = createDefaultRoundRegistry();

    expect(registry.has('point-builder')).toBe(true);
    expect(registry.listIds()[0]).toBe('point-builder');

    const pointBuilder = registry.get('point-builder');
    expect(pointBuilder).toBeDefined();
    expect(pointBuilder?.definition.name).toBe("Accumul' points");
    expect(pointBuilder?.definition.defaultQuestionCount).toBe(8);
    expect(pointBuilder?.definition.defaultTimeLimitSec).toBe(15);

    const context = {
      gameId: 'g-1',
      roundIndex: 0,
      questionIndex: 0,
      players: [],
      currentQuestion: null,
    };

    const fastCorrect = pointBuilder?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 1,
      responseTimeMs: 100,
      timeLimitMs: 15000,
      currentStreak: 0,
      isCorrect: true,
      correctSpeedRank: 1,
      totalCorrectCount: 1,
      answerOrder: 1,
    });
    expect(fastCorrect?.pointsDelta).toBe(250);
    expect(fastCorrect?.streakBonus).toBe(0);
    expect(fastCorrect?.newStreak).toBe(1);
    expect(fastCorrect?.triggersActionPhase).toBe(false);

    const slowStreakCorrect = pointBuilder?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 1,
      responseTimeMs: 14900,
      timeLimitMs: 15000,
      currentStreak: 4,
      isCorrect: true,
      correctSpeedRank: 2,
      totalCorrectCount: 2,
      answerOrder: 2,
    });
    expect(slowStreakCorrect?.pointsDelta).toBe(250);
    expect(slowStreakCorrect?.streakBonus).toBe(0);
    expect(slowStreakCorrect?.newStreak).toBe(5);

    const wrongOutcome = pointBuilder?.onAnswer(context, {
      playerId: 'p-1',
      choiceIndex: 0,
      responseTimeMs: 500,
      timeLimitMs: 15000,
      currentStreak: 4,
      isCorrect: false,
      correctSpeedRank: null,
      totalCorrectCount: 2,
      answerOrder: 3,
    });
    expect(wrongOutcome?.pointsDelta).toBe(0);
    expect(wrongOutcome?.streakBonus).toBe(0);
    expect(wrongOutcome?.newStreak).toBe(0);

    const classicPreset = GAME_PRESETS.find((p) => p.id === 'classic');
    expect(classicPreset).toBeDefined();
    expect(classicPreset?.rounds.map((r) => r.roundTypeId)).toEqual([
      'point-builder',
      'pie-fight',
      'speed-buzzer',
      'point-stealer',
      'final-countdown',
    ]);

    expect(registry.has('pie-fight')).toBe(true);
    expect(registry.get('pie-fight')?.definition.hasActionPhase).toBe(true);
    expect(registry.has('point-stealer')).toBe(true);
    expect(registry.get('point-stealer')?.definition.hasActionPhase).toBe(true);
    expect(registry.has('final-countdown')).toBe(true);
    expect(registry.get('final-countdown')?.definition.skipThemeSelection).toBe(true);

    const quickPreset = GAME_PRESETS.find((p) => p.id === 'quick');
    expect(quickPreset?.rounds[0]).toEqual({
      roundTypeId: 'point-builder',
      questionCount: 8,
      timeLimitSec: 15,
    });

    const rapidPreset = GAME_PRESETS.find((p) => p.id === 'rapid');
    expect(rapidPreset?.rounds[0]).toEqual({
      roundTypeId: 'speed-buzzer',
      questionCount: 8,
      timeLimitSec: 12,
    });

    const sprintPreset = GAME_PRESETS.find((p) => p.id === 'sprint');
    expect(sprintPreset?.rounds[0]).toEqual({
      roundTypeId: 'final-countdown',
      questionCount: 15,
      timeLimitSec: 12,
    });
  });

  it('registers speed-buzzer (Rapid-O-Buzzer) and awards tiered speed points', () => {
    const registry = createDefaultRoundRegistry();
    expect(registry.has('speed-buzzer')).toBe(true);
    const speedBuzzer = registry.get('speed-buzzer');
    expect(speedBuzzer?.definition.name).toBe('Rapid-O-Buzzer');
    expect(speedBuzzer?.definition.defaultQuestionCount).toBe(8);
    expect(speedBuzzer?.definition.defaultTimeLimitSec).toBe(12);

    const context = {
      gameId: 'g-1',
      roundIndex: 1,
      questionIndex: 0,
      players: [],
      currentQuestion: null,
    };

    expect(
      speedBuzzer?.onAnswer(context, {
        playerId: 'p-1',
        choiceIndex: 0,
        responseTimeMs: 900,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 1,
        totalCorrectCount: 4,
        answerOrder: 1,
      }).pointsDelta,
    ).toBe(500);
    expect(
      speedBuzzer?.onAnswer(context, {
        playerId: 'p-2',
        choiceIndex: 0,
        responseTimeMs: 1400,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 2,
        totalCorrectCount: 4,
        answerOrder: 2,
      }).pointsDelta,
    ).toBe(350);
    expect(
      speedBuzzer?.onAnswer(context, {
        playerId: 'p-3',
        choiceIndex: 0,
        responseTimeMs: 2200,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 3,
        totalCorrectCount: 4,
        answerOrder: 3,
      }).pointsDelta,
    ).toBe(250);
    expect(
      speedBuzzer?.onAnswer(context, {
        playerId: 'p-4',
        choiceIndex: 0,
        responseTimeMs: 3100,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 4,
        totalCorrectCount: 4,
        answerOrder: 4,
      }).pointsDelta,
    ).toBe(175);
    expect(
      speedBuzzer?.onAnswer(context, {
        playerId: 'p-5',
        choiceIndex: 1,
        responseTimeMs: 500,
        timeLimitMs: 12000,
        currentStreak: 3,
        isCorrect: false,
        correctSpeedRank: null,
        totalCorrectCount: 4,
        answerOrder: 1,
      }),
    ).toEqual({
      pointsDelta: 0,
      streakBonus: 0,
      newStreak: 0,
      triggersActionPhase: false,
    });
  });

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
      correctSpeedRank: 1,
      totalCorrectCount: 2,
      answerOrder: 1,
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
      correctSpeedRank: 2,
      totalCorrectCount: 2,
      answerOrder: 2,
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
      correctSpeedRank: null,
      totalCorrectCount: 2,
      answerOrder: 3,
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
