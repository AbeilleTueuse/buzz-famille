import { SOCKET_EVENTS } from './constants.js';
import type {
  ClientRegisterPayload,
  ClientRole,
  GameStateSnapshot,
  HostControlPayload,
  PingPayload,
  PongPayload,
  SystemErrorPayload,
} from './schemas.js';

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CLIENT_REGISTER]: (payload: ClientRegisterPayload) => void;
  [SOCKET_EVENTS.SYSTEM_PING]: (payload: PingPayload) => void;
  [SOCKET_EVENTS.HOST_CONTROL]: (payload: HostControlPayload) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.SYSTEM_PONG]: (payload: PongPayload) => void;
  [SOCKET_EVENTS.SYSTEM_ERROR]: (payload: SystemErrorPayload) => void;
  [SOCKET_EVENTS.GAME_STATE]: (snapshot: GameStateSnapshot) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  role: ClientRole;
  playerId?: string;
}
