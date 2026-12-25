import crypto from 'node:crypto';
import {
  BuzzerSoundIdSchema,
  type BuzzerSoundId,
  CategoryStatSchema,
  CreatePlayerInputSchema,
  DEFAULT_CHARACTERS,
  QuestionChoicesSchema,
  type CategoryStat,
  type CreatePlayerInput,
  type Difficulty,
  type PlayerProfile,
  type PlayerRecentGame,
  type PlayerStatsDetail,
  type Question,
  type ReigningChampion,
} from '@buzz/shared';
import { and, asc, desc, eq, inArray, isNotNull, notExists } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from './index.js';
import {
  gamePlayers,
  games,
  playedQuestions,
  players,
  questions,
  type PlayerRow,
  type QuestionRow,
} from './schema.js';

const CategoryStatsRecordSchema = z.record(z.string(), CategoryStatSchema);
const StringArraySchema = z.array(z.string());

export function parseCategoryStats(rawJson: string): Record<string, CategoryStat> {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    const result = CategoryStatsRecordSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function mapQuestionRowToQuestion(row: QuestionRow): Question {
  const parsedChoices: unknown = JSON.parse(row.choicesJson);
  const choices = QuestionChoicesSchema.parse(parsedChoices);

  let tags: string[] = [];
  try {
    const parsedTags: unknown = JSON.parse(row.tagsJson);
    const tagsResult = StringArraySchema.safeParse(parsedTags);
    if (tagsResult.success) {
      tags = tagsResult.data;
    }
  } catch {
    tags = [];
  }

  return {
    id: row.id,
    category: row.category,
    difficulty: row.difficulty as Difficulty,
    textScreen: row.textScreen,
    textTts: row.textTts,
    choices,
    correctIndex: row.correctIndex,
    ttsFilename: row.ttsFilename,
    ttsDurationMs: row.ttsDurationMs ?? null,
    tags,
  };
}

export function mapPlayerRowToProfile(row: PlayerRow): PlayerProfile {
  const avgResponseTimeMs =
    row.totalAnswers > 0 ? Math.round(row.totalResponseTimeMs / row.totalAnswers) : 0;

  return {
    id: row.id,
    name: row.name,
    avatarId: row.avatarId,
    buzzerSoundId: BuzzerSoundIdSchema.safeParse(row.buzzerSoundId).data,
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

export function getLeaderboard(db: AppDatabase): PlayerProfile[] {
  return db
    .select()
    .from(players)
    .orderBy(
      desc(players.wins),
      desc(players.correctAnswers),
      desc(players.gamesPlayed),
      asc(players.name),
    )
    .all()
    .map(mapPlayerRowToProfile);
}

export function getPlayerStatsDetail(db: AppDatabase, playerId: string): PlayerStatsDetail | null {
  const player = getPlayerById(db, playerId);
  if (!player) {
    return null;
  }

  const rows = db
    .select({
      gameId: gamePlayers.gameId,
      code: games.code,
      score: gamePlayers.score,
      rank: gamePlayers.rank,
      correctAnswers: gamePlayers.correctAnswers,
      totalAnswers: gamePlayers.totalAnswers,
      avgResponseTimeMs: gamePlayers.avgResponseTimeMs,
      playedAt: games.endedAt,
      fallbackAt: games.createdAt,
    })
    .from(gamePlayers)
    .innerJoin(games, eq(gamePlayers.gameId, games.id))
    .where(eq(gamePlayers.playerId, playerId))
    .orderBy(desc(games.createdAt))
    .limit(15)
    .all();

  const recentGames: PlayerRecentGame[] = rows.map((row) => ({
    gameId: row.gameId,
    code: row.code,
    score: row.score,
    rank: row.rank,
    correctAnswers: row.correctAnswers,
    totalAnswers: row.totalAnswers,
    avgResponseTimeMs: row.avgResponseTimeMs,
    playedAt: row.playedAt ?? row.fallbackAt,
  }));

  return {
    player,
    recentGames,
  };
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

export function updatePlayerBuzzer(
  db: AppDatabase,
  id: string,
  buzzerSoundId: BuzzerSoundId | null,
) {
  db.update(players)
    .set({ buzzerSoundId, updatedAt: new Date().toISOString() })
    .where(eq(players.id, id))
    .run();
}

export function updatePlayerAvatar(
  db: AppDatabase,
  playerId: string,
  avatarId: string,
): PlayerProfile | null {
  const now = new Date().toISOString();
  db.update(players).set({ avatarId, updatedAt: now }).where(eq(players.id, playerId)).run();
  return getPlayerById(db, playerId);
}

export function deletePlayer(db: AppDatabase, playerId: string): boolean {
  const result = db.delete(players).where(eq(players.id, playerId)).run();
  return result.changes > 0;
}

export function getReigningChampion(db: AppDatabase): ReigningChampion | null {
  const latestGame = db
    .select({
      gameId: games.id,
      winnerPlayerId: games.winnerPlayerId,
      endedAt: games.endedAt,
      createdAt: games.createdAt,
    })
    .from(games)
    .where(and(eq(games.status, 'FINISHED'), isNotNull(games.winnerPlayerId)))
    .orderBy(desc(games.endedAt), desc(games.createdAt))
    .limit(1)
    .get();

  if (!latestGame?.winnerPlayerId) {
    return null;
  }

  const playerRow = db
    .select()
    .from(players)
    .where(eq(players.id, latestGame.winnerPlayerId))
    .get();

  if (!playerRow) {
    return null;
  }

  const gpRow = db
    .select({
      score: gamePlayers.score,
      avatarId: gamePlayers.avatarId,
    })
    .from(gamePlayers)
    .where(
      and(
        eq(gamePlayers.gameId, latestGame.gameId),
        eq(gamePlayers.playerId, latestGame.winnerPlayerId),
      ),
    )
    .get();

  return {
    playerId: playerRow.id,
    name: playerRow.name,
    avatarId: gpRow?.avatarId ?? playerRow.avatarId,
    score: gpRow?.score ?? 0,
    wins: playerRow.wins,
    playedAt: latestGame.endedAt ?? latestGame.createdAt,
  };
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

function shuffleArray<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = result[i];
    const swap = result[j];
    if (current !== undefined && swap !== undefined) {
      result[i] = swap;
      result[j] = current;
    }
  }
  return result;
}

export function selectQuestionsForMatch(
  db: AppDatabase,
  count: number,
  categories: readonly string[] = [],
): Question[] {
  if (count <= 0) {
    return [];
  }

  const baseUnplayed =
    categories.length > 0
      ? db
          .select()
          .from(questions)
          .where(inArray(questions.category, [...categories]))
          .all()
      : db.select().from(questions).all();

  const playedRows = db
    .select({
      questionId: playedQuestions.questionId,
      playedAt: playedQuestions.playedAt,
    })
    .from(playedQuestions)
    .orderBy(asc(playedQuestions.playedAt))
    .all();

  const lastPlayedByQuestion = new Map<string, string>();
  for (const row of playedRows) {
    lastPlayedByQuestion.set(row.questionId, row.playedAt);
  }

  const unplayedRows = baseUnplayed.filter((row) => !lastPlayedByQuestion.has(row.id));
  const shuffledUnplayed = shuffleArray(unplayedRows);

  const selected: QuestionRow[] = shuffledUnplayed.slice(0, count);
  if (selected.length < count) {
    const usedIds = new Set(selected.map((row) => row.id));
    const fallbackPlayed = baseUnplayed
      .filter((row) => !usedIds.has(row.id))
      .sort((a, b) => {
        const playedA = lastPlayedByQuestion.get(a.id) ?? '';
        const playedB = lastPlayedByQuestion.get(b.id) ?? '';
        return playedA.localeCompare(playedB);
      });

    for (const row of fallbackPlayed) {
      if (selected.length >= count) {
        break;
      }
      selected.push(row);
    }
  }

  return selected.map(mapQuestionRowToQuestion);
}

export function pickRandomThemeCategories(
  db: AppDatabase,
  maxCategories = 4,
  desiredQuestionCount = 5,
  excludeCategories: readonly string[] = [],
): string[] {
  const allRows = db.select().from(questions).all();
  if (allRows.length === 0) {
    return [];
  }

  const playedRows = db
    .select({ questionId: playedQuestions.questionId })
    .from(playedQuestions)
    .all();
  const playedIds = new Set(playedRows.map((row) => row.questionId));

  const statsByCategory = new Map<
    string,
    { total: number; unplayed: number; voicedUnplayed: number }
  >();
  for (const row of allRows) {
    const prev = statsByCategory.get(row.category) ?? {
      total: 0,
      unplayed: 0,
      voicedUnplayed: 0,
    };
    const isUnplayed = !playedIds.has(row.id);
    const isVoiced = Boolean(row.ttsFilename && row.ttsDurationMs);
    prev.total += 1;
    if (isUnplayed) {
      prev.unplayed += 1;
      if (isVoiced) {
        prev.voicedUnplayed += 1;
      }
    }
    statsByCategory.set(row.category, prev);
  }

  const excludeSet = new Set(excludeCategories);
  const allEntries = Array.from(statsByCategory.entries());
  const nonExcluded = allEntries.filter(([cat]) => !excludeSet.has(cat));
  const pool = nonExcluded.length >= maxCategories ? nonExcluded : allEntries;

  const minPreferred = Math.min(desiredQuestionCount, 4);
  const tierVoiced = shuffleArray(pool.filter(([, s]) => s.voicedUnplayed >= minPreferred));
  const tierHigh = shuffleArray(
    pool.filter(([, s]) => s.voicedUnplayed < minPreferred && s.unplayed >= minPreferred),
  );
  const tierMedium = shuffleArray(
    pool.filter(([, s]) => s.unplayed < minPreferred && s.total >= minPreferred),
  );
  const tierLow = shuffleArray(pool.filter(([, s]) => s.total < minPreferred));

  return [...tierVoiced, ...tierHigh, ...tierMedium, ...tierLow]
    .slice(0, maxCategories)
    .map(([category]) => category);
}

export function selectQuestionsForRoundTheme(
  db: AppDatabase,
  category: string,
  count: number,
  excludeQuestionIds: ReadonlySet<string> = new Set(),
): Question[] {
  if (count <= 0) {
    return [];
  }

  const categoryRows = db.select().from(questions).where(eq(questions.category, category)).all();

  if (categoryRows.length === 0) {
    return [];
  }

  const playedRows = db
    .select({
      questionId: playedQuestions.questionId,
      playedAt: playedQuestions.playedAt,
    })
    .from(playedQuestions)
    .orderBy(asc(playedQuestions.playedAt))
    .all();

  const lastPlayedByQuestion = new Map<string, string>();
  for (const row of playedRows) {
    lastPlayedByQuestion.set(row.questionId, row.playedAt);
  }

  const availableRows = categoryRows.filter((row) => !excludeQuestionIds.has(row.id));
  const primaryPool = availableRows.length >= count ? availableRows : categoryRows;

  const allUnplayed = primaryPool.filter((row) => !lastPlayedByQuestion.has(row.id));
  const voicedUnplayed = shuffleArray(
    allUnplayed.filter((row) => Boolean(row.ttsFilename && row.ttsDurationMs)),
  );
  const unvoicedUnplayed = shuffleArray(
    allUnplayed.filter((row) => !(row.ttsFilename && row.ttsDurationMs)),
  );
  const selected: QuestionRow[] = [...voicedUnplayed, ...unvoicedUnplayed].slice(0, count);

  if (selected.length < count) {
    const usedIds = new Set(selected.map((row) => row.id));
    const fallbackPlayed = primaryPool
      .filter((row) => !usedIds.has(row.id))
      .sort((a, b) => {
        const playedA = lastPlayedByQuestion.get(a.id) ?? '';
        const playedB = lastPlayedByQuestion.get(b.id) ?? '';
        return playedA.localeCompare(playedB);
      });

    for (const row of fallbackPlayed) {
      if (selected.length >= count) {
        break;
      }
      selected.push(row);
    }
  }

  return selected.map(mapQuestionRowToQuestion);
}
