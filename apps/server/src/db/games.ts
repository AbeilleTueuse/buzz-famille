import crypto from 'node:crypto';
import type { CategoryStat, GameConfig, RoundTypeId } from '@buzz/shared';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from './index.js';
import { parseCategoryStats } from './players.js';
import { gamePlayers, games, playedQuestions, players, roundEvents } from './schema.js';

export interface CompletedGamePlayerRecord {
  playerId: string;
  seatIndex: number;
  avatarId: string;
  score: number;
  rank: number;
  correctAnswers: number;
  totalAnswers: number;
  totalResponseTimeMs: number;
  attacksSent: number;
  attacksReceived: number;
  categoryStatsDelta: Record<string, CategoryStat>;
}

export interface CompletedRoundEventRecord {
  roundIndex: number;
  roundType: RoundTypeId;
  questionId: string | null;
  actorPlayerId: string | null;
  targetPlayerId: string | null;
  eventType: string;
  pointsDelta: number;
  responseTimeMs: number | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PersistCompletedGameInput {
  gameId: string;
  code: string;
  config: GameConfig;
  startedAt: string;
  endedAt: string;
  players: readonly CompletedGamePlayerRecord[];
  askedQuestionIds: readonly string[];
  events: readonly CompletedRoundEventRecord[];
}

export function persistCompletedGame(
  db: AppDatabase,
  sqlite: Database.Database,
  input: PersistCompletedGameInput,
): void {
  const winner = input.players.find((player) => player.rank === 1) ?? null;

  const transaction = sqlite.transaction(() => {
    db.insert(games)
      .values({
        id: input.gameId,
        code: input.code,
        status: 'FINISHED',
        configJson: JSON.stringify(input.config),
        winnerPlayerId: winner?.playerId ?? null,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        createdAt: input.startedAt,
      })
      .run();

    for (const player of input.players) {
      const avgResponseTimeMs =
        player.totalAnswers > 0 ? Math.round(player.totalResponseTimeMs / player.totalAnswers) : 0;

      db.insert(gamePlayers)
        .values({
          id: crypto.randomUUID(),
          gameId: input.gameId,
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          avatarId: player.avatarId,
          score: player.score,
          rank: player.rank,
          correctAnswers: player.correctAnswers,
          totalAnswers: player.totalAnswers,
          avgResponseTimeMs,
          attacksSent: player.attacksSent,
          attacksReceived: player.attacksReceived,
          joinedAt: input.startedAt,
        })
        .run();

      const existingRow = db.select().from(players).where(eq(players.id, player.playerId)).get();
      if (!existingRow) {
        continue;
      }

      const mergedCategories = parseCategoryStats(existingRow.categoryStatsJson);
      for (const [category, delta] of Object.entries(player.categoryStatsDelta)) {
        const previous = mergedCategories[category] ?? { correct: 0, total: 0 };
        mergedCategories[category] = {
          correct: previous.correct + delta.correct,
          total: previous.total + delta.total,
        };
      }

      db.update(players)
        .set({
          gamesPlayed: existingRow.gamesPlayed + 1,
          wins: existingRow.wins + (player.rank === 1 ? 1 : 0),
          correctAnswers: existingRow.correctAnswers + player.correctAnswers,
          totalAnswers: existingRow.totalAnswers + player.totalAnswers,
          totalResponseTimeMs: existingRow.totalResponseTimeMs + player.totalResponseTimeMs,
          attacksSent: existingRow.attacksSent + player.attacksSent,
          attacksReceived: existingRow.attacksReceived + player.attacksReceived,
          categoryStatsJson: JSON.stringify(mergedCategories),
          updatedAt: input.endedAt,
        })
        .where(eq(players.id, player.playerId))
        .run();
    }

    const uniqueQuestionIds = Array.from(new Set(input.askedQuestionIds));
    for (const questionId of uniqueQuestionIds) {
      db.insert(playedQuestions)
        .values({
          id: crypto.randomUUID(),
          questionId,
          gameId: input.gameId,
          playedAt: input.endedAt,
        })
        .run();
    }

    for (const event of input.events) {
      db.insert(roundEvents)
        .values({
          id: crypto.randomUUID(),
          gameId: input.gameId,
          roundIndex: event.roundIndex,
          roundType: event.roundType,
          questionId: event.questionId,
          actorPlayerId: event.actorPlayerId,
          targetPlayerId: event.targetPlayerId,
          eventType: event.eventType,
          pointsDelta: event.pointsDelta,
          responseTimeMs: event.responseTimeMs,
          payloadJson: JSON.stringify(event.payload),
          createdAt: event.createdAt,
        })
        .run();
    }
  });

  transaction();
}
