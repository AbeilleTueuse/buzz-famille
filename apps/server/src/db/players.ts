import crypto from 'node:crypto';
import {
  CategoryStatSchema,
  CreatePlayerInputSchema,
  DEFAULT_CHARACTERS,
  type CategoryStat,
  type CreatePlayerInput,
  type PlayerProfile,
} from '@buzz/shared';
import { asc, eq, notExists } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from './index.js';
import { playedQuestions, players, questions, type PlayerRow, type QuestionRow } from './schema.js';

const CategoryStatsRecordSchema = z.record(z.string(), CategoryStatSchema);

function parseCategoryStats(rawJson: string): Record<string, CategoryStat> {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    const result = CategoryStatsRecordSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function mapPlayerRowToProfile(row: PlayerRow): PlayerProfile {
  const avgResponseTimeMs =
    row.totalAnswers > 0 ? Math.round(row.totalResponseTimeMs / row.totalAnswers) : 0;

  return {
    id: row.id,
    name: row.name,
    avatarId: row.avatarId,
    stats: {
      gamesPlayed: row.gamesPlayed,
      wins: row.wins,
      correctAnswers: row.correctAnswers,
      totalAnswers: row.totalAnswers,
      avgResponseTimeMs,
      attacksSent: row.attacksSent,
      attacksReceived: row.attacksReceived,
      categoryStats: parseCategoryStats(row.categoryStatsJson),
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function normalizePlayerName(name: string): string {
  return name.trim().toLowerCase();
}

export function getPlayerById(db: AppDatabase, id: string): PlayerProfile | null {
  const row = db.select().from(players).where(eq(players.id, id)).get();
  return row ? mapPlayerRowToProfile(row) : null;
}

export function listPlayers(db: AppDatabase): PlayerProfile[] {
  return db.select().from(players).orderBy(asc(players.name)).all().map(mapPlayerRowToProfile);
}

export function createOrGetPlayer(db: AppDatabase, rawInput: CreatePlayerInput): PlayerProfile {
  const input = CreatePlayerInputSchema.parse(rawInput);
  const nameNormalized = normalizePlayerName(input.name);

  const existing = db
    .select()
    .from(players)
    .where(eq(players.nameNormalized, nameNormalized))
    .get();

  if (existing) {
    return mapPlayerRowToProfile(existing);
  }

  const now = new Date().toISOString();
  const defaultAvatar = DEFAULT_CHARACTERS[0]?.id ?? 'char-1';
  const id = crypto.randomUUID();

  db.insert(players)
    .values({
      id,
      name: input.name,
      nameNormalized,
      avatarId: input.avatarId ?? defaultAvatar,
      gamesPlayed: 0,
      wins: 0,
      correctAnswers: 0,
      totalAnswers: 0,
      totalResponseTimeMs: 0,
      attacksSent: 0,
      attacksReceived: 0,
      categoryStatsJson: '{}',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const created = db.select().from(players).where(eq(players.id, id)).get();
  if (!created) {
    throw new Error(`Impossible de relire le profil joueur créé (${id}).`);
  }

  return mapPlayerRowToProfile(created);
}

export function getUnplayedQuestions(db: AppDatabase, limit = 20): QuestionRow[] {
  return db
    .select()
    .from(questions)
    .where(
      notExists(
        db.select().from(playedQuestions).where(eq(playedQuestions.questionId, questions.id)),
      ),
    )
    .limit(limit)
    .all();
}
