import fs from 'node:fs';
import path from 'node:path';
import {
  TvQuestionAudioEndedPayloadSchema,
  ClientRegisterPayloadSchema,
  CreatePlayerInputSchema,
  HostControlPayloadSchema,
  LobbyUpdateConfigPayloadSchema,
  PingPayloadSchema,
  PlayerAnswerPayloadSchema,
  PlayerJoinPayloadSchema,
  PlayerReconnectPayloadSchema,
  PlayerSelectAvatarPayloadSchema,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type ConnectedClientsCount,
  type HealthResponse,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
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
  listPlayers,
} from './db/players.js';
import { questions } from './db/schema.js';
import { GameEngine, GameEngineError, type GameEngineTimings } from './engine/game-engine.js';
import { buildNetworkInfo } from './network.js';
import { createDefaultRoundRegistry, type RoundRegistry } from './rounds/registry.js';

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
  config: ServerConfig;
  close: () => Promise<void>;
}

export async function createServerApp(
  overrides: Partial<ServerConfig> & { timings?: Partial<GameEngineTimings> } = {},
): Promise<ServerAppContext> {
  const { timings, ...configOverrides } = overrides;
  const config = loadConfig(configOverrides);
  const assetsDir = path.resolve(MONOREPO_ROOT, 'assets');
  fs.mkdirSync(config.ttsStorageDir, { recursive: true });
  fs.mkdirSync(path.join(assetsDir, 'characters'), { recursive: true });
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
    decorateReply: false,
  });

  await app.register(fastifyStatic, {
    root: assetsDir,
    prefix: '/assets/',
    decorateReply: false,
  });

  const io: TypedIOServer = new SocketIOServer(app.server, {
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
  });

  const broadcastState = (): void => {
    io.emit(SOCKET_EVENTS.GAME_STATE, gameEngine.getSnapshot(getConnectedClientsCount()));
  };

  const emitSocketError = (
    socket: {
      id: string;
      emit: (event: typeof SOCKET_EVENTS.SYSTEM_ERROR, payload: { code: string; message: string }) => void;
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

  io.on('connection', (socket) => {
    socket.data.role = 'player';
    socket.emit(SOCKET_EVENTS.GAME_STATE, gameEngine.getSnapshot(getConnectedClientsCount()));

    const isSocketAuthorizedAsHost = (): boolean => {
      if (socket.data.role === 'admin' || socket.data.role === 'tv') {
        return true;
      }
      return gameEngine.isPlayerHost(socket.data.playerId);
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

      socket.data.role = parsed.data.role;
      if (parsed.data.playerId) {
        socket.data.playerId = parsed.data.playerId;
      }
      broadcastState();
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
        gameEngine.submitAnswer(socket.id, parsed.data.choiceIndex, token);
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

    socket.on(SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED, (rawPayload) => {
      const parsed = TvQuestionAudioEndedPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      gameEngine.handleQuestionAudioEnded(parsed.data.questionId);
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
        gameEngine.handleHostControl(parsed.data.action, isSocketAuthorizedAsHost());
      } catch (error) {
        emitSocketError(socket, error, 'HOST_CONTROL_FAILED');
      }
    });

    socket.on('disconnect', () => {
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
    };
  });

  app.get('/api/network-info', async () => {
    return buildNetworkInfo(config);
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
    config,
    close,
  };
}
