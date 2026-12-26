import { z } from 'zod';
import {
  DIFFICULTIES,
  GAME_PRESET_IDS,
  HOST_MOODS,
  ROUND_TYPE_IDS,
  STAGE3D_QUALITIES,
} from './constants.js';

export const PLAYTEST_EXPORT_FORMAT_VERSION = '1.0.0' as const;

export const PLAYTEST_GAME_STATUSES = [
  'RUNNING',
  'FINISHED',
  'INTERRUPTED',
  'ABANDONED',
] as const;
export const PlaytestGameStatusSchema = z.enum(PLAYTEST_GAME_STATUSES);
export type PlaytestGameStatus = z.infer<typeof PlaytestGameStatusSchema>;

export const PLAYTEST_AUDIO_KINDS = ['host', 'question', 'sfx'] as const;
export const PlaytestAudioKindSchema = z.enum(PLAYTEST_AUDIO_KINDS);
export type PlaytestAudioKind = z.infer<typeof PlaytestAudioKindSchema>;

export const PLAYTEST_AUDIO_STATUSES = [
  'selected',
  'received',
  'started',
  'completed',
  'interrupted',
  'error',
  'unavailable',
  'blocked',
] as const;
export const PlaytestAudioStatusSchema = z.enum(PLAYTEST_AUDIO_STATUSES);
export type PlaytestAudioStatus = z.infer<typeof PlaytestAudioStatusSchema>;

export const PLAYTEST_DURATION_VERDICTS = ['too_short', 'adapted', 'too_long'] as const;
export const PlaytestDurationVerdictSchema = z.enum(PLAYTEST_DURATION_VERDICTS);
export type PlaytestDurationVerdict = z.infer<typeof PlaytestDurationVerdictSchema>;

export const PLAYTEST_FREQUENCY_VERDICTS = ['too_rare', 'adapted', 'too_frequent'] as const;
export const PlaytestFrequencyVerdictSchema = z.enum(PLAYTEST_FREQUENCY_VERDICTS);
export type PlaytestFrequencyVerdict = z.infer<typeof PlaytestFrequencyVerdictSchema>;

export const PLAYTEST_EDITORIAL_DECISIONS = [
  'keep',
  'modify',
  'rerecord',
  'delete',
  'review',
] as const;
export const PlaytestEditorialDecisionSchema = z.enum(PLAYTEST_EDITORIAL_DECISIONS);
export type PlaytestEditorialDecision = z.infer<typeof PlaytestEditorialDecisionSchema>;

export const PLAYTEST_QUESTION_FLAGS = [
  'too_hard',
  'too_easy',
  'ambiguous',
  'wrong_answer',
  'pronunciation_issue',
  'wording_issue',
  'theme_irrelevant',
] as const;
export const PlaytestQuestionFlagSchema = z.enum(PLAYTEST_QUESTION_FLAGS);
export type PlaytestQuestionFlag = z.infer<typeof PlaytestQuestionFlagSchema>;

export const PLAYTEST_TIMELINE_EVENT_TYPES = [
  'game_started',
  'game_ended',
  'game_interrupted',
  'player_intro',
  'round_started',
  'round_ended',
  'theme_options_offered',
  'theme_selected',
  'question_reading',
  'answering_opened',
  'answer_received',
  'question_revealed',
  'score_changed',
  'rank_changed',
  'wager_changed',
  'point_steal',
  'pie_throw',
  'bomb_passed',
  'bomb_exploded',
  'player_eliminated',
  'sprint_altitude_change',
  'game_paused',
  'game_resumed',
  'player_disconnected',
  'player_reconnected',
  'scoreboard_shown',
  'podium_final',
  'returned_to_menu',
  'host_control',
] as const;
export const PlaytestTimelineEventTypeSchema = z.enum(PLAYTEST_TIMELINE_EVENT_TYPES);
export type PlaytestTimelineEventType = z.infer<typeof PlaytestTimelineEventTypeSchema>;

export const PLAYTEST_AUDIO_TELEMETRY_CLIP_SCHEMA = z.object({
  url: z.string().min(1),
  expectedDurationMs: z.number().int().min(0),
  gapAfterMs: z.number().int().min(0).default(0),
  actualDurationMs: z.number().int().min(0).nullable().default(null),
  startedAtMs: z.number().int().positive().nullable().default(null),
  endedAtMs: z.number().int().positive().nullable().default(null),
  status: PlaytestAudioStatusSchema,
});
export type PlaytestAudioTelemetryClip = z.infer<typeof PLAYTEST_AUDIO_TELEMETRY_CLIP_SCHEMA>;

export const TvAudioTelemetryPayloadSchema = z.object({
  occurrenceKey: z.string().min(1).max(200),
  kind: PlaytestAudioKindSchema,
  lineId: z.string().min(1).max(200),
  status: PlaytestAudioStatusSchema,
  tabId: z.string().min(1).max(64).optional(),
  eventAtMs: z.number().int().positive(),
  startedAtMs: z.number().int().positive().nullable().optional(),
  endedAtMs: z.number().int().positive().nullable().optional(),
  actualDurationMs: z.number().int().min(0).nullable().optional(),
  overlapDetected: z.boolean().optional(),
  errorMessage: z.string().max(400).nullable().optional(),
  clips: z.array(PLAYTEST_AUDIO_TELEMETRY_CLIP_SCHEMA).max(8).optional(),
});
export type TvAudioTelemetryPayload = z.infer<typeof TvAudioTelemetryPayloadSchema>;

export const TvTechTelemetryPayloadSchema = z.object({
  eventKind: z.enum([
    'window_sample',
    'quality_change',
    'webgl_error',
    'webgl_context_lost',
    'webgl_context_restored',
    'audio_error',
    'missing_asset',
    'menu_return',
  ]),
  timestampMs: z.number().int().positive(),
  windowDurationMs: z.number().int().min(0).optional(),
  avgFps: z.number().min(0).max(240).optional(),
  minFps: z.number().min(0).max(240).optional(),
  onePercentLowFps: z.number().min(0).max(240).optional(),
  avgFrameMs: z.number().min(0).max(10_000).optional(),
  p50FrameMs: z.number().min(0).max(10_000).optional(),
  p95FrameMs: z.number().min(0).max(10_000).optional(),
  p99FrameMs: z.number().min(0).max(10_000).optional(),
  longFramesCount: z.number().int().min(0).optional(),
  drawCalls: z.number().int().min(0).optional(),
  triangles: z.number().int().min(0).optional(),
  quality: z.enum(STAGE3D_QUALITIES).optional(),
  stage3dEnabled: z.boolean().optional(),
  width: z.number().int().min(0).optional(),
  height: z.number().int().min(0).optional(),
  pixelRatio: z.number().min(0).max(8).optional(),
  detail: z.string().max(400).optional(),
  assetPath: z.string().max(300).optional(),
  // Mesures retour au menu (podium -> menu)
  menuReactRenderMs: z.number().min(0).max(60_000).optional(),
  menuFirstPaintMs: z.number().min(0).max(60_000).optional(),
  menuTotalReturnMs: z.number().min(0).max(60_000).optional(),
});
export type TvTechTelemetryPayload = z.infer<typeof TvTechTelemetryPayloadSchema>;

export const PlayerLatencyReportPayloadSchema = z.object({
  rttMs: z.number().min(0).max(60_000),
  measuredAtMs: z.number().int().positive(),
});
export type PlayerLatencyReportPayload = z.infer<typeof PlayerLatencyReportPayloadSchema>;

export const PlaytestStarRatingSchema = z.number().int().min(1).max(5).nullable();
export type PlaytestStarRating = z.infer<typeof PlaytestStarRatingSchema>;

export const HostLineReviewInputSchema = z.object({
  lineId: z.string().min(1).max(200),
  occurrenceId: z.string().min(1).max(200).nullable().optional(),
  ratingRelevance: PlaytestStarRatingSchema.optional(),
  ratingHumor: PlaytestStarRatingSchema.optional(),
  ratingIntonation: PlaytestStarRatingSchema.optional(),
  ratingAudioQuality: PlaytestStarRatingSchema.optional(),
  ratingOverall: PlaytestStarRatingSchema.optional(),
  durationVerdict: PlaytestDurationVerdictSchema.nullable().optional(),
  frequencyVerdict: PlaytestFrequencyVerdictSchema.nullable().optional(),
  decision: PlaytestEditorialDecisionSchema.nullable().optional(),
  comment: z.string().max(1000).nullable().optional(),
});
export type HostLineReviewInput = z.infer<typeof HostLineReviewInputSchema>;

export const QuestionFlagInputSchema = z.object({
  questionId: z.string().min(1).max(200),
  gameId: z.string().min(1).max(200).nullable().optional(),
  flag: PlaytestQuestionFlagSchema,
  comment: z.string().max(1000).nullable().optional(),
});
export type QuestionFlagInput = z.infer<typeof QuestionFlagInputSchema>;

export const PlaytestRetentionConfigSchema = z.object({
  maxAgeDays: z.number().int().min(1).max(3650).nullable(),
  maxGames: z.number().int().min(1).max(10_000).nullable(),
  autoCleanupEnabled: z.boolean(),
});
export type PlaytestRetentionConfig = z.infer<typeof PlaytestRetentionConfigSchema>;

export const PlaytestExportRequestSchema = z.object({
  anonymizePlayers: z.boolean().optional(),
  gameIds: z.array(z.string().min(1)).max(200).optional(),
  writeToDisk: z.boolean().optional(),
});
export type PlaytestExportRequest = z.infer<typeof PlaytestExportRequestSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Modèles de lecture / rapports /admin
// ─────────────────────────────────────────────────────────────────────────────

export interface PlaytestPlayerSummary {
  playerId: string;
  nameSnapshot: string;
  avatarId: string;
  seatIndex: number;
  podiumColor: string;
  finalScore: number;
  finalRank: number;
  correctAnswers: number;
  totalAnswers: number;
  avgResponseTimeMs: number;
  medianResponseTimeMs: number;
  attacksSent: number;
  attacksReceived: number;
  disconnectCount: number;
  avgLatencyMs: number | null;
}

export interface PlaytestRoundBalanceRow {
  roundIndex: number;
  roundTypeId: (typeof ROUND_TYPE_IDS)[number];
  playerId: string;
  playerName: string;
  scoreBefore: number;
  scoreAfter: number;
  grossGain: number;
  losses: number;
  netGain: number;
  rankBefore: number;
  rankAfter: number;
  correctAnswers: number;
  totalAnswers: number;
  avgResponseTimeMs: number | null;
  medianResponseTimeMs: number | null;
  wagersCount: number;
  wagersWonSum: number;
  wagersLostSum: number;
  pointsStolen: number;
  pointsLostToSteal: number;
  placementBonus: number;
  eliminationsCount: number;
  spectatorDurationMs: number;
}

export interface PlaytestRoundBalanceGlobal {
  roundIndex: number;
  roundTypeId: (typeof ROUND_TYPE_IDS)[number];
  questionsPlayed: number;
  avgNetGain: number;
  maxGainObserved: number;
  pointsCreated: number;
  pointsTransferred: number;
  pointsRemoved: number;
  shareOfPositiveGainsPct: number;
  spreadBefore: number;
  spreadAfter: number;
  spreadDelta: number;
  leaderChanges: number;
}

export interface PlaytestGameListItem {
  gameId: string;
  code: string;
  status: PlaytestGameStatus;
  presetId: (typeof GAME_PRESET_IDS)[number] | null;
  soloTestMode: boolean;
  roundTypes: string[];
  playerCount: number;
  players: Array<{ playerId: string; name: string; score: number; rank: number }>;
  winnerPlayerId: string | null;
  winnerName: string | null;
  questionsPlayed: number;
  pauseCount: number;
  totalPauseMs: number;
  durationMs: number;
  startedAt: string;
  endedAt: string | null;
  tvQuality: string | null;
  tvStage3dEnabled: boolean | null;
  appVersion: string | null;
  gitCommit: string | null;
  audioCueCount: number;
  techWarningCount: number;
}

export interface PlaytestTimelineEvent {
  id: string;
  eventKey: string;
  eventType: PlaytestTimelineEventType;
  relativeMs: number;
  occurredAt: string;
  roundIndex: number | null;
  roundType: string | null;
  questionId: string | null;
  actorPlayerId: string | null;
  actorName: string | null;
  targetPlayerId: string | null;
  targetName: string | null;
  pointsDelta: number;
  payload: Record<string, unknown>;
}

export interface PlaytestAudioOccurrence {
  id: string;
  occurrenceKey: string;
  gameId: string;
  kind: PlaytestAudioKind;
  lineId: string;
  category: string;
  textExact: string;
  audioRef: string | null;
  targetPlayerId: string | null;
  targetPlayerName: string | null;
  playerFirstName: string | null;
  context: string | null;
  roundIndex: number | null;
  roundType: string | null;
  questionId: string | null;
  mood: (typeof HOST_MOODS)[number] | null;
  theoreticalDurationMs: number;
  actualDurationMs: number | null;
  requestedAt: string;
  receivedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  status: PlaytestAudioStatus;
  overlapDetected: boolean;
  errorMessage: string | null;
  occurrencesInGame: number;
  occurrencesInEvening: number;
  msSincePreviousOccurrence: number | null;
  clips: PlaytestAudioTelemetryClip[];
  review: HostLineReviewRecord | null;
}

export interface HostLineReviewRecord {
  id: string;
  lineId: string;
  occurrenceId: string | null;
  ratingRelevance: number | null;
  ratingHumor: number | null;
  ratingIntonation: number | null;
  ratingAudioQuality: number | null;
  ratingOverall: number | null;
  durationVerdict: PlaytestDurationVerdict | null;
  frequencyVerdict: PlaytestFrequencyVerdict | null;
  decision: PlaytestEditorialDecision | null;
  comment: string | null;
  updatedAt: string;
}

export interface PlaytestCommentCatalogItem {
  lineId: string;
  context: string;
  category: string;
  mood: string;
  textScreen: string;
  textTts: string;
  audioRef: string | null;
  audioAvailable: boolean;
  durationMs: number | null;
  playCount: number;
  completedCount: number;
  interruptedCount: number;
  errorCount: number;
  lastUsedAt: string | null;
  avgRelevance: number | null;
  avgHumor: number | null;
  avgIntonation: number | null;
  avgAudioQuality: number | null;
  avgOverall: number | null;
  reviewCount: number;
  latestReview: HostLineReviewRecord | null;
  occurrences: PlaytestAudioOccurrence[];
}

export interface PlaytestQuestionReportRow {
  questionId: string;
  roundIndex: number;
  roundType: string;
  theme: string | null;
  category: string;
  difficulty: (typeof DIFFICULTIES)[number];
  textScreen: string;
  choices: [string, string, string, string];
  correctIndex: number | null; // null tant que la partie n'est pas terminée/interrompue
  successRatePct: number;
  noAnswerCount: number;
  totalPointsGained: number;
  totalPointsLost: number;
  playerAnswers: Array<{
    playerId: string;
    playerName: string;
    choiceIndex: number | null;
    isCorrect: boolean;
    responseTimeMs: number | null;
    pointsDelta: number;
  }>;
  flags: Array<{
    id: string;
    flag: PlaytestQuestionFlag;
    comment: string | null;
    createdAt: string;
  }>;
}

export interface PlaytestThemeStatRow {
  theme: string;
  offeredCount: number;
  selectedCount: number;
  repeatCount: number;
  reusedSameEvening: boolean;
  availableQuestionsCount: number | null;
}

export interface PlaytestTechDiagnosticSummary {
  avgFps: number | null;
  minFpsWindow: number | null;
  onePercentLowFps: number | null;
  avgFrameMs: number | null;
  p50FrameMs: number | null;
  p95FrameMs: number | null;
  p99FrameMs: number | null;
  longFramesCount: number;
  avgDrawCalls: number | null;
  peakDrawCalls: number | null;
  avgTriangles: number | null;
  peakTriangles: number | null;
  preset: string | null;
  stage3dEnabled: boolean | null;
  resolution: string | null;
  qualityChanges: number;
  webglErrors: number;
  webglContextLost: number;
  audioErrors: number;
  missingAssets: string[];
  avgPhoneLatencyMs: number | null;
  disconnectCount: number;
  disconnectReasons: Array<{ reason: string; count: number }>;
  avgReconnectMs: number | null;
  pauseCount: number;
  totalPauseMs: number;
  menuReturn: {
    serverProcessingMs: number | null;
    sqlitePersistMs: number | null;
    stateBroadcastMs: number | null;
    reactRenderMs: number | null;
    firstPaintMs: number | null;
    totalReturnMs: number | null;
  } | null;
  samples: Array<{
    timestampMs: number;
    eventKind: string;
    avgFps: number | null;
    minFps: number | null;
    p95FrameMs: number | null;
    drawCalls: number | null;
    triangles: number | null;
    detail: string | null;
  }>;
}

export interface PlaytestScorePoint {
  relativeMs: number;
  label: string;
  roundIndex: number;
  scores: Record<string, number>;
  ranks: Record<string, number>;
}

export interface PlaytestSprintFinalSummary {
  standingsBefore: Array<{ playerId: string; playerName: string; score: number; rank: number }>;
  initialAltitudesMs: Array<{ playerId: string; playerName: string; altitudeMs: number }>;
  eliminationOrder: Array<{
    order: number;
    playerId: string;
    playerName: string;
    relativeMs: number;
  }>;
  finalStandings: Array<{ playerId: string; playerName: string; rank: number; score: number }>;
  durationMs: number;
}

export interface PlaytestGameReport {
  exportFormatVersion: typeof PLAYTEST_EXPORT_FORMAT_VERSION;
  generatedAt: string;
  game: {
    gameId: string;
    code: string;
    status: PlaytestGameStatus;
    startedAt: string;
    endedAt: string | null;
    durationMs: number;
    presetId: (typeof GAME_PRESET_IDS)[number] | null;
    soloTestMode: boolean;
    roundsConfig: Array<{ roundTypeId: string; questionCount: number; timeLimitSec: number }>;
    playerCount: number;
    tvQuality: string | null;
    tvStage3dEnabled: boolean | null;
    questionsPlayed: number;
    pauseCount: number;
    totalPauseMs: number;
    winnerPlayerId: string | null;
    winnerName: string | null;
    awards: Array<{
      id: string;
      title: string;
      playerId: string;
      playerName: string;
      valueLabel: string;
    }>;
    appVersion: string | null;
    gitCommit: string | null;
  };
  players: PlaytestPlayerSummary[];
  scoreProgression: PlaytestScorePoint[];
  roundBalanceByPlayer: PlaytestRoundBalanceRow[];
  roundBalanceGlobal: PlaytestRoundBalanceGlobal[];
  sprintFinalSummary: PlaytestSprintFinalSummary | null;
  leaderChangesTotal: number;
  scoreSpreadFinal: number;
  scoreDispersionStdDev: number;
  questions: PlaytestQuestionReportRow[];
  themes: PlaytestThemeStatRow[];
  audioOccurrences: PlaytestAudioOccurrence[];
  timeline: PlaytestTimelineEvent[];
  techDiagnostics: PlaytestTechDiagnosticSummary;
}

export interface PlaytestGlobalAnalytics {
  totalGames: number;
  finishedGames: number;
  interruptedGames: number;
  eveningGroups: Array<{
    date: string;
    gameCount: number;
    totalDurationMs: number;
    players: string[];
    games: PlaytestGameListItem[];
  }>;
  mostRepeatedLines: Array<{
    lineId: string;
    context: string;
    textScreen: string;
    playCount: number;
    avgOverall: number | null;
  }>;
  topRatedLines: Array<{
    lineId: string;
    context: string;
    textScreen: string;
    avgOverall: number;
    reviewCount: number;
  }>;
  worstRatedLines: Array<{
    lineId: string;
    context: string;
    textScreen: string;
    avgOverall: number;
    reviewCount: number;
  }>;
  unreviewedLinesCount: number;
  flaggedQuestions: Array<{
    questionId: string;
    textScreen: string;
    category: string;
    flagCount: number;
    flags: string[];
  }>;
  recurringThemes: PlaytestThemeStatRow[];
  roundBalancing: Array<{
    roundTypeId: string;
    gamesPlayed: number;
    avgNetGain: number;
    avgPointsCreated: number;
    avgPointsTransferred: number;
    avgPointsRemoved: number;
    avgLeaderChanges: number;
    avgSpreadDelta: number;
  }>;
  techTrend: Array<{
    gameId: string;
    startedAt: string;
    tvQuality: string | null;
    avgFps: number | null;
    p95FrameMs: number | null;
    webglErrors: number;
    audioErrors: number;
    disconnectCount: number;
  }>;
}
