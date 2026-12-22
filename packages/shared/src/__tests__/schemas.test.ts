import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CreatePlayerInputSchema,
  GameStateSnapshotSchema,
  PlayerProfileSchema,
  RoundDefinitionSchema,
  SeedQuestionsFileSchema,
} from '../index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const seedQuestionsPath = path.resolve(currentDir, '../../../../data/seed_questions.json');

describe('@buzz/shared schemas', () => {
  it('validates a PlayerProfile and rejects empty player names', () => {
    const profile = PlayerProfileSchema.parse({
      id: 'p-1',
      name: 'Camille',
      avatarId: 'char-1',
      stats: {
        gamesPlayed: 3,
        wins: 1,
        correctAnswers: 24,
        totalAnswers: 30,
        avgResponseTimeMs: 2450,
        attacksSent: 2,
        attacksReceived: 1,
        categoryStats: {
          Sciences: { correct: 5, total: 6 },
        },
      },
      createdAt: '2026-12-22T20:00:00.000Z',
      updatedAt: '2026-12-22T20:00:00.000Z',
    });

    expect(profile.name).toBe('Camille');
    expect(profile.stats.categoryStats['Sciences']?.correct).toBe(5);
    expect(() => CreatePlayerInputSchema.parse({ name: '   ' })).toThrow();
  });

  it('validates RoundDefinition and GameStateSnapshot', () => {
    const classicDef = RoundDefinitionSchema.parse({
      id: 'classic',
      name: 'Classique',
      shortDescription: 'Manche classique',
      minPlayers: 2,
      maxPlayers: 8,
      defaultQuestionCount: 5,
      defaultTimeLimitSec: 15,
      hasActionPhase: false,
      supportsWager: false,
    });

    const snapshot = GameStateSnapshotSchema.parse({
      gameId: null,
      phase: 'LOBBY',
      roundIndex: 0,
      totalRounds: 1,
      currentRound: classicDef,
      players: [],
      hostControls: {
        paused: false,
        canSkip: false,
        canReplayAudio: false,
      },
      connectedClients: { tv: 1, player: 2, admin: 0 },
      serverTimestamp: Date.now(),
    });

    expect(snapshot.phase).toBe('LOBBY');
    expect(snapshot.currentRound?.id).toBe('classic');
  });

  it('validates data/seed_questions.json (15 varied French questions)', () => {
    const raw = fs.readFileSync(seedQuestionsPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const questions = SeedQuestionsFileSchema.parse(parsed);

    expect(questions).toHaveLength(15);
    for (const q of questions) {
      expect(q.choices).toHaveLength(4);
      expect(q.correct_index).toBeGreaterThanOrEqual(0);
      expect(q.correct_index).toBeLessThanOrEqual(3);
      expect(q.text_screen.trim().length).toBeGreaterThan(0);
      expect(q.text_tts.trim().length).toBeGreaterThan(0);
    }
  });
});
