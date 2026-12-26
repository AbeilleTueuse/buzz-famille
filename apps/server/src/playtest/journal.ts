import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  PLAYTEST_EXPORT_FORMAT_VERSION,
  type GameAward,
  type GameConfig,
  type GamePresetId,
  type HostAudioCue,
  type HostLineEntry,
  type HostLineReviewInput,
  type HostLineReviewRecord,
  type HostMood,
  type PlaytestAudioKind,
  type PlaytestAudioOccurrence,
  type PlaytestAudioStatus,
  type PlaytestAudioTelemetryClip,
  type PlaytestCommentCatalogItem,
  type PlaytestDurationVerdict,
  type PlaytestEditorialDecision,
  type PlaytestFrequencyVerdict,
  type PlaytestGameListItem,
  type PlaytestGameReport,
  type PlaytestGameStatus,
  type PlaytestGlobalAnalytics,
  type PlaytestPlayerSummary,
  type PlaytestQuestionFlag,
  type PlaytestQuestionReportRow,
  type PlaytestRetentionConfig,
  type PlaytestRoundBalanceGlobal,
  type PlaytestRoundBalanceRow,
  type PlaytestScorePoint,
  type PlaytestSprintFinalSummary,
  type PlaytestTechDiagnosticSummary,
  type PlaytestThemeStatRow,
  type PlaytestTimelineEvent,
  type PlaytestTimelineEventType,
  type Question,
  type QuestionFlagInput,
  type RoundTypeId,
  type TvAudioTelemetryPayload,
  type TvTechTelemetryPayload,
} from '@buzz/shared';
import type Database from 'better-sqlite3';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  appSettings,
  playtestAudioOccurrences,
  playtestHostLineReviews,
  playtestQuestionFlags,
  playtestQuestionRecords,
  playtestSessions,
  playtestTechSamples,
  playtestTimelineEvents,
  questions,
} from '../db/schema.js';
import type { HostAudioLibrary } from '../tts/host-tts.js';

const RETENTION_SETTINGS_KEY = 'playtest_retention';

const DEFAULT_RETENTION_CONFIG: PlaytestRetentionConfig = {
  maxAgeDays: null,
  maxGames: null,
  autoCleanupEnabled: false,
};

const AUDIO_STATUS_ORDER: Record<PlaytestAudioStatus, number> = {
  selected: 1,
  received: 2,
  started: 3,
  blocked: 4,
  unavailable: 4,
  error: 4,
  interrupted: 5,
  completed: 6,
};

let cachedGitCommit: string | null | undefined;
let cachedAppVersion: string | null = null;

function getGitCommit(): string | null {
  if (cachedGitCommit !== undefined) {
    return cachedGitCommit;
  }
  try {
    const out = execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    })
      .toString('utf8')
      .trim();
    cachedGitCommit = out.length > 0 ? out : null;
  } catch {
    cachedGitCommit = null;
  }
  return cachedGitCommit;
}

function getAppVersion(): string | null {
  if (cachedAppVersion !== null) {
    return cachedAppVersion;
  }
  cachedAppVersion = process.env['npm_package_version'] ?? '0.1.0';
  return cachedAppVersion;
}

function formatEveningDate(isoString: string): string {
  return isoString.slice(0, 10);
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid] ?? 0);
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? left;
  return Math.round((left + right) / 2);
}

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export interface PlaytestPlayerSnapshotInput {
  playerId: string;
  name: string;
  avatarId: string;
  seatIndex: number;
  podiumColor: string;
  score: number;
  rank: number;
  correctCount: number;
  totalAnswered: number;
  avgResponseTimeMs: number;
  attacksSent: number;
  attacksReceived: number;
}

export interface StartPlaytestSessionInput {
  gameId: string;
  code: string;
  presetId: GamePresetId | null;
  config: GameConfig;
  startedAtIso: string;
  players: readonly PlaytestPlayerSnapshotInput[];
  tvQuality: string | null;
  tvStage3dEnabled: boolean | null;
}

export interface RecordTimelineEventInput {
  gameId: string;
  eventKey: string;
  eventType: PlaytestTimelineEventType;
  occurredAtMs: number;
  roundIndex?: number | null;
  roundType?: string | null;
  questionId?: string | null;
  actorPlayerId?: string | null;
  actorName?: string | null;
  targetPlayerId?: string | null;
  targetName?: string | null;
  pointsDelta?: number;
  payload?: Record<string, unknown>;
}

export interface RecordAudioSelectedInput {
  gameId: string;
  occurrenceKey: string;
  kind: PlaytestAudioKind;
  lineId: string;
  category: string;
  textExact: string;
  audioRef: string | null;
  targetPlayerId?: string | null;
  targetPlayerName?: string | null;
  playerFirstName?: string | null;
  context?: string | null;
  roundIndex?: number | null;
  roundType?: string | null;
  questionId?: string | null;
  mood?: HostMood | null;
  theoreticalDurationMs: number;
  requestedAtIso?: string;
  clips?: readonly PlaytestAudioTelemetryClip[];
}

export interface RecordQuestionOutcomeInput {
  gameId: string;
  roundIndex: number;
  roundType: string;
  questionIndex: number;
  question: Question;
  theme: string | null;
  answers: Array<{
    playerId: string;
    playerName: string;
    choiceIndex: number | null;
    isCorrect: boolean;
    responseTimeMs: number | null;
    pointsDelta: number;
  }>;
  createdAtIso: string;
}

export interface FinalizePlaytestSessionInput {
  gameId: string;
  status: PlaytestGameStatus;
  endedAtIso: string;
  players: readonly PlaytestPlayerSnapshotInput[];
  winnerPlayerId: string | null;
  winnerName: string | null;
  awards: readonly GameAward[];
  questionsPlayed: number;
  pauseCount: number;
  totalPauseMs: number;
}

export interface PlaytestListFilters {
  date?: string;
  player?: string;
  roundType?: string;
  status?: PlaytestGameStatus;
}

export interface PlaytestCommentFilters {
  search?: string;
  category?: string;
  context?: string;
  status?: 'all' | 'reviewed' | 'unreviewed' | 'error' | 'repeated';
  player?: string;
}

export class PlaytestJournalService {
  private readonly db: AppDatabase;
  private readonly sqlite: Database.Database;
  private readonly hostAudioLibrary: HostAudioLibrary | null;
  private readonly sessionStartMs = new Map<string, number>();
  private readonly sessionEveningDate = new Map<string, string>();
  private readonly sessionEnabled = new Map<string, boolean>();
  private readonly playerLatencies = new Map<string, number[]>();
  private readonly disconnectTimestamps = new Map<string, number>();
  private readonly onLog: (msg: string) => void;

  constructor(options: {
    db: AppDatabase;
    sqlite: Database.Database;
    hostAudioLibrary?: HostAudioLibrary | null;
    onLog?: (msg: string) => void;
  }) {
    this.db = options.db;
    this.sqlite = options.sqlite;
    this.hostAudioLibrary = options.hostAudioLibrary ?? null;
    this.onLog = options.onLog ?? (() => {});
  }

  private safeRun(label: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.onLog(`[playtest-journal] Erreur non bloquante (${label}) : ${message}`);
    }
  }

  interruptOrphanRunningSessions(): number {
    let count = 0;
    this.safeRun('interruptOrphanRunningSessions', () => {
      const nowIso = new Date().toISOString();
      const running = this.db
        .select()
        .from(playtestSessions)
        .where(eq(playtestSessions.status, 'RUNNING'))
        .all();
      for (const row of running) {
        const startMs = Date.parse(row.startedAt);
        const durationMs = Number.isFinite(startMs) ? Math.max(0, Date.now() - startMs) : 0;
        this.db
          .update(playtestSessions)
          .set({
            status: 'INTERRUPTED',
            endedAt: nowIso,
            durationMs,
            updatedAt: nowIso,
          })
          .where(eq(playtestSessions.gameId, row.gameId))
          .run();

        this.recordTimelineEvent({
          gameId: row.gameId,
          eventKey: `server-restart-interrupt-${row.gameId}`,
          eventType: 'game_interrupted',
          occurredAtMs: Date.now(),
          payload: { reason: 'server_restart' },
        });
        count += 1;
      }
    });
    return count;
  }

  isSessionActive(gameId: string | null | undefined): boolean {
    if (!gameId) return false;
    return this.sessionEnabled.get(gameId) === true;
  }

  startSession(input: StartPlaytestSessionInput): void {
    this.safeRun('startSession', () => {
      const startedMs = Date.parse(input.startedAtIso) || Date.now();
      const evening = formatEveningDate(input.startedAtIso);
      this.sessionStartMs.set(input.gameId, startedMs);
      this.sessionEveningDate.set(input.gameId, evening);
      this.sessionEnabled.set(input.gameId, true);
      this.playerLatencies.set(input.gameId, []);

      this.db
        .insert(playtestSessions)
        .values({
          gameId: input.gameId,
          code: input.code,
          status: 'RUNNING',
          exportFormatVersion: PLAYTEST_EXPORT_FORMAT_VERSION,
          appVersion: getAppVersion(),
          gitCommit: getGitCommit(),
          presetId: input.presetId,
          soloTestMode: input.config.soloTestMode ? 1 : 0,
          configJson: JSON.stringify(input.config),
          playersJson: JSON.stringify(input.players),
          playerCount: input.players.length,
          winnerPlayerId: null,
          winnerName: null,
          awardsJson: '[]',
          tvQuality: input.tvQuality,
          tvStage3dEnabled: input.tvStage3dEnabled === null ? null : input.tvStage3dEnabled ? 1 : 0,
          questionsPlayed: 0,
          pauseCount: 0,
          totalPauseMs: 0,
          durationMs: 0,
          startedAt: input.startedAtIso,
          endedAt: null,
          createdAt: input.startedAtIso,
          updatedAt: input.startedAtIso,
        })
        .onConflictDoNothing()
        .run();

      this.recordTimelineEvent({
        gameId: input.gameId,
        eventKey: 'game_started',
        eventType: 'game_started',
        occurredAtMs: startedMs,
        payload: {
          code: input.code,
          presetId: input.presetId,
          playerCount: input.players.length,
          players: input.players.map((p) => ({
            playerId: p.playerId,
            name: p.name,
            seatIndex: p.seatIndex,
            avatarId: p.avatarId,
          })),
        },
      });
    });
  }

  private getSessionStartMs(gameId: string): number {
    const cached = this.sessionStartMs.get(gameId);
    if (cached !== undefined) {
      return cached;
    }
    const row = this.db
      .select({ startedAt: playtestSessions.startedAt })
      .from(playtestSessions)
      .where(eq(playtestSessions.gameId, gameId))
      .get();
    const parsed = row ? Date.parse(row.startedAt) : Date.now();
    const safe = Number.isFinite(parsed) ? parsed : Date.now();
    this.sessionStartMs.set(gameId, safe);
    return safe;
  }

  private getEveningDate(gameId: string, fallbackIso: string): string {
    const cached = this.sessionEveningDate.get(gameId);
    if (cached) return cached;
    const row = this.db
      .select({ startedAt: playtestSessions.startedAt })
      .from(playtestSessions)
      .where(eq(playtestSessions.gameId, gameId))
      .get();
    const d = row ? formatEveningDate(row.startedAt) : formatEveningDate(fallbackIso);
    this.sessionEveningDate.set(gameId, d);
    return d;
  }

  recordTimelineEvent(input: RecordTimelineEventInput): void {
    this.safeRun('recordTimelineEvent', () => {
      if (this.sessionEnabled.get(input.gameId) === false) {
        return;
      }
      const startMs = this.getSessionStartMs(input.gameId);
      const relativeMs = Math.max(0, Math.round(input.occurredAtMs - startMs));
      const occurredAt = new Date(input.occurredAtMs).toISOString();

      this.db
        .insert(playtestTimelineEvents)
        .values({
          id: crypto.randomUUID(),
          gameId: input.gameId,
          eventKey: input.eventKey,
          eventType: input.eventType,
          relativeMs,
          occurredAt,
          roundIndex: input.roundIndex ?? null,
          roundType: input.roundType ?? null,
          questionId: input.questionId ?? null,
          actorPlayerId: input.actorPlayerId ?? null,
          actorName: input.actorName ?? null,
          targetPlayerId: input.targetPlayerId ?? null,
          targetName: input.targetName ?? null,
          pointsDelta: input.pointsDelta ?? 0,
          payloadJson: JSON.stringify(input.payload ?? {}),
        })
        .onConflictDoNothing()
        .run();
    });
  }

  recordAudioSelected(input: RecordAudioSelectedInput): void {
    this.safeRun('recordAudioSelected', () => {
      if (!this.isSessionActive(input.gameId)) {
        return;
      }
      const requestedAt = input.requestedAtIso ?? new Date().toISOString();
      const eveningDate = this.getEveningDate(input.gameId, requestedAt);
      this.db
        .insert(playtestAudioOccurrences)
        .values({
          id: crypto.randomUUID(),
          gameId: input.gameId,
          occurrenceKey: input.occurrenceKey,
          kind: input.kind,
          lineId: input.lineId,
          category: input.category,
          textExact: input.textExact,
          audioRef: input.audioRef,
          targetPlayerId: input.targetPlayerId ?? null,
          targetPlayerName: input.targetPlayerName ?? null,
          playerFirstName: input.playerFirstName ?? null,
          context: input.context ?? null,
          roundIndex: input.roundIndex ?? null,
          roundType: input.roundType ?? null,
          questionId: input.questionId ?? null,
          mood: input.mood ?? null,
          theoreticalDurationMs: Math.max(0, Math.round(input.theoreticalDurationMs)),
          actualDurationMs: null,
          requestedAt,
          receivedAt: null,
          startedAt: null,
          endedAt: null,
          status: 'selected',
          overlapDetected: 0,
          errorMessage: null,
          clipsJson: JSON.stringify(input.clips ?? []),
          eveningDate,
          createdAt: requestedAt,
        })
        .onConflictDoNothing()
        .run();
    });
  }

  recordHostCueSelected(
    gameId: string,
    cue: HostAudioCue,
    meta: {
      context: string;
      roundIndex?: number | null;
      roundType?: string | null;
      questionId?: string | null;
      targetPlayerName?: string | null;
    },
  ): void {
    if (!this.isSessionActive(gameId)) {
      return;
    }
    const category = meta.context.split('.')[0] ?? 'host';
    const clips: PlaytestAudioTelemetryClip[] = cue.clips.map((c) => ({
      url: c.url,
      expectedDurationMs: c.durationMs,
      gapAfterMs: c.gapAfterMs ?? 0,
      actualDurationMs: null,
      startedAtMs: null,
      endedAtMs: null,
      status: 'selected',
    }));
    const mainAudioRef = cue.clips[0]?.url ?? null;
    this.recordAudioSelected({
      gameId,
      occurrenceKey: `host:${cue.id}`,
      kind: 'host',
      lineId: cue.lineId,
      category,
      textExact: cue.textScreen,
      audioRef: mainAudioRef,
      targetPlayerId: cue.targetPlayerId,
      targetPlayerName: meta.targetPlayerName ?? null,
      playerFirstName: meta.targetPlayerName ?? null,
      context: meta.context,
      roundIndex: meta.roundIndex ?? null,
      roundType: meta.roundType ?? null,
      questionId: meta.questionId ?? null,
      mood: cue.mood,
      theoreticalDurationMs: cue.totalDurationMs,
      clips,
    });
  }

  applyAudioTelemetry(gameId: string | null, payload: TvAudioTelemetryPayload): void {
    this.safeRun('applyAudioTelemetry', () => {
      if (!gameId || !this.isSessionActive(gameId)) {
        return;
      }
      const eventIso = new Date(payload.eventAtMs).toISOString();
      const existing = this.db
        .select()
        .from(playtestAudioOccurrences)
        .where(
          and(
            eq(playtestAudioOccurrences.gameId, gameId),
            eq(playtestAudioOccurrences.occurrenceKey, payload.occurrenceKey),
          ),
        )
        .get();

      if (!existing) {
        // Pour les SFX ou si un replay arrive sans sélection préalable
        const eveningDate = this.getEveningDate(gameId, eventIso);
        this.db
          .insert(playtestAudioOccurrences)
          .values({
            id: crypto.randomUUID(),
            gameId,
            occurrenceKey: payload.occurrenceKey,
            kind: payload.kind,
            lineId: payload.lineId,
            category: payload.kind,
            textExact: payload.lineId,
            audioRef: payload.clips?.[0]?.url ?? null,
            targetPlayerId: null,
            targetPlayerName: null,
            playerFirstName: null,
            context: payload.kind,
            roundIndex: null,
            roundType: null,
            questionId: null,
            mood: null,
            theoreticalDurationMs:
              payload.clips?.reduce((sum, c) => sum + c.expectedDurationMs + c.gapAfterMs, 0) ?? 0,
            actualDurationMs: payload.actualDurationMs ?? null,
            requestedAt: eventIso,
            receivedAt: payload.status === 'received' ? eventIso : null,
            startedAt:
              payload.startedAtMs !== undefined && payload.startedAtMs !== null
                ? new Date(payload.startedAtMs).toISOString()
                : payload.status === 'started'
                  ? eventIso
                  : null,
            endedAt:
              payload.endedAtMs !== undefined && payload.endedAtMs !== null
                ? new Date(payload.endedAtMs).toISOString()
                : ['completed', 'interrupted', 'error', 'unavailable', 'blocked'].includes(
                      payload.status,
                    )
                  ? eventIso
                  : null,
            status: payload.status,
            overlapDetected: payload.overlapDetected ? 1 : 0,
            errorMessage: payload.errorMessage ?? null,
            clipsJson: JSON.stringify(payload.clips ?? []),
            eveningDate,
            createdAt: eventIso,
          })
          .onConflictDoNothing()
          .run();
        return;
      }

      const currentRank =
        AUDIO_STATUS_ORDER[existing.status as PlaytestAudioStatus] ?? 0;
      const incomingRank = AUDIO_STATUS_ORDER[payload.status] ?? 0;
      // Évite qu'un onglet TV en retard ne rétrograde une occurrence déjà terminée
      const nextStatus = incomingRank >= currentRank ? payload.status : existing.status;

      const nextReceivedAt =
        existing.receivedAt ?? (payload.status === 'received' ? eventIso : null);
      const nextStartedAt =
        existing.startedAt ??
        (payload.startedAtMs
          ? new Date(payload.startedAtMs).toISOString()
          : payload.status === 'started'
            ? eventIso
            : null);
      const nextEndedAt =
        existing.endedAt ??
        (payload.endedAtMs
          ? new Date(payload.endedAtMs).toISOString()
          : ['completed', 'interrupted', 'error', 'unavailable', 'blocked'].includes(payload.status)
            ? eventIso
            : null);
      const nextActualDuration =
        payload.actualDurationMs !== undefined && payload.actualDurationMs !== null
          ? Math.max(existing.actualDurationMs ?? 0, Math.round(payload.actualDurationMs))
          : existing.actualDurationMs;
      const nextClipsJson =
        payload.clips && payload.clips.length > 0
          ? JSON.stringify(payload.clips)
          : existing.clipsJson;

      this.db
        .update(playtestAudioOccurrences)
        .set({
          status: nextStatus,
          receivedAt: nextReceivedAt,
          startedAt: nextStartedAt,
          endedAt: nextEndedAt,
          actualDurationMs: nextActualDuration,
          overlapDetected: existing.overlapDetected === 1 || payload.overlapDetected ? 1 : 0,
          errorMessage: payload.errorMessage ?? existing.errorMessage,
          clipsJson: nextClipsJson,
        })
        .where(eq(playtestAudioOccurrences.id, existing.id))
        .run();
    });
  }

  recordQuestionOutcome(input: RecordQuestionOutcomeInput): void {
    this.safeRun('recordQuestionOutcome', () => {
      if (!this.isSessionActive(input.gameId)) {
        return;
      }
      const totalPlayers = input.answers.length;
      const correctCount = input.answers.filter((a) => a.isCorrect).length;
      const noAnswerCount = input.answers.filter((a) => a.choiceIndex === null).length;
      const totalPointsGained = input.answers.reduce(
        (sum, a) => sum + (a.pointsDelta > 0 ? a.pointsDelta : 0),
        0,
      );
      const totalPointsLost = input.answers.reduce(
        (sum, a) => sum + (a.pointsDelta < 0 ? Math.abs(a.pointsDelta) : 0),
        0,
      );
      const successRatePct =
        totalPlayers > 0 ? roundTo((correctCount / totalPlayers) * 100, 1) : 0;

      this.db
        .insert(playtestQuestionRecords)
        .values({
          id: crypto.randomUUID(),
          gameId: input.gameId,
          roundIndex: input.roundIndex,
          roundType: input.roundType,
          questionIndex: input.questionIndex,
          questionId: input.question.id,
          theme: input.theme,
          category: input.question.category,
          difficulty: input.question.difficulty,
          textScreen: input.question.textScreen,
          choicesJson: JSON.stringify(input.question.choices),
          correctIndex: input.question.correctIndex,
          answersJson: JSON.stringify(input.answers),
          totalPointsGained,
          totalPointsLost,
          noAnswerCount,
          successRatePct,
          createdAt: input.createdAtIso,
        })
        .onConflictDoNothing()
        .run();
    });
  }

  recordTechTelemetry(gameId: string | null, payload: TvTechTelemetryPayload): void {
    this.safeRun('recordTechTelemetry', () => {
      if (!gameId || !this.isSessionActive(gameId)) {
        return;
      }
      this.db
        .insert(playtestTechSamples)
        .values({
          id: crypto.randomUUID(),
          gameId,
          eventKind: payload.eventKind,
          timestampMs: payload.timestampMs,
          avgFps: payload.avgFps ?? null,
          minFps: payload.minFps ?? null,
          onePercentLowFps: payload.onePercentLowFps ?? null,
          avgFrameMs: payload.avgFrameMs ?? null,
          p50FrameMs: payload.p50FrameMs ?? null,
          p95FrameMs: payload.p95FrameMs ?? null,
          p99FrameMs: payload.p99FrameMs ?? null,
          longFramesCount: payload.longFramesCount ?? null,
          drawCalls: payload.drawCalls ?? null,
          triangles: payload.triangles ?? null,
          quality: payload.quality ?? null,
          stage3dEnabled:
            payload.stage3dEnabled === undefined ? null : payload.stage3dEnabled ? 1 : 0,
          width: payload.width ?? null,
          height: payload.height ?? null,
          pixelRatio: payload.pixelRatio ?? null,
          detail: payload.detail ?? null,
          assetPath: payload.assetPath ?? null,
          payloadJson: JSON.stringify({
            windowDurationMs: payload.windowDurationMs ?? null,
            menuReactRenderMs: payload.menuReactRenderMs ?? null,
            menuFirstPaintMs: payload.menuFirstPaintMs ?? null,
            menuTotalReturnMs: payload.menuTotalReturnMs ?? null,
          }),
        })
        .run();
    });
  }

  recordPlayerLatency(gameId: string | null, rttMs: number): void {
    if (!gameId || !this.isSessionActive(gameId)) return;
    const list = this.playerLatencies.get(gameId);
    if (!list) return;
    if (list.length < 500) {
      list.push(rttMs);
    }
  }

  recordDisconnect(gameId: string | null, playerId: string, playerName: string, reason?: string): void {
    if (!gameId || !this.isSessionActive(gameId)) return;
    const now = Date.now();
    this.disconnectTimestamps.set(`${gameId}:${playerId}`, now);
    this.recordTimelineEvent({
      gameId,
      eventKey: `disconnect-${playerId}-${now}`,
      eventType: 'player_disconnected',
      occurredAtMs: now,
      actorPlayerId: playerId,
      actorName: playerName,
      payload: { reason: reason ?? 'transport_disconnect' },
    });
  }

  recordReconnect(gameId: string | null, playerId: string, playerName: string): void {
    if (!gameId || !this.isSessionActive(gameId)) return;
    const now = Date.now();
    const key = `${gameId}:${playerId}`;
    const disconnectedAt = this.disconnectTimestamps.get(key);
    const reconnectMs = disconnectedAt !== undefined ? Math.max(0, now - disconnectedAt) : null;
    this.disconnectTimestamps.delete(key);
    this.recordTimelineEvent({
      gameId,
      eventKey: `reconnect-${playerId}-${now}`,
      eventType: 'player_reconnected',
      occurredAtMs: now,
      actorPlayerId: playerId,
      actorName: playerName,
      payload: { reconnectMs },
    });
  }

  recordMenuReturnTimings(
    gameId: string | null,
    timings: {
      serverProcessingMs: number;
      sqlitePersistMs: number;
      stateBroadcastMs: number;
    },
  ): void {
    this.safeRun('recordMenuReturnTimings', () => {
      if (!gameId || !this.isSessionActive(gameId)) return;
      this.recordTimelineEvent({
        gameId,
        eventKey: `returned_to_menu-${Date.now()}`,
        eventType: 'returned_to_menu',
        occurredAtMs: Date.now(),
        payload: timings,
      });
      this.db
        .insert(playtestTechSamples)
        .values({
          id: crypto.randomUUID(),
          gameId,
          eventKind: 'menu_return_server',
          timestampMs: Date.now(),
          avgFps: null,
          minFps: null,
          onePercentLowFps: null,
          avgFrameMs: null,
          p50FrameMs: null,
          p95FrameMs: null,
          p99FrameMs: null,
          longFramesCount: null,
          drawCalls: null,
          triangles: null,
          quality: null,
          stage3dEnabled: null,
          width: null,
          height: null,
          pixelRatio: null,
          detail: 'server_menu_return',
          assetPath: null,
          payloadJson: JSON.stringify(timings),
        })
        .run();
    });
  }

  finalizeSession(input: FinalizePlaytestSessionInput): void {
    this.safeRun('finalizeSession', () => {
      if (!this.isSessionActive(input.gameId)) {
        return;
      }
      const startMs = this.getSessionStartMs(input.gameId);
      const endMs = Date.parse(input.endedAtIso) || Date.now();
      const durationMs = Math.max(0, endMs - startMs);
      const latencies = this.playerLatencies.get(input.gameId) ?? [];
      const avgLatencyMs =
        latencies.length > 0
          ? Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length)
          : null;

      this.db
        .update(playtestSessions)
        .set({
          status: input.status,
          playersJson: JSON.stringify(input.players),
          playerCount: input.players.length,
          winnerPlayerId: input.winnerPlayerId,
          winnerName: input.winnerName,
          awardsJson: JSON.stringify(input.awards),
          questionsPlayed: input.questionsPlayed,
          pauseCount: input.pauseCount,
          totalPauseMs: Math.max(0, Math.round(input.totalPauseMs)),
          durationMs,
          endedAt: input.endedAtIso,
          updatedAt: input.endedAtIso,
        })
        .where(eq(playtestSessions.gameId, input.gameId))
        .run();

      if (avgLatencyMs !== null) {
        this.db
          .insert(playtestTechSamples)
          .values({
            id: crypto.randomUUID(),
            gameId: input.gameId,
            eventKind: 'latency_summary',
            timestampMs: endMs,
            avgFps: null,
            minFps: null,
            onePercentLowFps: null,
            avgFrameMs: null,
            p50FrameMs: null,
            p95FrameMs: null,
            p99FrameMs: null,
            longFramesCount: null,
            drawCalls: null,
            triangles: null,
            quality: null,
            stage3dEnabled: null,
            width: null,
            height: null,
            pixelRatio: null,
            detail: `avg_phone_rtt_ms=${avgLatencyMs}`,
            assetPath: null,
            payloadJson: JSON.stringify({
              avgPhoneLatencyMs: avgLatencyMs,
              sampleCount: latencies.length,
            }),
          })
          .run();
      }

      this.recordTimelineEvent({
        gameId: input.gameId,
        eventKey:
          input.status === 'FINISHED' ? 'game_ended' : `game_interrupted_${input.status}`,
        eventType: input.status === 'FINISHED' ? 'game_ended' : 'game_interrupted',
        occurredAtMs: endMs,
        payload: {
          status: input.status,
          winnerPlayerId: input.winnerPlayerId,
          winnerName: input.winnerName,
          durationMs,
          questionsPlayed: input.questionsPlayed,
        },
      });

      this.sessionEnabled.set(input.gameId, false);
      this.playerLatencies.delete(input.gameId);
      this.applyRetentionIfEnabled();
    });
  }

  getRetentionConfig(): PlaytestRetentionConfig {
    const row = this.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, RETENTION_SETTINGS_KEY))
      .get();
    if (!row) {
      return { ...DEFAULT_RETENTION_CONFIG };
    }
    const parsed = safeJsonParse<Partial<PlaytestRetentionConfig>>(row.valueJson, {});
    return {
      maxAgeDays: typeof parsed.maxAgeDays === 'number' ? parsed.maxAgeDays : null,
      maxGames: typeof parsed.maxGames === 'number' ? parsed.maxGames : null,
      autoCleanupEnabled: Boolean(parsed.autoCleanupEnabled),
    };
  }

  updateRetentionConfig(config: PlaytestRetentionConfig): PlaytestRetentionConfig {
    const now = new Date().toISOString();
    const valueJson = JSON.stringify(config);
    this.db
      .insert(appSettings)
      .values({ key: RETENTION_SETTINGS_KEY, valueJson, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueJson, updatedAt: now },
      })
      .run();
    return config;
  }

  private applyRetentionIfEnabled(): void {
    const cfg = this.getRetentionConfig();
    if (!cfg.autoCleanupEnabled) {
      return;
    }
    const rows = this.db
      .select({ gameId: playtestSessions.gameId, startedAt: playtestSessions.startedAt })
      .from(playtestSessions)
      .where(sql`${playtestSessions.status} != 'RUNNING'`)
      .orderBy(desc(playtestSessions.startedAt))
      .all();

    const toDelete = new Set<string>();
    if (cfg.maxAgeDays !== null) {
      const cutoffMs = Date.now() - cfg.maxAgeDays * 86_400_000;
      for (const row of rows) {
        const ms = Date.parse(row.startedAt);
        if (Number.isFinite(ms) && ms < cutoffMs) {
          toDelete.add(row.gameId);
        }
      }
    }
    if (cfg.maxGames !== null && rows.length > cfg.maxGames) {
      for (const row of rows.slice(cfg.maxGames)) {
        toDelete.add(row.gameId);
      }
    }
    for (const gameId of toDelete) {
      this.db.delete(playtestSessions).where(eq(playtestSessions.gameId, gameId)).run();
    }
  }

  listGames(filters: PlaytestListFilters = {}): PlaytestGameListItem[] {
    const rows = this.db
      .select()
      .from(playtestSessions)
      .orderBy(desc(playtestSessions.startedAt))
      .all();

    const audioCounts = new Map<string, number>();
    for (const r of this.sqlite
      .prepare('SELECT game_id, COUNT(*) as cnt FROM playtest_audio_occurrences GROUP BY game_id')
      .all() as Array<{ game_id: string; cnt: number }>) {
      audioCounts.set(r.game_id, Number(r.cnt));
    }

    const warningCounts = new Map<string, number>();
    for (const r of this.sqlite
      .prepare(
        "SELECT game_id, COUNT(*) as cnt FROM playtest_tech_samples WHERE event_kind IN ('webgl_error','webgl_context_lost','audio_error','missing_asset') GROUP BY game_id",
      )
      .all() as Array<{ game_id: string; cnt: number }>) {
      warningCounts.set(r.game_id, Number(r.cnt));
    }

    const results: PlaytestGameListItem[] = [];
    for (const row of rows) {
      const config = safeJsonParse<GameConfig>(row.configJson, {
        rounds: [],
        soloTestMode: false,
        selectedCategories: [],
      });
      const players = safeJsonParse<PlaytestPlayerSnapshotInput[]>(row.playersJson, []);
      const roundTypes = config.rounds.map((r) => r.roundTypeId);
      const dateStr = formatEveningDate(row.startedAt);

      if (filters.date && dateStr !== filters.date) continue;
      if (filters.status && row.status !== filters.status) continue;
      if (filters.roundType && !roundTypes.includes(filters.roundType as RoundTypeId)) continue;
      if (filters.player) {
        const needle = filters.player.trim().toLowerCase();
        if (!players.some((p) => p.name.toLowerCase().includes(needle))) continue;
      }

      results.push({
        gameId: row.gameId,
        code: row.code,
        status: row.status as PlaytestGameStatus,
        presetId: (row.presetId as GamePresetId | null) ?? null,
        soloTestMode: row.soloTestMode === 1,
        roundTypes,
        playerCount: row.playerCount,
        players: players
          .map((p) => ({
            playerId: p.playerId,
            name: p.name,
            score: p.score,
            rank: p.rank,
          }))
          .sort((a, b) => a.rank - b.rank),
        winnerPlayerId: row.winnerPlayerId,
        winnerName: row.winnerName,
        questionsPlayed: row.questionsPlayed,
        pauseCount: row.pauseCount,
        totalPauseMs: row.totalPauseMs,
        durationMs: row.durationMs,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        tvQuality: row.tvQuality,
        tvStage3dEnabled:
          row.tvStage3dEnabled === null ? null : row.tvStage3dEnabled === 1,
        appVersion: row.appVersion,
        gitCommit: row.gitCommit,
        audioCueCount: audioCounts.get(row.gameId) ?? 0,
        techWarningCount: warningCounts.get(row.gameId) ?? 0,
      });
    }
    return results;
  }

  buildGameReport(gameId: string): PlaytestGameReport | null {
    const session = this.db
      .select()
      .from(playtestSessions)
      .where(eq(playtestSessions.gameId, gameId))
      .get();
    if (!session) {
      return null;
    }

    const isRunning = session.status === 'RUNNING';
    const config = safeJsonParse<GameConfig>(session.configJson, {
      rounds: [],
      soloTestMode: false,
      selectedCategories: [],
    });
    const rawPlayers = safeJsonParse<PlaytestPlayerSnapshotInput[]>(session.playersJson, []);
    const awards = safeJsonParse<GameAward[]>(session.awardsJson, []);
    const eveningDate = formatEveningDate(session.startedAt);

    const timelineRows = this.db
      .select()
      .from(playtestTimelineEvents)
      .where(eq(playtestTimelineEvents.gameId, gameId))
      .orderBy(playtestTimelineEvents.relativeMs)
      .all();

    const timeline: PlaytestTimelineEvent[] = timelineRows.map((row) => ({
      id: row.id,
      eventKey: row.eventKey,
      eventType: row.eventType as PlaytestTimelineEventType,
      relativeMs: row.relativeMs,
      occurredAt: row.occurredAt,
      roundIndex: row.roundIndex,
      roundType: row.roundType,
      questionId: row.questionId,
      actorPlayerId: row.actorPlayerId,
      actorName: row.actorName,
      targetPlayerId: row.targetPlayerId,
      targetName: row.targetName,
      pointsDelta: row.pointsDelta,
      payload: safeJsonParse<Record<string, unknown>>(row.payloadJson, {}),
    }));

    const questionRows = this.db
      .select()
      .from(playtestQuestionRecords)
      .where(eq(playtestQuestionRecords.gameId, gameId))
      .orderBy(playtestQuestionRecords.roundIndex, playtestQuestionRecords.questionIndex)
      .all();

    const flagRows = this.db.select().from(playtestQuestionFlags).all();
    const flagsByQuestion = new Map<string, PlaytestQuestionReportRow['flags']>();
    for (const f of flagRows) {
      const list = flagsByQuestion.get(f.questionId) ?? [];
      list.push({
        id: f.id,
        flag: f.flag as PlaytestQuestionFlag,
        comment: f.comment,
        createdAt: f.createdAt,
      });
      flagsByQuestion.set(f.questionId, list);
    }

    const questionReports: PlaytestQuestionReportRow[] = questionRows.map((q) => ({
      questionId: q.questionId,
      roundIndex: q.roundIndex,
      roundType: q.roundType,
      theme: q.theme,
      category: q.category,
      difficulty: q.difficulty as PlaytestQuestionReportRow['difficulty'],
      textScreen: q.textScreen,
      choices: safeJsonParse<[string, string, string, string]>(q.choicesJson, ['', '', '', '']),
      // Sécurité stricte : jamais de fuite de correctIndex tant que la partie est en cours
      correctIndex: isRunning ? null : q.correctIndex,
      successRatePct: q.successRatePct,
      noAnswerCount: q.noAnswerCount,
      totalPointsGained: q.totalPointsGained,
      totalPointsLost: q.totalPointsLost,
      playerAnswers: safeJsonParse<PlaytestQuestionReportRow['playerAnswers']>(q.answersJson, []),
      flags: flagsByQuestion.get(q.questionId) ?? [],
    }));

    // Médianes de temps de réponse et déconnexions par joueur
    const responseTimesByPlayer = new Map<string, number[]>();
    const disconnectCountByPlayer = new Map<string, number>();
    for (const q of questionReports) {
      for (const a of q.playerAnswers) {
        if (a.responseTimeMs !== null) {
          const arr = responseTimesByPlayer.get(a.playerId) ?? [];
          arr.push(a.responseTimeMs);
          responseTimesByPlayer.set(a.playerId, arr);
        }
      }
    }
    for (const ev of timeline) {
      if (ev.eventType === 'player_disconnected' && ev.actorPlayerId) {
        disconnectCountByPlayer.set(
          ev.actorPlayerId,
          (disconnectCountByPlayer.get(ev.actorPlayerId) ?? 0) + 1,
        );
      }
    }

    const techRows = this.db
      .select()
      .from(playtestTechSamples)
      .where(eq(playtestTechSamples.gameId, gameId))
      .orderBy(playtestTechSamples.timestampMs)
      .all();

    let avgPhoneLatencyMs: number | null = null;
    for (const t of techRows) {
      if (t.eventKind === 'latency_summary') {
        const p = safeJsonParse<{ avgPhoneLatencyMs?: number }>(t.payloadJson, {});
        if (typeof p.avgPhoneLatencyMs === 'number') {
          avgPhoneLatencyMs = p.avgPhoneLatencyMs;
        }
      }
    }

    const players: PlaytestPlayerSummary[] = rawPlayers
      .map((p) => ({
        playerId: p.playerId,
        nameSnapshot: p.name,
        avatarId: p.avatarId,
        seatIndex: p.seatIndex,
        podiumColor: p.podiumColor,
        finalScore: p.score,
        finalRank: p.rank,
        correctAnswers: p.correctCount,
        totalAnswers: p.totalAnswered,
        avgResponseTimeMs: p.avgResponseTimeMs,
        medianResponseTimeMs: computeMedian(responseTimesByPlayer.get(p.playerId) ?? []),
        attacksSent: p.attacksSent,
        attacksReceived: p.attacksReceived,
        disconnectCount: disconnectCountByPlayer.get(p.playerId) ?? 0,
        avgLatencyMs: avgPhoneLatencyMs,
      }))
      .sort((a, b) => a.finalRank - b.finalRank);

    // Progression des scores & rangs + équilibrage par manche
    const {
      scoreProgression,
      roundBalanceByPlayer,
      roundBalanceGlobal,
      leaderChangesTotal,
      sprintFinalSummary,
    } = this.computeBalancingMetrics(config, players, questionReports, timeline);

    // Dispersion finale
    const finalScores = players.map((p) => p.finalScore);
    const maxScore = finalScores.length > 0 ? Math.max(...finalScores) : 0;
    const minScore = finalScores.length > 0 ? Math.min(...finalScores) : 0;
    const meanScore =
      finalScores.length > 0
        ? finalScores.reduce((s, v) => s + v, 0) / finalScores.length
        : 0;
    const variance =
      finalScores.length > 0
        ? finalScores.reduce((s, v) => s + (v - meanScore) ** 2, 0) / finalScores.length
        : 0;

    // Audio occurrences avec compteurs de répétition (partie + soirée)
    const audioRows = this.db
      .select()
      .from(playtestAudioOccurrences)
      .where(eq(playtestAudioOccurrences.gameId, gameId))
      .orderBy(playtestAudioOccurrences.requestedAt)
      .all();

    const eveningLineCounts = new Map<string, number>();
    for (const r of this.sqlite
      .prepare(
        'SELECT line_id, COUNT(*) as cnt FROM playtest_audio_occurrences WHERE evening_date = ? GROUP BY line_id',
      )
      .all(eveningDate) as Array<{ line_id: string; cnt: number }>) {
      eveningLineCounts.set(r.line_id, Number(r.cnt));
    }

    const reviewRows = this.db.select().from(playtestHostLineReviews).all();
    const reviewByOccurrence = new Map<string, HostLineReviewRecord>();
    const latestReviewByLine = new Map<string, HostLineReviewRecord>();
    for (const r of reviewRows) {
      const rec = this.mapReviewRow(r);
      if (rec.occurrenceId) {
        reviewByOccurrence.set(rec.occurrenceId, rec);
      } else {
        const prev = latestReviewByLine.get(rec.lineId);
        if (!prev || rec.updatedAt >= prev.updatedAt) {
          latestReviewByLine.set(rec.lineId, rec);
        }
      }
    }

    const seenInGame = new Map<string, number>();
    const lastTimeByLine = new Map<string, number>();
    const audioOccurrences: PlaytestAudioOccurrence[] = audioRows.map((row) => {
      const nextCount = (seenInGame.get(row.lineId) ?? 0) + 1;
      seenInGame.set(row.lineId, nextCount);
      const reqMs = Date.parse(row.requestedAt) || 0;
      const prevMs = lastTimeByLine.get(row.lineId);
      const msSincePreviousOccurrence = prevMs !== undefined ? Math.max(0, reqMs - prevMs) : null;
      lastTimeByLine.set(row.lineId, reqMs);

      return {
        id: row.id,
        occurrenceKey: row.occurrenceKey,
        gameId: row.gameId,
        kind: row.kind as PlaytestAudioKind,
        lineId: row.lineId,
        category: row.category,
        textExact: row.textExact,
        audioRef: row.audioRef,
        targetPlayerId: row.targetPlayerId,
        targetPlayerName: row.targetPlayerName,
        playerFirstName: row.playerFirstName,
        context: row.context,
        roundIndex: row.roundIndex,
        roundType: row.roundType,
        questionId: row.questionId,
        mood: (row.mood as HostMood | null) ?? null,
        theoreticalDurationMs: row.theoreticalDurationMs,
        actualDurationMs: row.actualDurationMs,
        requestedAt: row.requestedAt,
        receivedAt: row.receivedAt,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        status: row.status as PlaytestAudioStatus,
        overlapDetected: row.overlapDetected === 1,
        errorMessage: row.errorMessage,
        occurrencesInGame: nextCount,
        occurrencesInEvening: eveningLineCounts.get(row.lineId) ?? nextCount,
        msSincePreviousOccurrence,
        clips: safeJsonParse<PlaytestAudioTelemetryClip[]>(row.clipsJson, []),
        review: reviewByOccurrence.get(row.id) ?? latestReviewByLine.get(row.lineId) ?? null,
      };
    });

    // Thèmes
    const themes = this.computeThemeStatsForGame(timeline, eveningDate);

    // Diagnostic technique
    const techDiagnostics = this.computeTechDiagnostics(session, timeline, techRows, avgPhoneLatencyMs);

    return {
      exportFormatVersion: PLAYTEST_EXPORT_FORMAT_VERSION,
      generatedAt: new Date().toISOString(),
      game: {
        gameId: session.gameId,
        code: session.code,
        status: session.status as PlaytestGameStatus,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        durationMs: session.durationMs,
        presetId: (session.presetId as GamePresetId | null) ?? null,
        soloTestMode: session.soloTestMode === 1,
        roundsConfig: config.rounds,
        playerCount: session.playerCount,
        tvQuality: session.tvQuality,
        tvStage3dEnabled:
          session.tvStage3dEnabled === null ? null : session.tvStage3dEnabled === 1,
        questionsPlayed: session.questionsPlayed || questionReports.length,
        pauseCount: session.pauseCount,
        totalPauseMs: session.totalPauseMs,
        winnerPlayerId: session.winnerPlayerId,
        winnerName: session.winnerName,
        awards: awards.map((a) => ({
          id: a.id,
          title: a.title,
          playerId: a.playerId,
          playerName: a.playerName,
          valueLabel: a.valueLabel,
        })),
        appVersion: session.appVersion,
        gitCommit: session.gitCommit,
      },
      players,
      scoreProgression,
      roundBalanceByPlayer,
      roundBalanceGlobal,
      sprintFinalSummary,
      leaderChangesTotal,
      scoreSpreadFinal: maxScore - minScore,
      scoreDispersionStdDev: roundTo(Math.sqrt(variance), 1),
      questions: questionReports,
      themes,
      audioOccurrences,
      timeline,
      techDiagnostics,
    };
  }

  private computeBalancingMetrics(
    config: GameConfig,
    players: readonly PlaytestPlayerSummary[],
    questionsList: readonly PlaytestQuestionReportRow[],
    timeline: readonly PlaytestTimelineEvent[],
  ): {
    scoreProgression: PlaytestScorePoint[];
    roundBalanceByPlayer: PlaytestRoundBalanceRow[];
    roundBalanceGlobal: PlaytestRoundBalanceGlobal[];
    leaderChangesTotal: number;
    sprintFinalSummary: PlaytestSprintFinalSummary | null;
  } {
    const playerNames = new Map(players.map((p) => [p.playerId, p.nameSnapshot]));
    const scores = new Map<string, number>();
    for (const p of players) {
      scores.set(p.playerId, 0);
    }

    const computeRanks = (): Record<string, number> => {
      const sorted = [...players].sort((a, b) => {
        const sa = scores.get(a.playerId) ?? 0;
        const sb = scores.get(b.playerId) ?? 0;
        if (sb !== sa) return sb - sa;
        return a.seatIndex - b.seatIndex;
      });
      const ranks: Record<string, number> = {};
      let currentRank = 1;
      sorted.forEach((p, idx) => {
        const prev = sorted[idx - 1];
        if (prev && (scores.get(p.playerId) ?? 0) < (scores.get(prev.playerId) ?? 0)) {
          currentRank = idx + 1;
        }
        ranks[p.playerId] = currentRank;
      });
      return ranks;
    };

    const scoreProgression: PlaytestScorePoint[] = [
      {
        relativeMs: 0,
        label: 'Début',
        roundIndex: 0,
        scores: Object.fromEntries(scores),
        ranks: computeRanks(),
      },
    ];

    const roundIndices = Array.from(
      new Set([
        ...config.rounds.map((_, idx) => idx),
        ...questionsList.map((q) => q.roundIndex),
      ]),
    ).sort((a, b) => a - b);

    const roundBalanceByPlayer: PlaytestRoundBalanceRow[] = [];
    const roundBalanceGlobalRaw: Array<
      Omit<PlaytestRoundBalanceGlobal, 'shareOfPositiveGainsPct'>
    > = [];
    let leaderChangesTotal = 0;
    let prevLeader: string | null = null;
    let sprintFinalSummary: PlaytestSprintFinalSummary | null = null;

    for (const roundIndex of roundIndices) {
      const roundTypeId =
        (config.rounds[roundIndex]?.roundTypeId as RoundTypeId | undefined) ??
        (questionsList.find((q) => q.roundIndex === roundIndex)?.roundType as
          | RoundTypeId
          | undefined) ??
        'classic';
      const roundQuestions = questionsList.filter((q) => q.roundIndex === roundIndex);
      const roundEvents = timeline.filter((ev) => ev.roundIndex === roundIndex);

      const startScores = new Map(scores);
      const startRanks = computeRanks();
      const spreadBefore =
        players.length > 0
          ? Math.max(...startScores.values()) - Math.min(...startScores.values())
          : 0;

      if (roundTypeId === 'final-countdown') {
        const standingsBefore = players
          .map((p) => ({
            playerId: p.playerId,
            playerName: p.nameSnapshot,
            score: startScores.get(p.playerId) ?? 0,
            rank: startRanks[p.playerId] ?? 1,
          }))
          .sort((a, b) => a.rank - b.rank);
        const startEvent = roundEvents.find((ev) => ev.eventType === 'round_started');
        const initialAltitudes = Array.isArray(startEvent?.payload['initialAltitudesMs'])
          ? (startEvent.payload['initialAltitudesMs'] as Array<{
              playerId: string;
              altitudeMs: number;
            }>).map((item) => ({
              playerId: item.playerId,
              playerName: playerNames.get(item.playerId) ?? item.playerId,
              altitudeMs: item.altitudeMs,
            }))
          : [];
        const eliminationEvents = roundEvents.filter((ev) => ev.eventType === 'player_eliminated');
        const endEvent = roundEvents.find((ev) => ev.eventType === 'round_ended');
        const durationMs =
          startEvent && endEvent ? Math.max(0, endEvent.relativeMs - startEvent.relativeMs) : 0;

        sprintFinalSummary = {
          standingsBefore,
          initialAltitudesMs: initialAltitudes,
          eliminationOrder: eliminationEvents.map((ev, idx) => ({
            order: idx + 1,
            playerId: ev.actorPlayerId ?? '',
            playerName: ev.actorName ?? playerNames.get(ev.actorPlayerId ?? '') ?? 'Inconnu',
            relativeMs: ev.relativeMs,
          })),
          finalStandings: players.map((p) => ({
            playerId: p.playerId,
            playerName: p.nameSnapshot,
            rank: p.finalRank,
            score: p.finalScore,
          })),
          durationMs,
        };
      }

      const grossGainByPlayer = new Map<string, number>();
      const lossesByPlayer = new Map<string, number>();
      const correctByPlayer = new Map<string, number>();
      const totalAnsByPlayer = new Map<string, number>();
      const timesByPlayer = new Map<string, number[]>();
      const wagersCount = new Map<string, number>();
      const wagersWon = new Map<string, number>();
      const wagersLost = new Map<string, number>();
      const stolenGain = new Map<string, number>();
      const stolenLoss = new Map<string, number>();
      const placementBonus = new Map<string, number>();
      const eliminationsCount = new Map<string, number>();
      const eliminatedAtByPlayer = new Map<string, number>();

      let pointsCreated = 0;
      let pointsTransferred = 0;
      let pointsRemoved = 0;
      let roundLeaderChanges = 0;

      // Événements de question
      for (const q of roundQuestions) {
        for (const a of q.playerAnswers) {
          totalAnsByPlayer.set(a.playerId, (totalAnsByPlayer.get(a.playerId) ?? 0) + 1);
          if (a.isCorrect) {
            correctByPlayer.set(a.playerId, (correctByPlayer.get(a.playerId) ?? 0) + 1);
          }
          if (a.responseTimeMs !== null) {
            const arr = timesByPlayer.get(a.playerId) ?? [];
            arr.push(a.responseTimeMs);
            timesByPlayer.set(a.playerId, arr);
          }
          const prev = scores.get(a.playerId) ?? 0;
          scores.set(a.playerId, prev + a.pointsDelta);
          if (a.pointsDelta > 0) {
            grossGainByPlayer.set(
              a.playerId,
              (grossGainByPlayer.get(a.playerId) ?? 0) + a.pointsDelta,
            );
            pointsCreated += a.pointsDelta;
            if (roundTypeId === 'high-stakes') {
              wagersCount.set(a.playerId, (wagersCount.get(a.playerId) ?? 0) + 1);
              wagersWon.set(a.playerId, (wagersWon.get(a.playerId) ?? 0) + a.pointsDelta);
            }
          } else if (a.pointsDelta < 0) {
            const absLoss = Math.abs(a.pointsDelta);
            lossesByPlayer.set(a.playerId, (lossesByPlayer.get(a.playerId) ?? 0) + absLoss);
            pointsRemoved += absLoss;
            if (roundTypeId === 'high-stakes') {
              wagersCount.set(a.playerId, (wagersCount.get(a.playerId) ?? 0) + 1);
              wagersLost.set(a.playerId, (wagersLost.get(a.playerId) ?? 0) + absLoss);
            }
          }
        }

        const ranksNow = computeRanks();
        const leaderNow =
          Object.entries(ranksNow).find(([, r]) => r === 1)?.[0] ?? null;
        if (leaderNow && (scores.get(leaderNow) ?? 0) > 0) {
          if (prevLeader !== null && leaderNow !== prevLeader) {
            roundLeaderChanges += 1;
            leaderChangesTotal += 1;
          }
          prevLeader = leaderNow;
        }
      }

      // Événements spéciaux (vols, bonus de placement, éliminations, bombes)
      const roundEndMs =
        roundEvents.find((ev) => ev.eventType === 'round_ended')?.relativeMs ?? 0;

      for (const ev of roundEvents) {
        if (ev.eventType === 'point_steal') {
          const actorDelta = Number(ev.payload['actorPointsDelta'] ?? 0);
          const targetDelta = Number(ev.payload['targetPointsDelta'] ?? 0);
          const actualTakenFromTarget = targetDelta < 0 ? Math.abs(targetDelta) : 0;
          const fromBank = Math.max(0, actorDelta - actualTakenFromTarget);
          pointsTransferred += actualTakenFromTarget;
          pointsCreated += fromBank;
          if (ev.actorPlayerId) {
            scores.set(
              ev.actorPlayerId,
              Math.max(0, (scores.get(ev.actorPlayerId) ?? 0) + actorDelta),
            );
            grossGainByPlayer.set(
              ev.actorPlayerId,
              (grossGainByPlayer.get(ev.actorPlayerId) ?? 0) + actorDelta,
            );
            stolenGain.set(
              ev.actorPlayerId,
              (stolenGain.get(ev.actorPlayerId) ?? 0) + actorDelta,
            );
          }
          if (ev.targetPlayerId && targetDelta < 0) {
            scores.set(
              ev.targetPlayerId,
              Math.max(0, (scores.get(ev.targetPlayerId) ?? 0) + targetDelta),
            );
            lossesByPlayer.set(
              ev.targetPlayerId,
              (lossesByPlayer.get(ev.targetPlayerId) ?? 0) + actualTakenFromTarget,
            );
            stolenLoss.set(
              ev.targetPlayerId,
              (stolenLoss.get(ev.targetPlayerId) ?? 0) + actualTakenFromTarget,
            );
          }
        } else if (ev.eventType === 'score_changed' && ev.payload['reason'] === 'placement_bonus') {
          if (ev.actorPlayerId && ev.pointsDelta > 0) {
            scores.set(
              ev.actorPlayerId,
              (scores.get(ev.actorPlayerId) ?? 0) + ev.pointsDelta,
            );
            grossGainByPlayer.set(
              ev.actorPlayerId,
              (grossGainByPlayer.get(ev.actorPlayerId) ?? 0) + ev.pointsDelta,
            );
            placementBonus.set(
              ev.actorPlayerId,
              (placementBonus.get(ev.actorPlayerId) ?? 0) + ev.pointsDelta,
            );
            pointsCreated += ev.pointsDelta;
          }
        } else if (ev.eventType === 'player_eliminated' && ev.actorPlayerId) {
          eliminationsCount.set(
            ev.actorPlayerId,
            (eliminationsCount.get(ev.actorPlayerId) ?? 0) + 1,
          );
          if (!eliminatedAtByPlayer.has(ev.actorPlayerId)) {
            eliminatedAtByPlayer.set(ev.actorPlayerId, ev.relativeMs);
          }
        }
      }

      const endRanks = computeRanks();
      const spreadAfter =
        players.length > 0 ? Math.max(...scores.values()) - Math.min(...scores.values()) : 0;

      let netSum = 0;
      let maxGainObserved = 0;
      for (const p of players) {
        const before = startScores.get(p.playerId) ?? 0;
        const after = scores.get(p.playerId) ?? 0;
        const gross = grossGainByPlayer.get(p.playerId) ?? 0;
        const loss = lossesByPlayer.get(p.playerId) ?? 0;
        const net = after - before;
        netSum += net;
        if (gross > maxGainObserved) maxGainObserved = gross;
        const times = timesByPlayer.get(p.playerId) ?? [];
        const avgTime =
          times.length > 0 ? Math.round(times.reduce((s, v) => s + v, 0) / times.length) : null;
        const elimAt = eliminatedAtByPlayer.get(p.playerId);
        const spectatorDurationMs =
          elimAt !== undefined && roundEndMs > elimAt ? roundEndMs - elimAt : 0;

        roundBalanceByPlayer.push({
          roundIndex,
          roundTypeId,
          playerId: p.playerId,
          playerName: p.nameSnapshot,
          scoreBefore: before,
          scoreAfter: after,
          grossGain: gross,
          losses: loss,
          netGain: net,
          rankBefore: startRanks[p.playerId] ?? 1,
          rankAfter: endRanks[p.playerId] ?? 1,
          correctAnswers: correctByPlayer.get(p.playerId) ?? 0,
          totalAnswers: totalAnsByPlayer.get(p.playerId) ?? 0,
          avgResponseTimeMs: avgTime,
          medianResponseTimeMs: times.length > 0 ? computeMedian(times) : null,
          wagersCount: wagersCount.get(p.playerId) ?? 0,
          wagersWonSum: wagersWon.get(p.playerId) ?? 0,
          wagersLostSum: wagersLost.get(p.playerId) ?? 0,
          pointsStolen: stolenGain.get(p.playerId) ?? 0,
          pointsLostToSteal: stolenLoss.get(p.playerId) ?? 0,
          placementBonus: placementBonus.get(p.playerId) ?? 0,
          eliminationsCount: eliminationsCount.get(p.playerId) ?? 0,
          spectatorDurationMs,
        });
      }

      roundBalanceGlobalRaw.push({
        roundIndex,
        roundTypeId,
        questionsPlayed: roundQuestions.length,
        avgNetGain: players.length > 0 ? roundTo(netSum / players.length, 1) : 0,
        maxGainObserved,
        pointsCreated,
        pointsTransferred,
        pointsRemoved,
        spreadBefore,
        spreadAfter,
        spreadDelta: spreadAfter - spreadBefore,
        leaderChanges: roundLeaderChanges,
      });

      scoreProgression.push({
        relativeMs: roundEndMs || (roundIndex + 1) * 1000,
        label: `M${roundIndex + 1} · ${roundTypeId}`,
        roundIndex,
        scores: Object.fromEntries(scores),
        ranks: endRanks,
      });
    }

    const totalPositiveGains = roundBalanceGlobalRaw.reduce(
      (s, r) => s + Math.max(0, r.pointsCreated),
      0,
    );
    const roundBalanceGlobal: PlaytestRoundBalanceGlobal[] = roundBalanceGlobalRaw.map((r) => ({
      ...r,
      shareOfPositiveGainsPct:
        totalPositiveGains > 0
          ? roundTo((r.pointsCreated / totalPositiveGains) * 100, 1)
          : 0,
    }));

    return {
      scoreProgression,
      roundBalanceByPlayer,
      roundBalanceGlobal,
      leaderChangesTotal,
      sprintFinalSummary,
    };
  }

  private computeThemeStatsForGame(
    timeline: readonly PlaytestTimelineEvent[],
    eveningDate: string,
  ): PlaytestThemeStatRow[] {
    const offered = new Map<string, number>();
    const selected = new Map<string, number>();
    for (const ev of timeline) {
      if (ev.eventType === 'theme_options_offered') {
        const cats = ev.payload['categories'];
        if (Array.isArray(cats)) {
          for (const cat of cats) {
            if (typeof cat === 'string') {
              offered.set(cat, (offered.get(cat) ?? 0) + 1);
            }
          }
        }
      } else if (ev.eventType === 'theme_selected') {
        const theme = ev.payload['theme'];
        if (typeof theme === 'string') {
          selected.set(theme, (selected.get(theme) ?? 0) + 1);
        }
      }
    }

    const allThemes = Array.from(new Set([...offered.keys(), ...selected.keys()]));
    const eveningRows = this.sqlite
      .prepare(
        "SELECT payload_json FROM playtest_timeline_events e JOIN playtest_sessions s ON s.game_id = e.game_id WHERE e.event_type = 'theme_selected' AND substr(s.started_at, 1, 10) = ?",
      )
      .all(eveningDate) as Array<{ payload_json: string }>;
    const eveningThemeCounts = new Map<string, number>();
    for (const r of eveningRows) {
      const p = safeJsonParse<{ theme?: string }>(r.payload_json, {});
      if (p.theme) {
        eveningThemeCounts.set(p.theme, (eveningThemeCounts.get(p.theme) ?? 0) + 1);
      }
    }

    const availableByCategory = new Map<string, number>();
    for (const r of this.sqlite
      .prepare('SELECT category, COUNT(*) as cnt FROM questions GROUP BY category')
      .all() as Array<{ category: string; cnt: number }>) {
      availableByCategory.set(r.category, Number(r.cnt));
    }

    return allThemes
      .map((theme) => {
        const sel = selected.get(theme) ?? 0;
        return {
          theme,
          offeredCount: offered.get(theme) ?? 0,
          selectedCount: sel,
          repeatCount: Math.max(0, sel - 1),
          reusedSameEvening: (eveningThemeCounts.get(theme) ?? 0) > 1,
          availableQuestionsCount: availableByCategory.get(theme) ?? null,
        };
      })
      .sort((a, b) => b.selectedCount - a.selectedCount || b.offeredCount - a.offeredCount);
  }

  private computeTechDiagnostics(
    session: typeof playtestSessions.$inferSelect,
    timeline: readonly PlaytestTimelineEvent[],
    techRows: Array<typeof playtestTechSamples.$inferSelect>,
    avgPhoneLatencyMs: number | null,
  ): PlaytestTechDiagnosticSummary {
    const windowSamples = techRows.filter((t) => t.eventKind === 'window_sample');
    const fpsValues = windowSamples
      .map((t) => t.avgFps)
      .filter((v): v is number => typeof v === 'number');
    const minFpsValues = windowSamples
      .map((t) => t.minFps ?? t.avgFps)
      .filter((v): v is number => typeof v === 'number');
    const low1Values = windowSamples
      .map((t) => t.onePercentLowFps)
      .filter((v): v is number => typeof v === 'number');
    const frameMsValues = windowSamples
      .map((t) => t.avgFrameMs)
      .filter((v): v is number => typeof v === 'number');
    const p50Values = windowSamples
      .map((t) => t.p50FrameMs)
      .filter((v): v is number => typeof v === 'number');
    const p95Values = windowSamples
      .map((t) => t.p95FrameMs)
      .filter((v): v is number => typeof v === 'number');
    const p99Values = windowSamples
      .map((t) => t.p99FrameMs)
      .filter((v): v is number => typeof v === 'number');
    const drawValues = windowSamples
      .map((t) => t.drawCalls)
      .filter((v): v is number => typeof v === 'number');
    const triValues = windowSamples
      .map((t) => t.triangles)
      .filter((v): v is number => typeof v === 'number');

    const avg = (arr: number[]): number | null =>
      arr.length > 0 ? roundTo(arr.reduce((s, v) => s + v, 0) / arr.length, 1) : null;

    const missingAssets = Array.from(
      new Set(
        techRows
          .filter((t) => t.eventKind === 'missing_asset' && t.assetPath)
          .map((t) => t.assetPath as string),
      ),
    );

    const lastResSample = [...windowSamples]
      .reverse()
      .find((t) => t.width && t.height);

    const disconnectReasonsMap = new Map<string, number>();
    const reconnectDurations: number[] = [];
    for (const ev of timeline) {
      if (ev.eventType === 'player_disconnected') {
        const reason = String(ev.payload['reason'] ?? 'inconnu');
        disconnectReasonsMap.set(reason, (disconnectReasonsMap.get(reason) ?? 0) + 1);
      } else if (ev.eventType === 'player_reconnected') {
        const ms = ev.payload['reconnectMs'];
        if (typeof ms === 'number' && Number.isFinite(ms)) {
          reconnectDurations.push(ms);
        }
      }
    }

    const menuServer = [...techRows].reverse().find((t) => t.eventKind === 'menu_return_server');
    const menuClient = [...techRows].reverse().find((t) => t.eventKind === 'menu_return');
    const menuReturn =
      menuServer || menuClient
        ? {
            serverProcessingMs:
              safeJsonParse<{ serverProcessingMs?: number }>(menuServer?.payloadJson, {})
                .serverProcessingMs ?? null,
            sqlitePersistMs:
              safeJsonParse<{ sqlitePersistMs?: number }>(menuServer?.payloadJson, {})
                .sqlitePersistMs ?? null,
            stateBroadcastMs:
              safeJsonParse<{ stateBroadcastMs?: number }>(menuServer?.payloadJson, {})
                .stateBroadcastMs ?? null,
            reactRenderMs:
              safeJsonParse<{ menuReactRenderMs?: number }>(menuClient?.payloadJson, {})
                .menuReactRenderMs ?? null,
            firstPaintMs:
              safeJsonParse<{ menuFirstPaintMs?: number }>(menuClient?.payloadJson, {})
                .menuFirstPaintMs ?? null,
            totalReturnMs:
              safeJsonParse<{ menuTotalReturnMs?: number }>(menuClient?.payloadJson, {})
                .menuTotalReturnMs ?? null,
          }
        : null;

    return {
      avgFps: avg(fpsValues),
      minFpsWindow: minFpsValues.length > 0 ? roundTo(Math.min(...minFpsValues), 1) : null,
      onePercentLowFps: low1Values.length > 0 ? roundTo(Math.min(...low1Values), 1) : null,
      avgFrameMs: avg(frameMsValues),
      p50FrameMs: avg(p50Values),
      p95FrameMs: p95Values.length > 0 ? roundTo(Math.max(...p95Values), 2) : null,
      p99FrameMs: p99Values.length > 0 ? roundTo(Math.max(...p99Values), 2) : null,
      longFramesCount: windowSamples.reduce((s, t) => s + (t.longFramesCount ?? 0), 0),
      avgDrawCalls: avg(drawValues),
      peakDrawCalls: drawValues.length > 0 ? Math.max(...drawValues) : null,
      avgTriangles: avg(triValues),
      peakTriangles: triValues.length > 0 ? Math.max(...triValues) : null,
      preset: session.tvQuality,
      stage3dEnabled:
        session.tvStage3dEnabled === null ? null : session.tvStage3dEnabled === 1,
      resolution: lastResSample ? `${lastResSample.width}x${lastResSample.height}` : null,
      qualityChanges: techRows.filter((t) => t.eventKind === 'quality_change').length,
      webglErrors: techRows.filter((t) => t.eventKind === 'webgl_error').length,
      webglContextLost: techRows.filter((t) => t.eventKind === 'webgl_context_lost').length,
      audioErrors: techRows.filter((t) => t.eventKind === 'audio_error').length,
      missingAssets,
      avgPhoneLatencyMs,
      disconnectCount: Array.from(disconnectReasonsMap.values()).reduce((s, v) => s + v, 0),
      disconnectReasons: Array.from(disconnectReasonsMap.entries()).map(([reason, count]) => ({
        reason,
        count,
      })),
      avgReconnectMs:
        reconnectDurations.length > 0
          ? Math.round(reconnectDurations.reduce((s, v) => s + v, 0) / reconnectDurations.length)
          : null,
      pauseCount: session.pauseCount,
      totalPauseMs: session.totalPauseMs,
      menuReturn,
      samples: techRows.slice(-80).map((t) => ({
        timestampMs: t.timestampMs,
        eventKind: t.eventKind,
        avgFps: t.avgFps,
        minFps: t.minFps,
        p95FrameMs: t.p95FrameMs,
        drawCalls: t.drawCalls,
        triangles: t.triangles,
        detail: t.detail,
      })),
    };
  }

  private mapReviewRow(row: typeof playtestHostLineReviews.$inferSelect): HostLineReviewRecord {
    return {
      id: row.id,
      lineId: row.lineId,
      occurrenceId: row.occurrenceId,
      ratingRelevance: row.ratingRelevance,
      ratingHumor: row.ratingHumor,
      ratingIntonation: row.ratingIntonation,
      ratingAudioQuality: row.ratingAudioQuality,
      ratingOverall: row.ratingOverall,
      durationVerdict: (row.durationVerdict as PlaytestDurationVerdict | null) ?? null,
      frequencyVerdict: (row.frequencyVerdict as PlaytestFrequencyVerdict | null) ?? null,
      decision: (row.decision as PlaytestEditorialDecision | null) ?? null,
      comment: row.comment,
      updatedAt: row.updatedAt,
    };
  }

  upsertHostLineReview(input: HostLineReviewInput): HostLineReviewRecord {
    const nowIso = new Date().toISOString();
    const occurrenceId = input.occurrenceId ?? null;
    const existing = occurrenceId
      ? this.db
          .select()
          .from(playtestHostLineReviews)
          .where(
            and(
              eq(playtestHostLineReviews.lineId, input.lineId),
              eq(playtestHostLineReviews.occurrenceId, occurrenceId),
            ),
          )
          .get()
      : this.db
          .select()
          .from(playtestHostLineReviews)
          .where(
            and(
              eq(playtestHostLineReviews.lineId, input.lineId),
              isNull(playtestHostLineReviews.occurrenceId),
            ),
          )
          .get();

    if (existing) {
      this.db
        .update(playtestHostLineReviews)
        .set({
          ratingRelevance:
            input.ratingRelevance !== undefined ? input.ratingRelevance : existing.ratingRelevance,
          ratingHumor: input.ratingHumor !== undefined ? input.ratingHumor : existing.ratingHumor,
          ratingIntonation:
            input.ratingIntonation !== undefined
              ? input.ratingIntonation
              : existing.ratingIntonation,
          ratingAudioQuality:
            input.ratingAudioQuality !== undefined
              ? input.ratingAudioQuality
              : existing.ratingAudioQuality,
          ratingOverall:
            input.ratingOverall !== undefined ? input.ratingOverall : existing.ratingOverall,
          durationVerdict:
            input.durationVerdict !== undefined ? input.durationVerdict : existing.durationVerdict,
          frequencyVerdict:
            input.frequencyVerdict !== undefined
              ? input.frequencyVerdict
              : existing.frequencyVerdict,
          decision: input.decision !== undefined ? input.decision : existing.decision,
          comment: input.comment !== undefined ? input.comment : existing.comment,
          updatedAt: nowIso,
        })
        .where(eq(playtestHostLineReviews.id, existing.id))
        .run();

      const updated = this.db
        .select()
        .from(playtestHostLineReviews)
        .where(eq(playtestHostLineReviews.id, existing.id))
        .get()!;
      return this.mapReviewRow(updated);
    }

    const id = crypto.randomUUID();
    this.db
      .insert(playtestHostLineReviews)
      .values({
        id,
        lineId: input.lineId,
        occurrenceId,
        ratingRelevance: input.ratingRelevance ?? null,
        ratingHumor: input.ratingHumor ?? null,
        ratingIntonation: input.ratingIntonation ?? null,
        ratingAudioQuality: input.ratingAudioQuality ?? null,
        ratingOverall: input.ratingOverall ?? null,
        durationVerdict: input.durationVerdict ?? null,
        frequencyVerdict: input.frequencyVerdict ?? null,
        decision: input.decision ?? null,
        comment: input.comment ?? null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    const created = this.db
      .select()
      .from(playtestHostLineReviews)
      .where(eq(playtestHostLineReviews.id, id))
      .get()!;
    return this.mapReviewRow(created);
  }

  addQuestionFlag(input: QuestionFlagInput) {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .insert(playtestQuestionFlags)
      .values({
        id,
        questionId: input.questionId,
        gameId: input.gameId ?? null,
        flag: input.flag,
        comment: input.comment ?? null,
        createdAt,
      })
      .run();
    return { id, questionId: input.questionId, gameId: input.gameId ?? null, flag: input.flag, comment: input.comment ?? null, createdAt };
  }

  listCommentsCatalog(filters: PlaytestCommentFilters = {}): PlaytestCommentCatalogItem[] {
    const catalogLines: HostLineEntry[] = this.hostAudioLibrary?.getCatalog().lines ?? [];
    const lineMeta = new Map<string, HostLineEntry>(catalogLines.map((l) => [l.id, l]));

    const allOccRows = this.db
      .select()
      .from(playtestAudioOccurrences)
      .orderBy(desc(playtestAudioOccurrences.requestedAt))
      .all();

    const allReviews = this.db
      .select()
      .from(playtestHostLineReviews)
      .orderBy(desc(playtestHostLineReviews.updatedAt))
      .all()
      .map((r) => this.mapReviewRow(r));

    const reviewsByLine = new Map<string, HostLineReviewRecord[]>();
    const reviewByOcc = new Map<string, HostLineReviewRecord>();
    for (const r of allReviews) {
      const list = reviewsByLine.get(r.lineId) ?? [];
      list.push(r);
      reviewsByLine.set(r.lineId, list);
      if (r.occurrenceId) reviewByOcc.set(r.occurrenceId, r);
    }

    const occByLine = new Map<string, typeof allOccRows>();
    for (const occ of allOccRows) {
      const list = occByLine.get(occ.lineId) ?? [];
      list.push(occ);
      occByLine.set(occ.lineId, list);
    }

    const allLineIds = Array.from(new Set([...lineMeta.keys(), ...occByLine.keys()]));
    const items: PlaytestCommentCatalogItem[] = [];

    for (const lineId of allLineIds) {
      const entry = lineMeta.get(lineId);
      const occs = occByLine.get(lineId) ?? [];
      const reviews = reviewsByLine.get(lineId) ?? [];
      const clip = this.hostAudioLibrary?.getLineClip(lineId) ?? null;

      const context = entry?.context ?? occs[0]?.context ?? 'unknown';
      const category = context.split('.')[0] ?? occs[0]?.category ?? 'host';
      const textScreen = entry?.textScreen ?? occs[0]?.textExact ?? lineId;
      const textTts = entry?.textTts ?? textScreen;
      const mood = entry?.mood ?? occs[0]?.mood ?? 'speaking';

      const avgField = (fn: (r: HostLineReviewRecord) => number | null): number | null => {
        const vals = reviews.map(fn).filter((v): v is number => typeof v === 'number');
        return vals.length > 0 ? roundTo(vals.reduce((s, v) => s + v, 0) / vals.length, 2) : null;
      };

      const item: PlaytestCommentCatalogItem = {
        lineId,
        context,
        category,
        mood,
        textScreen,
        textTts,
        audioRef: clip?.url ?? occs[0]?.audioRef ?? null,
        audioAvailable: clip !== null,
        durationMs: clip?.durationMs ?? occs[0]?.theoreticalDurationMs ?? null,
        playCount: occs.length,
        completedCount: occs.filter((o) => o.status === 'completed').length,
        interruptedCount: occs.filter((o) => o.status === 'interrupted').length,
        errorCount: occs.filter((o) =>
          ['error', 'unavailable', 'blocked'].includes(o.status),
        ).length,
        lastUsedAt: occs[0]?.requestedAt ?? null,
        avgRelevance: avgField((r) => r.ratingRelevance),
        avgHumor: avgField((r) => r.ratingHumor),
        avgIntonation: avgField((r) => r.ratingIntonation),
        avgAudioQuality: avgField((r) => r.ratingAudioQuality),
        avgOverall: avgField((r) => r.ratingOverall),
        reviewCount: reviews.length,
        latestReview: reviews[0] ?? null,
        occurrences: occs.slice(0, 15).map((row) => ({
          id: row.id,
          occurrenceKey: row.occurrenceKey,
          gameId: row.gameId,
          kind: row.kind as PlaytestAudioKind,
          lineId: row.lineId,
          category: row.category,
          textExact: row.textExact,
          audioRef: row.audioRef,
          targetPlayerId: row.targetPlayerId,
          targetPlayerName: row.targetPlayerName,
          playerFirstName: row.playerFirstName,
          context: row.context,
          roundIndex: row.roundIndex,
          roundType: row.roundType,
          questionId: row.questionId,
          mood: (row.mood as HostMood | null) ?? null,
          theoreticalDurationMs: row.theoreticalDurationMs,
          actualDurationMs: row.actualDurationMs,
          requestedAt: row.requestedAt,
          receivedAt: row.receivedAt,
          startedAt: row.startedAt,
          endedAt: row.endedAt,
          status: row.status as PlaytestAudioStatus,
          overlapDetected: row.overlapDetected === 1,
          errorMessage: row.errorMessage,
          occurrencesInGame: 1,
          occurrencesInEvening: 1,
          msSincePreviousOccurrence: null,
          clips: safeJsonParse<PlaytestAudioTelemetryClip[]>(row.clipsJson, []),
          review: reviewByOcc.get(row.id) ?? null,
        })),
      };

      if (filters.category && item.category !== filters.category) continue;
      if (filters.context && !item.context.includes(filters.context)) continue;
      if (filters.status === 'reviewed' && item.reviewCount === 0) continue;
      if (filters.status === 'unreviewed' && item.reviewCount > 0) continue;
      if (filters.status === 'error' && item.errorCount === 0) continue;
      if (filters.status === 'repeated' && item.playCount < 2) continue;
      if (filters.player) {
        const needle = filters.player.trim().toLowerCase();
        if (
          !occs.some((o) =>
            (o.targetPlayerName ?? o.playerFirstName ?? '').toLowerCase().includes(needle),
          )
        ) {
          continue;
        }
      }
      if (filters.search) {
        const needle = filters.search.trim().toLowerCase();
        const hay = `${item.lineId} ${item.context} ${item.textScreen} ${item.textTts}`.toLowerCase();
        if (!hay.includes(needle)) continue;
      }

      items.push(item);
    }

    return items.sort(
      (a, b) => b.playCount - a.playCount || a.lineId.localeCompare(b.lineId),
    );
  }

  getAllReviews(): HostLineReviewRecord[] {
    return this.db
      .select()
      .from(playtestHostLineReviews)
      .orderBy(desc(playtestHostLineReviews.updatedAt))
      .all()
      .map((r) => this.mapReviewRow(r));
  }

  getGlobalAnalytics(): PlaytestGlobalAnalytics {
    const gamesList = this.listGames();
    const eveningMap = new Map<string, PlaytestGameListItem[]>();
    for (const g of gamesList) {
      const date = formatEveningDate(g.startedAt);
      const list = eveningMap.get(date) ?? [];
      list.push(g);
      eveningMap.set(date, list);
    }

    const eveningGroups = Array.from(eveningMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, list]) => ({
        date,
        gameCount: list.length,
        totalDurationMs: list.reduce((s, g) => s + g.durationMs, 0),
        players: Array.from(new Set(list.flatMap((g) => g.players.map((p) => p.name)))),
        games: list,
      }));

    const comments = this.listCommentsCatalog();
    const mostRepeatedLines = [...comments]
      .filter((c) => c.playCount > 0)
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, 15)
      .map((c) => ({
        lineId: c.lineId,
        context: c.context,
        textScreen: c.textScreen,
        playCount: c.playCount,
        avgOverall: c.avgOverall,
      }));

    const rated = comments.filter((c) => c.avgOverall !== null);
    const topRatedLines = [...rated]
      .sort((a, b) => (b.avgOverall ?? 0) - (a.avgOverall ?? 0))
      .slice(0, 10)
      .map((c) => ({
        lineId: c.lineId,
        context: c.context,
        textScreen: c.textScreen,
        avgOverall: c.avgOverall ?? 0,
        reviewCount: c.reviewCount,
      }));
    const worstRatedLines = [...rated]
      .sort((a, b) => (a.avgOverall ?? 0) - (b.avgOverall ?? 0))
      .slice(0, 10)
      .map((c) => ({
        lineId: c.lineId,
        context: c.context,
        textScreen: c.textScreen,
        avgOverall: c.avgOverall ?? 0,
        reviewCount: c.reviewCount,
      }));

    const flagRows = this.db.select().from(playtestQuestionFlags).all();
    const flagsByQ = new Map<string, string[]>();
    for (const f of flagRows) {
      const arr = flagsByQ.get(f.questionId) ?? [];
      arr.push(f.flag);
      flagsByQ.set(f.questionId, arr);
    }
    const flaggedQuestions = Array.from(flagsByQ.entries())
      .map(([questionId, flags]) => {
        const q = this.db
          .select({ textScreen: questions.textScreen, category: questions.category })
          .from(questions)
          .where(eq(questions.id, questionId))
          .get();
        return {
          questionId,
          textScreen: q?.textScreen ?? questionId,
          category: q?.category ?? 'Inconnu',
          flagCount: flags.length,
          flags: Array.from(new Set(flags)),
        };
      })
      .sort((a, b) => b.flagCount - a.flagCount);

    // Thèmes récurrents
    const themeMap = new Map<string, { offered: number; selected: number }>();
    const themeEvents = this.sqlite
      .prepare(
        "SELECT event_type, payload_json FROM playtest_timeline_events WHERE event_type IN ('theme_options_offered','theme_selected')",
      )
      .all() as Array<{ event_type: string; payload_json: string }>;
    for (const ev of themeEvents) {
      const p = safeJsonParse<{ categories?: string[]; theme?: string }>(ev.payload_json, {});
      if (ev.event_type === 'theme_options_offered' && Array.isArray(p.categories)) {
        for (const cat of p.categories) {
          const cur = themeMap.get(cat) ?? { offered: 0, selected: 0 };
          cur.offered += 1;
          themeMap.set(cat, cur);
        }
      } else if (ev.event_type === 'theme_selected' && p.theme) {
        const cur = themeMap.get(p.theme) ?? { offered: 0, selected: 0 };
        cur.selected += 1;
        themeMap.set(p.theme, cur);
      }
    }
    const recurringThemes: PlaytestThemeStatRow[] = Array.from(themeMap.entries())
      .map(([theme, stats]) => ({
        theme,
        offeredCount: stats.offered,
        selectedCount: stats.selected,
        repeatCount: Math.max(0, stats.selected - 1),
        reusedSameEvening: stats.selected > 1,
        availableQuestionsCount: null,
      }))
      .sort((a, b) => b.selectedCount - a.selectedCount || b.offeredCount - a.offeredCount)
      .slice(0, 20);

    // Équilibrage agrégé entre manches + tendances techniques
    const balanceAgg = new Map<
      string,
      {
        count: number;
        net: number;
        created: number;
        transferred: number;
        removed: number;
        leaders: number;
        spreadDelta: number;
      }
    >();
    const techTrend: PlaytestGlobalAnalytics['techTrend'] = [];
    for (const g of gamesList.slice(0, 30)) {
      const report = this.buildGameReport(g.gameId);
      if (!report) continue;
      for (const r of report.roundBalanceGlobal) {
        const cur = balanceAgg.get(r.roundTypeId) ?? {
          count: 0,
          net: 0,
          created: 0,
          transferred: 0,
          removed: 0,
          leaders: 0,
          spreadDelta: 0,
        };
        cur.count += 1;
        cur.net += r.avgNetGain;
        cur.created += r.pointsCreated;
        cur.transferred += r.pointsTransferred;
        cur.removed += r.pointsRemoved;
        cur.leaders += r.leaderChanges;
        cur.spreadDelta += r.spreadDelta;
        balanceAgg.set(r.roundTypeId, cur);
      }
      techTrend.push({
        gameId: g.gameId,
        startedAt: g.startedAt,
        tvQuality: g.tvQuality,
        avgFps: report.techDiagnostics.avgFps,
        p95FrameMs: report.techDiagnostics.p95FrameMs,
        webglErrors: report.techDiagnostics.webglErrors,
        audioErrors: report.techDiagnostics.audioErrors,
        disconnectCount: report.techDiagnostics.disconnectCount,
      });
    }

    const roundBalancing = Array.from(balanceAgg.entries()).map(([roundTypeId, agg]) => ({
      roundTypeId,
      gamesPlayed: agg.count,
      avgNetGain: roundTo(agg.net / agg.count, 1),
      avgPointsCreated: roundTo(agg.created / agg.count, 1),
      avgPointsTransferred: roundTo(agg.transferred / agg.count, 1),
      avgPointsRemoved: roundTo(agg.removed / agg.count, 1),
      avgLeaderChanges: roundTo(agg.leaders / agg.count, 2),
      avgSpreadDelta: roundTo(agg.spreadDelta / agg.count, 1),
    }));

    return {
      totalGames: gamesList.length,
      finishedGames: gamesList.filter((g) => g.status === 'FINISHED').length,
      interruptedGames: gamesList.filter(
        (g) => g.status === 'INTERRUPTED' || g.status === 'ABANDONED',
      ).length,
      eveningGroups,
      mostRepeatedLines,
      topRatedLines,
      worstRatedLines,
      unreviewedLinesCount: comments.filter((c) => c.reviewCount === 0).length,
      flaggedQuestions,
      recurringThemes,
      roundBalancing,
      techTrend,
    };
  }
}
