import { SOCKET_EVENTS } from './constants.js';
import type {
  TvQuestionAudioEndedPayload,
  AudioReplayPayload,
  ClientRegisterPayload,
  ClientRole,
  GameStateSnapshot,
  HostControlPayload,
  LobbyUpdateConfigPayload,
  PingPayload,
  PlayerAnswerPayload,
  PlayerJoinPayload,
  PlayerReconnectPayload,
  PlayerSelectAvatarPayload,
  PlayerSessionPayload,
  PongPayload,
  SystemErrorPayload,
} from './schemas.js';

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CLIENT_REGISTER]: (payload: ClientRegisterPayload) => void;
  [SOCKET_EVENTS.SYSTEM_PING]: (payload: PingPayload) => void;
  [SOCKET_EVENTS.HOST_CONTROL]: (payload: HostControlPayload) => void;
  [SOCKET_EVENTS.PLAYER_JOIN]: (payload: PlayerJoinPayload) => void;
  [SOCKET_EVENTS.PLAYER_RECONNECT]: (payload: PlayerReconnectPayload) => void;
  [SOCKET_EVENTS.PLAYER_LEAVE]: () => void;
  [SOCKET_EVENTS.PLAYER_SELECT_AVATAR]: (payload: PlayerSelectAvatarPayload) => void;
  [SOCKET_EVENTS.LOBBY_UPDATE_CONFIG]: (payload: LobbyUpdateConfigPayload) => void;
  [SOCKET_EVENTS.GAME_START]: () => void;
  [SOCKET_EVENTS.GAME_RESET]: () => void;
  [SOCKET_EVENTS.PLAYER_ANSWER]: (payload: PlayerAnswerPayload) => void;
  [SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED]: (payload: TvQuestionAudioEndedPayload) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.SYSTEM_PONG]: (payload: PongPayload) => void;
  [SOCKET_EVENTS.SYSTEM_ERROR]: (payload: SystemErrorPayload) => void;
  [SOCKET_EVENTS.GAME_STATE]: (snapshot: GameStateSnapshot) => void;
  [SOCKET_EVENTS.PLAYER_SESSION]: (payload: PlayerSessionPayload) => void;
  [SOCKET_EVENTS.AUDIO_REPLAY]: (payload: AudioReplayPayload) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  role: ClientRole;
  playerId?: string;
  sessionToken?: string;
}
