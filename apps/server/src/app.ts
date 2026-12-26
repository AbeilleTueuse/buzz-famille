import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdminSetHostPayloadSchema,
  AppSettingsPatchSchema,
  ClientRegisterPayloadSchema,
  ControllerIdentifyPayloadSchema,
  ControllerRegisterPayloadSchema,
  CreatePlayerInputSchema,
  FamilyDeleteProfilePayloadSchema,
  FamilyUpdateAvatarPayloadSchema,
  HostControlPayloadSchema,
  HostLineReviewInputSchema,
  LobbyToggleSeatPayloadSchema,
  LobbyUpdateConfigPayloadSchema,
  MenuNavigatePayloadSchema,
  MenuSelectViewPayloadSchema,
  PingPayloadSchema,
  PlayerActionPayloadSchema,
  PlayerAnswerPayloadSchema,
  PlayerLatencyReportPayloadSchema,
  PlayerWagerPayloadSchema,
  PlayerJoinPayloadSchema,
  PlayerReconnectPayloadSchema,
  PlayerSelectAvatarPayloadSchema,
  PlayerSelectThemePayloadSchema,
  PlaytestExportRequestSchema,
  PlaytestGameStatusSchema,
  PlaytestRetentionConfigSchema,
  QrTogglePayloadSchema,
  QuestionFlagInputSchema,
  SettingsUpdatePayloadSchema,
  SOCKET_EVENTS,
  SystemPoweroffRequestSchema,
  TvAudioTelemetryPayloadSchema,
  TvDisplayPatchSchema,
  TvQuestionAudioEndedPayloadSchema,
  TvTechTelemetryPayloadSchema,
  type AssetsManifest,
  type ClientToServerEvents,
  type ConnectedClientsCount,
  type HealthResponse,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
  type SystemPoweroffResponse,
  type SystemPowerStatusResponse,
  type TvDisplayPatch,
  type TvDisplayState,
} from '@buzz/shared';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { loadConfig, MONOREPO_ROOT, type ServerConfig } from './config.js';
import { createDatabase, runMigrations, type AppDatabase } from './db/index.js';
import {
  createOrGetPlayer,
  getLeaderboard,
  getPlayerStatsDetail,
  getReigningChampion,
  listPlayers,
} from './db/players.js';
import { questions } from './db/schema.js';
import { GameEngine, GameEngineError, type GameEngineTimings } from './engine/game-engine.js';
import { HostCommentaryDirector } from './engine/host-commentary.js';
import { buildNetworkInfo } from './network.js';
import {
  anonymizePlaytestReport,
  buildAiAuditBundle,
  buildReportXlsx,
  buildStandaloneHtmlReport,
  writeGameExportBundleToDisk,
} from './playtest/exports.js';
import { PlaytestJournalService } from './playtest/journal.js';
import { createDefaultRoundRegistry, type RoundRegistry } from './rounds/registry.js';
import { HostAudioLibrary } from './tts/host-tts.js';

export type TypedIOServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export interface ServerAppContext {
  app: FastifyInstance;
  io: TypedIOServer;
  db: AppDatabase;
  roundRegistry: RoundRegistry;
  gameEngine: GameEngine;
  playtestJournal: PlaytestJournalService;
  config: ServerConfig;
  close: () => Promise<void>;
}

function scanAssetFilesRecursive(rootDir: string, baseDir = rootDir): string[] {
  if (!fs.existsSync(rootDir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'readme.md') {
      continue;
    }
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...scanAssetFilesRecursive(fullPath, baseDir));
    } else if (entry.isFile()) {
      const relative = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push(relative);
    }
  }
  return results.sort();
}

function normalizeRemoteIp(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim().replace(/^::ffff:/i, '');
  if (
    !trimmed ||
    trimmed === '127.0.0.1' ||
    trimmed === '::1' ||
    trimmed.toLowerCase() === 'localhost'
  ) {
    return null;
  }
  return trimmed;
}

export async function createServerApp(
  overrides: Partial<ServerConfig> & { timings?: Partial<GameEngineTimings> } = {},
): Promise<ServerAppContext> {
  const { timings, ...configOverrides } = overrides;
  const config = loadConfig(configOverrides);
  const assetsDir = path.resolve(MONOREPO_ROOT, 'assets');
  fs.mkdirSync(config.ttsStorageDir, { recursive: true });
  fs.mkdirSync(path.join(assetsDir, 'characters'), { recursive: true });
  fs.mkdirSync(path.join(assetsDir, 'host', 'rick'), { recursive: true });
  fs.mkdirSync(path.join(assetsDir, 'sfx'), { recursive: true });

  const dbConnection = createDatabase(config.databasePath);
  runMigrations(dbConnection.db);

  const roundRegistry = createDefaultRoundRegistry();
  const startedAtMs = Date.now();

  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel },
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(fastifyStatic, {
    root: config.ttsStorageDir,
    prefix: '/audio/tts/',
    maxAge: '7d',
    decorateReply: false,
  });

  await app.register(fastifyStatic, {
    root: assetsDir,
    prefix: '/assets/',
    maxAge: '1d',
    decorateReply: false,
  });

  let webBuildId: string | null = null;
  if (config.serveWebDist) {
    const indexHtmlPath = path.join(config.webDistDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      throw new Error(
        `Build frontend introuvable (${indexHtmlPath}). Lance "npm run build" avant de démarrer en mode déploiement.`,
      );
    }

    const indexHtmlBuffer = fs.readFileSync(indexHtmlPath);
    const indexHtmlText = indexHtmlBuffer.toString('utf8');
    const entryMatch = indexHtmlText.match(/src="(\/static\/index-[^"]+\.js)"/);
    webBuildId =
      entryMatch?.[1] ??
      crypto.createHash('sha1').update(indexHtmlBuffer).digest('hex').slice(0, 12);

    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
      cacheControl: false,
      decorateReply: false,
      setHeaders: (res, filePath) => {
        const normalized = filePath.split(path.sep).join('/');
        if (normalized.includes('/static/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (normalized.endsWith('/index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    });

    const RESERVED_PREFIXES = ['/api', '/audio', '/assets', '/socket.io'];
    app.setNotFoundHandler((request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';
      const isReadMethod = request.method === 'GET' || request.method === 'HEAD';
      const isReserved = RESERVED_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      );
      const looksLikeFile = path.extname(pathname) !== '';

      if (isReadMethod && !isReserved && !looksLikeFile) {
        return reply
          .status(200)
          .header('Cache-Control', 'no-store, no-cache, must-revalidate')
          .type('text/html; charset=utf-8')
          .send(indexHtmlBuffer);
      }

      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Route introuvable : ${request.method} ${pathname}`,
      });
    });
  }

  const io: TypedIOServer = new SocketIOServer(app.server, {
    // Détecter un téléphone silencieux avant la fin d’une question standard.
    pingInterval: 3000,
    pingTimeout: 7000,
    cors: {
      origin: true,
      credentials: true,
    },
  });

  const getConnectedClientsCount = (): ConnectedClientsCount => {
    const counts: ConnectedClientsCount = { tv: 0, player: 0, admin: 0 };
    for (const socket of io.sockets.sockets.values()) {
      counts[socket.data.role] += 1;
    }
    return counts;
  };

  let powerStatusCache: { url: string; available: boolean; checkedAtMs: number } | null = null;
  const POWER_STATUS_CACHE_TTL_MS = 8000;

  const invalidatePowerStatusCache = (): void => {
    powerStatusCache = null;
  };

  const resolvePs4PowerEndpoints = (): { healthUrl: string; poweroffUrl: string } | null => {
    if (config.ps4PowerUrl) {
      try {
        const parsed = new URL(config.ps4PowerUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return null;
        }
        return {
          healthUrl: `${parsed.origin}/health`,
          poweroffUrl: parsed.toString(),
        };
      } catch {
        return null;
      }
    }

    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.role !== 'tv') {
        continue;
      }
      const ip = normalizeRemoteIp(socket.handshake.address);
      if (!ip) {
        continue;
      }
      const host = ip.includes(':') ? `[${ip}]` : ip;
      return {
        healthUrl: `http://${host}:${config.ps4PowerPort}/health`,
        poweroffUrl: `http://${host}:${config.ps4PowerPort}/poweroff`,
      };
    }

    return null;
  };

  const hostCatalogPath = path.resolve(MONOREPO_ROOT, 'data', 'host_lines.json');
  const isMemoryTestDb = config.databasePath === ':memory:';
  const hostAudioLibrary = fs.existsSync(hostCatalogPath)
    ? new HostAudioLibrary({
        ttsStorageDir: config.ttsStorageDir,
        catalogPath: hostCatalogPath,
        apiKey: isMemoryTestDb ? '' : (process.env['GEMINI_API_KEY'] ?? ''),
        model: process.env['GEMINI_TTS_MODEL'],
        voice: process.env['GEMINI_TTS_VOICE'],
        onLog: (msg) => {
          app.log.info(msg);
        },
      })
    : null;
  const hostCommentary = hostAudioLibrary ? new HostCommentaryDirector(hostAudioLibrary) : null;

  const playtestJournal = new PlaytestJournalService({
    db: dbConnection.db,
    sqlite: dbConnection.sqlite,
    hostAudioLibrary,
    onLog: (msg) => {
      app.log.warn(msg);
    },
  });
  playtestJournal.interruptOrphanRunningSessions();

  let tvDisplayState: TvDisplayState = {
    stage3dEnabled: config.tvStage3dEnabled,
    quality: config.tvStage3dQuality,
    benchmark: false,
    benchmarkRunId: 0,
    showFps: config.tvStage3dFps,
  };

  const triggerPlayerNameTts = (name: string | null | undefined): void => {
    if (!hostAudioLibrary || !name) {
      return;
    }
    void hostAudioLibrary.ensurePlayerNameTts(name);
  };

  const gameEngine: GameEngine = new GameEngine({
    db: dbConnection.db,
    sqlite: dbConnection.sqlite,
    roundRegistry,
    onStateChange: () => {
      io.emit(SOCKET_EVENTS.GAME_STATE, gameEngine.getSnapshot(getConnectedClientsCount()));
    },
    onAudioReplay: (payload) => {
      io.emit(SOCKET_EVENTS.AUDIO_REPLAY, payload);
    },
    timings,
    hostCommentary,
    playtestJournal,
    getTvDisplayState: () => ({
      quality: tvDisplayState.quality,
      stage3dEnabled: tvDisplayState.stage3dEnabled,
    }),
  });

  const broadcastState = (): void => {
    io.emit(SOCKET_EVENTS.GAME_STATE, gameEngine.getSnapshot(getConnectedClientsCount()));
  };

  const emitSocketError = (
    socket: {
      id: string;
      emit: (
        event: typeof SOCKET_EVENTS.SYSTEM_ERROR,
        payload: { code: string; message: string },
      ) => void;
    },
    error: unknown,
    fallbackCode: string,
  ): void => {
    if (error instanceof GameEngineError) {
      app.log.warn({ socketId: socket.id, code: error.code }, error.message);
      socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
        code: error.code,
        message: error.message,
      });
      return;
    }
    app.log.error({ socketId: socket.id, err: error }, 'Erreur Socket.IO inattendue');
    socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
      code: fallbackCode,
      message: error instanceof Error ? error.message : 'Erreur inattendue.',
    });
  };

  const applyTvDisplayPatch = (patch: TvDisplayPatch): TvDisplayState => {
    const nextStage3dEnabled = patch.stage3dEnabled ?? tvDisplayState.stage3dEnabled;
    const nextQuality = patch.quality ?? tvDisplayState.quality;
    const requestedBenchmark =
      patch.benchmark !== undefined
        ? patch.benchmark
        : patch.restartBenchmark
          ? true
          : tvDisplayState.benchmark;
    const nextBenchmark = nextStage3dEnabled ? requestedBenchmark : false;
    const startingOrRestartingBenchmark =
      nextBenchmark && (!tvDisplayState.benchmark || Boolean(patch.restartBenchmark));
    const nextBenchmarkRunId = startingOrRestartingBenchmark
      ? tvDisplayState.benchmarkRunId + 1
      : tvDisplayState.benchmarkRunId;
    const nextShowFps =
      patch.showFps !== undefined
        ? patch.showFps
        : startingOrRestartingBenchmark
          ? true
          : tvDisplayState.showFps;

    tvDisplayState = {
      stage3dEnabled: nextStage3dEnabled,
      quality: nextQuality,
      benchmark: nextBenchmark,
      benchmarkRunId: nextBenchmarkRunId,
      showFps: nextShowFps,
    };
    io.emit(SOCKET_EVENTS.TV_DISPLAY_STATE, tvDisplayState);
    return tvDisplayState;
  };

  io.on('connection', (socket) => {
    socket.data.role = 'player';
    socket.emit(SOCKET_EVENTS.GAME_STATE, gameEngine.getSnapshot(getConnectedClientsCount()));
    socket.emit(SOCKET_EVENTS.TV_DISPLAY_STATE, tvDisplayState);

    const isSocketAuthorizedAsHost = (): boolean => {
      if (socket.data.role === 'admin' || socket.data.role === 'tv') {
        return true;
      }
      return gameEngine.isSocketHost(socket.id, socket.data.deviceId, socket.data.playerId);
    };

    socket.on(SOCKET_EVENTS.CLIENT_REGISTER, (rawPayload) => {
      const parsed = ClientRegisterPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_CLIENT_REGISTER',
          message: 'Payload client:register invalide.',
        });
        return;
      }

      const prevRole = socket.data.role;
      socket.data.role = parsed.data.role;
      if (prevRole === 'tv' || parsed.data.role === 'tv') {
        invalidatePowerStatusCache();
      }
      if (parsed.data.playerId) {
        socket.data.playerId = parsed.data.playerId;
      }
      broadcastState();
    });

    socket.on(SOCKET_EVENTS.CONTROLLER_REGISTER, (rawPayload) => {
      const parsed = ControllerRegisterPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_CONTROLLER_REGISTER',
          message: 'Payload controller:register invalide.',
        });
        return;
      }
      socket.data.role = 'player';
      socket.data.deviceId = parsed.data.deviceId;
      gameEngine.registerController(socket.id, parsed.data);
    });

    socket.on(SOCKET_EVENTS.CONTROLLER_IDENTIFY, (rawPayload) => {
      const parsed = ControllerIdentifyPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_CONTROLLER_IDENTIFY',
          message:
            'Veuillez sélectionner un profil ou saisir un prénom valide (1 à 24 caractères).',
        });
        return;
      }
      try {
        const ctrl = gameEngine.identifyController(socket.id, parsed.data);
        socket.data.role = 'player';
        socket.data.deviceId = ctrl.deviceId;
        if (ctrl.playerId) {
          socket.data.playerId = ctrl.playerId;
        }
        triggerPlayerNameTts(ctrl.playerName);
      } catch (error) {
        emitSocketError(socket, error, 'CONTROLLER_IDENTIFY_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.MENU_NAVIGATE, (rawPayload) => {
      const parsed = MenuNavigatePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_MENU_NAVIGATE',
          message: 'Commande menu invalide.',
        });
        return;
      }
      try {
        gameEngine.navigateMenu(
          parsed.data.direction,
          {
            deviceId: parsed.data.deviceId ?? socket.data.deviceId,
            socketId: socket.id,
            isTv: socket.data.role === 'tv' || socket.data.role === 'admin',
          },
          (session) => {
            socket.data.role = 'player';
            socket.data.playerId = session.playerId;
            socket.data.sessionToken = session.sessionToken;
            socket.emit(SOCKET_EVENTS.PLAYER_SESSION, session);
          },
        );
      } catch (error) {
        emitSocketError(socket, error, 'MENU_NAVIGATE_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.MENU_SELECT_VIEW, (rawPayload) => {
      const parsed = MenuSelectViewPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_MENU_VIEW',
          message: 'Vue menu invalide.',
        });
        return;
      }
      gameEngine.selectMenuView(parsed.data, {
        deviceId: parsed.data.deviceId ?? socket.data.deviceId,
        socketId: socket.id,
        isTv: socket.data.role === 'tv' || socket.data.role === 'admin',
      });
    });

    socket.on(SOCKET_EVENTS.QR_TOGGLE, (rawPayload) => {
      const parsed = QrTogglePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_QR_TOGGLE',
          message: 'Action QR invalide.',
        });
        return;
      }
      gameEngine.toggleQrModal(parsed.data.open, {
        deviceId: parsed.data.deviceId ?? socket.data.deviceId,
        socketId: socket.id,
        isTv: socket.data.role === 'tv' || socket.data.role === 'admin',
      });
    });

    socket.on(SOCKET_EVENTS.SETTINGS_UPDATE, (rawPayload) => {
      const parsed = SettingsUpdatePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_SETTINGS',
          message: 'Paramètres invalides.',
        });
        return;
      }
      try {
        const patchKeys = Object.keys(parsed.data.patch);
        const isMuteOnlyInMatch =
          patchKeys.length > 0 &&
          patchKeys.every((key) => key === 'muted') &&
          gameEngine.isPlayerInActiveMatch(socket.id, socket.data.deviceId, socket.data.playerId);
        gameEngine.updateSettings(
          parsed.data.patch,
          isMuteOnlyInMatch
            ? { isTv: true }
            : {
                deviceId: parsed.data.deviceId ?? socket.data.deviceId,
                socketId: socket.id,
                isTv: socket.data.role === 'tv' || socket.data.role === 'admin',
              },
        );
      } catch (error) {
        emitSocketError(socket, error, 'SETTINGS_UPDATE_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.FAMILY_DELETE_PROFILE, (rawPayload) => {
      if (!isSocketAuthorizedAsHost()) {
        return;
      }
      const parsed = FamilyDeleteProfilePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      try {
        gameEngine.deleteFamilyProfile(parsed.data.playerId);
      } catch (error) {
        emitSocketError(socket, error, 'DELETE_PROFILE_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.FAMILY_UPDATE_AVATAR, (rawPayload) => {
      if (!isSocketAuthorizedAsHost()) {
        return;
      }
      const parsed = FamilyUpdateAvatarPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      try {
        gameEngine.updateFamilyProfileAvatar(parsed.data.playerId, parsed.data.avatarId);
      } catch (error) {
        emitSocketError(socket, error, 'UPDATE_AVATAR_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.SYSTEM_PING, (rawPayload) => {
      const parsed = PingPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_PING',
          message: 'Payload system:ping invalide.',
        });
        return;
      }

      socket.emit(SOCKET_EVENTS.SYSTEM_PONG, {
        clientSentAt: parsed.data.clientSentAt,
        serverTimestamp: Date.now(),
      });
    });

    socket.on(SOCKET_EVENTS.PLAYER_JOIN, (rawPayload) => {
      const parsed = PlayerJoinPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_PLAYER_JOIN',
          message: 'Veuillez saisir un prénom valide (1 à 24 caractères).',
        });
        return;
      }

      try {
        const session = gameEngine.joinPlayer(socket.id, parsed.data);
        socket.data.role = 'player';
        socket.data.playerId = session.playerId;
        socket.data.sessionToken = session.sessionToken;
        socket.emit(SOCKET_EVENTS.PLAYER_SESSION, session);
        triggerPlayerNameTts(session.name);
      } catch (error) {
        emitSocketError(socket, error, 'PLAYER_JOIN_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_RECONNECT, (rawPayload) => {
      const parsed = PlayerReconnectPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_RECONNECT',
          message: 'Jeton de session invalide.',
        });
        return;
      }

      try {
        const session = gameEngine.reconnectPlayer(socket.id, parsed.data.sessionToken);
        socket.data.role = 'player';
        socket.data.playerId = session.playerId;
        socket.data.sessionToken = session.sessionToken;
        socket.emit(SOCKET_EVENTS.PLAYER_SESSION, session);
      } catch (error) {
        emitSocketError(socket, error, 'RECONNECT_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_LEAVE, () => {
      gameEngine.leavePlayer(socket.id);
      socket.data.playerId = undefined;
      socket.data.sessionToken = undefined;
    });

    socket.on(SOCKET_EVENTS.PLAYER_SELECT_AVATAR, (rawPayload) => {
      const parsed = PlayerSelectAvatarPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_AVATAR',
          message: 'Personnage invalide.',
        });
        return;
      }

      try {
        const token = parsed.data.sessionToken ?? socket.data.sessionToken;
        gameEngine.selectAvatar(socket.id, parsed.data.avatarId, token);
        const boundPlayerId = gameEngine.getPlayerIdBySocket(socket.id);
        if (boundPlayerId) {
          socket.data.playerId = boundPlayerId;
        }
        if (token) {
          socket.data.sessionToken = token;
        }
      } catch (error) {
        emitSocketError(socket, error, 'SELECT_AVATAR_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.LOBBY_UPDATE_CONFIG, (rawPayload) => {
      const parsed = LobbyUpdateConfigPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_CONFIG',
          message: 'Configuration de partie invalide.',
        });
        return;
      }

      try {
        gameEngine.updateConfig(parsed.data.config, isSocketAuthorizedAsHost());
      } catch (error) {
        emitSocketError(socket, error, 'CONFIG_UPDATE_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.LOBBY_TOGGLE_SEAT, (rawPayload) => {
      const parsed = LobbyToggleSeatPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_SEAT_ACTION',
          message: 'Action de pupitre invalide.',
        });
        return;
      }

      try {
        const result = gameEngine.toggleLobbySeat(socket.id, {
          deviceId: parsed.data.deviceId ?? socket.data.deviceId,
          seated: parsed.data.seated,
        });
        if (result.session) {
          socket.data.role = 'player';
          socket.data.playerId = result.session.playerId;
          socket.data.sessionToken = result.session.sessionToken;
          socket.emit(SOCKET_EVENTS.PLAYER_SESSION, result.session);
        } else if (!result.seated) {
          socket.data.sessionToken = undefined;
        }
      } catch (error) {
        emitSocketError(socket, error, 'LOBBY_SEAT_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.GAME_START, () => {
      try {
        gameEngine.startGame(isSocketAuthorizedAsHost());
      } catch (error) {
        emitSocketError(socket, error, 'GAME_START_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.GAME_RESET, () => {
      try {
        gameEngine.resetToLobby(isSocketAuthorizedAsHost());
      } catch (error) {
        emitSocketError(socket, error, 'GAME_RESET_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_SELECT_THEME, (rawPayload) => {
      const parsed = PlayerSelectThemePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_THEME',
          message: 'Choix de thème invalide.',
        });
        return;
      }

      try {
        const token = parsed.data.sessionToken ?? socket.data.sessionToken;
        gameEngine.selectRoundTheme(socket.id, parsed.data.categoryIndex, token);
        const boundPlayerId = gameEngine.getPlayerIdBySocket(socket.id);
        if (boundPlayerId) {
          socket.data.playerId = boundPlayerId;
        }
        if (token) {
          socket.data.sessionToken = token;
        }
      } catch (error) {
        emitSocketError(socket, error, 'SELECT_THEME_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_WAGER, (raw) => {
      const parsed = PlayerWagerPayloadSchema.safeParse(raw);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_WAGER',
          message: 'Mise invalide.',
        });
        return;
      }
      try {
        gameEngine.submitWager(socket.id, {
          ...parsed.data,
          sessionToken: parsed.data.sessionToken ?? socket.data.sessionToken,
        });
      } catch (error) {
        emitSocketError(socket, error, 'WAGER_FAILED');
      }
    });
    socket.on(SOCKET_EVENTS.PLAYER_ANSWER, (rawPayload) => {
      const parsed = PlayerAnswerPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_ANSWER',
          message: 'Réponse invalide.',
        });
        return;
      }

      try {
        const token = parsed.data.sessionToken ?? socket.data.sessionToken;
        gameEngine.submitAnswer(socket.id, parsed.data.choiceIndex, token, parsed.data.turnId);
        const boundPlayerId = gameEngine.getPlayerIdBySocket(socket.id);
        if (boundPlayerId) {
          socket.data.playerId = boundPlayerId;
        }
        if (token) {
          socket.data.sessionToken = token;
        }
      } catch (error) {
        emitSocketError(socket, error, 'ANSWER_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_ACTION, (rawPayload) => {
      const parsed = PlayerActionPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_ACTION',
          message: 'Action invalide.',
        });
        return;
      }

      try {
        const token = parsed.data.sessionToken ?? socket.data.sessionToken;
        gameEngine.submitPlayerAction(socket.id, parsed.data.targetPlayerId, token);
        const boundPlayerId = gameEngine.getPlayerIdBySocket(socket.id);
        if (boundPlayerId) {
          socket.data.playerId = boundPlayerId;
        }
        if (token) {
          socket.data.sessionToken = token;
        }
      } catch (error) {
        emitSocketError(socket, error, 'ACTION_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED, (rawPayload) => {
      if (socket.data.role !== 'tv') return;
      const parsed = TvQuestionAudioEndedPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      gameEngine.handleQuestionAudioEnded(parsed.data.questionId);
    });

    socket.on(SOCKET_EVENTS.TV_AUDIO_TELEMETRY, (rawPayload) => {
      if (socket.data.role !== 'tv') {
        return;
      }
      const parsed = TvAudioTelemetryPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      playtestJournal.applyAudioTelemetry(gameEngine.getActiveGameId(), parsed.data);
    });

    socket.on(SOCKET_EVENTS.TV_TECH_TELEMETRY, (rawPayload) => {
      if (socket.data.role !== 'tv') {
        return;
      }
      const parsed = TvTechTelemetryPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      playtestJournal.recordTechTelemetry(gameEngine.getActiveGameId(), parsed.data);
    });

    socket.on(SOCKET_EVENTS.PLAYER_LATENCY_REPORT, (rawPayload) => {
      const parsed = PlayerLatencyReportPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      playtestJournal.recordPlayerLatency(gameEngine.getActiveGameId(), parsed.data.rttMs);
    });

    socket.on(SOCKET_EVENTS.HOST_CONTROL, (rawPayload) => {
      const parsed = HostControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_HOST_CONTROL',
          message: 'Payload host:control invalide.',
        });
        return;
      }

      try {
        const canControl =
          isSocketAuthorizedAsHost() ||
          gameEngine.isPlayerInActiveMatch(socket.id, socket.data.deviceId, socket.data.playerId);
        const actorName = gameEngine.getActorDisplayName(
          socket.id,
          socket.data.deviceId,
          socket.data.playerId,
        );
        gameEngine.handleHostControl(parsed.data.action, canControl, actorName);
      } catch (error) {
        emitSocketError(socket, error, 'HOST_CONTROL_FAILED');
      }
    });

    socket.on(SOCKET_EVENTS.ADMIN_UPDATE_TV_DISPLAY, (rawPayload) => {
      if (socket.data.role !== 'admin' && socket.data.role !== 'tv') {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'ADMIN_ONLY',
          message: "Seul le panneau /admin ou /tv peut modifier l'affichage TV.",
        });
        return;
      }
      const parsed = TvDisplayPatchSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_TV_DISPLAY',
          message: "Paramètres d'affichage TV invalides.",
        });
        return;
      }
      applyTvDisplayPatch(parsed.data);
    });

    socket.on(SOCKET_EVENTS.ADMIN_SET_HOST, (rawPayload) => {
      if (socket.data.role !== 'admin' && socket.data.role !== 'tv') {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'ADMIN_ONLY',
          message: "Seul le panneau /admin ou /tv peut changer l'hôte.",
        });
        return;
      }
      const parsed = AdminSetHostPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_SET_HOST',
          message: "Cible d'hôte invalide.",
        });
        return;
      }
      try {
        gameEngine.setHost(parsed.data, true);
      } catch (error) {
        emitSocketError(socket, error, 'SET_HOST_FAILED');
      }
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'tv') {
        invalidatePowerStatusCache();
      }
      gameEngine.handleDisconnect(socket.id);
      broadcastState();
    });
  });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    const countRow = dbConnection.db
      .select({ count: sql<number>`count(*)` })
      .from(questions)
      .get();

    return {
      status: 'ok',
      service: 'buzz-famille-server',
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round((Date.now() - startedAtMs) / 100) / 10,
      db: 'ok',
      questionCount: Number(countRow?.count ?? 0),
      registeredRounds: roundRegistry.listIds(),
      webBuildId,
    };
  });

  app.get('/api/network-info', async () => {
    return buildNetworkInfo(config);
  });

  app.get('/api/system/power-status', async (): Promise<SystemPowerStatusResponse> => {
    const endpoints = resolvePs4PowerEndpoints();
    if (!endpoints) {
      return { available: false };
    }
    const nowMs = Date.now();
    if (
      powerStatusCache &&
      powerStatusCache.url === endpoints.healthUrl &&
      nowMs - powerStatusCache.checkedAtMs < POWER_STATUS_CACHE_TTL_MS
    ) {
      return { available: powerStatusCache.available };
    }
    let available = false;
    try {
      const res = await fetch(endpoints.healthUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(450),
      });
      available = res.ok;
    } catch {
      available = false;
    }
    powerStatusCache = { url: endpoints.healthUrl, available, checkedAtMs: nowMs };
    return { available };
  });

  app.post('/api/system/poweroff', async (request, reply) => {
    const parsed = SystemPoweroffRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_REQUEST',
        message: 'Requête d’extinction invalide.',
      });
    }
    if (!gameEngine.isHostDeviceId(parsed.data.deviceId)) {
      return reply.status(403).send({
        error: 'HOST_ONLY',
        message: 'Seul l’hôte peut éteindre la PS4.',
      });
    }
    const endpoints = resolvePs4PowerEndpoints();
    if (!endpoints) {
      return reply.status(503).send({
        error: 'PS4_NOT_CONFIGURED',
        message: 'Aucune PS4 détectée pour l’extinction à distance.',
      });
    }
    try {
      const res = await fetch(endpoints.poweroffUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return reply.status(502).send({
          error: 'PS4_UNREACHABLE',
          message: 'Impossible de joindre l’agent d’extinction PS4.',
        });
      }
      const responsePayload: SystemPoweroffResponse = {
        ok: true,
        message: 'Ordre d’extinction envoyé à la PS4.',
      };
      return responsePayload;
    } catch {
      return reply.status(502).send({
        error: 'PS4_UNREACHABLE',
        message: 'Impossible de joindre l’agent d’extinction PS4.',
      });
    }
  });

  app.get('/api/assets-manifest', async (): Promise<AssetsManifest> => {
    return {
      characters: scanAssetFilesRecursive(path.join(assetsDir, 'characters')),
      host: scanAssetFilesRecursive(path.join(assetsDir, 'host')),
      sfx: scanAssetFilesRecursive(path.join(assetsDir, 'sfx')),
    };
  });

  app.get('/api/rounds', async () => {
    return {
      rounds: roundRegistry.listDefinitions(),
    };
  });

  app.get('/api/players', async () => {
    return {
      players: listPlayers(dbConnection.db),
    };
  });

  app.post('/api/players', async (request, reply) => {
    const parsed = CreatePlayerInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_PLAYER_INPUT',
        message: 'Le prénom doit contenir entre 1 et 24 caractères.',
      });
    }
    const player = createOrGetPlayer(dbConnection.db, parsed.data);
    triggerPlayerNameTts(player.name);
    return reply.status(201).send({ player });
  });

  app.get('/api/players/:id/stats', async (request, reply) => {
    const params = request.params as { id?: string };
    const playerId = params.id?.trim();
    if (!playerId) {
      return reply.status(400).send({ error: 'INVALID_ID', message: 'ID joueur manquant.' });
    }
    const detail = getPlayerStatsDetail(dbConnection.db, playerId);
    if (!detail) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Joueur introuvable.' });
    }
    return detail;
  });

  app.get('/api/stats/leaderboard', async () => {
    return {
      players: getLeaderboard(dbConnection.db),
    };
  });

  app.get('/api/stats/champion', async () => {
    return {
      champion: getReigningChampion(dbConnection.db),
    };
  });

  app.get('/api/settings', async () => {
    return {
      settings: gameEngine.getSettings(),
    };
  });

  app.patch('/api/settings', async (request, reply) => {
    const parsed = AppSettingsPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_SETTINGS',
        message: 'Paramètres invalides.',
      });
    }
    const settings = gameEngine.updateSettings(parsed.data, { isTv: true });
    return { settings };
  });

  app.get('/api/tv-display', async () => {
    return {
      tvDisplay: tvDisplayState,
    };
  });

  app.patch('/api/tv-display', async (request, reply) => {
    const parsed = TvDisplayPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_TV_DISPLAY',
        message: "Paramètres d'affichage TV invalides.",
      });
    }
    const tvDisplay = applyTvDisplayPatch(parsed.data);
    return { tvDisplay };
  });

  app.post('/api/admin/set-host', async (request, reply) => {
    const parsed = AdminSetHostPayloadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_SET_HOST',
        message: "Cible d'hôte invalide.",
      });
    }
    try {
      gameEngine.setHost(parsed.data, true);
      const snap = gameEngine.getSnapshot(getConnectedClientsCount());
      return {
        hostControllerId: snap.hostControllerId,
        hostPlayerId: snap.hostPlayerId,
        hostPlayerName: snap.hostPlayerName,
      };
    } catch (error) {
      if (error instanceof GameEngineError) {
        return reply.status(404).send({
          error: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  });

  app.patch('/api/players/:id', async (request, reply) => {
    const params = request.params as { id?: string };
    const playerId = params.id?.trim();
    const body = request.body as { avatarId?: unknown } | undefined;
    const avatarId = typeof body?.avatarId === 'string' ? body.avatarId : '';
    if (!playerId || !avatarId) {
      return reply.status(400).send({ error: 'INVALID_INPUT', message: 'ID ou avatar manquant.' });
    }
    try {
      gameEngine.updateFamilyProfileAvatar(playerId, avatarId);
      const detail = getPlayerStatsDetail(dbConnection.db, playerId);
      return detail ? { player: detail.player } : reply.status(404).send({ error: 'NOT_FOUND' });
    } catch (error) {
      return reply.status(400).send({
        error: 'INVALID_AVATAR',
        message: error instanceof Error ? error.message : 'Avatar invalide.',
      });
    }
  });

  app.delete('/api/players/:id', async (request, reply) => {
    const params = request.params as { id?: string };
    const playerId = params.id?.trim();
    if (!playerId) {
      return reply.status(400).send({ error: 'INVALID_ID', message: 'ID joueur manquant.' });
    }
    try {
      const deleted = gameEngine.deleteFamilyProfile(playerId);
      if (!deleted) {
        return reply.status(404).send({ error: 'NOT_FOUND', message: 'Joueur introuvable.' });
      }
      return { deleted: true };
    } catch (error) {
      if (error instanceof GameEngineError) {
        return reply.status(409).send({ error: error.code, message: error.message });
      }
      throw error;
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Journal automatique des parties & évaluation des commentaires (/admin)
  // ───────────────────────────────────────────────────────────────────────────

  app.get('/api/playtests/games', async (request) => {
    const q = request.query as {
      date?: string;
      player?: string;
      roundType?: string;
      status?: string;
    };
    const statusParsed = q.status ? PlaytestGameStatusSchema.safeParse(q.status) : null;
    const gamesList = playtestJournal.listGames({
      date: q.date?.trim() || undefined,
      player: q.player?.trim() || undefined,
      roundType: q.roundType?.trim() || undefined,
      status: statusParsed?.success ? statusParsed.data : undefined,
    });
    return { games: gamesList };
  });

  app.get('/api/playtests/games/:id', async (request, reply) => {
    const params = request.params as { id?: string };
    const gameId = params.id?.trim();
    if (!gameId || !/^[a-zA-Z0-9_-]{1,80}$/.test(gameId)) {
      return reply.status(400).send({ error: 'INVALID_GAME_ID', message: 'Identifiant invalide.' });
    }
    const report = playtestJournal.buildGameReport(gameId);
    if (!report) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapport introuvable.' });
    }
    return { report };
  });

  app.get('/api/playtests/comments', async (request) => {
    const q = request.query as {
      search?: string;
      category?: string;
      context?: string;
      status?: string;
      player?: string;
    };
    const allowedStatus = ['all', 'reviewed', 'unreviewed', 'error', 'repeated'] as const;
    const status = allowedStatus.includes(q.status as (typeof allowedStatus)[number])
      ? (q.status as (typeof allowedStatus)[number])
      : 'all';
    const comments = playtestJournal.listCommentsCatalog({
      search: q.search?.trim() || undefined,
      category: q.category?.trim() || undefined,
      context: q.context?.trim() || undefined,
      status,
      player: q.player?.trim() || undefined,
    });
    return { comments };
  });

  app.post('/api/playtests/comments/review', async (request, reply) => {
    const parsed = HostLineReviewInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_REVIEW',
        message: 'Évaluation invalide.',
      });
    }
    const review = playtestJournal.upsertHostLineReview(parsed.data);
    return { review };
  });

  app.post('/api/playtests/questions/flag', async (request, reply) => {
    const parsed = QuestionFlagInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_QUESTION_FLAG',
        message: 'Signalement invalide.',
      });
    }
    const flag = playtestJournal.addQuestionFlag(parsed.data);
    return reply.status(201).send({ flag });
  });

  app.get('/api/playtests/analytics', async () => {
    return { analytics: playtestJournal.getGlobalAnalytics() };
  });

  app.get('/api/playtests/retention', async () => {
    return { retention: playtestJournal.getRetentionConfig() };
  });

  app.patch('/api/playtests/retention', async (request, reply) => {
    const parsed = PlaytestRetentionConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'INVALID_RETENTION',
        message: 'Configuration de conservation invalide.',
      });
    }
    const retention = playtestJournal.updateRetentionConfig(parsed.data);
    return { retention };
  });

  app.get('/api/playtests/games/:id/export/:format', async (request, reply) => {
    const params = request.params as { id?: string; format?: string };
    const query = request.query as { anonymize?: string };
    const gameId = params.id?.trim();
    const format = params.format?.trim().toLowerCase();
    if (!gameId || !/^[a-zA-Z0-9_-]{1,80}$/.test(gameId)) {
      return reply.status(400).send({ error: 'INVALID_GAME_ID', message: 'Identifiant invalide.' });
    }
    const rawReport = playtestJournal.buildGameReport(gameId);
    if (!rawReport) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapport introuvable.' });
    }
    const anonymize = query.anonymize === '1' || query.anonymize === 'true';
    const report = anonymize ? anonymizePlaytestReport(rawReport) : rawReport;
    const prefix = `buzz-playtest-${report.game.startedAt.slice(0, 10)}-${report.game.code}`;

    if (format === 'json') {
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${prefix}.json"`)
        .send(JSON.stringify(report, null, 2));
    }
    if (format === 'ai') {
      const bundle = buildAiAuditBundle(report);
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${prefix}-audit-ia.json"`)
        .send(JSON.stringify(bundle, null, 2));
    }
    if (format === 'feedback') {
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${prefix}-feedback.json"`)
        .send(JSON.stringify({ reviews: playtestJournal.getAllReviews() }, null, 2));
    }
    if (format === 'html') {
      return reply
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${prefix}.html"`)
        .send(buildStandaloneHtmlReport(report));
    }
    if (format === 'xlsx') {
      const buffer = buildReportXlsx(report);
      return reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', `attachment; filename="${prefix}.xlsx"`)
        .send(buffer);
    }
    return reply.status(400).send({ error: 'INVALID_FORMAT', message: 'Format non supporté.' });
  });

  app.post('/api/playtests/games/:id/save-bundle', async (request, reply) => {
    const params = request.params as { id?: string };
    const gameId = params.id?.trim();
    if (!gameId || !/^[a-zA-Z0-9_-]{1,80}$/.test(gameId)) {
      return reply.status(400).send({ error: 'INVALID_GAME_ID', message: 'Identifiant invalide.' });
    }
    const parsedBody = PlaytestExportRequestSchema.safeParse(request.body ?? {});
    const rawReport = playtestJournal.buildGameReport(gameId);
    if (!rawReport) {
      return reply.status(404).send({ error: 'NOT_FOUND', message: 'Rapport introuvable.' });
    }
    const report =
      parsedBody.success && parsedBody.data.anonymizePlayers
        ? anonymizePlaytestReport(rawReport)
        : rawReport;
    const storageRoot = path.dirname(config.ttsStorageDir);
    const saved = writeGameExportBundleToDisk({
      storageRoot,
      report,
      reviews: playtestJournal.getAllReviews(),
    });
    return {
      ok: true,
      relativeDir: path.relative(MONOREPO_ROOT, saved.dir).split(path.sep).join('/'),
      files: saved.files,
    };
  });

  app.post('/api/playtests/export-batch', async (request, reply) => {
    const parsed = PlaytestExportRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'INVALID_REQUEST', message: 'Requête invalide.' });
    }
    const targetIds =
      parsed.data.gameIds && parsed.data.gameIds.length > 0
        ? parsed.data.gameIds
        : playtestJournal
            .listGames()
            .slice(0, 20)
            .map((g) => g.gameId);
    const reports = targetIds
      .map((id) => playtestJournal.buildGameReport(id))
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .map((r) => (parsed.data.anonymizePlayers ? anonymizePlaytestReport(r) : r));
    return reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="buzz-playtest-batch-audit-ia.json"')
      .send(
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            gameCount: reports.length,
            globalAnalytics: playtestJournal.getGlobalAnalytics(),
            reports,
          },
          null,
          2,
        ),
      );
  });

  const close = async (): Promise<void> => {
    gameEngine.dispose();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    await app.close();
    dbConnection.close();
  };

  return {
    app,
    io,
    db: dbConnection.db,
    roundRegistry,
    gameEngine,
    playtestJournal,
    config,
    close,
  };
}
