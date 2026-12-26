import { SOCKET_EVENTS } from './constants.js';
import type {
  AdminSetHostPayload,
  AudioReplayPayload,
  ClientRegisterPayload,
  ClientRole,
  ControllerIdentifyPayload,
  ControllerRegisterPayload,
  FamilyDeleteProfilePayload,
  FamilyUpdateAvatarPayload,
  GameStateSnapshot,
  HostControlPayload,
  LobbyToggleSeatPayload,
  LobbyUpdateConfigPayload,
  MenuNavigatePayload,
  MenuSelectViewPayload,
  PingPayload,
  PlayerActionPayload,
  PlayerAnswerPayload,
  PlayerWagerPayload,
  PlayerJoinPayload,
  PlayerReconnectPayload,
  PlayerSelectAvatarPayload,
  PlayerSelectThemePayload,
  PlayerSessionPayload,
  PongPayload,
  QrTogglePayload,
  SettingsUpdatePayload,
  SystemErrorPayload,
  TvDisplayPatch,
  TvDisplayState,
  TvQuestionAudioEndedPayload,
} from './schemas.js';
import type {
  PlayerLatencyReportPayload,
  TvAudioTelemetryPayload,
  TvTechTelemetryPayload,
} from './playtest.js';

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CLIENT_REGISTER]: (payload: ClientRegisterPayload) => void;
  [SOCKET_EVENTS.CONTROLLER_REGISTER]: (payload: ControllerRegisterPayload) => void;
  [SOCKET_EVENTS.CONTROLLER_IDENTIFY]: (payload: ControllerIdentifyPayload) => void;
  [SOCKET_EVENTS.SYSTEM_PING]: (payload: PingPayload) => void;
  [SOCKET_EVENTS.HOST_CONTROL]: (payload: HostControlPayload) => void;
  [SOCKET_EVENTS.MENU_NAVIGATE]: (payload: MenuNavigatePayload) => void;
  [SOCKET_EVENTS.MENU_SELECT_VIEW]: (payload: MenuSelectViewPayload) => void;
  [SOCKET_EVENTS.QR_TOGGLE]: (payload: QrTogglePayload) => void;
  [SOCKET_EVENTS.SETTINGS_UPDATE]: (payload: SettingsUpdatePayload) => void;
  [SOCKET_EVENTS.FAMILY_DELETE_PROFILE]: (payload: FamilyDeleteProfilePayload) => void;
  [SOCKET_EVENTS.FAMILY_UPDATE_AVATAR]: (payload: FamilyUpdateAvatarPayload) => void;
  [SOCKET_EVENTS.PLAYER_JOIN]: (payload: PlayerJoinPayload) => void;
  [SOCKET_EVENTS.PLAYER_RECONNECT]: (payload: PlayerReconnectPayload) => void;
  [SOCKET_EVENTS.PLAYER_LEAVE]: () => void;
  [SOCKET_EVENTS.PLAYER_SELECT_AVATAR]: (payload: PlayerSelectAvatarPayload) => void;
  [SOCKET_EVENTS.LOBBY_UPDATE_CONFIG]: (payload: LobbyUpdateConfigPayload) => void;
  [SOCKET_EVENTS.LOBBY_TOGGLE_SEAT]: (payload: LobbyToggleSeatPayload) => void;
  [SOCKET_EVENTS.GAME_START]: () => void;
  [SOCKET_EVENTS.GAME_RESET]: () => void;
  [SOCKET_EVENTS.PLAYER_SELECT_THEME]: (payload: PlayerSelectThemePayload) => void;
  [SOCKET_EVENTS.PLAYER_WAGER]: (payload: PlayerWagerPayload) => void;
  [SOCKET_EVENTS.PLAYER_ANSWER]: (payload: PlayerAnswerPayload) => void;
  [SOCKET_EVENTS.PLAYER_ACTION]: (payload: PlayerActionPayload) => void;
  [SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED]: (payload: TvQuestionAudioEndedPayload) => void;
  [SOCKET_EVENTS.TV_AUDIO_TELEMETRY]: (payload: TvAudioTelemetryPayload) => void;
  [SOCKET_EVENTS.TV_TECH_TELEMETRY]: (payload: TvTechTelemetryPayload) => void;
  [SOCKET_EVENTS.PLAYER_LATENCY_REPORT]: (payload: PlayerLatencyReportPayload) => void;
  [SOCKET_EVENTS.ADMIN_UPDATE_TV_DISPLAY]: (payload: TvDisplayPatch) => void;
  [SOCKET_EVENTS.ADMIN_SET_HOST]: (payload: AdminSetHostPayload) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.SYSTEM_PONG]: (payload: PongPayload) => void;
  [SOCKET_EVENTS.SYSTEM_ERROR]: (payload: SystemErrorPayload) => void;
  [SOCKET_EVENTS.GAME_STATE]: (snapshot: GameStateSnapshot) => void;
  [SOCKET_EVENTS.PLAYER_SESSION]: (payload: PlayerSessionPayload) => void;
  [SOCKET_EVENTS.AUDIO_REPLAY]: (payload: AudioReplayPayload) => void;
  [SOCKET_EVENTS.TV_DISPLAY_STATE]: (payload: TvDisplayState) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  role: ClientRole;
  playerId?: string;
  sessionToken?: string;
  deviceId?: string;
}
