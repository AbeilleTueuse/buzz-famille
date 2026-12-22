import fs from 'node:fs';
import {
  ClientRegisterPayloadSchema,
  HostControlPayloadSchema,
  PingPayloadSchema,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type ConnectedClientsCount,
  type GameStateSnapshot,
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
import { loadConfig, type ServerConfig } from './config.js';
import { createDatabase, runMigrations, type AppDatabase } from './db/index.js';
import { listPlayers } from './db/players.js';
import { questions } from './db/schema.js';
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
  config: ServerConfig;
  close: () => Promise<void>;
}

export async function createServerApp(
  overrides: Partial<ServerConfig> = {},
): Promise<ServerAppContext> {
  const config = loadConfig(overrides);
  fs.mkdirSync(config.ttsStorageDir, { recursive: true });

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

  const io: TypedIOServer = new SocketIOServer(app.server, {
    cors: {
      origin: true,
      credentials: true,
    },
  });

  let hostPaused = false;

  const getConnectedClientsCount = (): ConnectedClientsCount => {
    const counts: ConnectedClientsCount = { tv: 0, player: 0, admin: 0 };
    for (const socket of io.sockets.sockets.values()) {
      const role = socket.data.role;
      counts[role] += 1;
    }
    return counts;
  };

  const buildSnapshot = (): GameStateSnapshot => ({
    gameId: null,
    phase: 'LOBBY',
    roundIndex: 0,
    totalRounds: 0,
    currentRound: null,
    players: [],
    hostControls: {
      paused: hostPaused,
      canSkip: false,
      canReplayAudio: false,
    },
    connectedClients: getConnectedClientsCount(),
    serverTimestamp: Date.now(),
  });

  const broadcastState = (): void => {
    io.emit(SOCKET_EVENTS.GAME_STATE, buildSnapshot());
  };

  io.on('connection', (socket) => {
    socket.data.role = 'player';
    socket.emit(SOCKET_EVENTS.GAME_STATE, buildSnapshot());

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

    socket.on(SOCKET_EVENTS.HOST_CONTROL, (rawPayload) => {
      const parsed = HostControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.SYSTEM_ERROR, {
          code: 'INVALID_HOST_CONTROL',
          message: 'Payload host:control invalide.',
        });
        return;
      }

      if (parsed.data.action === 'pause') {
        hostPaused = true;
      } else if (parsed.data.action === 'resume') {
        hostPaused = false;
      }
      broadcastState();
    });

    socket.on('disconnect', () => {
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

  const close = async (): Promise<void> => {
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
    config,
    close,
  };
}
