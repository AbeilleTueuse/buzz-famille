import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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

export const playtestSessions = sqliteTable(
  'playtest_sessions',
  {
    gameId: text('game_id').primaryKey(),
    code: text('code').notNull(),
    status: text('status').notNull(),
    exportFormatVersion: text('export_format_version').notNull(),
    appVersion: text('app_version'),
    gitCommit: text('git_commit'),
    presetId: text('preset_id'),
    soloTestMode: integer('solo_test_mode').notNull().default(0),
    configJson: text('config_json').notNull().default('{}'),
    playersJson: text('players_json').notNull().default('[]'),
    playerCount: integer('player_count').notNull().default(0),
    winnerPlayerId: text('winner_player_id'),
    winnerName: text('winner_name'),
    awardsJson: text('awards_json').notNull().default('[]'),
    tvQuality: text('tv_quality'),
    tvStage3dEnabled: integer('tv_stage3d_enabled'),
    questionsPlayed: integer('questions_played').notNull().default(0),
    pauseCount: integer('pause_count').notNull().default(0),
    totalPauseMs: integer('total_pause_ms').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('playtest_sessions_started_at_idx').on(table.startedAt),
    index('playtest_sessions_status_idx').on(table.status),
  ],
);

export const playtestTimelineEvents = sqliteTable(
  'playtest_timeline_events',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => playtestSessions.gameId, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    eventType: text('event_type').notNull(),
    relativeMs: integer('relative_ms').notNull(),
    occurredAt: text('occurred_at').notNull(),
    roundIndex: integer('round_index'),
    roundType: text('round_type'),
    questionId: text('question_id'),
    actorPlayerId: text('actor_player_id'),
    actorName: text('actor_name'),
    targetPlayerId: text('target_player_id'),
    targetName: text('target_name'),
    pointsDelta: integer('points_delta').notNull().default(0),
    payloadJson: text('payload_json').notNull().default('{}'),
  },
  (table) => [
    uniqueIndex('playtest_timeline_game_event_key_idx').on(table.gameId, table.eventKey),
    index('playtest_timeline_game_rel_idx').on(table.gameId, table.relativeMs),
  ],
);

export const playtestAudioOccurrences = sqliteTable(
  'playtest_audio_occurrences',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => playtestSessions.gameId, { onDelete: 'cascade' }),
    occurrenceKey: text('occurrence_key').notNull(),
    kind: text('kind').notNull(),
    lineId: text('line_id').notNull(),
    category: text('category').notNull(),
    textExact: text('text_exact').notNull(),
    audioRef: text('audio_ref'),
    targetPlayerId: text('target_player_id'),
    targetPlayerName: text('target_player_name'),
    playerFirstName: text('player_first_name'),
    context: text('context'),
    roundIndex: integer('round_index'),
    roundType: text('round_type'),
    questionId: text('question_id'),
    mood: text('mood'),
    theoreticalDurationMs: integer('theoretical_duration_ms').notNull().default(0),
    actualDurationMs: integer('actual_duration_ms'),
    requestedAt: text('requested_at').notNull(),
    receivedAt: text('received_at'),
    startedAt: text('started_at'),
    endedAt: text('ended_at'),
    status: text('status').notNull(),
    overlapDetected: integer('overlap_detected').notNull().default(0),
    errorMessage: text('error_message'),
    clipsJson: text('clips_json').notNull().default('[]'),
    eveningDate: text('evening_date').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('playtest_audio_game_occ_key_idx').on(table.gameId, table.occurrenceKey),
    index('playtest_audio_line_id_idx').on(table.lineId),
    index('playtest_audio_evening_idx').on(table.eveningDate),
  ],
);

export const playtestHostLineReviews = sqliteTable(
  'playtest_host_line_reviews',
  {
    id: text('id').primaryKey(),
    lineId: text('line_id').notNull(),
    occurrenceId: text('occurrence_id'),
    ratingRelevance: integer('rating_relevance'),
    ratingHumor: integer('rating_humor'),
    ratingIntonation: integer('rating_intonation'),
    ratingAudioQuality: integer('rating_audio_quality'),
    ratingOverall: integer('rating_overall'),
    durationVerdict: text('duration_verdict'),
    frequencyVerdict: text('frequency_verdict'),
    decision: text('decision'),
    comment: text('comment'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('playtest_reviews_line_id_idx').on(table.lineId),
    index('playtest_reviews_occurrence_id_idx').on(table.occurrenceId),
  ],
);

export const playtestQuestionRecords = sqliteTable(
  'playtest_question_records',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => playtestSessions.gameId, { onDelete: 'cascade' }),
    roundIndex: integer('round_index').notNull(),
    roundType: text('round_type').notNull(),
    questionIndex: integer('question_index').notNull(),
    questionId: text('question_id').notNull(),
    theme: text('theme'),
    category: text('category').notNull(),
    difficulty: text('difficulty').notNull(),
    textScreen: text('text_screen').notNull(),
    choicesJson: text('choices_json').notNull(),
    correctIndex: integer('correct_index'),
    answersJson: text('answers_json').notNull().default('[]'),
    totalPointsGained: integer('total_points_gained').notNull().default(0),
    totalPointsLost: integer('total_points_lost').notNull().default(0),
    noAnswerCount: integer('no_answer_count').notNull().default(0),
    successRatePct: real('success_rate_pct').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('playtest_qrec_game_round_q_idx').on(
      table.gameId,
      table.roundIndex,
      table.questionIndex,
      table.questionId,
    ),
    index('playtest_qrec_question_id_idx').on(table.questionId),
  ],
);

export const playtestQuestionFlags = sqliteTable(
  'playtest_question_flags',
  {
    id: text('id').primaryKey(),
    questionId: text('question_id').notNull(),
    gameId: text('game_id'),
    flag: text('flag').notNull(),
    comment: text('comment'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('playtest_qflags_question_id_idx').on(table.questionId)],
);

export const playtestTechSamples = sqliteTable(
  'playtest_tech_samples',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => playtestSessions.gameId, { onDelete: 'cascade' }),
    eventKind: text('event_kind').notNull(),
    timestampMs: integer('timestamp_ms').notNull(),
    avgFps: real('avg_fps'),
    minFps: real('min_fps'),
    onePercentLowFps: real('one_percent_low_fps'),
    avgFrameMs: real('avg_frame_ms'),
    p50FrameMs: real('p50_frame_ms'),
    p95FrameMs: real('p95_frame_ms'),
    p99FrameMs: real('p99_frame_ms'),
    longFramesCount: integer('long_frames_count'),
    drawCalls: integer('draw_calls'),
    triangles: integer('triangles'),
    quality: text('quality'),
    stage3dEnabled: integer('stage3d_enabled'),
    width: integer('width'),
    height: integer('height'),
    pixelRatio: real('pixel_ratio'),
    detail: text('detail'),
    assetPath: text('asset_path'),
    payloadJson: text('payload_json').notNull().default('{}'),
  },
  (table) => [index('playtest_tech_game_ts_idx').on(table.gameId, table.timestampMs)],
);

export type PlayerRow = typeof players.$inferSelect;
export type QuestionRow = typeof questions.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
