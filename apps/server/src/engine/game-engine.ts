import crypto from 'node:crypto';
import {
  DEFAULT_CHARACTERS,
  MAX_PLAYERS,
  type AudioReplayPayload,
  type CategoryStat,
  type CharacterPose,
  type ConnectedClientsCount,
  type EffectOverlay,
  type GameAward,
  type GameConfig,
  type GamePhase,
  type GameStateSnapshot,
  type HostAction,
  type LobbyRoundConfig,
  type PlayerAnswerSummary,
  type PlayerInGame,
  type PlayerJoinPayload,
  type PlayerSessionPayload,
  type PublicQuestion,
  type Question,
  type QuestionReveal,
} from '@buzz/shared';
import type Database from 'better-sqlite3';
import { persistCompletedGame, type CompletedRoundEventRecord } from '../db/games.js';
import type { AppDatabase } from '../db/index.js';
import {
  createOrGetPlayer,
  getPlayerById,
  selectQuestionsForMatch,
  updatePlayerAvatar,
} from '../db/players.js';
import type { RoundRegistry } from '../rounds/registry.js';
import type { RoundRuntimeContext } from '../rounds/types.js';

export interface GameEngineTimings {
  roundIntroMs: number;
  questionReadingMinMs: number;
  questionReadingMaxMs: number;
  readingMsPerChar: number;
  audioEndMicroPauseMs: number;
  ttsSafetyBufferMs: number;
  revealMs: number;
  scoreboardMs: number;
  allAnsweredDelayMs: number;
}

const DEFAULT_TIMINGS: GameEngineTimings = {
  roundIntroMs: 3200,
  questionReadingMinMs: 2500,
  questionReadingMaxMs: 7500,
  readingMsPerChar: 42,
  audioEndMicroPauseMs: 400,
  ttsSafetyBufferMs: 3000,
  revealMs: 4200,
  scoreboardMs: 4800,
  allAnsweredDelayMs: 450,
};

interface InternalPlayerState {
  playerId: string;
  sessionToken: string;
  socketId: string | null;
  name: string;
  avatarId: string;
  seatIndex: number;
  connected: boolean;
  score: number;
  streak: number;
  maxStreak: number;
  lastPointsDelta: number;
  correctCount: number;
  totalAnswered: number;
  totalResponseTimeMs: number;
  attacksSent: number;
  attacksReceived: number;
  categoryStatsDelta: Record<string, CategoryStat>;
  lastResult: 'none' | 'correct' | 'wrong';
}

interface PendingAnswer {
  choiceIndex: number;
  responseTimeMs: number;
}

export class GameEngineError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'GameEngineError';
  }
}

export interface GameEngineOptions {
  db: AppDatabase;
  sqlite: Database.Database;
  roundRegistry: RoundRegistry;
  onStateChange: () => void;
  onAudioReplay?: (payload: AudioReplayPayload) => void;
  timings?: Partial<GameEngineTimings>;
}

function generateGameCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 4; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)] ?? 'A';
  }
  return result;
}

export class GameEngine {
  private readonly db: AppDatabase;
  private readonly sqlite: Database.Database;
  private readonly roundRegistry: RoundRegistry;
  private readonly onStateChange: () => void;
  private readonly onAudioReplay?: (payload: AudioReplayPayload) => void;
  private readonly timings: GameEngineTimings;

  private phase: GamePhase = 'LOBBY';
  private gameId: string | null = null;
  private gameCode: string | null = null;
  private gameStartedAt: string | null = null;
  private persistedGameId: string | null = null;

  private config: GameConfig;
  private playersById = new Map<string, InternalPlayerState>();
  private tokenToPlayerId = new Map<string, string>();
  private hostPlayerId: string | null = null;

  private roundIndex = 0;
  private questionIndex = 0;
  private roundQuestions: Question[][] = [];
  private askedQuestionIds: string[] = [];
  private roundEventsLog: CompletedRoundEventRecord[] = [];
  private pendingAnswers = new Map<string, PendingAnswer>();
  private currentReveal: QuestionReveal | null = null;
  private awards: GameAward[] = [];

  private paused = false;
  private phaseStartedAt = Date.now();
  private phaseEndsAt: number | null = null;
  private remainingMsWhenPaused: number | null = null;
  private audioReplayCounter = 0;
  private audioEndedQuestionId: string | null = null;

  private activeTimer: NodeJS.Timeout | null = null;
  private earlyAdvanceTimer: NodeJS.Timeout | null = null;
  private phaseToken = 0;

  constructor(options: GameEngineOptions) {
    this.db = options.db;
    this.sqlite = options.sqlite;
    this.roundRegistry = options.roundRegistry;
    this.onStateChange = options.onStateChange;
    this.onAudioReplay = options.onAudioReplay;
    this.timings = { ...DEFAULT_TIMINGS, ...options.timings };

    const firstRound = this.roundRegistry.listDefinitions()[0];
    this.config = {
      rounds: firstRound
        ? [
            {
              roundTypeId: firstRound.id,
              questionCount: firstRound.defaultQuestionCount,
              timeLimitSec: firstRound.defaultTimeLimitSec,
            },
          ]
        : [{ roundTypeId: 'classic', questionCount: 5, timeLimitSec: 15 }],
      soloTestMode: false,
      selectedCategories: [],
    };
  }

  dispose(): void {
    this.clearTimers();
  }

  getPhase(): GamePhase {
    return this.phase;
  }

  getHostPlayerId(): string | null {
    return this.hostPlayerId;
  }

  isPlayerHost(playerId: string | undefined): boolean {
    return Boolean(playerId && this.hostPlayerId === playerId);
  }

  getPlayerIdBySocket(socketId: string): string | null {
    for (const player of this.playersById.values()) {
      if (player.socketId === socketId) {
        return player.playerId;
      }
    }
    return null;
  }

  private resolvePlayerIdForSocket(socketId: string, sessionToken?: string): string | null {
    const directPlayerId = this.getPlayerIdBySocket(socketId);
    if (directPlayerId) {
      return directPlayerId;
    }

    if (!sessionToken) {
      return null;
    }

    const tokenPlayerId = this.tokenToPlayerId.get(sessionToken);
    if (!tokenPlayerId) {
      return null;
    }

    const player = this.playersById.get(tokenPlayerId);
    if (!player) {
      this.tokenToPlayerId.delete(sessionToken);
      return null;
    }

    player.socketId = socketId;
    player.connected = true;
    return player.playerId;
  }

  private clearTimers(): void {
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.earlyAdvanceTimer) {
      clearTimeout(this.earlyAdvanceTimer);
      this.earlyAdvanceTimer = null;
    }
  }

  private schedulePhaseAdvance(delayMs: number, callback: () => void): void {
    this.clearTimers();
    const safeDelay = Math.max(0, Math.round(delayMs));
    this.phaseEndsAt = Date.now() + safeDelay;
    this.remainingMsWhenPaused = null;

    const currentToken = ++this.phaseToken;
    this.activeTimer = setTimeout(() => {
      if (this.phaseToken !== currentToken || this.paused) {
        return;
      }
      this.activeTimer = null;
      callback();
    }, safeDelay);
  }

  private getCurrentRoundConfig(): LobbyRoundConfig | null {
    return this.config.rounds[this.roundIndex] ?? null;
  }

  private getCurrentQuestionInternal(): Question | null {
    return this.roundQuestions[this.roundIndex]?.[this.questionIndex] ?? null;
  }

  private getTakenAvatarIds(excludePlayerId?: string): Set<string> {
    const taken = new Set<string>();
    for (const player of this.playersById.values()) {
      if (player.playerId !== excludePlayerId) {
        taken.add(player.avatarId);
      }
    }
    return taken;
  }

  private pickAvailableAvatar(preferredAvatarId?: string, excludePlayerId?: string): string {
    const taken = this.getTakenAvatarIds(excludePlayerId);
    const validIds = new Set(DEFAULT_CHARACTERS.map((char) => char.id));

    if (preferredAvatarId && validIds.has(preferredAvatarId) && !taken.has(preferredAvatarId)) {
      return preferredAvatarId;
    }

    const firstFree = DEFAULT_CHARACTERS.find((char) => !taken.has(char.id));
    if (!firstFree) {
      throw new GameEngineError('NO_AVATAR_LEFT', 'Aucun personnage disponible.');
    }
    return firstFree.id;
  }

  private ensureHost(): void {
    if (this.hostPlayerId && this.playersById.has(this.hostPlayerId)) {
      return;
    }
    const sorted = this.getSortedPlayersBySeat();
    this.hostPlayerId = sorted[0]?.playerId ?? null;
  }

  private getSortedPlayersBySeat(): InternalPlayerState[] {
    return Array.from(this.playersById.values()).sort((a, b) => a.seatIndex - b.seatIndex);
  }

  private findNextFreeSeat(): number {
    const used = new Set(Array.from(this.playersById.values(), (p) => p.seatIndex));
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      if (!used.has(seat)) {
        return seat;
      }
    }
    throw new GameEngineError('GAME_FULL', 'La partie est complète (8 joueurs maximum).');
  }

  joinPlayer(socketId: string, payload: PlayerJoinPayload): PlayerSessionPayload {
    const profile = payload.playerId
      ? getPlayerById(this.db, payload.playerId)
      : createOrGetPlayer(this.db, {
          name: payload.name ?? '',
          avatarId: payload.avatarId,
        });

    if (!profile) {
      throw new GameEngineError('PLAYER_NOT_FOUND', 'Profil joueur introuvable.');
    }

    const existing = this.playersById.get(profile.id);
    if (existing) {
      existing.socketId = socketId;
      existing.connected = true;
      this.onStateChange();
      return {
        sessionToken: existing.sessionToken,
        playerId: existing.playerId,
        name: existing.name,
        avatarId: existing.avatarId,
        isHost: this.hostPlayerId === existing.playerId,
      };
    }

    if (this.phase !== 'LOBBY') {
      throw new GameEngineError(
        'GAME_IN_PROGRESS',
        'Une partie est déjà en cours. Attendez le retour au lobby.',
      );
    }

    if (this.playersById.size >= MAX_PLAYERS) {
      throw new GameEngineError('GAME_FULL', 'La partie est complète (8 joueurs maximum).');
    }

    const avatarId = this.pickAvailableAvatar(payload.avatarId ?? profile.avatarId);
    const seatIndex = this.findNextFreeSeat();
    const sessionToken = crypto.randomUUID();

    const state: InternalPlayerState = {
      playerId: profile.id,
      sessionToken,
      socketId,
      name: profile.name,
      avatarId,
      seatIndex,
      connected: true,
      score: 0,
      streak: 0,
      maxStreak: 0,
      lastPointsDelta: 0,
      correctCount: 0,
      totalAnswered: 0,
      totalResponseTimeMs: 0,
      attacksSent: 0,
      attacksReceived: 0,
      categoryStatsDelta: {},
      lastResult: 'none',
    };

    this.playersById.set(profile.id, state);
    this.tokenToPlayerId.set(sessionToken, profile.id);
    this.ensureHost();

    this.onStateChange();
    return {
      sessionToken,
      playerId: state.playerId,
      name: state.name,
      avatarId: state.avatarId,
      isHost: this.hostPlayerId === state.playerId,
    };
  }

  reconnectPlayer(socketId: string, sessionToken: string): PlayerSessionPayload {
    const playerId = this.tokenToPlayerId.get(sessionToken);
    if (!playerId) {
      throw new GameEngineError('INVALID_SESSION', 'Session expirée ou introuvable.');
    }

    const player = this.playersById.get(playerId);
    if (!player) {
      this.tokenToPlayerId.delete(sessionToken);
      throw new GameEngineError('INVALID_SESSION', 'Joueur introuvable dans cette partie.');
    }

    player.socketId = socketId;
    player.connected = true;
    this.onStateChange();

    return {
      sessionToken: player.sessionToken,
      playerId: player.playerId,
      name: player.name,
      avatarId: player.avatarId,
      isHost: this.hostPlayerId === player.playerId,
    };
  }

  leavePlayer(socketId: string): void {
    const playerId = this.getPlayerIdBySocket(socketId);
    if (!playerId) {
      return;
    }

    const player = this.playersById.get(playerId);
    if (!player) {
      return;
    }

    if (this.phase === 'LOBBY') {
      this.playersById.delete(playerId);
      this.tokenToPlayerId.delete(player.sessionToken);
      if (this.hostPlayerId === playerId) {
        this.hostPlayerId = null;
        this.ensureHost();
      }
    } else {
      player.socketId = null;
      player.connected = false;
    }

    this.onStateChange();
  }

  handleDisconnect(socketId: string): void {
    const playerId = this.getPlayerIdBySocket(socketId);
    if (!playerId) {
      return;
    }

    const player = this.playersById.get(playerId);
    if (!player) {
      return;
    }

    player.socketId = null;
    player.connected = false;
    this.onStateChange();
  }

  selectAvatar(socketId: string, avatarId: string, sessionToken?: string): void {
    if (this.phase !== 'LOBBY') {
      throw new GameEngineError('INVALID_PHASE', 'Impossible de changer de personnage en partie.');
    }

    const playerId = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (!playerId) {
      throw new GameEngineError('NOT_JOINED', 'Vous devez rejoindre la partie d’abord.');
    }

    const player = this.playersById.get(playerId);
    if (!player) {
      throw new GameEngineError('NOT_JOINED', 'Profil introuvable.');
    }

    const validIds = new Set(DEFAULT_CHARACTERS.map((char) => char.id));
    if (!validIds.has(avatarId)) {
      throw new GameEngineError('INVALID_AVATAR', 'Personnage inconnu.');
    }

    const taken = this.getTakenAvatarIds(playerId);
    if (taken.has(avatarId)) {
      throw new GameEngineError('AVATAR_TAKEN', 'Ce personnage est déjà pris par un autre joueur.');
    }

    player.avatarId = avatarId;
    updatePlayerAvatar(this.db, playerId, avatarId);
    this.onStateChange();
  }

  updateConfig(config: GameConfig, isAuthorized: boolean): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut modifier la configuration.');
    }
    if (this.phase !== 'LOBBY') {
      throw new GameEngineError('INVALID_PHASE', 'La configuration est verrouillée en partie.');
    }

    for (const round of config.rounds) {
      if (!this.roundRegistry.has(round.roundTypeId)) {
        throw new GameEngineError(
          'UNKNOWN_ROUND',
          `La manche "${round.roundTypeId}" n’est pas enregistrée.`,
        );
      }
    }

    this.config = config;
    this.onStateChange();
  }

  startGame(isAuthorized: boolean): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut lancer la partie.');
    }
    if (this.phase !== 'LOBBY') {
      throw new GameEngineError('INVALID_PHASE', 'Une partie est déjà en cours.');
    }

    const minRequired = this.config.soloTestMode ? 1 : 2;
    if (this.playersById.size < minRequired) {
      throw new GameEngineError(
        'NOT_ENOUGH_PLAYERS',
        this.config.soloTestMode
          ? 'Il faut au moins 1 joueur pour lancer le mode solo.'
          : 'Il faut au moins 2 joueurs (ou activer le mode solo / test).',
      );
    }

    const totalQuestionsNeeded = this.config.rounds.reduce(
      (sum, round) => sum + round.questionCount,
      0,
    );
    const pool = selectQuestionsForMatch(
      this.db,
      totalQuestionsNeeded,
      this.config.selectedCategories,
    );

    if (pool.length === 0) {
      throw new GameEngineError('NO_QUESTIONS', 'Aucune question disponible en base SQLite.');
    }

    this.roundQuestions = [];
    let cursor = 0;
    for (const round of this.config.rounds) {
      const slice = pool.slice(cursor, cursor + round.questionCount);
      cursor += slice.length;
      if (slice.length > 0) {
        this.roundQuestions.push(slice);
      }
    }

    this.gameId = crypto.randomUUID();
    this.gameCode = generateGameCode();
    this.gameStartedAt = new Date().toISOString();
    this.persistedGameId = null;
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.askedQuestionIds = [];
    this.roundEventsLog = [];
    this.pendingAnswers.clear();
    this.currentReveal = null;
    this.awards = [];
    this.paused = false;
    this.remainingMsWhenPaused = null;

    for (const player of this.playersById.values()) {
      player.score = 0;
      player.streak = 0;
      player.maxStreak = 0;
      player.lastPointsDelta = 0;
      player.correctCount = 0;
      player.totalAnswered = 0;
      player.totalResponseTimeMs = 0;
      player.attacksSent = 0;
      player.attacksReceived = 0;
      player.categoryStatsDelta = {};
      player.lastResult = 'none';
    }

    this.enterRoundIntro();
  }

  private buildRuntimeContext(): RoundRuntimeContext {
    return {
      gameId: this.gameId ?? 'none',
      roundIndex: this.roundIndex,
      questionIndex: this.questionIndex,
      players: this.buildPlayerSnapshots(),
      currentQuestion: this.getCurrentQuestionInternal(),
    };
  }

  private enterRoundIntro(): void {
    const roundConfig = this.getCurrentRoundConfig();
    if (!roundConfig) {
      this.enterPodiumFinal();
      return;
    }

    const plugin = this.roundRegistry.get(roundConfig.roundTypeId);
    plugin?.onRoundStart?.(this.buildRuntimeContext());

    this.phase = 'ROUND_INTRO';
    this.questionIndex = 0;
    this.pendingAnswers.clear();
    this.currentReveal = null;
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(this.timings.roundIntroMs, () => this.enterQuestionReading());
    this.onStateChange();
  }

  private getReadingFallbackMs(question: Question): number {
    if (question.ttsFilename && question.ttsDurationMs) {
      return question.ttsDurationMs + this.timings.ttsSafetyBufferMs;
    }
    return Math.min(
      this.timings.questionReadingMaxMs,
      Math.max(
        this.timings.questionReadingMinMs,
        question.textTts.length * this.timings.readingMsPerChar,
      ),
    );
  }

  private getNextTtsFilename(): string | null {
    const currentRoundQuestions = this.roundQuestions[this.roundIndex] ?? [];
    const nextInRound = currentRoundQuestions[this.questionIndex + 1];
    if (nextInRound?.ttsFilename) {
      return nextInRound.ttsFilename;
    }
    const nextRoundFirst = this.roundQuestions[this.roundIndex + 1]?.[0];
    return nextRoundFirst?.ttsFilename ?? null;
  }

  private enterQuestionReading(): void {
    const question = this.getCurrentQuestionInternal();
    const roundConfig = this.getCurrentRoundConfig();
    if (!question || !roundConfig) {
      this.enterScoreboard();
      return;
    }

    const plugin = this.roundRegistry.get(roundConfig.roundTypeId);
    plugin?.onQuestionStart?.(this.buildRuntimeContext());

    this.phase = 'QUESTION_READING';
    this.audioEndedQuestionId = null;
    this.pendingAnswers.clear();
    this.currentReveal = null;
    for (const player of this.playersById.values()) {
      player.lastPointsDelta = 0;
      player.lastResult = 'none';
    }

    if (!this.askedQuestionIds.includes(question.id)) {
      this.askedQuestionIds.push(question.id);
    }

    const fallbackReadingMs = this.getReadingFallbackMs(question);

    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(fallbackReadingMs, () => this.enterAnswering());
    this.onStateChange();
  }

  private enterAnswering(): void {
    const roundConfig = this.getCurrentRoundConfig();
    if (!roundConfig) {
      this.enterScoreboard();
      return;
    }

    this.phase = 'ANSWERING';
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(roundConfig.timeLimitSec * 1000, () => this.enterReveal());
    this.onStateChange();
  }

  handleQuestionAudioEnded(questionId: string): void {
    if (this.phase !== 'QUESTION_READING' || this.paused) {
      return;
    }
    const current = this.getCurrentQuestionInternal();
    if (!current || current.id !== questionId || this.audioEndedQuestionId === questionId) {
      return;
    }
    this.audioEndedQuestionId = questionId;
    this.schedulePhaseAdvance(this.timings.audioEndMicroPauseMs, () => this.enterAnswering());
    this.onStateChange();
  }

  submitAnswer(socketId: string, choiceIndex: number, sessionToken?: string): void {
    if (this.phase !== 'ANSWERING' || this.paused) {
      throw new GameEngineError('NOT_ANSWERING', 'Impossible de répondre à ce moment.');
    }

    const playerId = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (!playerId) {
      throw new GameEngineError('NOT_JOINED', 'Vous devez rejoindre la partie.');
    }

    if (this.pendingAnswers.has(playerId)) {
      return;
    }

    const responseTimeMs = Math.max(0, Date.now() - this.phaseStartedAt);
    this.pendingAnswers.set(playerId, { choiceIndex, responseTimeMs });
    this.onStateChange();

    const activePlayers = Array.from(this.playersById.values()).filter((p) => p.connected);
    const allAnswered =
      activePlayers.length > 0 && activePlayers.every((p) => this.pendingAnswers.has(p.playerId));

    if (allAnswered && !this.earlyAdvanceTimer) {
      const currentToken = this.phaseToken;
      this.earlyAdvanceTimer = setTimeout(() => {
        this.earlyAdvanceTimer = null;
        if (this.phase === 'ANSWERING' && !this.paused && this.phaseToken === currentToken) {
          this.enterReveal();
        }
      }, this.timings.allAnsweredDelayMs);
    }
  }

  private enterReveal(): void {
    const question = this.getCurrentQuestionInternal();
    const roundConfig = this.getCurrentRoundConfig();
    if (!question || !roundConfig) {
      this.enterScoreboard();
      return;
    }

    const plugin = this.roundRegistry.get(roundConfig.roundTypeId);
    if (!plugin) {
      throw new GameEngineError('UNKNOWN_ROUND', `Manche introuvable : ${roundConfig.roundTypeId}`);
    }

    const timeLimitMs = roundConfig.timeLimitSec * 1000;
    const choiceCounts: [number, number, number, number] = [0, 0, 0, 0];
    const playerResults: PlayerAnswerSummary[] = [];
    const nowIso = new Date().toISOString();
    const context = this.buildRuntimeContext();

    for (const player of this.getSortedPlayersBySeat()) {
      const pending = this.pendingAnswers.get(player.playerId);
      const isCorrect = pending !== undefined && pending.choiceIndex === question.correctIndex;
      const responseTimeMs = pending?.responseTimeMs ?? null;

      if (pending) {
        choiceCounts[pending.choiceIndex as 0 | 1 | 2 | 3] += 1;
      }

      const outcome = plugin.onAnswer(context, {
        playerId: player.playerId,
        choiceIndex: pending?.choiceIndex ?? -1,
        responseTimeMs: responseTimeMs ?? timeLimitMs,
        timeLimitMs,
        currentStreak: player.streak,
        isCorrect,
      });

      player.score += outcome.pointsDelta;
      player.streak = outcome.newStreak;
      player.maxStreak = Math.max(player.maxStreak, outcome.newStreak);
      player.lastPointsDelta = outcome.pointsDelta;
      player.totalAnswered += 1;
      player.totalResponseTimeMs += responseTimeMs ?? timeLimitMs;
      if (isCorrect) {
        player.correctCount += 1;
      }
      player.lastResult = isCorrect ? 'correct' : 'wrong';

      const prevCat = player.categoryStatsDelta[question.category] ?? { correct: 0, total: 0 };
      player.categoryStatsDelta[question.category] = {
        correct: prevCat.correct + (isCorrect ? 1 : 0),
        total: prevCat.total + 1,
      };

      playerResults.push({
        playerId: player.playerId,
        choiceIndex: pending?.choiceIndex ?? null,
        isCorrect,
        responseTimeMs,
        pointsEarned: outcome.pointsDelta,
        streakBonus: outcome.streakBonus,
        newStreak: outcome.newStreak,
      });

      this.roundEventsLog.push({
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionId: question.id,
        actorPlayerId: player.playerId,
        targetPlayerId: null,
        eventType: isCorrect ? 'ANSWER_CORRECT' : pending ? 'ANSWER_WRONG' : 'ANSWER_TIMEOUT',
        pointsDelta: outcome.pointsDelta,
        responseTimeMs,
        payload: {
          choiceIndex: pending?.choiceIndex ?? null,
          streakBonus: outcome.streakBonus,
        },
        createdAt: nowIso,
      });
    }

    plugin.onReveal?.(context);

    this.currentReveal = {
      questionId: question.id,
      correctIndex: question.correctIndex,
      choiceCounts,
      playerResults,
    };

    this.phase = 'REVEAL';
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(this.timings.revealMs, () => this.advanceAfterReveal());
    this.onStateChange();
  }

  private advanceAfterReveal(): void {
    const questionsInRound = this.roundQuestions[this.roundIndex] ?? [];
    if (this.questionIndex + 1 < questionsInRound.length) {
      this.questionIndex += 1;
      this.enterQuestionReading();
    } else {
      const roundConfig = this.getCurrentRoundConfig();
      if (roundConfig) {
        this.roundRegistry.get(roundConfig.roundTypeId)?.onRoundEnd?.(this.buildRuntimeContext());
      }
      this.enterScoreboard();
    }
  }

  private enterScoreboard(): void {
    this.phase = 'SCOREBOARD';
    this.currentReveal = null;
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(this.timings.scoreboardMs, () => this.advanceAfterScoreboard());
    this.onStateChange();
  }

  private advanceAfterScoreboard(): void {
    if (this.roundIndex + 1 < this.roundQuestions.length) {
      this.roundIndex += 1;
      this.enterRoundIntro();
    } else {
      this.enterPodiumFinal();
    }
  }

  private enterPodiumFinal(): void {
    this.clearTimers();
    this.phase = 'PODIUM_FINAL';
    this.currentReveal = null;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = null;
    this.remainingMsWhenPaused = null;
    this.paused = false;
    this.awards = this.computeAwards();

    if (this.gameId && this.persistedGameId !== this.gameId) {
      this.persistedGameId = this.gameId;
      const ranked = this.buildPlayerSnapshots();
      persistCompletedGame(this.db, this.sqlite, {
        gameId: this.gameId,
        code: this.gameCode ?? 'BUZZ',
        config: this.config,
        startedAt: this.gameStartedAt ?? new Date().toISOString(),
        endedAt: new Date().toISOString(),
        players: ranked.map((snapshot) => {
          const internal = this.playersById.get(snapshot.playerId);
          return {
            playerId: snapshot.playerId,
            seatIndex: snapshot.seatIndex,
            avatarId: snapshot.avatarId,
            score: snapshot.score,
            rank: snapshot.rank,
            correctAnswers: snapshot.correctCount,
            totalAnswers: snapshot.totalAnswered,
            totalResponseTimeMs: internal?.totalResponseTimeMs ?? 0,
            attacksSent: internal?.attacksSent ?? 0,
            attacksReceived: internal?.attacksReceived ?? 0,
            categoryStatsDelta: internal?.categoryStatsDelta ?? {},
          };
        }),
        askedQuestionIds: this.askedQuestionIds,
        events: this.roundEventsLog,
      });
    }

    this.onStateChange();
  }

  private computeAwards(): GameAward[] {
    const snapshots = this.buildPlayerSnapshots();
    if (snapshots.length === 0) {
      return [];
    }

    const awards: GameAward[] = [];

    const champion = [...snapshots].sort((a, b) => a.rank - b.rank)[0];
    if (champion) {
      awards.push({
        id: 'champion',
        title: 'Champion du plateau',
        subtitle: 'Maître incontesté du buzzer ce soir',
        playerId: champion.playerId,
        playerName: champion.name,
        avatarId: champion.avatarId,
        valueLabel: `${champion.score} pts`,
      });
    }

    const withCorrectAnswers = snapshots.filter((p) => p.correctCount > 0);
    const fastest = [...withCorrectAnswers].sort(
      (a, b) => a.avgResponseTimeMs - b.avgResponseTimeMs,
    )[0];
    if (fastest) {
      awards.push({
        id: 'fastest',
        title: 'Le plus rapide',
        subtitle: 'Des réflexes d’éclair sur le buzzer',
        playerId: fastest.playerId,
        playerName: fastest.name,
        avatarId: fastest.avatarId,
        valueLabel: `${(fastest.avgResponseTimeMs / 1000).toFixed(2)} s`,
      });
    }

    const bestStreak = [...snapshots].sort((a, b) => b.maxStreak - a.maxStreak)[0];
    if (bestStreak && bestStreak.maxStreak >= 2) {
      awards.push({
        id: 'best-streak',
        title: 'Meilleure série',
        subtitle: 'Inarrêtable question après question',
        playerId: bestStreak.playerId,
        playerName: bestStreak.name,
        avatarId: bestStreak.avatarId,
        valueLabel: `${bestStreak.maxStreak} d’affilée`,
      });
    }

    return awards.slice(0, 3);
  }

  private getAdvanceHandlerForCurrentPhase(): (() => void) | null {
    switch (this.phase) {
      case 'ROUND_INTRO':
        return () => this.enterQuestionReading();
      case 'QUESTION_READING':
        return () => this.enterAnswering();
      case 'ANSWERING':
        return () => this.enterReveal();
      case 'REVEAL':
        return () => this.advanceAfterReveal();
      case 'SCOREBOARD':
        return () => this.advanceAfterScoreboard();
      default:
        return null;
    }
  }

  handleHostControl(action: HostAction, isAuthorized: boolean): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut utiliser les contrôles de partie.');
    }

    if (action === 'pause') {
      if (this.paused || this.phase === 'LOBBY' || this.phase === 'PODIUM_FINAL') {
        return;
      }
      this.paused = true;
      if (this.phaseEndsAt !== null) {
        this.remainingMsWhenPaused = Math.max(0, this.phaseEndsAt - Date.now());
      }
      this.clearTimers();
      this.phaseEndsAt = null;
      this.onStateChange();
      return;
    }

    if (action === 'resume') {
      if (!this.paused) {
        return;
      }
      this.paused = false;
      const advanceHandler = this.getAdvanceHandlerForCurrentPhase();
      const remaining = this.remainingMsWhenPaused ?? 1000;
      this.remainingMsWhenPaused = null;
      if (advanceHandler) {
        this.schedulePhaseAdvance(remaining, advanceHandler);
      }
      this.onStateChange();
      return;
    }

    if (action === 'skip') {
      this.paused = false;
      this.remainingMsWhenPaused = null;
      this.clearTimers();
      const advanceHandler = this.getAdvanceHandlerForCurrentPhase();
      advanceHandler?.();
      return;
    }

    if (action === 'replay_audio') {
      const question = this.getCurrentQuestionInternal();
      if (
        !question ||
        (this.phase !== 'QUESTION_READING' && this.phase !== 'ANSWERING' && this.phase !== 'REVEAL')
      ) {
        return;
      }
      this.audioReplayCounter += 1;
      if (this.phase === 'QUESTION_READING' && !this.paused) {
        this.audioEndedQuestionId = null;
        this.schedulePhaseAdvance(this.getReadingFallbackMs(question), () =>
          this.enterAnswering(),
        );
      }
      this.onAudioReplay?.({
        questionId: question.id,
        ttsFilename: question.ttsFilename,
        textTts: question.textTts,
        replayCounter: this.audioReplayCounter,
      });
      this.onStateChange();
    }
  }

  resetToLobby(isAuthorized: boolean): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut réinitialiser la partie.');
    }

    this.clearTimers();
    this.phase = 'LOBBY';
    this.gameId = null;
    this.gameCode = null;
    this.gameStartedAt = null;
    this.persistedGameId = null;
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.roundQuestions = [];
    this.askedQuestionIds = [];
    this.roundEventsLog = [];
    this.pendingAnswers.clear();
    this.currentReveal = null;
    this.awards = [];
    this.paused = false;
    this.remainingMsWhenPaused = null;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = null;

    for (const [id, player] of this.playersById.entries()) {
      if (!player.connected) {
        this.playersById.delete(id);
        this.tokenToPlayerId.delete(player.sessionToken);
        continue;
      }
      player.score = 0;
      player.streak = 0;
      player.maxStreak = 0;
      player.lastPointsDelta = 0;
      player.correctCount = 0;
      player.totalAnswered = 0;
      player.totalResponseTimeMs = 0;
      player.attacksSent = 0;
      player.attacksReceived = 0;
      player.categoryStatsDelta = {};
      player.lastResult = 'none';
    }

    this.ensureHost();
    this.onStateChange();
  }

  private resolvePoseForPlayer(player: InternalPlayerState): CharacterPose {
    if (this.phase === 'QUESTION_READING' || this.phase === 'ANSWERING') {
      return this.pendingAnswers.has(player.playerId) ? 'idle' : 'thinking';
    }
    if (this.phase === 'REVEAL') {
      return player.lastResult === 'correct' ? 'happy' : 'shocked';
    }
    if (this.phase === 'PODIUM_FINAL') {
      const rank = this.computeRanksMap().get(player.playerId) ?? 1;
      return rank === 1 ? 'happy' : 'idle';
    }
    return 'idle';
  }

  private resolveEffectsForPlayer(
    player: InternalPlayerState,
    rank: number,
  ): EffectOverlay[] {
    const effects: EffectOverlay[] = [];
    if (this.phase === 'PODIUM_FINAL' && rank === 1) {
      effects.push('crown', 'confetti');
    } else if (this.phase === 'SCOREBOARD' && rank === 1 && player.score > 0) {
      effects.push('crown');
    } else if (this.phase === 'REVEAL' && player.lastResult === 'correct') {
      effects.push('confetti');
    }
    return effects;
  }

  private computeRanksMap(): Map<string, number> {
    const sorted = Array.from(this.playersById.values()).sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (b.correctCount !== a.correctCount) {
        return b.correctCount - a.correctCount;
      }
      return a.seatIndex - b.seatIndex;
    });

    const ranks = new Map<string, number>();
    let currentRank = 1;
    sorted.forEach((player, index) => {
      const previous = sorted[index - 1];
      if (previous && player.score < previous.score) {
        currentRank = index + 1;
      }
      ranks.set(player.playerId, currentRank);
    });
    return ranks;
  }

  private buildPlayerSnapshots(): PlayerInGame[] {
    const ranks = this.computeRanksMap();
    return this.getSortedPlayersBySeat().map((player) => {
      const rank = ranks.get(player.playerId) ?? 1;
      const avgResponseTimeMs =
        player.totalAnswered > 0
          ? Math.round(player.totalResponseTimeMs / player.totalAnswered)
          : 0;

      return {
        playerId: player.playerId,
        name: player.name,
        avatarId: player.avatarId,
        seatIndex: player.seatIndex,
        score: player.score,
        connected: player.connected,
        isHost: this.hostPlayerId === player.playerId,
        streak: player.streak,
        maxStreak: player.maxStreak,
        hasAnswered: this.pendingAnswers.has(player.playerId),
        lastPointsDelta: player.lastPointsDelta,
        correctCount: player.correctCount,
        totalAnswered: player.totalAnswered,
        avgResponseTimeMs,
        rank,
        pose: this.resolvePoseForPlayer(player),
        activeEffects: this.resolveEffectsForPlayer(player, rank),
      };
    });
  }

  private buildPublicQuestion(): PublicQuestion | null {
    if (
      this.phase !== 'QUESTION_READING' &&
      this.phase !== 'ANSWERING' &&
      this.phase !== 'REVEAL'
    ) {
      return null;
    }

    const question = this.getCurrentQuestionInternal();
    const totalInRound = this.roundQuestions[this.roundIndex]?.length ?? 0;
    if (!question || totalInRound === 0) {
      return null;
    }

    return {
      id: question.id,
      category: question.category,
      difficulty: question.difficulty,
      textScreen: question.textScreen,
      textTts: question.textTts,
      choices: question.choices,
      ttsFilename: question.ttsFilename,
      ttsDurationMs: question.ttsDurationMs ?? null,
      questionNumber: this.questionIndex + 1,
      totalQuestionsInRound: totalInRound,
    };
  }

  getSnapshot(connectedClients: ConnectedClientsCount): GameStateSnapshot {
    const roundConfig = this.getCurrentRoundConfig();
    const currentRound = roundConfig
      ? (this.roundRegistry.get(roundConfig.roundTypeId)?.definition ?? null)
      : null;

    const canSkip =
      this.phase === 'ROUND_INTRO' ||
      this.phase === 'QUESTION_READING' ||
      this.phase === 'ANSWERING' ||
      this.phase === 'REVEAL' ||
      this.phase === 'SCOREBOARD';

    const canReplayAudio =
      this.phase === 'QUESTION_READING' || this.phase === 'ANSWERING' || this.phase === 'REVEAL';

    return {
      gameId: this.gameId,
      phase: this.phase,
      config: this.config,
      availableRounds: this.roundRegistry.listDefinitions(),
      roundIndex: this.roundIndex,
      totalRounds: this.roundQuestions.length || this.config.rounds.length,
      currentRound: this.phase === 'LOBBY' ? null : currentRound,
      questionIndex: this.questionIndex,
      currentQuestion: this.buildPublicQuestion(),
      reveal: this.phase === 'REVEAL' ? this.currentReveal : null,
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.paused ? null : this.phaseEndsAt,
      remainingMsWhenPaused: this.paused ? this.remainingMsWhenPaused : null,
      awards: this.phase === 'PODIUM_FINAL' ? this.awards : [],
      hostPlayerId: this.hostPlayerId,
      audioReplayCounter: this.audioReplayCounter,
      nextTtsFilename: this.getNextTtsFilename(),
      players: this.buildPlayerSnapshots(),
      hostControls: {
        paused: this.paused,
        canSkip,
        canReplayAudio,
      },
      connectedClients,
      serverTimestamp: Date.now(),
    };
  }
}
