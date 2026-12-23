import { SOCKET_EVENTS } from './constants.js';
import type {
  AudioReplayPayload,
  ClientRegisterPayload,
  ClientRole,
  ControllerRegisterPayload,
  FamilyCreateProfilePayload,
  FamilyDeleteProfilePayload,
  FamilyUpdateAvatarPayload,
  GameStateSnapshot,
  HostControlPayload,
  LobbyUpdateConfigPayload,
  MenuNavigatePayload,
  MenuSelectViewPayload,
  PingPayload,
  PlayerAnswerPayload,
  PlayerJoinPayload,
  PlayerReconnectPayload,
  PlayerSelectAvatarPayload,
  PlayerSessionPayload,
  PongPayload,
  QrTogglePayload,
  SettingsUpdatePayload,
  SystemErrorPayload,
  TvQuestionAudioEndedPayload,
} from './schemas.js';

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CLIENT_REGISTER]: (payload: ClientRegisterPayload) => void;
  [SOCKET_EVENTS.CONTROLLER_REGISTER]: (payload: ControllerRegisterPayload) => void;
  [SOCKET_EVENTS.SYSTEM_PING]: (payload: PingPayload) => void;
  [SOCKET_EVENTS.HOST_CONTROL]: (payload: HostControlPayload) => void;
  [SOCKET_EVENTS.MENU_NAVIGATE]: (payload: MenuNavigatePayload) => void;
  [SOCKET_EVENTS.MENU_SELECT_VIEW]: (payload: MenuSelectViewPayload) => void;
  [SOCKET_EVENTS.QR_TOGGLE]: (payload: QrTogglePayload) => void;
  [SOCKET_EVENTS.SETTINGS_UPDATE]: (payload: SettingsUpdatePayload) => void;
  [SOCKET_EVENTS.FAMILY_CREATE_PROFILE]: (payload: FamilyCreateProfilePayload) => void;
  [SOCKET_EVENTS.FAMILY_DELETE_PROFILE]: (payload: FamilyDeleteProfilePayload) => void;
  [SOCKET_EVENTS.FAMILY_UPDATE_AVATAR]: (payload: FamilyUpdateAvatarPayload) => void;
  [SOCKET_EVENTS.FAMILY_CANCEL_INPUT]: () => void;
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
  deviceId?: string;
}
