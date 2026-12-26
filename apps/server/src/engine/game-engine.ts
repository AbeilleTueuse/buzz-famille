import {
  PlayerWagerPayloadSchema,
  type PlayerWagerPayload,
  defaultBuzzer,
  type BuzzerSoundId,
  rouletteTarget,
} from '@buzz/shared';
import crypto from 'node:crypto';
import {
  CONTROLLER_COLORS,
  DEFAULT_CHARACTERS,
  GAME_PRESETS,
  getCharacterGender,
  HOME_MENU_ITEMS,
  MAX_PLAYERS,
  PIE_FIGHT_CONFIG,
  type ActionPhaseState,
  type AppSettings,
  type AppSettingsPatch,
  type AudioReplayPayload,
  type CategoryStat,
  type CharacterGender,
  type CharacterPose,
  type ConnectedClientsCount,
  type ControllerDevice,
  type ControllerIdentifyPayload,
  type ControllerRegisterPayload,
  type ControllerStatus,
  type EffectOverlay,
  type GameAward,
  type GameConfig,
  type GamePhase,
  type GamePresetId,
  type GameStateSnapshot,
  type HostAction,
  type HostAudioCue,
  type LobbyRoundConfig,
  type LobbyToggleSeatPayload,
  type MenuNavDirection,
  type MenuSelectViewPayload,
  type MenuState,
  type PlayerAnswerSummary,
  type PlayerInGame,
  type PlayerIntroState,
  type PlayerJoinPayload,
  type PlayerSessionPayload,
  type PublicQuestion,
  type Question,
  type QuestionReveal,
  type ReigningChampion,
  type RoundTypeId,
  type ThemeSelection,
} from '@buzz/shared';
import type Database from 'better-sqlite3';
import { persistCompletedGame, type CompletedRoundEventRecord } from '../db/games.js';
import type { AppDatabase } from '../db/index.js';
import {
  createOrGetPlayer,
  deletePlayer,
  getLeaderboard,
  getPlayerById,
  getReigningChampion,
  listPlayers,
  pickRandomThemeCategories,
  selectQuestionsForMatch,
  selectQuestionsForRoundTheme,
  updatePlayerBuzzer,
  updatePlayerAvatar,
} from '../db/players.js';
import { getAppSettings, updateAppSettings } from '../db/settings.js';
import type { RoundRegistry } from '../rounds/registry.js';
import type { RoundActionPrompt, RoundRuntimeContext } from '../rounds/types.js';
import type { HostCommentaryDirector } from './host-commentary.js';
import { buildHostReaction } from './host-reactions.js';
import type { PlaytestJournalService } from '../playtest/journal.js';

export interface GameEngineTimings {
  playerIntroStepMinMs: number;
  hostCueTailBufferMs: number;
  roundIntroMs: number;
  themeSelectMs: number;
  themePickedDelayMs: number;
  questionReadingMinMs: number;
  questionReadingMaxMs: number;
  readingMsPerChar: number;
  audioEndMicroPauseMs: number;
  ttsSafetyBufferMs: number;
  revealMs: number;
  actionSelectMs: number;
  actionResolvedMs: number;
  scoreboardMs: number;
  allAnsweredDelayMs: number;
  qrDisconnectGraceMs: number;
  hostDisconnectGraceMs: number;
  menuNavThrottleMs: number;
}

const DEFAULT_TIMINGS: GameEngineTimings = {
  playerIntroStepMinMs: 3600,
  hostCueTailBufferMs: 450,
  roundIntroMs: 7200,
  themeSelectMs: 12000,
  themePickedDelayMs: 3500,
  questionReadingMinMs: 2500,
  questionReadingMaxMs: 7500,
  readingMsPerChar: 42,
  audioEndMicroPauseMs: 400,
  ttsSafetyBufferMs: 3000,
  revealMs: 4800,
  actionSelectMs: 12000,
  actionResolvedMs: 2800,
  scoreboardMs: 7200,
  allAnsweredDelayMs: 450,
  qrDisconnectGraceMs: 3000,
  hostDisconnectGraceMs: 3000,
  menuNavThrottleMs: 120,
};

interface InternalControllerState {
  deviceId: string;
  socketId: string;
  controllerNumber: number;
  status: ControllerStatus;
  label: string;
  color: string;
  playerId: string | null;
  playerName: string | null;
  avatarId: string | null;
  connectedAt: number;
  readyAt: number | null;
}

export interface MenuActorContext {
  deviceId?: string;
  socketId?: string;
  isTv?: boolean;
}

const SETTINGS_ROW_COUNT = 5; // 0: autoOpenQr, 1: hostVol, 2: musicVol, 3: sfxVol, 4: muted

interface InternalPlayerState {
  buzzerSoundId: BuzzerSoundId;
  playerId: string;
  sessionToken: string;
  socketId: string | null;
  name: string;
  avatarId: string;
  seatIndex: number;
  podiumColor: string;
  connected: boolean;
  score: number;
  previousScore: number;
  previousRank: number;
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
  tempEffect: EffectOverlay | null;
}

interface PendingAnswer {
  choiceIndex: number;
  responseTimeMs: number;
  order: number;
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
  hostCommentary?: HostCommentaryDirector | null;
  enablePlayerIntro?: boolean;
  playtestJournal?: PlaytestJournalService | null;
  getTvDisplayState?: () => { quality: string; stage3dEnabled: boolean };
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

  private phase: GamePhase = 'HOME_MENU';
  private gameId: string | null = null;
  private gameCode: string | null = null;
  private gameStartedAt: string | null = null;
  private persistedGameId: string | null = null;

  private config: GameConfig;
  private settings: AppSettings;
  private reigningChampion: ReigningChampion | null;
  private menuState: MenuState;
  private controllersByDeviceId = new Map<string, InternalControllerState>();
  private socketToDeviceId = new Map<string, string>();
  private qrGraceTimer: NodeJS.Timeout | null = null;
  private hostFailoverTimer: NodeJS.Timeout | null = null;
  private hostControllerId: string | null = null;
  private lastMenuNavAt = 0;

  private playersById = new Map<string, InternalPlayerState>();
  private tokenToPlayerId = new Map<string, string>();
  private hostPlayerId: string | null = null;

  private roundIndex = 0;
  private questionIndex = 0;
  private roundQuestions: Question[][] = [];
  private askedQuestionIds: string[] = [];
  private roundEventsLog: CompletedRoundEventRecord[] = [];
  private pendingAnswers = new Map<string, PendingAnswer>();
  private answerOrderCounter = 0;
  private turnDeck: Question[] = [];
  private currentReveal: QuestionReveal | null = null;
  private currentActionPhase: ActionPhaseState | null = null;
  private questionsSinceLastFahh = 99;
  private reactionSeed = 0;
  private finalRankingOrder: string[] | null = null;
  private awards: GameAward[] = [];
  private themeSelection: ThemeSelection | null = null;
  private currentRoundTheme: string | null = null;
  private usedThemesInMatch: string[] = [];
  private themeChooserHistory: string[] = [];
  private usedQuestionIdsInMatch = new Set<string>();

  private paused = false;
  private waitingForReconnect = false;
  private answerClockStartedAt = 0;
  private answerElapsedMs = 0;
  private pausedBy: string | null = null;
  private phaseStartedAt = Date.now();
  private readonly roundStart = new Map<string, { score: number; rank: number }>();
  private readonly scoreboardOverride: number | undefined;
  private stageSequence: GameStateSnapshot['stageSequence'];
  private phaseEndsAt: number | null = null;
  private remainingMsWhenPaused: number | null = null;
  private audioReplayCounter = 0;
  private audioEndedQuestionId: string | null = null;

  private readonly hostCommentary: HostCommentaryDirector | null;
  private readonly enablePlayerIntro: boolean;
  private readonly playtestJournal: PlaytestJournalService | null;
  private readonly getTvDisplayState?: () => { quality: string; stage3dEnabled: boolean };
  private pauseCount = 0;
  private totalPauseMs = 0;
  private pauseStartedAtMs: number | null = null;
  private currentHostAudioCue: HostAudioCue | null = null;
  private currentPlayerIntro: PlayerIntroState | null = null;
  private introPlayerIds: string[] = [];
  private introStepIndex = 0;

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
    this.scoreboardOverride = options.timings?.scoreboardMs;
    this.hostCommentary = options.hostCommentary ?? null;
    this.enablePlayerIntro = options.enablePlayerIntro ?? Boolean(options.hostCommentary);
    this.playtestJournal = options.playtestJournal ?? null;
    this.getTvDisplayState = options.getTvDisplayState;

    const firstRound = this.roundRegistry.listDefinitions()[0];
    const defaultPreset = GAME_PRESETS[0];
    const presetRounds =
      defaultPreset?.rounds
        .filter((round) => this.roundRegistry.has(round.roundTypeId))
        .map((round) => ({ ...round })) ?? [];

    this.config = {
      rounds:
        presetRounds.length > 0
          ? presetRounds
          : firstRound
            ? [
                {
                  roundTypeId: firstRound.id,
                  questionCount: firstRound.defaultQuestionCount,
                  timeLimitSec: firstRound.defaultTimeLimitSec,
                },
              ]
            : [{ roundTypeId: 'point-builder', questionCount: 8, timeLimitSec: 15 }],
      soloTestMode: defaultPreset?.soloTestMode ?? false,
      selectedCategories: [],
    };

    this.settings = getAppSettings(this.db);
    this.reigningChampion = getReigningChampion(this.db);
    this.menuState = {
      activeView: 'HOME',
      focusIndex: 0,
      lobbyStep: 'SELECT_PRESET',
      lobbyFocusIndex: 0,
      selectedPresetId: 'short',
      customRoundIds: ['point-builder', 'pie-fight', 'final-countdown'],
      qrModalOpen: this.settings.autoOpenQrOnLaunch,
      settingsSavedAt: null,
      familyRevision: 0,
    };
  }

  dispose(): void {
    this.clearTimers();
    this.clearQrGraceTimer();
    this.clearHostFailoverTimer();
    this.disposeRoundPlugins();
  }

  private disposeRoundPlugins(): void {
    for (const def of this.roundRegistry.listDefinitions()) {
      this.roundRegistry.get(def.id)?.dispose?.();
    }
  }

  private getActiveRoundPlugin() {
    const roundConfig = this.getCurrentRoundConfig();
    return roundConfig ? (this.roundRegistry.get(roundConfig.roundTypeId) ?? null) : null;
  }

  getSettings(): AppSettings {
    return this.settings;
  }

  private clearQrGraceTimer(): void {
    if (this.qrGraceTimer) {
      clearTimeout(this.qrGraceTimer);
      this.qrGraceTimer = null;
    }
  }

  private clearHostFailoverTimer(): void {
    if (this.hostFailoverTimer) {
      clearTimeout(this.hostFailoverTimer);
      this.hostFailoverTimer = null;
    }
  }

  private promoteNextHostController(): void {
    const readyControllers = Array.from(this.controllersByDeviceId.values())
      .filter((ctrl) => ctrl.status === 'ready')
      .sort((a, b) => {
        const diff = (a.readyAt ?? a.connectedAt) - (b.readyAt ?? b.connectedAt);
        return diff !== 0 ? diff : a.controllerNumber - b.controllerNumber;
      });
    this.hostControllerId = readyControllers[0]?.deviceId ?? null;
    this.ensureHost();
  }

  isControllerHost(actor?: MenuActorContext): boolean {
    if (actor?.isTv) {
      return true;
    }
    const actorCtrl = this.resolveActorController(actor);
    return Boolean(
      actorCtrl &&
      actorCtrl.status === 'ready' &&
      this.hostControllerId !== null &&
      actorCtrl.deviceId === this.hostControllerId,
    );
  }

  isActiveMatchPhase(): boolean {
    return (
      this.phase === 'PLAYER_INTRO' ||
      this.phase === 'ROUND_INTRO' ||
      this.phase === 'THEME_SELECT' ||
      this.phase === 'QUESTION_READING' ||
      this.phase === 'ANSWERING' ||
      this.phase === 'REVEAL' ||
      this.phase === 'ACTION_PHASE' ||
      this.phase === 'SCOREBOARD'
    );
  }

  isPlayerInActiveMatch(socketId: string, deviceId?: string, playerId?: string): boolean {
    if (!this.isActiveMatchPhase()) {
      return false;
    }
    const devId = deviceId ?? this.socketToDeviceId.get(socketId);
    if (devId) {
      const ctrl = this.controllersByDeviceId.get(devId);
      if (ctrl && ctrl.status === 'ready') {
        return true;
      }
    }
    const resolvedPlayerId = playerId ?? this.getPlayerIdBySocket(socketId);
    return Boolean(resolvedPlayerId && this.playersById.has(resolvedPlayerId));
  }

  getActorDisplayName(socketId: string, deviceId?: string, playerId?: string): string | null {
    const devId = deviceId ?? this.socketToDeviceId.get(socketId);
    if (devId) {
      const ctrl = this.controllersByDeviceId.get(devId);
      if (ctrl?.playerName) {
        return ctrl.playerName;
      }
    }
    const resolvedPlayerId = playerId ?? this.getPlayerIdBySocket(socketId);
    if (resolvedPlayerId) {
      return this.playersById.get(resolvedPlayerId)?.name ?? null;
    }
    return null;
  }

  isHostDeviceId(deviceId?: string | null): boolean {
    return Boolean(deviceId && this.hostControllerId && this.hostControllerId === deviceId);
  }

  setHost(target: { deviceId?: string; playerId?: string }, isAuthorized: boolean): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Action réservée à l’administrateur ou à la TV.');
    }

    let matchedCtrl: InternalControllerState | null = null;
    if (target.deviceId) {
      const byDevice = this.controllersByDeviceId.get(target.deviceId);
      if (byDevice && byDevice.status === 'ready') {
        matchedCtrl = byDevice;
      }
    }
    if (!matchedCtrl && target.playerId) {
      for (const ctrl of this.controllersByDeviceId.values()) {
        if (ctrl.status === 'ready' && ctrl.playerId === target.playerId) {
          matchedCtrl = ctrl;
          break;
        }
      }
    }

    const candidatePlayerId = target.playerId ?? matchedCtrl?.playerId ?? null;
    const matchedPlayer = candidatePlayerId
      ? (this.playersById.get(candidatePlayerId) ?? null)
      : null;

    if (!matchedCtrl && !matchedPlayer) {
      throw new GameEngineError('HOST_TARGET_NOT_FOUND', 'Joueur cible introuvable ou non prêt.');
    }

    this.clearHostFailoverTimer();
    this.hostControllerId = matchedCtrl?.deviceId ?? null;
    this.hostPlayerId = matchedPlayer?.playerId ?? matchedCtrl?.playerId ?? null;
    this.onStateChange();
  }

  isSocketHost(socketId: string, deviceId?: string, playerId?: string): boolean {
    if (this.hostControllerId !== null) {
      const devId = deviceId ?? this.socketToDeviceId.get(socketId);
      if (!devId) {
        return false;
      }
      const ctrl = this.controllersByDeviceId.get(devId);
      return Boolean(ctrl && ctrl.status === 'ready' && ctrl.deviceId === this.hostControllerId);
    }
    return this.isPlayerHost(playerId ?? this.getPlayerIdBySocket(socketId) ?? undefined);
  }

  private isInMenuOrLobby(): boolean {
    return this.phase === 'HOME_MENU' || this.phase === 'LOBBY';
  }

  private toControllerSnapshot(ctrl: InternalControllerState): ControllerDevice {
    return {
      deviceId: ctrl.deviceId,
      controllerNumber: ctrl.controllerNumber,
      status: ctrl.status,
      isHost: ctrl.status === 'ready' && ctrl.deviceId === this.hostControllerId,
      label: ctrl.label,
      color: ctrl.color,
      playerId: ctrl.playerId,
      playerName: ctrl.playerName,
      avatarId: ctrl.avatarId,
      connectedAt: ctrl.connectedAt,
    };
  }

  private buildControllerSnapshots(): ControllerDevice[] {
    return Array.from(this.controllersByDeviceId.values())
      .sort((a, b) => a.controllerNumber - b.controllerNumber)
      .map((ctrl) => this.toControllerSnapshot(ctrl));
  }

  private getReadyControllersCount(): number {
    let count = 0;
    for (const ctrl of this.controllersByDeviceId.values()) {
      if (ctrl.status === 'ready') {
        count += 1;
      }
    }
    return count;
  }

  private resolveActorController(actor?: MenuActorContext): InternalControllerState | null {
    if (!actor) {
      return null;
    }
    const devId =
      actor.deviceId ?? (actor.socketId ? this.socketToDeviceId.get(actor.socketId) : undefined);
    if (!devId) {
      return null;
    }
    return this.controllersByDeviceId.get(devId) ?? null;
  }

  private isProfileActiveOnAnotherController(playerId: string, excludeDeviceId?: string): boolean {
    for (const ctrl of this.controllersByDeviceId.values()) {
      if (
        ctrl.deviceId !== excludeDeviceId &&
        ctrl.status === 'ready' &&
        ctrl.playerId === playerId
      ) {
        return true;
      }
    }
    return false;
  }

  private pickNextControllerNumber(): number {
    const used = new Set(
      Array.from(this.controllersByDeviceId.values(), (c) => c.controllerNumber),
    );
    let num = 1;
    while (used.has(num)) {
      num += 1;
    }
    return num;
  }

  registerController(socketId: string, payload: ControllerRegisterPayload): ControllerDevice {
    this.clearQrGraceTimer();
    if (payload.deviceId === this.hostControllerId) {
      this.clearHostFailoverTimer();
    }

    const existing = this.controllersByDeviceId.get(payload.deviceId);
    const candidatePlayerId = payload.rememberedPlayerId ?? existing?.playerId ?? null;
    const profile = candidatePlayerId ? getPlayerById(this.db, candidatePlayerId) : null;
    const isSeatedInActiveGame = Boolean(
      profile && !this.isInMenuOrLobby() && this.playersById.has(profile.id),
    );
    const nextStatus: ControllerStatus = isSeatedInActiveGame ? 'ready' : 'identifying';

    if (existing) {
      if (existing.socketId !== socketId) {
        this.socketToDeviceId.delete(existing.socketId);
      }
      existing.socketId = socketId;
      existing.playerId = profile?.id ?? null;
      existing.playerName = profile?.name ?? null;
      existing.avatarId = profile?.avatarId ?? null;
      existing.status = nextStatus;
      if (nextStatus === 'ready' && existing.readyAt === null) {
        existing.readyAt = Date.now();
      }
      existing.label =
        nextStatus === 'ready' && profile?.name
          ? profile.name
          : `Manette ${existing.controllerNumber}`;
      this.socketToDeviceId.set(socketId, existing.deviceId);
      if (isSeatedInActiveGame && profile) {
        const seatedPlayer = this.playersById.get(profile.id);
        if (seatedPlayer) {
          seatedPlayer.socketId = socketId;
          seatedPlayer.connected = true;
          this.resumeIfReconnected();
        }
      }
      this.onStateChange();
      return this.toControllerSnapshot(existing);
    }

    const controllerNumber = this.pickNextControllerNumber();
    const color = CONTROLLER_COLORS[(controllerNumber - 1) % CONTROLLER_COLORS.length] ?? '#00C2FF';
    const now = Date.now();
    const ctrl: InternalControllerState = {
      deviceId: payload.deviceId,
      socketId,
      controllerNumber,
      status: nextStatus,
      label: nextStatus === 'ready' && profile?.name ? profile.name : `Manette ${controllerNumber}`,
      color,
      playerId: profile?.id ?? null,
      playerName: profile?.name ?? null,
      avatarId: profile?.avatarId ?? null,
      connectedAt: now,
      readyAt: nextStatus === 'ready' ? now : null,
    };

    this.controllersByDeviceId.set(ctrl.deviceId, ctrl);
    this.socketToDeviceId.set(socketId, ctrl.deviceId);
    if (isSeatedInActiveGame && profile) {
      const seatedPlayer = this.playersById.get(profile.id);
      if (seatedPlayer) {
        seatedPlayer.socketId = socketId;
        seatedPlayer.connected = true;
        this.resumeIfReconnected();
      }
    }

    // IMPORTANT : ne jamais fermer qrModalOpen automatiquement dès la 1re connexion !
    this.onStateChange();
    return this.toControllerSnapshot(ctrl);
  }

  identifyController(socketId: string, payload: ControllerIdentifyPayload): ControllerDevice {
    this.clearQrGraceTimer();

    const validAvatarIds = new Set(DEFAULT_CHARACTERS.map((char) => char.id));
    if (payload.avatarId && !validAvatarIds.has(payload.avatarId)) {
      throw new GameEngineError('INVALID_AVATAR', 'Personnage inconnu.');
    }

    const profile = payload.playerId
      ? getPlayerById(this.db, payload.playerId)
      : createOrGetPlayer(this.db, {
          name: payload.name ?? '',
          avatarId: payload.avatarId,
        });

    if (!profile) {
      throw new GameEngineError('PLAYER_NOT_FOUND', 'Profil joueur introuvable.');
    }

    if (this.isProfileActiveOnAnotherController(profile.id, payload.deviceId)) {
      throw new GameEngineError(
        'PROFILE_IN_USE',
        'Ce profil est déjà utilisé sur un autre téléphone connecté.',
      );
    }

    if (
      payload.buzzerSoundId !== undefined &&
      payload.buzzerSoundId !== (profile.buzzerSoundId ?? null)
    ) {
      updatePlayerBuzzer(this.db, profile.id, payload.buzzerSoundId);
      profile.buzzerSoundId = payload.buzzerSoundId ?? undefined;
    }
    let finalAvatarId = this.resolveAvatarId(profile.avatarId);
    if (payload.avatarId && payload.avatarId !== profile.avatarId) {
      updatePlayerAvatar(this.db, profile.id, payload.avatarId);
      finalAvatarId = payload.avatarId;
      this.reigningChampion = getReigningChampion(this.db);
    }

    let ctrl = this.controllersByDeviceId.get(payload.deviceId);
    const previousPlayerId = ctrl?.playerId ?? null;

    if (ctrl) {
      if (ctrl.socketId !== socketId) {
        this.socketToDeviceId.delete(ctrl.socketId);
      }
      ctrl.socketId = socketId;
    } else {
      const controllerNumber = this.pickNextControllerNumber();
      const color =
        CONTROLLER_COLORS[(controllerNumber - 1) % CONTROLLER_COLORS.length] ?? '#00C2FF';
      const now = Date.now();
      ctrl = {
        deviceId: payload.deviceId,
        socketId,
        controllerNumber,
        status: 'ready',
        label: profile.name,
        color,
        playerId: profile.id,
        playerName: profile.name,
        avatarId: finalAvatarId,
        connectedAt: now,
        readyAt: now,
      };
      this.controllersByDeviceId.set(ctrl.deviceId, ctrl);
    }

    ctrl.status = 'ready';
    if (ctrl.readyAt === null) {
      ctrl.readyAt = Date.now();
    }
    ctrl.playerId = profile.id;
    ctrl.playerName = profile.name;
    ctrl.avatarId = finalAvatarId;
    ctrl.label = profile.name;
    this.socketToDeviceId.set(socketId, ctrl.deviceId);

    // Attribution automatique de l'hôte au 1er joueur validé (ready)
    if (this.hostControllerId === null || this.hostControllerId === ctrl.deviceId) {
      this.clearHostFailoverTimer();
      this.hostControllerId = ctrl.deviceId;
    }
    this.ensureHost();

    // Si le joueur était déjà assis en LOBBY et change d'avatar ou de profil
    if (this.phase === 'LOBBY') {
      if (previousPlayerId && previousPlayerId !== profile.id) {
        const oldSeated = this.playersById.get(previousPlayerId);
        if (oldSeated) {
          this.playersById.delete(previousPlayerId);
          this.tokenToPlayerId.delete(oldSeated.sessionToken);
          if (this.hostPlayerId === previousPlayerId) {
            this.hostPlayerId = null;
            this.ensureHost();
          }
        }
      }
      const seated = this.playersById.get(profile.id);
      if (seated) {
        seated.avatarId = finalAvatarId;
        seated.buzzerSoundId = profile.buzzerSoundId ?? defaultBuzzer(seated.seatIndex);
        seated.name = profile.name;
        seated.socketId = socketId;
        seated.connected = true;
        this.resumeIfReconnected();
        seated.podiumColor = ctrl.color;
      }
    }

    this.menuState.familyRevision += 1;
    // IMPORTANT : ne jamais fermer qrModalOpen automatiquement !
    this.onStateChange();
    return this.toControllerSnapshot(ctrl);
  }

  toggleQrModal(open?: boolean, actor?: MenuActorContext): void {
    if (!this.isInMenuOrLobby() || !this.isControllerHost(actor)) {
      return;
    }
    this.clearQrGraceTimer();
    const nextOpen = open !== undefined ? open : !this.menuState.qrModalOpen;
    this.menuState.qrModalOpen = nextOpen;
    this.onStateChange();
  }

  updateSettings(patch: AppSettingsPatch, actor?: MenuActorContext): AppSettings {
    if (actor && !this.isControllerHost(actor)) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut modifier les paramètres.');
    }
    this.settings = updateAppSettings(this.db, patch);
    this.menuState.settingsSavedAt = Date.now();
    if (!this.settings.autoOpenQrOnLaunch) {
      this.clearQrGraceTimer();
    }
    this.onStateChange();
    return this.settings;
  }

  enterLobby(actor?: MenuActorContext): void {
    if (this.phase !== 'HOME_MENU' || !this.isControllerHost(actor)) {
      return;
    }
    this.clearQrGraceTimer();
    this.phase = 'LOBBY';
    this.menuState.qrModalOpen = false;
    this.menuState.lobbyStep = 'SELECT_PRESET';
    this.menuState.lobbyFocusIndex = 0;
    this.onStateChange();
  }

  getActiveGameId(): string | null {
    return this.gameId;
  }

  private finalizePlaytestIfActive(status: 'FINISHED' | 'INTERRUPTED' | 'ABANDONED'): void {
    if (
      !this.playtestJournal ||
      !this.gameId ||
      !this.playtestJournal.isSessionActive(this.gameId)
    ) {
      return;
    }
    const ranked = this.buildPlayerSnapshots();
    const winner = [...ranked].sort((a, b) => a.rank - b.rank)[0] ?? null;
    const activePauseMs =
      this.pauseStartedAtMs !== null ? Math.max(0, Date.now() - this.pauseStartedAtMs) : 0;
    this.playtestJournal.finalizeSession({
      gameId: this.gameId,
      status,
      endedAtIso: new Date().toISOString(),
      players: ranked.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        avatarId: p.avatarId,
        seatIndex: p.seatIndex,
        podiumColor: p.podiumColor,
        score: p.score,
        rank: p.rank,
        correctCount: p.correctCount,
        totalAnswered: p.totalAnswered,
        avgResponseTimeMs: p.avgResponseTimeMs,
        attacksSent: this.playersById.get(p.playerId)?.attacksSent ?? 0,
        attacksReceived: this.playersById.get(p.playerId)?.attacksReceived ?? 0,
      })),
      winnerPlayerId: status === 'FINISHED' ? (winner?.playerId ?? null) : null,
      winnerName: status === 'FINISHED' ? (winner?.name ?? null) : null,
      awards: status === 'FINISHED' ? this.awards : [],
      questionsPlayed: this.askedQuestionIds.length,
      pauseCount: this.pauseCount,
      totalPauseMs: this.totalPauseMs + activePauseMs,
    });
  }

  returnToHomeMenu(actor?: MenuActorContext): void {
    if (actor && !this.isControllerHost(actor)) {
      return;
    }
    const menuStartMs = Date.now();
    const prevGameId = this.gameId;
    const wasPodium = this.phase === 'PODIUM_FINAL';
    const wasInMatch =
      this.gameId !== null &&
      this.phase !== 'HOME_MENU' &&
      this.phase !== 'LOBBY' &&
      this.phase !== 'PODIUM_FINAL';
    if (wasInMatch) {
      this.finalizePlaytestIfActive('ABANDONED');
    }
    const afterFinalizeMs = Date.now();
    this.clearTimers();
    this.clearQrGraceTimer();
    this.disposeRoundPlugins();
    this.phase = 'HOME_MENU';
    this.currentHostAudioCue = null;
    this.currentPlayerIntro = null;
    this.introPlayerIds = [];
    this.introStepIndex = 0;
    this.gameId = null;
    this.gameCode = null;
    this.gameStartedAt = null;
    this.persistedGameId = null;
    this.pauseCount = 0;
    this.totalPauseMs = 0;
    this.pauseStartedAtMs = null;
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.roundQuestions = [];
    this.askedQuestionIds = [];
    this.roundEventsLog = [];
    this.pendingAnswers.clear();
    this.answerOrderCounter = 0;
    this.currentReveal = null;
    this.currentActionPhase = null;
    this.questionsSinceLastFahh = 99;
    this.reactionSeed = 0;
    this.finalRankingOrder = null;
    this.awards = [];
    this.themeSelection = null;
    this.currentRoundTheme = null;
    this.usedThemesInMatch = [];
    this.themeChooserHistory = [];
    this.usedQuestionIdsInMatch.clear();
    this.waitingForReconnect = false;
    this.paused = false;
    this.pausedBy = null;
    this.remainingMsWhenPaused = null;
    this.pauseCount = 0;
    this.totalPauseMs = 0;
    this.pauseStartedAtMs = null;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = null;
    this.playersById.clear();
    this.tokenToPlayerId.clear();
    this.hostPlayerId = null;
    if (this.playtestJournal && wasPodium && prevGameId) {
      const sqliteMs = Math.max(0, afterFinalizeMs - menuStartMs);
      const serverMs = Math.max(0, Date.now() - menuStartMs);
      this.playtestJournal.recordMenuReturnTimings(prevGameId, {
        serverProcessingMs: serverMs,
        sqlitePersistMs: sqliteMs,
        stateBroadcastMs: 0,
      });
    }
    // Already refreshed immediately after persisting the final ranking.
    if (!wasPodium) this.reigningChampion = getReigningChampion(this.db);
    this.menuState.activeView = 'HOME';
    this.menuState.focusIndex = 0;
    this.menuState.lobbyStep = 'SELECT_PRESET';
    this.menuState.lobbyFocusIndex = 0;
    this.menuState.qrModalOpen = false;
    this.onStateChange();
  }

  selectMenuView(payload: MenuSelectViewPayload, actor?: MenuActorContext): void {
    if (!this.isControllerHost(actor)) {
      return;
    }

    if (payload.returnHome) {
      this.returnToHomeMenu(actor);
      return;
    }
    if (payload.enterLobby) {
      this.enterLobby(actor);
      return;
    }
    if (payload.openCustomRounds) {
      if (this.phase === 'LOBBY') {
        this.applyPreset('custom');
      }
      return;
    }
    if (
      payload.toggleCustomRound &&
      this.phase === 'LOBBY' &&
      this.menuState.lobbyStep === 'CUSTOM_ROUNDS'
    ) {
      this.toggleCustomRoundSelection(payload.toggleCustomRound);
      return;
    }
    if (
      payload.confirmCustomRounds &&
      this.phase === 'LOBBY' &&
      this.menuState.lobbyStep === 'CUSTOM_ROUNDS'
    ) {
      this.confirmCustomRoundsSelection();
      return;
    }

    if (this.phase === 'HOME_MENU') {
      if (payload.view) {
        this.menuState.activeView = payload.view;
        this.menuState.focusIndex = payload.focusIndex ?? 0;
      } else if (payload.focusIndex !== undefined) {
        this.menuState.focusIndex = payload.focusIndex;
      }
      this.onStateChange();
    }
  }

  private clampCycle(index: number, delta: number, count: number): number {
    if (count <= 0) {
      return 0;
    }
    return (((index + delta) % count) + count) % count;
  }

  private adjustSettingByRow(rowIndex: number, delta: number, actor?: MenuActorContext): void {
    if (rowIndex === 0) {
      this.updateSettings({ autoOpenQrOnLaunch: !this.settings.autoOpenQrOnLaunch }, actor);
    } else if (rowIndex === 1) {
      const next = Math.max(
        0,
        Math.min(1, Math.round((this.settings.hostVolume + delta * 0.1) * 10) / 10),
      );
      this.updateSettings({ hostVolume: next }, actor);
    } else if (rowIndex === 2) {
      const next = Math.max(
        0,
        Math.min(1, Math.round((this.settings.musicVolume + delta * 0.1) * 10) / 10),
      );
      this.updateSettings({ musicVolume: next }, actor);
    } else if (rowIndex === 3) {
      const next = Math.max(
        0,
        Math.min(1, Math.round((this.settings.sfxVolume + delta * 0.1) * 10) / 10),
      );
      this.updateSettings({ sfxVolume: next }, actor);
    } else if (rowIndex === 4) {
      this.updateSettings({ muted: !this.settings.muted }, actor);
    }
  }

  private detectPresetId(config: GameConfig): GamePresetId | null {
    const match = GAME_PRESETS.find(
      (preset) =>
        preset.soloTestMode === config.soloTestMode &&
        preset.rounds.length === config.rounds.length &&
        preset.rounds.every((expected, idx) => {
          const actual = config.rounds[idx];
          return (
            actual !== undefined &&
            actual.roundTypeId === expected.roundTypeId &&
            actual.questionCount === expected.questionCount &&
            actual.timeLimitSec === expected.timeLimitSec
          );
        }),
    );
    return match?.id ?? null;
  }

  private returnToLobbyPresetSelection(): void {
    this.playersById.clear();
    this.tokenToPlayerId.clear();
    this.hostPlayerId = null;
    this.menuState.lobbyStep = 'SELECT_PRESET';
    const currentIdx = GAME_PRESETS.findIndex((p) => p.id === this.menuState.selectedPresetId);
    this.menuState.lobbyFocusIndex = currentIdx >= 0 ? currentIdx : 0;
    this.onStateChange();
  }

  private getSelectableCustomRounds() {
    return this.roundRegistry.listDefinitions().filter((r) => r.id !== 'classic');
  }

  private toggleCustomRoundSelection(roundId: RoundTypeId): void {
    if (!this.roundRegistry.has(roundId) || roundId === 'classic') {
      return;
    }
    const current = [...this.menuState.customRoundIds];
    const idx = current.indexOf(roundId);
    if (idx >= 0) {
      if (current.length <= 1) {
        return;
      }
      current.splice(idx, 1);
    } else {
      current.push(roundId);
    }
    // Conserve toujours Sprint Final en dernière position si sélectionné
    const hasFinal = current.includes('final-countdown');
    const ordered: RoundTypeId[] = current.filter((id) => id !== 'final-countdown');
    if (hasFinal) {
      ordered.push('final-countdown');
    }
    this.menuState.customRoundIds = ordered;
    this.onStateChange();
  }

  private confirmCustomRoundsSelection(): void {
    const validIds = this.menuState.customRoundIds.filter((id) => this.roundRegistry.has(id));
    const fallbackDef =
      this.roundRegistry.get('point-builder')?.definition ??
      this.roundRegistry.listDefinitions()[0];
    const rounds: LobbyRoundConfig[] =
      validIds.length > 0
        ? validIds.map((id) => {
            const def = this.roundRegistry.get(id)?.definition;
            return {
              roundTypeId: id,
              questionCount: def?.defaultQuestionCount ?? 6,
              timeLimitSec: def?.defaultTimeLimitSec ?? 15,
            };
          })
        : fallbackDef
          ? [
              {
                roundTypeId: fallbackDef.id,
                questionCount: fallbackDef.defaultQuestionCount,
                timeLimitSec: fallbackDef.defaultTimeLimitSec,
              },
            ]
          : [];
    this.config = {
      rounds,
      soloTestMode: false,
      selectedCategories: this.config.selectedCategories,
    };
    this.menuState.selectedPresetId = 'custom';
    this.menuState.lobbyStep = 'SEATING';
    this.menuState.lobbyFocusIndex = 0;
    this.onStateChange();
  }

  private applyPreset(presetId: GamePresetId): void {
    if (presetId === 'custom') {
      this.menuState.selectedPresetId = 'custom';
      this.menuState.lobbyStep = 'CUSTOM_ROUNDS';
      this.menuState.lobbyFocusIndex = 0;
      this.onStateChange();
      return;
    }
    const preset = GAME_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    const presetRounds = preset.rounds
      .filter((round) => this.roundRegistry.has(round.roundTypeId))
      .map((round) => ({ ...round }));
    const firstRound = this.roundRegistry.listDefinitions()[0];

    this.config = {
      rounds:
        presetRounds.length > 0
          ? presetRounds
          : firstRound
            ? [
                {
                  roundTypeId: firstRound.id,
                  questionCount: firstRound.defaultQuestionCount,
                  timeLimitSec: firstRound.defaultTimeLimitSec,
                },
              ]
            : preset.rounds.map((round) => ({ ...round })),
      soloTestMode: preset.soloTestMode,
      selectedCategories: this.config.selectedCategories,
    };
    this.menuState.selectedPresetId = preset.id;
    this.menuState.lobbyStep = 'SEATING';
    this.menuState.lobbyFocusIndex = 0;
    this.onStateChange();
  }

  navigateMenu(
    direction: MenuNavDirection,
    actor?: MenuActorContext,
    onPlayerSeated?: (session: PlayerSessionPayload) => void,
  ): boolean {
    if (!this.isControllerHost(actor)) {
      return false;
    }

    const now = Date.now();
    if (now - this.lastMenuNavAt < this.timings.menuNavThrottleMs) {
      return false;
    }
    this.lastMenuNavAt = now;

    const actorCtrl = this.resolveActorController(actor);

    // Si le modal QR est ouvert : fermeture par bouton Retour uniquement (dès >= 1 manette ready ou TV)
    if (this.menuState.qrModalOpen) {
      if (direction === 'back' && (this.getReadyControllersCount() > 0 || actor?.isTv)) {
        this.menuState.qrModalOpen = false;
        this.onStateChange();
        return true;
      }
      return false;
    }

    // PODIUM_FINAL : Rejouer (0) / Menu principal (1)
    if (this.phase === 'PODIUM_FINAL') {
      if (direction === 'back') {
        this.returnToHomeMenu(actor);
        return true;
      }
      if (
        direction === 'up' ||
        direction === 'left' ||
        direction === 'down' ||
        direction === 'right'
      ) {
        this.menuState.focusIndex = this.menuState.focusIndex === 0 ? 1 : 0;
        this.onStateChange();
        return true;
      }
      if (direction === 'ok') {
        if (this.menuState.focusIndex === 0) {
          this.resetToLobby(true);
        } else {
          this.returnToHomeMenu(actor);
        }
        return true;
      }
      return false;
    }

    // LOBBY en 2 étapes : 1) SELECT_PRESET (choix du type de partie), 2) SEATING (montée sur le plateau)
    if (this.phase === 'LOBBY') {
      if (this.menuState.lobbyStep === 'SELECT_PRESET') {
        if (direction === 'back') {
          this.returnToHomeMenu(actor);
          return true;
        }
        const presetCount = GAME_PRESETS.length;
        if (direction === 'up' || direction === 'left') {
          this.menuState.lobbyFocusIndex = this.clampCycle(
            this.menuState.lobbyFocusIndex,
            -1,
            presetCount,
          );
          this.onStateChange();
          return true;
        }
        if (direction === 'down' || direction === 'right') {
          this.menuState.lobbyFocusIndex = this.clampCycle(
            this.menuState.lobbyFocusIndex,
            1,
            presetCount,
          );
          this.onStateChange();
          return true;
        }
        if (direction === 'ok') {
          const preset = GAME_PRESETS[this.menuState.lobbyFocusIndex] ?? GAME_PRESETS[0];
          if (preset) {
            this.applyPreset(preset.id);
            return true;
          }
        }
        return false;
      }

      if (this.menuState.lobbyStep === 'CUSTOM_ROUNDS') {
        const selectable = this.getSelectableCustomRounds();
        const totalItems = selectable.length + 1; // +1 bouton "Valider"
        if (direction === 'back') {
          this.returnToLobbyPresetSelection();
          return true;
        }
        if (direction === 'up' || direction === 'left') {
          this.menuState.lobbyFocusIndex = this.clampCycle(
            this.menuState.lobbyFocusIndex,
            -1,
            totalItems,
          );
          this.onStateChange();
          return true;
        }
        if (direction === 'down' || direction === 'right') {
          this.menuState.lobbyFocusIndex = this.clampCycle(
            this.menuState.lobbyFocusIndex,
            1,
            totalItems,
          );
          this.onStateChange();
          return true;
        }
        if (direction === 'ok') {
          const picked = selectable[this.menuState.lobbyFocusIndex];
          if (picked) {
            this.toggleCustomRoundSelection(picked.id);
            return true;
          }
          this.confirmCustomRoundsSelection();
          return true;
        }
        return false;
      }

      if (!actor?.isTv) {
        if (!actorCtrl || actorCtrl.status !== 'ready' || !actorCtrl.playerId) {
          return false;
        }
        const isSeated = this.playersById.has(actorCtrl.playerId);
        if (!isSeated) {
          if (direction === 'ok') {
            const session = this.joinPlayer(actor?.socketId ?? actorCtrl.socketId, {
              playerId: actorCtrl.playerId,
              avatarId: actorCtrl.avatarId ?? undefined,
            });
            onPlayerSeated?.(session);
            return true;
          }
          if (direction === 'back') {
            this.returnToLobbyPresetSelection();
            return true;
          }
          return false;
        }
      }

      if (direction === 'back') {
        if (!actor?.isTv && actorCtrl?.playerId && this.playersById.has(actorCtrl.playerId)) {
          this.leavePlayer(actor?.socketId ?? actorCtrl.socketId);
          return true;
        }
        this.returnToLobbyPresetSelection();
        return true;
      }
      if (direction === 'ok') {
        this.startGame(true);
        return true;
      }
      return false;
    }

    if (this.phase !== 'HOME_MENU') {
      return false;
    }

    const view = this.menuState.activeView;

    if (view === 'HOME') {
      const count = HOME_MENU_ITEMS.length;
      if (direction === 'up' || direction === 'left') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, -1, count);
      } else if (direction === 'down' || direction === 'right') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, 1, count);
      } else if (direction === 'ok') {
        const item = HOME_MENU_ITEMS[this.menuState.focusIndex] ?? 'play';
        if (item === 'play') {
          this.enterLobby(actor);
          return true;
        }
        if (item === 'family') {
          this.menuState.activeView = 'FAMILY';
          this.menuState.focusIndex = 0;
        } else if (item === 'trophies') {
          this.menuState.activeView = 'TROPHIES';
          this.menuState.focusIndex = 0;
        } else if (item === 'pair') {
          this.menuState.qrModalOpen = true;
        } else if (item === 'settings') {
          this.menuState.activeView = 'SETTINGS';
          this.menuState.focusIndex = 0;
        }
      }
      this.onStateChange();
      return true;
    }

    if (view === 'SETTINGS') {
      if (direction === 'back') {
        this.menuState.activeView = 'HOME';
        this.menuState.focusIndex = HOME_MENU_ITEMS.indexOf('settings');
        this.onStateChange();
        return true;
      }
      if (direction === 'up') {
        this.menuState.focusIndex = this.clampCycle(
          this.menuState.focusIndex,
          -1,
          SETTINGS_ROW_COUNT,
        );
        this.onStateChange();
        return true;
      }
      if (direction === 'down') {
        this.menuState.focusIndex = this.clampCycle(
          this.menuState.focusIndex,
          1,
          SETTINGS_ROW_COUNT,
        );
        this.onStateChange();
        return true;
      }
      if (direction === 'left' || direction === 'right') {
        const delta = direction === 'right' ? 1 : -1;
        if (this.menuState.focusIndex < 5) {
          this.adjustSettingByRow(this.menuState.focusIndex, delta, actor);
          return true;
        }
      }
      if (direction === 'ok') {
        this.adjustSettingByRow(this.menuState.focusIndex, 1, actor);
        return true;
      }
      return false;
    }

    if (view === 'FAMILY') {
      const profiles = listPlayers(this.db);
      const totalRows = Math.max(1, profiles.length);
      if (direction === 'back') {
        this.menuState.activeView = 'HOME';
        this.menuState.focusIndex = HOME_MENU_ITEMS.indexOf('family');
        this.onStateChange();
        return true;
      }
      if (direction === 'up') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, -1, totalRows);
        this.onStateChange();
        return true;
      }
      if (direction === 'down') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, 1, totalRows);
        this.onStateChange();
        return true;
      }
      if (direction === 'left' || direction === 'right') {
        const profile = profiles[this.menuState.focusIndex];
        if (profile) {
          const curIdx = DEFAULT_CHARACTERS.findIndex((c) => c.id === profile.avatarId);
          const nextIdx = this.clampCycle(
            curIdx === -1 ? 0 : curIdx,
            direction === 'right' ? 1 : -1,
            DEFAULT_CHARACTERS.length,
          );
          const nextChar = DEFAULT_CHARACTERS[nextIdx];
          if (nextChar) {
            this.updateFamilyProfileAvatar(profile.id, nextChar.id);
          }
          return true;
        }
      }
      return false;
    }

    if (view === 'TROPHIES') {
      const lb = getLeaderboard(this.db);
      const count = Math.max(1, lb.length);
      if (direction === 'back') {
        this.menuState.activeView = 'HOME';
        this.menuState.focusIndex = HOME_MENU_ITEMS.indexOf('trophies');
        this.onStateChange();
        return true;
      }
      if (direction === 'up') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, -1, count);
        this.onStateChange();
        return true;
      }
      if (direction === 'down') {
        this.menuState.focusIndex = this.clampCycle(this.menuState.focusIndex, 1, count);
        this.onStateChange();
        return true;
      }
    }

    return false;
  }

  deleteFamilyProfile(playerId: string): boolean {
    if (this.isProfileActiveOnAnotherController(playerId) || this.playersById.has(playerId)) {
      throw new GameEngineError(
        'PROFILE_IN_USE',
        'Impossible de supprimer un profil actuellement connecté.',
      );
    }
    const deleted = deletePlayer(this.db, playerId);
    if (deleted) {
      this.reigningChampion = getReigningChampion(this.db);
      this.menuState.familyRevision += 1;
      this.onStateChange();
    }
    return deleted;
  }

  updateFamilyProfileAvatar(playerId: string, avatarId: string): void {
    const validIds = new Set(DEFAULT_CHARACTERS.map((char) => char.id));
    if (!validIds.has(avatarId)) {
      throw new GameEngineError('INVALID_AVATAR', 'Personnage inconnu.');
    }
    updatePlayerAvatar(this.db, playerId, avatarId);
    for (const ctrl of this.controllersByDeviceId.values()) {
      if (ctrl.playerId === playerId) {
        ctrl.avatarId = avatarId;
      }
    }
    const seated = this.playersById.get(playerId);
    if (seated && this.phase === 'LOBBY') {
      seated.avatarId = avatarId;
    }
    this.reigningChampion = getReigningChampion(this.db);
    this.menuState.familyRevision += 1;
    this.onStateChange();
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

    if (sessionToken) {
      const tokenPlayerId = this.tokenToPlayerId.get(sessionToken);
      if (tokenPlayerId) {
        const player = this.playersById.get(tokenPlayerId);
        if (player) {
          player.socketId = socketId;
          player.connected = true;
          this.resumeIfReconnected();
          return player.playerId;
        }
        this.tokenToPlayerId.delete(sessionToken);
      }
    }

    const devId = this.socketToDeviceId.get(socketId);
    const ctrl = devId ? this.controllersByDeviceId.get(devId) : undefined;
    if (ctrl?.status === 'ready' && ctrl.playerId) {
      const seated = this.playersById.get(ctrl.playerId);
      if (seated) {
        seated.socketId = socketId;
        seated.connected = true;
        this.resumeIfReconnected();
        return seated.playerId;
      }
    }

    return null;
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

  private resolveAvatarId(preferredAvatarId?: string): string {
    const validIds = new Set(DEFAULT_CHARACTERS.map((char) => char.id));
    if (preferredAvatarId && validIds.has(preferredAvatarId)) {
      return preferredAvatarId;
    }
    return DEFAULT_CHARACTERS[0]?.id ?? 'char-1';
  }

  private computeIsPlayerHost(playerId: string): boolean {
    if (this.hostControllerId !== null) {
      const hostCtrl = this.controllersByDeviceId.get(this.hostControllerId);
      return Boolean(hostCtrl && hostCtrl.status === 'ready' && playerId === hostCtrl.playerId);
    }
    return this.hostPlayerId === playerId;
  }

  private ensureHost(): void {
    if (this.hostControllerId !== null) {
      const hostCtrl = this.controllersByDeviceId.get(this.hostControllerId);
      if (hostCtrl && hostCtrl.status === 'ready' && hostCtrl.playerId) {
        this.hostPlayerId = this.playersById.has(hostCtrl.playerId) ? hostCtrl.playerId : null;
      } else {
        this.hostPlayerId = null;
      }
      return;
    }
    if (this.hostPlayerId && this.playersById.has(this.hostPlayerId)) {
      return;
    }
    const sorted = this.getSortedPlayersBySeat();
    this.hostPlayerId = sorted[0]?.playerId ?? null;
  }

  toggleLobbySeat(
    socketId: string,
    payload: LobbyToggleSeatPayload,
  ): { seated: boolean; session: PlayerSessionPayload | null } {
    if (this.phase !== 'LOBBY') {
      throw new GameEngineError(
        'INVALID_PHASE',
        'Vous ne pouvez rejoindre un pupitre que dans le salon.',
      );
    }

    if (this.menuState.lobbyStep !== 'SEATING') {
      throw new GameEngineError('PRESET_NOT_SELECTED', 'L’hôte choisit d’abord le type de partie.');
    }

    const devId = payload.deviceId ?? this.socketToDeviceId.get(socketId);
    const ctrl = devId ? this.controllersByDeviceId.get(devId) : undefined;
    if (!ctrl || ctrl.status !== 'ready' || !ctrl.playerId) {
      throw new GameEngineError('NOT_IDENTIFIED', 'Validez d’abord votre profil.');
    }

    const currentlySeated = this.playersById.has(ctrl.playerId);
    const wantSeated = payload.seated !== undefined ? payload.seated : !currentlySeated;

    if (wantSeated && !currentlySeated) {
      const session = this.joinPlayer(socketId, {
        playerId: ctrl.playerId,
        avatarId: ctrl.avatarId ?? undefined,
      });
      return { seated: true, session };
    }

    if (!wantSeated && currentlySeated) {
      const existing = this.playersById.get(ctrl.playerId);
      if (existing) {
        this.playersById.delete(ctrl.playerId);
        this.tokenToPlayerId.delete(existing.sessionToken);
        if (this.hostPlayerId === ctrl.playerId) {
          this.hostPlayerId = null;
          this.ensureHost();
        }
        this.onStateChange();
      }
      return { seated: false, session: null };
    }

    return { seated: currentlySeated, session: null };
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
      this.resumeIfReconnected();
      this.onStateChange();
      return {
        sessionToken: existing.sessionToken,
        playerId: existing.playerId,
        name: existing.name,
        avatarId: existing.avatarId,
        isHost: this.computeIsPlayerHost(existing.playerId),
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

    const avatarId = this.resolveAvatarId(payload.avatarId ?? profile.avatarId);
    const seatIndex = this.findNextFreeSeat();
    const sessionToken = crypto.randomUUID();
    const deviceId = this.socketToDeviceId.get(socketId);
    const ctrl = deviceId ? this.controllersByDeviceId.get(deviceId) : undefined;
    const podiumColor =
      ctrl?.color ?? CONTROLLER_COLORS[seatIndex % CONTROLLER_COLORS.length] ?? '#00C2FF';

    const state: InternalPlayerState = {
      buzzerSoundId: profile.buzzerSoundId ?? defaultBuzzer(seatIndex),
      playerId: profile.id,
      sessionToken,
      socketId,
      name: profile.name,
      avatarId,
      seatIndex,
      podiumColor,
      connected: true,
      score: 0,
      previousScore: 0,
      previousRank: 1,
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
      tempEffect: null,
    };

    this.playersById.set(profile.id, state);
    this.tokenToPlayerId.set(sessionToken, profile.id);
    this.ensureHost();

    // Synchronise la manette connectée avec ce joueur
    if (ctrl) {
      ctrl.status = 'ready';
      ctrl.playerId = profile.id;
      ctrl.playerName = profile.name;
      ctrl.avatarId = avatarId;
      ctrl.label = profile.name;
    }

    this.onStateChange();
    return {
      sessionToken,
      playerId: state.playerId,
      name: state.name,
      avatarId: state.avatarId,
      isHost: this.computeIsPlayerHost(state.playerId),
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
    this.playtestJournal?.recordReconnect(this.gameId, player.playerId, player.name);
    this.resumeIfReconnected();
    const deviceId = this.socketToDeviceId.get(socketId);
    if (deviceId) {
      const ctrl = this.controllersByDeviceId.get(deviceId);
      if (ctrl) {
        ctrl.status = 'ready';
        ctrl.playerId = player.playerId;
        ctrl.playerName = player.name;
        ctrl.avatarId = player.avatarId;
        ctrl.label = player.name;
        player.podiumColor = ctrl.color;
      }
    }
    this.onStateChange();

    return {
      sessionToken: player.sessionToken,
      playerId: player.playerId,
      name: player.name,
      avatarId: player.avatarId,
      isHost: this.computeIsPlayerHost(player.playerId),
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
      this.pauseForDisconnect();
    }

    this.onStateChange();
  }

  private pauseForDisconnect(): void {
    if (this.paused || !['QUESTION_READING', 'ANSWERING', 'ACTION_PHASE'].includes(this.phase))
      return;
    this.waitingForReconnect = true;
    this.handleHostControl('pause', true);
  }
  private resumeIfReconnected(): void {
    if (
      this.waitingForReconnect &&
      [...this.playersById.values()].every((player) => player.connected)
    )
      this.handleHostControl('resume', true);
  }
  handleDisconnect(socketId: string): void {
    let changed = false;

    const deviceId = this.socketToDeviceId.get(socketId);
    if (deviceId) {
      this.socketToDeviceId.delete(socketId);
      const ctrl = this.controllersByDeviceId.get(deviceId);
      if (ctrl && ctrl.socketId === socketId) {
        this.controllersByDeviceId.delete(deviceId);
        changed = true;

        // Transfert automatique d'hôte après délai de grâce de 3s
        if (deviceId === this.hostControllerId && !this.hostFailoverTimer) {
          this.hostFailoverTimer = setTimeout(() => {
            this.hostFailoverTimer = null;
            if (!this.hostControllerId || !this.controllersByDeviceId.has(this.hostControllerId)) {
              this.promoteNextHostController();
              this.onStateChange();
            }
          }, this.timings.hostDisconnectGraceMs);
        }
      }
    }

    const playerId = this.getPlayerIdBySocket(socketId);
    if (playerId) {
      const player = this.playersById.get(playerId);
      if (player) {
        player.socketId = null;
        player.connected = false;
        this.playtestJournal?.recordDisconnect(
          this.gameId,
          player.playerId,
          player.name,
          'socket_disconnect',
        );
        this.pauseForDisconnect();
        changed = true;
      }
    }

    // Délai de grâce de 3s dans les menus uniquement si la dernière manette se déconnecte
    if (
      this.controllersByDeviceId.size === 0 &&
      this.settings.autoOpenQrOnLaunch &&
      this.isInMenuOrLobby() &&
      !this.qrGraceTimer
    ) {
      this.qrGraceTimer = setTimeout(() => {
        this.qrGraceTimer = null;
        if (
          this.controllersByDeviceId.size === 0 &&
          this.settings.autoOpenQrOnLaunch &&
          this.isInMenuOrLobby()
        ) {
          this.menuState.qrModalOpen = true;
          this.onStateChange();
        }
      }, this.timings.qrDisconnectGraceMs);
    }

    if (changed) {
      this.onStateChange();
    }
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

    player.avatarId = avatarId;
    updatePlayerAvatar(this.db, playerId, avatarId);
    for (const ctrl of this.controllersByDeviceId.values()) {
      if (ctrl.playerId === playerId) {
        ctrl.avatarId = avatarId;
      }
    }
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

    const matchedPreset = this.detectPresetId(config);
    this.config = config;
    this.menuState.selectedPresetId = matchedPreset;
    if (this.menuState.lobbyStep === 'SELECT_PRESET' && config.rounds.length > 0) {
      this.menuState.lobbyStep = 'SEATING';
      this.menuState.lobbyFocusIndex = 0;
    }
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

    const hasAnyQuestions =
      selectQuestionsForMatch(this.db, 1, this.config.selectedCategories).length > 0;

    if (!hasAnyQuestions) {
      throw new GameEngineError('NO_QUESTIONS', 'Aucune question disponible en base SQLite.');
    }

    this.roundQuestions = this.config.rounds.map(() => []);
    this.gameId = crypto.randomUUID();
    this.gameCode = generateGameCode();
    this.gameStartedAt = new Date().toISOString();
    this.persistedGameId = null;
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.askedQuestionIds = [];
    this.roundEventsLog = [];
    this.pendingAnswers.clear();
    this.answerOrderCounter = 0;
    this.currentReveal = null;
    this.currentActionPhase = null;
    this.currentHostAudioCue = null;
    this.currentPlayerIntro = null;
    this.introPlayerIds = [];
    this.introStepIndex = 0;
    this.hostCommentary?.resetMatchMemory();
    this.questionsSinceLastFahh = 99;
    this.reactionSeed = 0;
    this.finalRankingOrder = null;
    this.awards = [];
    this.themeSelection = null;
    this.currentRoundTheme = null;
    this.usedThemesInMatch = [];
    this.themeChooserHistory = [];
    this.usedQuestionIdsInMatch.clear();
    this.waitingForReconnect = false;
    this.paused = false;
    this.pausedBy = null;
    this.remainingMsWhenPaused = null;
    this.pauseCount = 0;
    this.totalPauseMs = 0;
    this.pauseStartedAtMs = null;

    if (this.playtestJournal && this.settings.playtestJournalEnabled && this.gameId) {
      const tvState = this.getTvDisplayState?.();
      this.playtestJournal.startSession({
        gameId: this.gameId,
        code: this.gameCode ?? 'BUZZ',
        presetId: this.menuState.selectedPresetId,
        config: this.config,
        startedAtIso: this.gameStartedAt ?? new Date().toISOString(),
        players: this.buildPlayerSnapshots().map((p) => ({
          playerId: p.playerId,
          name: p.name,
          avatarId: p.avatarId,
          seatIndex: p.seatIndex,
          podiumColor: p.podiumColor,
          score: p.score,
          rank: p.rank,
          correctCount: p.correctCount,
          totalAnswered: p.totalAnswered,
          avgResponseTimeMs: p.avgResponseTimeMs,
          attacksSent: 0,
          attacksReceived: 0,
        })),
        tvQuality: tvState?.quality ?? null,
        tvStage3dEnabled: tvState ? tvState.stage3dEnabled : null,
      });
    }

    for (const player of this.playersById.values()) {
      player.score = 0;
      player.previousScore = 0;
      player.previousRank = 1;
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
      player.tempEffect = null;
    }

    if (this.enablePlayerIntro && this.hostCommentary) {
      this.enterPlayerIntro();
    } else {
      this.enterRoundIntro();
    }
  }

  private computeDurationWithHostCue(baseMs: number, cue: HostAudioCue | null): number {
    if (cue && cue.totalDurationMs > 0) {
      return Math.max(baseMs, cue.totalDurationMs + this.timings.hostCueTailBufferMs);
    }
    return baseMs;
  }

  private enterPlayerIntro(): void {
    this.introPlayerIds = this.getSortedPlayersBySeat().map((p) => p.playerId);
    this.introStepIndex = 0;
    this.presentCurrentIntroStep();
  }

  private presentCurrentIntroStep(): void {
    if (!this.hostCommentary) {
      this.currentPlayerIntro = null;
      this.currentHostAudioCue = null;
      this.enterRoundIntro();
      return;
    }

    const totalSteps = 1 + this.introPlayerIds.length;
    if (this.introStepIndex === 0) {
      const cue = this.hostCommentary.buildWelcomeCue();
      this.currentPlayerIntro = {
        stepIndex: 0,
        totalSteps,
        currentPlayerId: null,
        currentPlayerName: null,
        currentPlayerAvatarId: null,
        archetypeLabel: null,
        statHighlights: [],
      };
      this.currentHostAudioCue = cue;
      this.phase = 'PLAYER_INTRO';
      this.phaseStartedAt = Date.now();
      const durationMs = this.computeDurationWithHostCue(this.timings.playerIntroStepMinMs, cue);
      this.schedulePhaseAdvance(durationMs, () => this.advancePlayerIntroStep());
      this.onStateChange();
      return;
    }

    const playerId = this.introPlayerIds[this.introStepIndex - 1];
    if (!playerId) {
      this.currentPlayerIntro = null;
      this.currentHostAudioCue = null;
      this.enterRoundIntro();
      return;
    }

    const profile = getPlayerById(this.db, playerId);
    const inGame = this.playersById.get(playerId);
    if (!profile && !inGame) {
      this.introStepIndex += 1;
      this.presentCurrentIntroStep();
      return;
    }

    const effectiveProfile = profile ?? {
      id: playerId,
      name: inGame?.name ?? 'Joueur',
      avatarId: inGame?.avatarId ?? 'char-1',
      stats: {
        gamesPlayed: 0,
        wins: 0,
        correctAnswers: 0,
        totalAnswers: 0,
        avgResponseTimeMs: 0,
        attacksSent: 0,
        attacksReceived: 0,
        categoryStats: {},
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const isReigningChampion = Boolean(
      this.reigningChampion && this.reigningChampion.playerId === effectiveProfile.id,
    );
    const intro = this.hostCommentary.buildPlayerIntroCue(
      effectiveProfile,
      isReigningChampion,
      inGame?.avatarId,
    );
    this.currentPlayerIntro = {
      stepIndex: this.introStepIndex,
      totalSteps,
      currentPlayerId: effectiveProfile.id,
      currentPlayerName: effectiveProfile.name,
      currentPlayerAvatarId: inGame?.avatarId ?? effectiveProfile.avatarId,
      archetypeLabel: intro?.archetypeLabel ?? null,
      statHighlights: intro?.statHighlights ?? [],
    };
    this.currentHostAudioCue = intro?.cue ?? null;
    if (this.playtestJournal && this.gameId && intro?.cue) {
      this.playtestJournal.recordHostCueSelected(this.gameId, intro.cue, {
        context: 'player_intro',
        roundIndex: this.roundIndex,
        targetPlayerName: effectiveProfile.name,
      });
    }
    this.phase = 'PLAYER_INTRO';
    this.phaseStartedAt = Date.now();
    const durationMs = this.computeDurationWithHostCue(
      this.timings.playerIntroStepMinMs,
      this.currentHostAudioCue,
    );
    this.schedulePhaseAdvance(durationMs, () => this.advancePlayerIntroStep());
    this.onStateChange();
  }

  private advancePlayerIntroStep(): void {
    this.introStepIndex += 1;
    if (this.introStepIndex > this.introPlayerIds.length) {
      this.currentPlayerIntro = null;
      this.currentHostAudioCue = null;
      this.enterRoundIntro();
      return;
    }
    this.presentCurrentIntroStep();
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
    const initialRanks = this.computeRanksMap();
    this.roundStart.clear();
    for (const p of this.playersById.values())
      this.roundStart.set(p.playerId, { score: p.score, rank: initialRanks.get(p.playerId) ?? 1 });
    this.stageSequence = {
      variant: 'intro',
      durationMs: this.timings.roundIntroMs,
      cueOffsetMs: 0,
    };
    plugin?.onRoundStart?.(this.buildRuntimeContext());

    this.phase = 'ROUND_INTRO';
    this.questionIndex = 0;
    if (this.playtestJournal && this.gameId) {
      const rState = plugin?.getPublicRoundState?.();
      const initialAltitudesMs =
        rState?.kind === 'final-countdown'
          ? rState.towers.map((t) => ({ playerId: t.playerId, altitudeMs: t.altitudeMs }))
          : undefined;
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `round_started-${this.roundIndex}`,
        eventType: 'round_started',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        payload: {
          questionCount: roundConfig.questionCount,
          timeLimitSec: roundConfig.timeLimitSec,
          ...(initialAltitudesMs ? { initialAltitudesMs } : {}),
        },
      });
    }
    this.pendingAnswers.clear();
    this.currentReveal = null;
    this.currentHostAudioCue = null;
    this.currentPlayerIntro = null;
    this.themeSelection = null;
    this.currentRoundTheme = null;
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(this.timings.roundIntroMs, () => this.enterThemeSelect());
    this.onStateChange();
  }

  private pickThemeChooser(): InternalPlayerState | null {
    const seated = this.getSortedPlayersBySeat();
    if (seated.length === 0) {
      return null;
    }
    const connected = seated.filter((p) => p.connected);
    const basePool = connected.length > 0 ? connected : seated;
    const freshPool = basePool.filter((p) => !this.themeChooserHistory.includes(p.playerId));
    const candidates = freshPool.length > 0 ? freshPool : basePool;
    const chosen =
      candidates[Math.floor(Math.random() * candidates.length)] ?? candidates[0] ?? null;
    if (chosen && !this.themeChooserHistory.includes(chosen.playerId)) {
      this.themeChooserHistory.push(chosen.playerId);
    }
    return chosen;
  }

  private enterThemeSelect(): void {
    const roundConfig = this.getCurrentRoundConfig();
    if (!roundConfig) {
      this.enterPodiumFinal();
      return;
    }

    const plugin = this.roundRegistry.get(roundConfig.roundTypeId);
    if (plugin?.definition.skipThemeSelection) {
      const picked = selectQuestionsForMatch(
        this.db,
        roundConfig.questionCount,
        this.config.selectedCategories,
      );
      // Exclut les questions déjà jouées dans cette partie si le stock le permet
      const fresh = picked.filter((q) => !this.usedQuestionIdsInMatch.has(q.id));
      const finalQuestions = plugin.timedTurns
        ? Array.from(
            { length: roundConfig.questionCount },
            (_, i) => picked[i % picked.length]!,
          ).filter(Boolean)
        : fresh.length >= Math.min(3, roundConfig.questionCount)
          ? fresh
          : picked;
      for (const q of finalQuestions) {
        this.usedQuestionIdsInMatch.add(q.id);
      }
      this.roundQuestions[this.roundIndex] = finalQuestions;
      this.currentRoundTheme = null;
      this.themeSelection = null;
      this.enterQuestionReading();
      return;
    }

    const categories = pickRandomThemeCategories(
      this.db,
      4,
      roundConfig.questionCount,
      this.usedThemesInMatch,
    );
    const chooser = this.pickThemeChooser();

    if (categories.length === 0 || !chooser) {
      const fallback = selectQuestionsForMatch(
        this.db,
        roundConfig.questionCount,
        this.config.selectedCategories,
      );
      this.roundQuestions[this.roundIndex] = fallback;
      this.enterQuestionReading();
      return;
    }

    this.clearTimers();
    this.phase = 'THEME_SELECT';
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = null;
    this.themeSelection = {
      chooserPlayerId: chooser.playerId,
      chooserName: chooser.name,
      chooserAvatarId: chooser.avatarId,
      categories,
      selectedCategory: null,
    };
    if (this.playtestJournal && this.gameId) {
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `theme_offered-${this.roundIndex}`,
        eventType: 'theme_options_offered',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        actorPlayerId: chooser.playerId,
        actorName: chooser.name,
        payload: { categories },
      });
    }

    this.onStateChange();
  }

  selectRoundTheme(socketId: string, categoryIndex: number, sessionToken?: string): void {
    if (
      this.phase !== 'THEME_SELECT' ||
      this.paused ||
      !this.themeSelection ||
      this.themeSelection.selectedCategory !== null
    ) {
      throw new GameEngineError('INVALID_PHASE', 'Impossible de choisir un thème à ce moment.');
    }

    const playerId = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (!playerId) {
      throw new GameEngineError('NOT_JOINED', 'Vous devez rejoindre la partie.');
    }

    if (playerId !== this.themeSelection.chooserPlayerId) {
      throw new GameEngineError(
        'NOT_THEME_CHOOSER',
        'Ce n’est pas à toi de choisir le thème de cette manche.',
      );
    }

    const category = this.themeSelection.categories[categoryIndex];
    if (!category) {
      throw new GameEngineError('INVALID_THEME', 'Thème invalide.');
    }

    this.finalizeThemeSelection(category, false);
  }

  private finalizeThemeSelection(category: string, immediate: boolean): void {
    const roundConfig = this.getCurrentRoundConfig();
    if (!roundConfig) {
      this.enterPodiumFinal();
      return;
    }

    const questionsForRound = selectQuestionsForRoundTheme(
      this.db,
      category,
      roundConfig.questionCount,
      this.usedQuestionIdsInMatch,
    );
    for (const q of questionsForRound) {
      this.usedQuestionIdsInMatch.add(q.id);
    }
    this.roundQuestions[this.roundIndex] = questionsForRound;
    this.currentRoundTheme = category;
    if (!this.usedThemesInMatch.includes(category)) {
      this.usedThemesInMatch.push(category);
    }
    if (this.themeSelection) {
      this.themeSelection = {
        ...this.themeSelection,
        selectedCategory: category,
      };
    }

    if (immediate) {
      this.currentHostAudioCue = null;
      this.enterQuestionReading();
      return;
    }

    const broadCategory = questionsForRound[0]?.tags[0] ?? null;
    const chooserPlayer = this.themeSelection
      ? this.playersById.get(this.themeSelection.chooserPlayerId)
      : undefined;
    const chooser = this.themeSelection
      ? {
          id: this.themeSelection.chooserPlayerId,
          name: this.themeSelection.chooserName,
          gender: getCharacterGender(chooserPlayer?.avatarId),
        }
      : null;
    const themeCue = this.hostCommentary?.buildThemeCue(broadCategory, chooser) ?? null;
    this.currentHostAudioCue = themeCue;
    if (this.playtestJournal && this.gameId) {
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `theme_selected-${this.roundIndex}`,
        eventType: 'theme_selected',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        actorPlayerId: chooser?.id ?? null,
        actorName: chooser?.name ?? null,
        payload: { theme: category },
      });
      if (themeCue) {
        this.playtestJournal.recordHostCueSelected(this.gameId, themeCue, {
          context: 'theme',
          roundIndex: this.roundIndex,
          roundType: roundConfig.roundTypeId,
          targetPlayerName: chooser?.name ?? null,
        });
      }
    }

    this.phaseStartedAt = Date.now();
    const delayMs = this.computeDurationWithHostCue(this.timings.themePickedDelayMs, themeCue);
    this.schedulePhaseAdvance(delayMs, () => this.enterQuestionReading());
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
    this.currentHostAudioCue = null;
    this.turnDeck = [];
    this.audioEndedQuestionId = null;
    this.pendingAnswers.clear();
    this.answerOrderCounter = 0;
    this.currentReveal = null;
    this.currentActionPhase = null;
    const preQuestionRanks = this.computeRanksMap();
    for (const player of this.playersById.values()) {
      player.previousScore = player.score;
      player.previousRank = preQuestionRanks.get(player.playerId) ?? 1;
      player.lastPointsDelta = 0;
      player.lastResult = 'none';
      player.tempEffect = null;
    }

    if (!this.askedQuestionIds.includes(question.id)) {
      this.askedQuestionIds.push(question.id);
    }

    if (this.playtestJournal && this.gameId) {
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `q_read-${this.roundIndex}-${this.questionIndex}-${question.id}`,
        eventType: 'question_reading',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionId: question.id,
        payload: { category: question.category, difficulty: question.difficulty },
      });
      this.logQuestionVoice(question, roundConfig.roundTypeId);
    }

    const fallbackReadingMs = this.getReadingFallbackMs(question);

    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(fallbackReadingMs, () => this.enterAnswering());
    if ([...this.playersById.values()].some((p) => !p.connected)) this.pauseForDisconnect();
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
    if (this.playtestJournal && this.gameId) {
      const q = this.getCurrentQuestionInternal();
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `ans_open-${this.roundIndex}-${this.questionIndex}-${q?.id ?? 'none'}`,
        eventType: 'answering_opened',
        occurredAtMs: this.phaseStartedAt,
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionId: q?.id ?? null,
      });
    }
    const plugin = this.roundRegistry.get(roundConfig.roundTypeId);
    this.answerClockStartedAt = this.phaseStartedAt;
    this.answerElapsedMs = 0;
    if (plugin?.noQuestionDeadline) {
      this.clearTimers();
      this.phaseToken++;
      this.phaseEndsAt = null;
    } else {
      const windowMs =
        plugin?.timedTurns?.answerWindowMs(this.phaseStartedAt - this.totalPauseMs) ??
        roundConfig.timeLimitSec * 1000;
      if (windowMs === 0) {
        this.phaseEndsAt = Date.now();
        this.enterReveal();
        return;
      }
      this.schedulePhaseAdvance(windowMs, () => this.enterReveal());
    }
    plugin?.onAnsweringStart?.(this.buildRuntimeContext(), {
      startedAtMs: this.phaseStartedAt,
      onLiveStateChange: (signal) => this.handlePluginLiveUpdate(signal),
    });
    this.onStateChange();
  }

  private handlePluginLiveUpdate(signal?: { forceReveal?: boolean }): void {
    if (this.phase !== 'ANSWERING' || this.paused) {
      return;
    }
    if (signal?.forceReveal) {
      this.enterReveal();
      return;
    }
    this.onStateChange();
    this.checkAllEligiblePlayersAnswered();
  }

  private checkAllEligiblePlayersAnswered(): void {
    const plugin = this.getActiveRoundPlugin();
    if (plugin?.waitForDeadline) return;
    const eligiblePlayers = Array.from(this.playersById.values()).filter(
      (p) => p.connected && (plugin?.canPlayerAnswer ? plugin.canPlayerAnswer(p.playerId) : true),
    );
    const allAnswered =
      eligiblePlayers.length > 0 &&
      eligiblePlayers.every((p) => this.pendingAnswers.has(p.playerId));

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

  submitWager(socketId: string, input: PlayerWagerPayload): void {
    const parsed = PlayerWagerPayloadSchema.safeParse(input);
    if (!parsed.success) throw new GameEngineError('INVALID_WAGER', 'Mise invalide.');
    const { amount, questionId, sessionToken } = parsed.data;
    const plugin = this.getActiveRoundPlugin();
    const id = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (
      !id ||
      !this.playersById.has(id) ||
      !plugin?.setWager ||
      this.paused ||
      (this.phase !== 'QUESTION_READING' && this.phase !== 'ANSWERING') ||
      this.getCurrentQuestionInternal()?.id !== questionId ||
      this.pendingAnswers.has(id) ||
      (this.phaseEndsAt !== null && Date.now() >= this.phaseEndsAt)
    ) {
      throw new GameEngineError('WAGER_CLOSED', 'Mise fermée.');
    }
    plugin.setWager(id, amount);
    this.onStateChange();
  }

  private recordStats(
    player: InternalPlayerState,
    question: Question,
    isCorrect: boolean,
    responseTimeMs: number,
  ): void {
    player.totalAnswered += 1;
    player.totalResponseTimeMs += responseTimeMs;
    if (isCorrect) {
      player.correctCount += 1;
    }
    player.lastResult = isCorrect ? 'correct' : 'wrong';

    const prevCat = player.categoryStatsDelta[question.category] ?? { correct: 0, total: 0 };
    player.categoryStatsDelta[question.category] = {
      correct: prevCat.correct + (isCorrect ? 1 : 0),
      total: prevCat.total + 1,
    };
  }
  private logQuestionVoice(question: Question, roundType: string, turnId?: string): void {
    if (!this.playtestJournal || !this.gameId || !question.ttsFilename) return;
    const suffix = turnId ? ':' + turnId : '';
    this.playtestJournal.recordAudioSelected({
      gameId: this.gameId,
      occurrenceKey: `question:${this.roundIndex}:${this.questionIndex}:${question.id}${suffix}`,
      kind: 'question',
      lineId: question.id,
      category: 'question',
      textExact: question.textTts,
      audioRef: `/audio/tts/${encodeURIComponent(question.ttsFilename)}`,
      roundIndex: this.roundIndex,
      roundType,
      questionId: question.id,
      theoreticalDurationMs: question.ttsDurationMs ?? 0,
    });
  }

  private nextTimedQuestion(current: Question): Question {
    if (!this.turnDeck.length) {
      const choices = selectQuestionsForMatch(this.db, 40, this.config.selectedCategories).filter(
        (q) => q.id !== current.id,
      );
      const fresh = choices.filter((q) => !this.usedQuestionIdsInMatch.has(q.id));
      this.turnDeck = fresh.length ? fresh : choices;
    }
    const next = this.turnDeck.pop() ?? current;
    this.usedQuestionIdsInMatch.add(next.id);
    if (!this.askedQuestionIds.includes(next.id)) this.askedQuestionIds.push(next.id);
    return next;
  }
  submitAnswer(
    socketId: string,
    choiceIndex: number,
    sessionToken?: string,
    turnId?: string,
  ): void {
    if (this.phase !== 'ANSWERING') {
      throw new GameEngineError('NOT_ANSWERING', 'Impossible de répondre à ce moment.');
    }

    const playerId = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (!playerId) {
      throw new GameEngineError('NOT_JOINED', 'Vous devez rejoindre la partie.');
    }

    if (this.paused) throw new GameEngineError('NOT_ANSWERING', 'Partie en pause.');
    if (this.pendingAnswers.has(playerId)) {
      return;
    }

    const plugin = this.getActiveRoundPlugin();
    const turns = plugin?.timedTurns;
    if (turns && (turns.id() !== turnId || !plugin.canPlayerAnswer?.(playerId)))
      throw new GameEngineError('NOT_ANSWERING', 'Ce tour ne vous appartient pas.');
    if (plugin?.canPlayerAnswer && !plugin.canPlayerAnswer(playerId)) {
      throw new GameEngineError('PLAYER_ELIMINATED', 'Tu es éliminé de cette manche.');
    }

    const nowMs = Date.now();
    if (this.phaseEndsAt !== null && nowMs >= this.phaseEndsAt)
      throw new GameEngineError('NOT_ANSWERING', 'Temps écoulé.');
    // Le temps de pause ne fait pas partie du délai de réponse.
    const responseTimeMs = Math.max(0, this.answerElapsedMs + nowMs - this.answerClockStartedAt);
    if (turns) {
      const question = this.getCurrentQuestionInternal()!;
      const player = this.playersById.get(playerId)!;
      const correct = choiceIndex === question.correctIndex;
      const elapsed = responseTimeMs;
      const next = this.nextTimedQuestion(question);
      this.recordStats(player, question, correct, elapsed);
      player.streak = correct ? player.streak + 1 : 0;
      player.maxStreak = Math.max(player.streak, player.maxStreak);
      this.roundEventsLog.push({
        roundIndex: this.roundIndex,
        roundType: plugin.definition.id,
        questionId: question.id,
        actorPlayerId: playerId,
        targetPlayerId: null,
        eventType: correct ? 'ANSWER_CORRECT' : 'ANSWER_WRONG',
        pointsDelta: 0,
        responseTimeMs: elapsed,
        payload: { choiceIndex },
        createdAt: new Date(nowMs).toISOString(),
      });
      this.roundQuestions[this.roundIndex]![this.questionIndex] = next;
      turns.advance(correct, nowMs);
      // Nouvelle lecture sans réinitialiser le porteur, la mèche ou le paquet.
      this.phase = 'QUESTION_READING';
      this.phaseStartedAt = Date.now();
      this.audioEndedQuestionId = null;
      this.schedulePhaseAdvance(this.getReadingFallbackMs(next), () => this.enterAnswering());
      this.logQuestionVoice(next, plugin.definition.id, turns.id());
      this.onStateChange();
      return;
    }
    this.answerOrderCounter += 1;
    this.pendingAnswers.set(playerId, {
      choiceIndex,
      responseTimeMs,
      order: this.answerOrderCounter,
    });
    plugin?.onPlayerAnswerSubmitted?.(playerId, responseTimeMs, nowMs);
    this.onStateChange();
    this.checkAllEligiblePlayersAnswered();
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
    const sortedPlayers = this.getSortedPlayersBySeat();

    // Snapshot des scores/rangs avant l'attribution des points de cette question
    const prevRanks = this.computeRanksMap();
    const prevLeaderCandidate = [...sortedPlayers]
      .filter((p) => p.score > 0)
      .sort(
        (a, b) =>
          (prevRanks.get(a.playerId) ?? 99) - (prevRanks.get(b.playerId) ?? 99) ||
          a.seatIndex - b.seatIndex,
      )[0];
    const prevLeaderId = prevLeaderCandidate?.playerId ?? null;

    const prevStreaks = new Map<string, number>();
    for (const player of sortedPlayers) {
      player.previousScore = player.score;
      player.previousRank = prevRanks.get(player.playerId) ?? 1;
      prevStreaks.set(player.playerId, player.streak);
    }

    // Classement de vitesse parmi les bonnes réponses (générique pour toutes les manches)
    const correctEntries = sortedPlayers
      .map((player) => {
        const pending = this.pendingAnswers.get(player.playerId);
        const isCorrect = pending !== undefined && pending.choiceIndex === question.correctIndex;
        return isCorrect && pending ? { player, pending } : null;
      })
      .filter(
        (entry): entry is { player: InternalPlayerState; pending: PendingAnswer } => entry !== null,
      )
      .sort(
        (a, b) =>
          a.pending.responseTimeMs - b.pending.responseTimeMs ||
          a.pending.order - b.pending.order ||
          a.player.seatIndex - b.player.seatIndex,
      );

    const correctSpeedRankByPlayerId = new Map<string, number>();
    correctEntries.forEach((entry, idx) => {
      correctSpeedRankByPlayerId.set(entry.player.playerId, idx + 1);
    });
    const expired = this.phaseEndsAt !== null && Date.now() >= this.phaseEndsAt;
    const timedResult = plugin.timedTurns?.finish(expired);
    const totalCorrectCount = correctEntries.length;
    const fastestCorrectEntry = correctEntries[0] ?? null;

    const context = this.buildRuntimeContext();

    for (const player of sortedPlayers) {
      const pending = this.pendingAnswers.get(player.playerId);
      const isCorrect = pending !== undefined && pending.choiceIndex === question.correctIndex;
      const responseTimeMs = pending?.responseTimeMs ?? null;
      const speedRank = isCorrect
        ? (correctSpeedRankByPlayerId.get(player.playerId) ?? null)
        : null;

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
        correctSpeedRank: speedRank,
        totalCorrectCount,
        answerOrder: pending?.order ?? null,
      });

      player.score += outcome.pointsDelta;
      player.streak = outcome.newStreak;
      player.maxStreak = Math.max(player.maxStreak, outcome.newStreak);
      player.lastPointsDelta = outcome.pointsDelta;
      if (!plugin.timedTurns)
        this.recordStats(player, question, isCorrect, responseTimeMs ?? timeLimitMs);

      const rawTowerDelta = outcome.metadata?.['towerDeltaMs'];
      playerResults.push({
        playerId: player.playerId,
        choiceIndex: pending?.choiceIndex ?? null,
        isCorrect,
        responseTimeMs,
        pointsEarned: outcome.pointsDelta,
        streakBonus: outcome.streakBonus,
        newStreak: outcome.newStreak,
        previousScore: player.previousScore,
        score: player.score,
        previousRank: player.previousRank,
        rank: player.previousRank,
        rankDelta: 0,
        speedRank,
        towerDeltaMs: typeof rawTowerDelta === 'number' ? rawTowerDelta : null,
      });

      if (!plugin.timedTurns || (expired && plugin.canPlayerAnswer?.(player.playerId)))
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
            speedRank,
          },
          createdAt: nowIso,
        });
    }

    // Laisse le plugin finaliser l'état (ex. éliminations / survivants) avant le calcul des rangs et réactions
    plugin.onReveal?.(context);
    const endedEarly = plugin.shouldEndRoundEarly?.() ?? false;
    if (endedEarly) {
      this.finalRankingOrder = plugin.getFinalRankingOrder?.() ?? null;
    }

    const nextRanks = this.computeRanksMap();
    for (const result of playerResults) {
      const nextRank = nextRanks.get(result.playerId) ?? result.previousRank;
      result.rank = nextRank;
      result.rankDelta = result.previousRank - nextRank;
    }

    const scoredPlayersSorted = [...sortedPlayers]
      .filter((p) => p.score > 0)
      .sort(
        (a, b) =>
          (nextRanks.get(a.playerId) ?? 99) - (nextRanks.get(b.playerId) ?? 99) ||
          b.score - a.score ||
          a.seatIndex - b.seatIndex,
      );
    const nextLeaderCandidate = scoredPlayersSorted[0];
    const secondCandidate = scoredPlayersSorted[1];
    const hasStrictLead =
      Boolean(nextLeaderCandidate) &&
      (!secondCandidate || (nextLeaderCandidate?.score ?? 0) > secondCandidate.score);
    const newLeaderId =
      totalCorrectCount > 0 && hasStrictLead && nextLeaderCandidate
        ? nextLeaderCandidate.playerId
        : null;
    const isNewLeader = newLeaderId !== null && newLeaderId !== prevLeaderId;

    const topScorerResult = [...playerResults]
      .filter((r) => r.pointsEarned > 0)
      .sort(
        (a, b) =>
          b.pointsEarned - a.pointsEarned ||
          (a.responseTimeMs ?? Number.MAX_SAFE_INTEGER) -
            (b.responseTimeMs ?? Number.MAX_SAFE_INTEGER),
      )[0];
    const questionWinnerId =
      topScorerResult?.playerId ?? fastestCorrectEntry?.player.playerId ?? null;

    const brokenStreakPlayer = sortedPlayers
      .filter((p) => p.lastResult === 'wrong' && (prevStreaks.get(p.playerId) ?? 0) >= 3)
      .sort((a, b) => (prevStreaks.get(b.playerId) ?? 0) - (prevStreaks.get(a.playerId) ?? 0))[0];

    const eliminatedIds = plugin.getRecentlyEliminatedPlayerIds?.() ?? [];
    const eliminatedNames = eliminatedIds
      .map((id) => this.playersById.get(id)?.name)
      .filter((name): name is string => Boolean(name));
    const singleEliminatedAvatarId =
      eliminatedIds.length === 1 && eliminatedIds[0]
        ? this.playersById.get(eliminatedIds[0])?.avatarId
        : undefined;
    const eliminatedGender = singleEliminatedAvatarId
      ? getCharacterGender(singleEliminatedAvatarId)
      : undefined;
    const sprintWinnerId = endedEarly ? (plugin.getFinalRankingOrder?.()?.[0] ?? null) : null;
    const sprintWinnerName = sprintWinnerId
      ? (this.playersById.get(sprintWinnerId)?.name ?? null)
      : null;

    const hostReaction = timedResult
      ? {
          mood: 'clash' as const,
          line: timedResult,
          stinger: 'none' as const,
          targetPlayerId: null,
        }
      : buildHostReaction({
          totalPlayers: sortedPlayers.length,
          correctCount: totalCorrectCount,
          isNewLeader,
          newLeaderId,
          newLeaderName: nextLeaderCandidate?.name ?? null,
          fastestCorrectPlayer: fastestCorrectEntry
            ? {
                playerId: fastestCorrectEntry.player.playerId,
                name: fastestCorrectEntry.player.name,
                responseTimeMs: fastestCorrectEntry.pending.responseTimeMs,
              }
            : null,
          brokenStreakPlayer: brokenStreakPlayer
            ? {
                playerId: brokenStreakPlayer.playerId,
                name: brokenStreakPlayer.name,
                previousStreak: prevStreaks.get(brokenStreakPlayer.playerId) ?? 0,
              }
            : null,
          questionsSinceLastFahh: this.questionsSinceLastFahh,
          seed: this.reactionSeed++,
          eliminatedNames,
          sprintWinnerName,
        });

    if (hostReaction.stinger === 'fahh') {
      this.questionsSinceLastFahh = 0;
    } else {
      this.questionsSinceLastFahh += 1;
    }

    const hotStreakEntry = [...sortedPlayers]
      .filter((p) => p.lastResult === 'correct' && p.streak >= 3)
      .sort((a, b) => b.streak - a.streak)[0];

    let highStakesOutcome: {
      kind: 'high_stakes_win' | 'high_stakes_fail';
      playerId: string;
      name: string;
      gender: CharacterGender;
    } | null = null;
    if (roundConfig.roundTypeId === 'high-stakes') {
      const bigWinner = sortedPlayers.find((p) => p.lastPointsDelta >= 500);
      const bigLoser = sortedPlayers.find((p) => p.lastPointsDelta <= -500);
      if (bigWinner) {
        highStakesOutcome = {
          kind: 'high_stakes_win',
          playerId: bigWinner.playerId,
          name: bigWinner.name,
          gender: getCharacterGender(bigWinner.avatarId),
        };
      } else if (bigLoser) {
        highStakesOutcome = {
          kind: 'high_stakes_fail',
          playerId: bigLoser.playerId,
          name: bigLoser.name,
          gender: getCharacterGender(bigLoser.avatarId),
        };
      }
    }

    let bombExplodedPlayer: { playerId: string; name: string; gender: CharacterGender } | null =
      null;
    if (roundConfig.roundTypeId === 'pass-the-bomb') {
      const victim = sortedPlayers.find((p) => p.lastPointsDelta <= -300);
      if (victim) {
        bombExplodedPlayer = {
          playerId: victim.playerId,
          name: victim.name,
          gender: getCharacterGender(victim.avatarId),
        };
      }
    }

    const revealCue =
      this.hostCommentary?.buildRevealCue({
        totalPlayers: sortedPlayers.length,
        correctCount: totalCorrectCount,
        isNewLeader,
        newLeaderId,
        newLeaderName: nextLeaderCandidate?.name ?? null,
        newLeaderGender: nextLeaderCandidate
          ? getCharacterGender(nextLeaderCandidate.avatarId)
          : undefined,
        eliminatedGender,
        fastestCorrectPlayer: fastestCorrectEntry
          ? {
              playerId: fastestCorrectEntry.player.playerId,
              name: fastestCorrectEntry.player.name,
              responseTimeMs: fastestCorrectEntry.pending.responseTimeMs,
              gender: getCharacterGender(fastestCorrectEntry.player.avatarId),
            }
          : null,
        brokenStreakPlayer: brokenStreakPlayer
          ? {
              playerId: brokenStreakPlayer.playerId,
              name: brokenStreakPlayer.name,
              previousStreak: prevStreaks.get(brokenStreakPlayer.playerId) ?? 0,
              gender: getCharacterGender(brokenStreakPlayer.avatarId),
            }
          : null,
        hotStreakPlayer: hotStreakEntry
          ? {
              playerId: hotStreakEntry.playerId,
              name: hotStreakEntry.name,
              streak: hotStreakEntry.streak,
              gender: getCharacterGender(hotStreakEntry.avatarId),
            }
          : null,
        highStakesOutcome,
        bombExplodedPlayer,
        questionsSinceLastFahh: this.questionsSinceLastFahh,
        seed: this.reactionSeed,
        eliminatedNames,
        sprintWinnerName,
      }) ?? null;

    if (revealCue) {
      hostReaction.line = revealCue.textScreen;
      hostReaction.mood = revealCue.mood;
    }
    this.currentHostAudioCue = revealCue;
    if (this.playtestJournal && this.gameId) {
      this.playtestJournal.recordQuestionOutcome({
        gameId: this.gameId,
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionIndex: this.questionIndex,
        question,
        theme: this.currentRoundTheme,
        answers: playerResults.map((r) => ({
          playerId: r.playerId,
          playerName: this.playersById.get(r.playerId)?.name ?? r.playerId,
          choiceIndex: r.choiceIndex,
          isCorrect: r.isCorrect,
          responseTimeMs: r.responseTimeMs,
          pointsDelta: r.pointsEarned,
        })),
        createdAtIso: nowIso,
      });
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `reveal-${this.roundIndex}-${this.questionIndex}-${question.id}`,
        eventType: 'question_revealed',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionId: question.id,
        payload: {
          correctCount: totalCorrectCount,
          isNewLeader,
          newLeaderId,
        },
      });
      for (const elimId of eliminatedIds) {
        this.playtestJournal.recordTimelineEvent({
          gameId: this.gameId,
          eventKey: `elim-${this.roundIndex}-${this.questionIndex}-${elimId}`,
          eventType: 'player_eliminated',
          occurredAtMs: Date.now(),
          roundIndex: this.roundIndex,
          roundType: roundConfig.roundTypeId,
          questionId: question.id,
          actorPlayerId: elimId,
          actorName: this.playersById.get(elimId)?.name ?? elimId,
        });
      }
      if (revealCue) {
        this.playtestJournal.recordHostCueSelected(this.gameId, revealCue, {
          context: 'reveal',
          roundIndex: this.roundIndex,
          roundType: roundConfig.roundTypeId,
          questionId: question.id,
          targetPlayerName: revealCue.targetPlayerId
            ? (this.playersById.get(revealCue.targetPlayerId)?.name ?? null)
            : null,
        });
      }
    }

    this.currentReveal = {
      questionId: question.id,
      correctIndex: question.correctIndex,
      choiceCounts,
      playerResults,
      isNewLeader,
      newLeaderId,
      questionWinnerId,
      fastestCorrectPlayerId: fastestCorrectEntry?.player.playerId ?? null,
      hostReaction,
    };

    this.phase = 'REVEAL';
    this.phaseStartedAt = Date.now();
    const baseRevealDurationMs =
      plugin.definition.hasActionPhase && fastestCorrectEntry && sortedPlayers.length > 1
        ? Math.min(this.timings.revealMs, 3200)
        : this.timings.revealMs;
    const revealDurationMs = this.computeDurationWithHostCue(baseRevealDurationMs, revealCue);
    this.schedulePhaseAdvance(revealDurationMs, () => this.advanceAfterReveal());
    this.onStateChange();
  }

  private advanceAfterReveal(): void {
    const roundConfig = this.getCurrentRoundConfig();
    const plugin = roundConfig ? this.roundRegistry.get(roundConfig.roundTypeId) : undefined;
    const endedEarly = plugin?.shouldEndRoundEarly?.() ?? false;

    if (!endedEarly && this.currentReveal && plugin?.createActionPrompt) {
      const prompt = plugin.createActionPrompt(this.buildRuntimeContext(), this.currentReveal);
      if (prompt && prompt.eligibleTargetIds.length > 0) {
        this.enterActionPhase(prompt);
        return;
      }
    }

    this.advanceAfterQuestionOrAction();
  }

  private enterActionPhase(prompt: RoundActionPrompt): void {
    const actor = this.playersById.get(prompt.actorPlayerId);
    if (!actor) {
      this.advanceAfterQuestionOrAction();
      return;
    }

    this.currentActionPhase = {
      kind: prompt.kind,
      actorPlayerId: actor.playerId,
      actorName: actor.name,
      actorAvatarId: actor.avatarId,
      eligibleTargetIds: [...prompt.eligibleTargetIds],
      ...(prompt.rouletteStepMs
        ? {
            rouletteTargets: [...prompt.eligibleTargetIds],
            rouletteStepMs: prompt.rouletteStepMs,
            rouletteStartedAtMs: Date.now(),
          }
        : {}),
      promptTitle: prompt.promptTitle,
      promptSubtitle: prompt.promptSubtitle,
      pointsAmount: prompt.pointsAmount,
      resolvedTargetId: null,
      resolvedTargetName: null,
      actualPointsDelta: 0,
      autoSelected: false,
    };

    this.phase = 'ACTION_PHASE';
    this.phaseStartedAt = Date.now();
    this.schedulePhaseAdvance(this.timings.actionSelectMs, () => this.autoResolveCurrentAction());
    if ([...this.playersById.values()].some((p) => !p.connected)) this.pauseForDisconnect();
    this.onStateChange();
  }

  submitPlayerAction(socketId: string, targetPlayerId?: string, sessionToken?: string): void {
    if (this.phase !== 'ACTION_PHASE' || this.paused || !this.currentActionPhase) {
      throw new GameEngineError('NOT_ACTION_PHASE', 'Aucune action spéciale en cours.');
    }
    if (this.currentActionPhase.resolvedTargetId !== null) {
      return;
    }
    const actorPlayerId = this.resolvePlayerIdForSocket(socketId, sessionToken);
    if (!actorPlayerId) {
      throw new GameEngineError('NOT_JOINED', 'Vous devez rejoindre la partie.');
    }
    if (actorPlayerId !== this.currentActionPhase.actorPlayerId) {
      throw new GameEngineError(
        'NOT_ACTION_ACTOR',
        'Ce n’est pas à ton tour de choisir une cible.',
      );
    }
    const now = Date.now();
    if (this.phaseEndsAt !== null && now >= this.phaseEndsAt) {
      this.autoResolveCurrentAction();
      return;
    }
    const target = rouletteTarget(this.currentActionPhase, now) ?? targetPlayerId;
    if (!target || !this.currentActionPhase.eligibleTargetIds.includes(target)) {
      throw new GameEngineError('INVALID_ACTION_TARGET', 'Cible invalide.');
    }
    this.resolveCurrentAction(target, false);
  }

  private autoResolveCurrentAction(): void {
    if (!this.currentActionPhase || this.currentActionPhase.resolvedTargetId !== null) {
      this.advanceAfterQuestionOrAction();
      return;
    }
    const target = rouletteTarget(
      this.currentActionPhase,
      Math.min(Date.now(), this.phaseEndsAt ?? Infinity),
    );
    if (target) {
      this.resolveCurrentAction(target, true);
      return;
    }
    const eligible = this.currentActionPhase.eligibleTargetIds
      .map((id) => this.playersById.get(id))
      .filter((p): p is InternalPlayerState => Boolean(p))
      .sort((a, b) => b.score - a.score || a.seatIndex - b.seatIndex);
    const picked = eligible[0];
    if (!picked) {
      this.advanceAfterQuestionOrAction();
      return;
    }
    this.resolveCurrentAction(picked.playerId, true);
  }

  private resolveCurrentAction(targetPlayerId: string, autoSelected: boolean): void {
    const actionPhase = this.currentActionPhase;
    const roundConfig = this.getCurrentRoundConfig();
    const plugin = roundConfig ? this.roundRegistry.get(roundConfig.roundTypeId) : undefined;
    const question = this.getCurrentQuestionInternal();
    if (!actionPhase || !plugin?.resolveAction || !roundConfig) {
      this.advanceAfterQuestionOrAction();
      return;
    }

    const res = plugin.resolveAction(
      this.buildRuntimeContext(),
      actionPhase.actorPlayerId,
      targetPlayerId,
    );
    const actor = this.playersById.get(actionPhase.actorPlayerId);
    const target = this.playersById.get(targetPlayerId);
    if (!res || !actor || !target) {
      this.advanceAfterQuestionOrAction();
      return;
    }

    const preRanks = this.computeRanksMap();
    for (const p of this.playersById.values()) {
      p.previousScore = p.score;
      p.previousRank = preRanks.get(p.playerId) ?? 1;
      p.tempEffect = null;
    }

    actor.score = Math.max(0, actor.score + res.actorPointsDelta);
    target.score = Math.max(0, target.score + res.targetPointsDelta);
    actor.lastPointsDelta = res.actorPointsDelta;
    target.lastPointsDelta = res.targetPointsDelta;
    actor.attacksSent += 1;
    target.attacksReceived += 1;
    target.tempEffect = res.targetEffect ?? null;

    this.roundEventsLog.push({
      roundIndex: this.roundIndex,
      roundType: roundConfig.roundTypeId,
      questionId: question?.id ?? null,
      actorPlayerId: actor.playerId,
      targetPlayerId: target.playerId,
      eventType: res.eventType,
      pointsDelta: res.actualPointsDelta,
      responseTimeMs: null,
      payload: {
        actorPointsDelta: res.actorPointsDelta,
        targetPointsDelta: res.targetPointsDelta,
        autoSelected,
      },
      createdAt: new Date().toISOString(),
    });

    this.currentActionPhase = {
      ...actionPhase,
      resolvedTargetId: target.playerId,
      resolvedTargetName: target.name,
      actualPointsDelta: res.actualPointsDelta,
      autoSelected,
    };

    let actionCueKind: 'pie_hit' | 'pie_self_hit' | 'point_steal' | 'eliminated' = 'pie_hit';
    if (actionPhase.kind === 'point-steal') {
      actionCueKind = 'point_steal';
    } else {
      const publicRoundState = plugin.getPublicRoundState?.();
      const wasEliminated =
        publicRoundState?.kind === 'pie-fight' &&
        publicRoundState.recentlyEliminatedIds.includes(target.playerId);
      if (wasEliminated) {
        actionCueKind = 'eliminated';
      } else if (actor.playerId === target.playerId) {
        actionCueKind = 'pie_self_hit';
      } else {
        actionCueKind = 'pie_hit';
      }
    }

    const actionCue =
      this.hostCommentary?.buildActionCue(actionCueKind, {
        id: target.playerId,
        name: target.name,
        gender: getCharacterGender(target.avatarId),
      }) ?? null;
    this.currentHostAudioCue = actionCue;
    if (this.playtestJournal && this.gameId) {
      this.playtestJournal.recordTimelineEvent({
        gameId: this.gameId,
        eventKey: `action-${this.roundIndex}-${this.questionIndex}-${actionPhase.kind}`,
        eventType: actionPhase.kind === 'point-steal' ? 'point_steal' : 'pie_throw',
        occurredAtMs: Date.now(),
        roundIndex: this.roundIndex,
        roundType: roundConfig.roundTypeId,
        questionId: question?.id ?? null,
        actorPlayerId: actor.playerId,
        actorName: actor.name,
        targetPlayerId: target.playerId,
        targetName: target.name,
        pointsDelta: res.actualPointsDelta,
        payload: {
          actorPointsDelta: res.actorPointsDelta,
          targetPointsDelta: res.targetPointsDelta,
          autoSelected,
        },
      });
      if (actionCueKind === 'eliminated') {
        this.playtestJournal.recordTimelineEvent({
          gameId: this.gameId,
          eventKey: `elim-action-${this.roundIndex}-${this.questionIndex}-${target.playerId}`,
          eventType: 'player_eliminated',
          occurredAtMs: Date.now(),
          roundIndex: this.roundIndex,
          roundType: roundConfig.roundTypeId,
          questionId: question?.id ?? null,
          actorPlayerId: target.playerId,
          actorName: target.name,
        });
      }
      if (actionCue) {
        this.playtestJournal.recordHostCueSelected(this.gameId, actionCue, {
          context: `round.${actionCueKind}`,
          roundIndex: this.roundIndex,
          roundType: roundConfig.roundTypeId,
          questionId: question?.id ?? null,
          targetPlayerName: target.name,
        });
      }
    }

    this.phaseStartedAt = Date.now();
    const resolvedDurationMs = this.computeDurationWithHostCue(
      this.timings.actionResolvedMs,
      actionCue,
    );
    this.schedulePhaseAdvance(resolvedDurationMs, () => this.advanceAfterQuestionOrAction());
    this.onStateChange();
  }

  private advanceAfterQuestionOrAction(): void {
    this.currentActionPhase = null;
    const roundConfig = this.getCurrentRoundConfig();
    const plugin = roundConfig ? this.roundRegistry.get(roundConfig.roundTypeId) : undefined;
    const endedEarly = plugin?.shouldEndRoundEarly?.() ?? false;
    let questionsInRound = this.roundQuestions[this.roundIndex] ?? [];

    if (
      !endedEarly &&
      this.questionIndex + 1 >= questionsInRound.length &&
      plugin?.definition.unlimitedUntilWinner &&
      questionsInRound.length < PIE_FIGHT_CONFIG.MAX_QUESTIONS_SAFETY_CAP
    ) {
      const more = selectQuestionsForMatch(this.db, 10, this.config.selectedCategories);
      const fresh = more.filter((q) => !this.usedQuestionIdsInMatch.has(q.id));
      const refill = fresh.length > 0 ? fresh : more;
      const roomLeft = PIE_FIGHT_CONFIG.MAX_QUESTIONS_SAFETY_CAP - questionsInRound.length;
      const toAppend = refill.slice(0, Math.max(0, roomLeft));
      for (const q of toAppend) {
        this.usedQuestionIdsInMatch.add(q.id);
      }
      if (toAppend.length > 0) {
        questionsInRound = [...questionsInRound, ...toAppend];
        this.roundQuestions[this.roundIndex] = questionsInRound;
      }
    }

    if (!endedEarly && this.questionIndex + 1 < questionsInRound.length) {
      this.questionIndex += 1;
      this.enterQuestionReading();
    } else {
      let order: string[] | null = null;
      if (plugin) {
        const bonuses = plugin.getRoundEndPointBonuses?.(this.buildRuntimeContext());
        if (bonuses && Object.keys(bonuses).length > 0) {
          const preRanks = this.computeRanksMap();
          const nowIso = new Date().toISOString();
          for (const player of this.playersById.values()) {
            player.previousScore = player.score;
            player.previousRank = preRanks.get(player.playerId) ?? 1;
            const bonus = bonuses[player.playerId] ?? 0;
            player.score += bonus;
            player.lastPointsDelta = bonus;
            if (bonus > 0 && roundConfig) {
              this.roundEventsLog.push({
                roundIndex: this.roundIndex,
                roundType: roundConfig.roundTypeId,
                questionId: null,
                actorPlayerId: player.playerId,
                targetPlayerId: null,
                eventType: 'ROUND_PLACEMENT_BONUS',
                pointsDelta: bonus,
                responseTimeMs: null,
                payload: { bonus },
                createdAt: nowIso,
              });
              if (this.playtestJournal && this.gameId) {
                this.playtestJournal.recordTimelineEvent({
                  gameId: this.gameId,
                  eventKey: `bonus-${this.roundIndex}-${player.playerId}`,
                  eventType: 'score_changed',
                  occurredAtMs: Date.now(),
                  roundIndex: this.roundIndex,
                  roundType: roundConfig.roundTypeId,
                  actorPlayerId: player.playerId,
                  actorName: player.name,
                  pointsDelta: bonus,
                  payload: { reason: 'placement_bonus', bonus },
                });
              }
            }
          }
        }
        order = plugin.getFinalRankingOrder?.() ?? null;
        if (order) {
          this.finalRankingOrder = order;
        }
        plugin.onRoundEnd?.(this.buildRuntimeContext());
        if (this.playtestJournal && this.gameId && roundConfig) {
          this.playtestJournal.recordTimelineEvent({
            gameId: this.gameId,
            eventKey: `round_ended-${this.roundIndex}`,
            eventType: 'round_ended',
            occurredAtMs: Date.now(),
            roundIndex: this.roundIndex,
            roundType: roundConfig.roundTypeId,
          });
        }
      }
      if (endedEarly && Boolean(order) && this.roundIndex + 1 >= this.roundQuestions.length) {
        this.enterPodiumFinal();
      } else {
        this.enterScoreboard();
      }
    }
  }

  private enterScoreboard(): void {
    this.phase = 'SCOREBOARD';
    this.currentReveal = null;
    this.currentActionPhase = null;
    for (const player of this.playersById.values()) {
      player.tempEffect = null;
    }
    const ranks = this.computeRanksMap();
    let variant: 'steady' | 'change' | 'turnaround' = 'steady';
    for (const p of this.playersById.values()) {
      const start = this.roundStart.get(p.playerId);
      const rank = ranks.get(p.playerId) ?? 1;
      if (!start) continue;
      p.previousScore = start.score;
      p.previousRank = start.rank;
      if ((rank === 1 && start.rank > 1) || start.rank - rank >= 3) variant = 'turnaround';
      else if (variant === 'steady' && start.rank !== rank) variant = 'change';
    }
    const scoreboardCue =
      this.hostCommentary?.buildScoreboardCue(this.buildPlayerSnapshots()) ?? null;
    this.currentHostAudioCue = scoreboardCue;
    this.phaseStartedAt = Date.now();
    const nominal =
      this.scoreboardOverride ??
      (variant === 'turnaround' ? 15200 : variant === 'change' ? 11500 : this.timings.scoreboardMs);
    const cueOffsetMs = scoreboardCue
      ? Math.round(
          nominal *
            (scoreboardCue.targetPlayerId && ranks.get(scoreboardCue.targetPlayerId) === 1
              ? 0.59
              : 0.31),
        )
      : 0;
    const scoreboardDurationMs =
      cueOffsetMs + this.computeDurationWithHostCue(nominal - cueOffsetMs, scoreboardCue);
    this.stageSequence = { variant, durationMs: scoreboardDurationMs, cueOffsetMs };
    this.schedulePhaseAdvance(scoreboardDurationMs, () => this.advanceAfterScoreboard());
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
    this.waitingForReconnect = false;
    this.paused = false;
    this.pausedBy = null;
    this.awards = this.computeAwards();
    this.menuState.focusIndex = 0;

    const rankedForCue = this.buildPlayerSnapshots();
    const winnerSnap = [...rankedForCue].sort((a, b) => a.rank - b.rank)[0];
    this.currentHostAudioCue =
      this.hostCommentary?.buildPodiumWinnerCue(
        winnerSnap
          ? {
              id: winnerSnap.playerId,
              name: winnerSnap.name,
              gender: getCharacterGender(winnerSnap.avatarId),
            }
          : null,
      ) ?? null;

    if (this.playtestJournal && this.gameId && this.currentHostAudioCue) {
      this.playtestJournal.recordHostCueSelected(this.gameId, this.currentHostAudioCue, {
        context: 'podium.winner',
        targetPlayerName: winnerSnap?.name ?? null,
      });
    }
    this.finalizePlaytestIfActive('FINISHED');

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
      this.reigningChampion = getReigningChampion(this.db);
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

    const mostMischief = [...snapshots]
      .map((p) => ({ player: p, attacks: this.playersById.get(p.playerId)?.attacksSent ?? 0 }))
      .filter((entry) => entry.attacks > 0)
      .sort((a, b) => b.attacks - a.attacks || a.player.rank - b.player.rank)[0];
    if (mostMischief) {
      awards.push({
        id: 'as-des-coups-bas',
        title: 'Roi des coups bas',
        subtitle: 'Tartes et vols sans aucune pitié',
        playerId: mostMischief.player.playerId,
        playerName: mostMischief.player.name,
        avatarId: mostMischief.player.avatarId,
        valueLabel: `${mostMischief.attacks} ${mostMischief.attacks > 1 ? 'attaques' : 'attaque'}`,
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
      case 'PLAYER_INTRO':
        return () => this.advancePlayerIntroStep();
      case 'ROUND_INTRO':
        return () => this.enterThemeSelect();
      case 'THEME_SELECT':
        return () => {
          if (this.themeSelection && !this.themeSelection.selectedCategory) {
            const cats = this.themeSelection.categories;
            const autoPick = cats[Math.floor(Math.random() * cats.length)] ?? cats[0];
            if (autoPick) {
              this.finalizeThemeSelection(autoPick, true);
              return;
            }
          }
          this.enterQuestionReading();
        };
      case 'QUESTION_READING':
        return () => this.enterAnswering();
      case 'ANSWERING':
        return () => this.enterReveal();
      case 'REVEAL':
        return () => this.advanceAfterReveal();
      case 'ACTION_PHASE':
        return () => {
          if (this.currentActionPhase && this.currentActionPhase.resolvedTargetId === null) {
            this.autoResolveCurrentAction();
          } else {
            this.advanceAfterQuestionOrAction();
          }
        };
      case 'SCOREBOARD':
        return () => this.advanceAfterScoreboard();
      default:
        return null;
    }
  }

  handleHostControl(action: HostAction, isAuthorized: boolean, actorName?: string | null): void {
    if (!isAuthorized) {
      throw new GameEngineError('FORBIDDEN', 'Seul l’hôte peut utiliser les contrôles de partie.');
    }

    if (action === 'pause') {
      if (
        this.paused ||
        this.phase === 'HOME_MENU' ||
        this.phase === 'LOBBY' ||
        this.phase === 'PODIUM_FINAL'
      ) {
        return;
      }
      this.paused = true;
      this.pauseCount += 1;
      this.pauseStartedAtMs = Date.now();
      if (this.playtestJournal && this.gameId) {
        this.playtestJournal.recordTimelineEvent({
          gameId: this.gameId,
          eventKey: `pause-${this.pauseCount}`,
          eventType: 'game_paused',
          occurredAtMs: this.pauseStartedAtMs,
          roundIndex: this.roundIndex,
          actorName: actorName ?? null,
          payload: { pausedBy: actorName ?? null },
        });
      }
      if (this.currentActionPhase?.rouletteTargets && !this.currentActionPhase.resolvedTargetId) {
        this.currentActionPhase = { ...this.currentActionPhase, roulettePausedAtMs: Date.now() };
      }
      this.pausedBy = actorName ?? null;
      if (this.phaseEndsAt !== null) {
        this.remainingMsWhenPaused = Math.max(0, this.phaseEndsAt - Date.now());
      }
      if (this.phase === 'ANSWERING') {
        this.answerElapsedMs += Date.now() - this.answerClockStartedAt;
        this.getActiveRoundPlugin()?.onAnsweringPause?.(true, Date.now());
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
      this.waitingForReconnect = false;
      this.paused = false;
      this.pausedBy = null;
      if (this.pauseStartedAtMs !== null) {
        const pauseDurationMs = Math.max(0, Date.now() - this.pauseStartedAtMs);
        this.totalPauseMs += pauseDurationMs;
        this.pauseStartedAtMs = null;
        if (this.playtestJournal && this.gameId) {
          this.playtestJournal.recordTimelineEvent({
            gameId: this.gameId,
            eventKey: `resume-${this.pauseCount}-${Date.now()}`,
            eventType: 'game_resumed',
            occurredAtMs: Date.now(),
            roundIndex: this.roundIndex,
            payload: { pauseDurationMs },
          });
        }
      }
      const advanceHandler = this.getAdvanceHandlerForCurrentPhase();
      const pending = this.currentActionPhase;
      if (pending?.roulettePausedAtMs !== undefined && pending.rouletteStartedAtMs !== undefined) {
        this.currentActionPhase = {
          ...pending,
          rouletteStartedAtMs:
            pending.rouletteStartedAtMs + Date.now() - pending.roulettePausedAtMs,
        };
        delete this.currentActionPhase.roulettePausedAtMs;
      }
      const remaining = this.remainingMsWhenPaused ?? 1000;
      this.remainingMsWhenPaused = null;
      if (
        advanceHandler &&
        !(this.phase === 'ANSWERING' && this.getActiveRoundPlugin()?.noQuestionDeadline)
      ) {
        this.schedulePhaseAdvance(remaining, advanceHandler);
      }
      if (this.phase === 'ANSWERING') {
        this.answerClockStartedAt = Date.now();
        this.getActiveRoundPlugin()?.onAnsweringPause?.(false, this.answerClockStartedAt);
        this.checkAllEligiblePlayersAnswered();
      }
      this.onStateChange();
      return;
    }

    if (action === 'skip') {
      this.waitingForReconnect = false;
      this.paused = false;
      this.pausedBy = null;
      if (this.pauseStartedAtMs !== null) {
        const pauseDurationMs = Math.max(0, Date.now() - this.pauseStartedAtMs);
        this.totalPauseMs += pauseDurationMs;
        this.pauseStartedAtMs = null;
        if (this.playtestJournal && this.gameId) {
          this.playtestJournal.recordTimelineEvent({
            gameId: this.gameId,
            eventKey: `resume-${this.pauseCount}-${Date.now()}`,
            eventType: 'game_resumed',
            occurredAtMs: Date.now(),
            roundIndex: this.roundIndex,
            payload: { pauseDurationMs },
          });
        }
      }
      this.remainingMsWhenPaused = null;
      this.clearTimers();
      const advanceHandler = this.getAdvanceHandlerForCurrentPhase();
      advanceHandler?.();
      return;
    }

    if (action === 'skip_round') {
      if (this.phase === 'HOME_MENU' || this.phase === 'LOBBY' || this.phase === 'PODIUM_FINAL') {
        return;
      }
      const wasScoreboard = this.phase === 'SCOREBOARD';
      this.waitingForReconnect = false;
      this.paused = false;
      this.pausedBy = null;
      if (this.pauseStartedAtMs !== null) {
        const pauseDurationMs = Math.max(0, Date.now() - this.pauseStartedAtMs);
        this.totalPauseMs += pauseDurationMs;
        this.pauseStartedAtMs = null;
        if (this.playtestJournal && this.gameId) {
          this.playtestJournal.recordTimelineEvent({
            gameId: this.gameId,
            eventKey: `resume-${this.pauseCount}-${Date.now()}`,
            eventType: 'game_resumed',
            occurredAtMs: Date.now(),
            roundIndex: this.roundIndex,
            payload: { pauseDurationMs },
          });
        }
      }
      this.remainingMsWhenPaused = null;
      this.clearTimers();
      this.pendingAnswers.clear();
      this.currentReveal = null;
      this.currentActionPhase = null;
      this.currentHostAudioCue = null;
      this.currentPlayerIntro = null;
      this.themeSelection = null;
      if (!wasScoreboard) {
        this.getActiveRoundPlugin()?.onRoundEnd?.(this.buildRuntimeContext());
      }
      if (this.roundIndex + 1 < this.config.rounds.length) {
        this.roundIndex += 1;
        this.enterRoundIntro();
      } else {
        this.enterPodiumFinal();
      }
      return;
    }

    if (action === 'restart') {
      this.pausedBy = null;
      this.resetToLobby(true);
      return;
    }

    if (action === 'quit') {
      this.pausedBy = null;
      this.returnToHomeMenu();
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
        this.schedulePhaseAdvance(this.getReadingFallbackMs(question), () => this.enterAnswering());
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

    const wasInMatch =
      this.gameId !== null &&
      this.phase !== 'HOME_MENU' &&
      this.phase !== 'LOBBY' &&
      this.phase !== 'PODIUM_FINAL';
    if (wasInMatch) {
      this.finalizePlaytestIfActive('INTERRUPTED');
    }
    this.clearTimers();
    this.disposeRoundPlugins();
    this.phase = 'LOBBY';
    this.menuState.lobbyFocusIndex = 0;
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
    this.answerOrderCounter = 0;
    this.currentReveal = null;
    this.currentActionPhase = null;
    this.questionsSinceLastFahh = 99;
    this.reactionSeed = 0;
    this.finalRankingOrder = null;
    this.awards = [];
    this.themeSelection = null;
    this.currentRoundTheme = null;
    this.usedThemesInMatch = [];
    this.themeChooserHistory = [];
    this.usedQuestionIdsInMatch.clear();
    this.waitingForReconnect = false;
    this.paused = false;
    this.pausedBy = null;
    this.remainingMsWhenPaused = null;
    this.pauseCount = 0;
    this.totalPauseMs = 0;
    this.pauseStartedAtMs = null;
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
      player.tempEffect = null;
    }

    this.menuState.lobbyStep = this.playersById.size > 0 ? 'SEATING' : 'SELECT_PRESET';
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
    if (this.phase === 'ACTION_PHASE' && this.currentActionPhase) {
      if (player.playerId === this.currentActionPhase.resolvedTargetId) return 'shocked';
      if (player.playerId === this.currentActionPhase.actorPlayerId) {
        return 'happy';
      }
      if (this.currentActionPhase.resolvedTargetId !== null) {
        return 'idle';
      }
      return this.currentActionPhase.eligibleTargetIds.includes(player.playerId)
        ? 'shocked'
        : 'idle';
    }
    if (this.phase === 'PODIUM_FINAL') {
      const rank = this.computeRanksMap().get(player.playerId) ?? 1;
      return rank === 1 ? 'happy' : 'idle';
    }
    return 'idle';
  }

  private resolveEffectsForPlayer(player: InternalPlayerState, rank: number): EffectOverlay[] {
    const effects: EffectOverlay[] = [];
    if (this.phase === 'PODIUM_FINAL' && rank === 1) {
      effects.push('crown', 'confetti');
    } else if (this.phase === 'SCOREBOARD' && rank === 1 && player.score > 0) {
      effects.push('crown');
    } else if (this.phase === 'REVEAL' && player.lastResult === 'correct') {
      effects.push('confetti');
    } else if (this.phase === 'ACTION_PHASE' && player.tempEffect) {
      effects.push(player.tempEffect);
    }
    return effects;
  }

  private computeRanksMap(): Map<string, number> {
    const activeOrder =
      this.phase === 'HOME_MENU' || this.phase === 'LOBBY'
        ? null
        : (this.getActiveRoundPlugin()?.getFinalRankingOrder?.() ?? this.finalRankingOrder);

    if (activeOrder && activeOrder.length > 0) {
      const ranks = new Map<string, number>();
      let pos = 1;
      for (const pid of activeOrder) {
        if (this.playersById.has(pid)) {
          ranks.set(pid, pos);
          pos += 1;
        }
      }
      for (const player of this.getSortedPlayersBySeat()) {
        if (!ranks.has(player.playerId)) {
          ranks.set(player.playerId, pos);
          pos += 1;
        }
      }
      return ranks;
    }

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
    const hostCtrl = this.hostControllerId
      ? this.controllersByDeviceId.get(this.hostControllerId)
      : undefined;
    return this.getSortedPlayersBySeat().map((player) => {
      const rank = ranks.get(player.playerId) ?? 1;
      const avgResponseTimeMs =
        player.totalAnswered > 0
          ? Math.round(player.totalResponseTimeMs / player.totalAnswered)
          : 0;
      const isHost =
        this.hostControllerId !== null
          ? hostCtrl?.status === 'ready' && player.playerId === hostCtrl.playerId
          : this.hostPlayerId === player.playerId;

      return {
        playerId: player.playerId,
        name: player.name,
        avatarId: player.avatarId,
        buzzerSoundId: player.buzzerSoundId,
        seatIndex: player.seatIndex,
        podiumColor: player.podiumColor,
        score: player.score,
        previousScore: player.previousScore,
        connected: player.connected,
        isHost,
        streak: player.streak,
        maxStreak: player.maxStreak,
        hasAnswered: this.pendingAnswers.has(player.playerId),
        answerOrder: this.pendingAnswers.get(player.playerId)?.order ?? null,
        lastPointsDelta: player.lastPointsDelta,
        correctCount: player.correctCount,
        totalAnswered: player.totalAnswered,
        avgResponseTimeMs,
        rank,
        previousRank: player.previousRank,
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
      this.phase === 'PLAYER_INTRO' ||
      this.phase === 'ROUND_INTRO' ||
      this.phase === 'THEME_SELECT' ||
      this.phase === 'QUESTION_READING' ||
      this.phase === 'ANSWERING' ||
      this.phase === 'REVEAL' ||
      this.phase === 'ACTION_PHASE' ||
      this.phase === 'SCOREBOARD';

    const canReplayAudio =
      this.phase === 'QUESTION_READING' || this.phase === 'ANSWERING' || this.phase === 'REVEAL';

    const hostCtrl = this.hostControllerId
      ? this.controllersByDeviceId.get(this.hostControllerId)
      : undefined;

    const roundState =
      this.phase === 'ROUND_INTRO' ||
      this.phase === 'QUESTION_READING' ||
      this.phase === 'ANSWERING' ||
      this.phase === 'REVEAL' ||
      this.phase === 'ACTION_PHASE' ||
      this.phase === 'SCOREBOARD' ||
      this.phase === 'PODIUM_FINAL'
        ? (this.getActiveRoundPlugin()?.getPublicRoundState?.() ?? null)
        : null;

    return {
      gameId: this.gameId,
      phase: this.phase,
      config: this.config,
      availableRounds: this.roundRegistry.listDefinitions(),
      roundIndex: this.roundIndex,
      totalRounds: this.roundQuestions.length || this.config.rounds.length,
      currentRound: this.phase === 'HOME_MENU' || this.phase === 'LOBBY' ? null : currentRound,
      roundState,
      actionPhase: this.phase === 'ACTION_PHASE' ? this.currentActionPhase : null,
      themeSelection: this.phase === 'THEME_SELECT' ? this.themeSelection : null,
      currentRoundTheme: this.currentRoundTheme,
      questionIndex: this.questionIndex,
      currentQuestion: this.buildPublicQuestion(),
      reveal: this.phase === 'REVEAL' ? this.currentReveal : null,
      hostAudioCue: this.currentHostAudioCue,
      playerIntro: this.phase === 'PLAYER_INTRO' ? this.currentPlayerIntro : null,
      ...(this.phase === 'SCOREBOARD' || this.phase === 'ROUND_INTRO'
        ? { stageSequence: this.stageSequence }
        : {}),
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.paused ? null : this.phaseEndsAt,
      remainingMsWhenPaused: this.paused ? this.remainingMsWhenPaused : null,
      awards: this.phase === 'PODIUM_FINAL' ? this.awards : [],
      hostPlayerId: this.hostPlayerId,
      hostControllerId: this.hostControllerId,
      hostPlayerName: hostCtrl?.status === 'ready' ? hostCtrl.playerName : null,
      audioReplayCounter: this.audioReplayCounter,
      nextTtsFilename: this.getNextTtsFilename(),
      settings: this.settings,
      connectedControllers: this.buildControllerSnapshots(),
      menuState: { ...this.menuState },
      reigningChampion: this.reigningChampion,
      players: this.buildPlayerSnapshots(),
      hostControls: {
        paused: this.paused,
        pausedBy: this.paused ? this.pausedBy : null,
        waitingForReconnect: this.waitingForReconnect,
        canSkip,
        canReplayAudio,
      },
      connectedClients,
      serverTimestamp: Date.now(),
    };
  }
}
