import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const players = sqliteTable(
  'players',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    buzzerSoundId: text('buzzer_sound_id'),
    nameNormalized: text('name_normalized').notNull(),
    avatarId: text('avatar_id').notNull(),
    gamesPlayed: integer('games_played').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    correctAnswers: integer('correct_answers').notNull().default(0),
    totalAnswers: integer('total_answers').notNull().default(0),
    totalResponseTimeMs: integer('total_response_time_ms').notNull().default(0),
    attacksSent: integer('attacks_sent').notNull().default(0),
    attacksReceived: integer('attacks_received').notNull().default(0),
    categoryStatsJson: text('category_stats_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('players_name_normalized_idx').on(table.nameNormalized)],
);

export const games = sqliteTable('games', {
  id: text('id').primaryKey(),
  code: text('code').notNull(),
  status: text('status').notNull(),
  configJson: text('config_json').notNull().default('{}'),
  winnerPlayerId: text('winner_player_id').references(() => players.id, { onDelete: 'set null' }),
  startedAt: text('started_at'),
  endedAt: text('ended_at'),
  createdAt: text('created_at').notNull(),
});

export const gamePlayers = sqliteTable(
  'game_players',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seatIndex: integer('seat_index').notNull(),
    avatarId: text('avatar_id').notNull(),
    score: integer('score').notNull().default(0),
    rank: integer('rank'),
    correctAnswers: integer('correct_answers').notNull().default(0),
    totalAnswers: integer('total_answers').notNull().default(0),
    avgResponseTimeMs: integer('avg_response_time_ms').notNull().default(0),
    attacksSent: integer('attacks_sent').notNull().default(0),
    attacksReceived: integer('attacks_received').notNull().default(0),
    joinedAt: text('joined_at').notNull(),
  },
  (table) => [uniqueIndex('game_players_game_player_idx').on(table.gameId, table.playerId)],
);

export const questions = sqliteTable(
  'questions',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    difficulty: text('difficulty').notNull(),
    textScreen: text('text_screen').notNull(),
    textTts: text('text_tts').notNull(),
    choicesJson: text('choices_json').notNull(),
    correctIndex: integer('correct_index').notNull(),
    ttsFilename: text('tts_filename'),
    ttsDurationMs: integer('tts_duration_ms'),
    tagsJson: text('tags_json').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('questions_category_idx').on(table.category),
    index('questions_difficulty_idx').on(table.difficulty),
    index('questions_category_difficulty_idx').on(table.category, table.difficulty),
  ],
);

export const playedQuestions = sqliteTable(
  'played_questions',
  {
    id: text('id').primaryKey(),
    questionId: text('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    gameId: text('game_id').references(() => games.id, { onDelete: 'set null' }),
    playedAt: text('played_at').notNull(),
  },
  (table) => [
    index('played_questions_question_id_idx').on(table.questionId),
    index('played_questions_played_at_idx').on(table.playedAt),
  ],
);

export const roundEvents = sqliteTable(
  'round_events',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    roundIndex: integer('round_index').notNull(),
    roundType: text('round_type').notNull(),
    questionId: text('question_id').references(() => questions.id, { onDelete: 'set null' }),
    actorPlayerId: text('actor_player_id').references(() => players.id, { onDelete: 'set null' }),
    targetPlayerId: text('target_player_id').references(() => players.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    pointsDelta: integer('points_delta').notNull().default(0),
    responseTimeMs: integer('response_time_ms'),
    payloadJson: text('payload_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('round_events_game_id_idx').on(table.gameId),
    index('round_events_game_round_idx').on(table.gameId, table.roundIndex),
  ],
);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type PlayerRow = typeof players.$inferSelect;
export type QuestionRow = typeof questions.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
