import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import {
  createOrGetPlayer,
  getPlayerById,
  getUnplayedQuestions,
  listPlayers,
} from '../db/players.js';
import { playedQuestions } from '../db/schema.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';

describe('SQLite database, players, and question seeding', () => {
  let connection: DatabaseConnection;

  beforeEach(() => {
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
  });

  afterEach(() => {
    connection.close();
  });

  it('creates passwordless players, deduplicates case-insensitively, and initializes lifetime stats', () => {
    const created = createOrGetPlayer(connection.db, { name: 'Léa', avatarId: 'char-2' });
    const duplicate = createOrGetPlayer(connection.db, { name: '  léa  ', avatarId: 'char-5' });

    expect(duplicate.id).toBe(created.id);
    expect(created.name).toBe('Léa');
    expect(created.avatarId).toBe('char-2');
    expect(created.stats).toEqual({
      gamesPlayed: 0,
      wins: 0,
      correctAnswers: 0,
      totalAnswers: 0,
      avgResponseTimeMs: 0,
      attacksSent: 0,
      attacksReceived: 0,
      categoryStats: {},
    });

    const fetched = getPlayerById(connection.db, created.id);
    expect(fetched?.name).toBe('Léa');
    expect(listPlayers(connection.db)).toHaveLength(1);
  });

  it('seeds questions idempotently and filters out played_questions', () => {
    const seedPath = path.resolve(MONOREPO_ROOT, 'data/seed_questions.json');
    const items = loadSeedQuestionsFromFile(seedPath);

    const firstPass = seedQuestions(connection.db, items);
    expect(firstPass).toEqual({ inserted: 15, skipped: 0, total: 15 });

    const secondPass = seedQuestions(connection.db, items);
    expect(secondPass).toEqual({ inserted: 0, skipped: 15, total: 15 });

    const firstQuestionId = items[0]?.id;
    expect(firstQuestionId).toBeDefined();

    connection.db
      .insert(playedQuestions)
      .values({
        id: 'pq-1',
        questionId: firstQuestionId as string,
        gameId: null,
        playedAt: new Date().toISOString(),
      })
      .run();

    const unplayed = getUnplayedQuestions(connection.db, 50);
    expect(unplayed).toHaveLength(14);
    expect(unplayed.some((q) => q.id === firstQuestionId)).toBe(false);
  });
});
