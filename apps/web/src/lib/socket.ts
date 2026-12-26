import {
  SOCKET_EVENTS,
  type AdminSetHostPayload,
  type AppSettingsPatch,
  type AudioReplayPayload,
  type ClientRole,
  type ClientToServerEvents,
  type ControllerIdentifyPayload,
  type GameConfig,
  type GameStateSnapshot,
  type HostAction,
  type MenuNavDirection,
  type MenuSelectViewPayload,
  type PlayerJoinPayload,
  type PlayerLatencyReportPayload,
  type Wager,
  type PlayerSessionPayload,
  type ServerToClientEvents,
  type SystemErrorPayload,
  type TvAudioTelemetryPayload,
  type TvDisplayPatch,
  type TvDisplayState,
  type TvTechTelemetryPayload,
} from '@buzz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';
export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SESSION_STORAGE_KEY = 'buzz_famille_session';
export const DEVICE_ID_STORAGE_KEY = 'buzz_famille_device_id';
export const LAST_PLAYER_ID_STORAGE_KEY = 'buzz_famille_last_player_id';

export function readStoredSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function readRememberedPlayerId(): string | undefined {
  try {
    return window.localStorage.getItem(LAST_PLAYER_ID_STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeRememberedPlayerId(playerId: string | null): void {
  try {
    if (playerId) {
      window.localStorage.setItem(LAST_PLAYER_ID_STORAGE_KEY, playerId);
    } else {
      window.localStorage.removeItem(LAST_PLAYER_ID_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export interface SocketConnectionState {
  status: ConnectionStatus;
  socketId: string | null;
  deviceId: string | null;
  rttMs: number | null;
  lastPongAt: string | null;
  gameState: GameStateSnapshot | null;
  session: PlayerSessionPayload | null;
  lastError: SystemErrorPayload | null;
  audioReplay: AudioReplayPayload | null;
  tvDisplay: TvDisplayState | null;
  clearError: () => void;
  sendPing: () => void;
  joinPlayer: (payload: PlayerJoinPayload) => void;
  leavePlayer: () => void;
  selectAvatar: (avatarId: string) => void;
  updateConfig: (config: GameConfig) => void;
  startGame: () => void;
  resetGame: () => void;
  selectTheme: (categoryIndex: number) => void;
  submitWager: (amount: Wager, questionId: string) => void;
  submitAnswer: (choiceIndex: number, turnId?: string) => void;
  submitAction: (targetPlayerId?: string) => void;
  sendHostControl: (action: HostAction) => void;
  notifyQuestionAudioEnded: (questionId: string) => void;
  navigateMenu: (direction: MenuNavDirection) => void;
  selectMenuView: (payload: MenuSelectViewPayload) => void;
  toggleQrModal: (open?: boolean) => void;
  toggleLobbySeat: (seated?: boolean) => void;
  updateSettings: (patch: AppSettingsPatch) => void;
  identifyController: (payload: Omit<ControllerIdentifyPayload, 'deviceId'>) => void;
  deleteFamilyProfile: (playerId: string) => void;
  updateFamilyAvatar: (playerId: string, avatarId: string) => void;
  updateTvDisplay: (patch: TvDisplayPatch) => void;
  setHost: (payload: AdminSetHostPayload) => void;
  emitAudioTelemetry: (payload: TvAudioTelemetryPayload) => void;
  emitTechTelemetry: (payload: TvTechTelemetryPayload) => void;
  emitLatencyReport: (payload: PlayerLatencyReportPayload) => void;
}

export function useSocketConnection(role: ClientRole): SocketConnectionState {
  const socketRef = useRef<TypedClientSocket | null>(null);
  const sessionRef = useRef<PlayerSessionPayload | null>(null);
  const deviceIdRef = useRef<string | null>(role === 'player' ? getOrCreateDeviceId() : null);

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [socketId, setSocketId] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [lastPongAt, setLastPongAt] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GameStateSnapshot | null>(null);
  const [session, setSession] = useState<PlayerSessionPayload | null>(null);
  const [lastError, setLastError] = useState<SystemErrorPayload | null>(null);
  const [audioReplay, setAudioReplay] = useState<AudioReplayPayload | null>(null);
  const [tvDisplay, setTvDisplay] = useState<TvDisplayState | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const clearError = useCallback(() => setLastError(null), []);

  const sendPing = useCallback(() => {
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit(SOCKET_EVENTS.SYSTEM_PING, { clientSentAt: Date.now() });
    }
  }, []);

  const joinPlayer = useCallback((payload: PlayerJoinPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_JOIN, payload);
  }, []);

  const leavePlayer = useCallback(() => {
    writeStoredSessionToken(null);
    sessionRef.current = null;
    setSession(null);
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_LEAVE);
  }, []);

  const selectAvatar = useCallback((avatarId: string) => {
    const sessionToken = sessionRef.current?.sessionToken ?? readStoredSessionToken() ?? undefined;
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_SELECT_AVATAR, { avatarId, sessionToken });
  }, []);

  const updateConfig = useCallback((config: GameConfig) => {
    socketRef.current?.emit(SOCKET_EVENTS.LOBBY_UPDATE_CONFIG, { config });
  }, []);

  const startGame = useCallback(() => {
    socketRef.current?.emit(SOCKET_EVENTS.GAME_START);
  }, []);

  const resetGame = useCallback(() => {
    socketRef.current?.emit(SOCKET_EVENTS.GAME_RESET);
  }, []);

  const selectTheme = useCallback((categoryIndex: number) => {
    const sessionToken = sessionRef.current?.sessionToken ?? readStoredSessionToken() ?? undefined;
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_SELECT_THEME, { categoryIndex, sessionToken });
  }, []);

  const submitAnswer = useCallback((choiceIndex: number, turnId?: string) => {
    const sessionToken = sessionRef.current?.sessionToken ?? readStoredSessionToken() ?? undefined;
    if (socketRef.current?.connected)
      socketRef.current.emit(SOCKET_EVENTS.PLAYER_ANSWER, { choiceIndex, sessionToken, turnId });
  }, []);

  const submitAction = useCallback((targetPlayerId?: string) => {
    const sessionToken = sessionRef.current?.sessionToken ?? readStoredSessionToken() ?? undefined;
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_ACTION, { targetPlayerId, sessionToken });
  }, []);

  const sendHostControl = useCallback((action: HostAction) => {
    socketRef.current?.emit(SOCKET_EVENTS.HOST_CONTROL, { action });
  }, []);

  const notifyQuestionAudioEnded = useCallback((questionId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED, { questionId });
  }, []);

  const navigateMenu = useCallback((direction: MenuNavDirection) => {
    socketRef.current?.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
      direction,
      deviceId: deviceIdRef.current ?? undefined,
    });
  }, []);

  const selectMenuView = useCallback((payload: MenuSelectViewPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.MENU_SELECT_VIEW, {
      ...payload,
      deviceId: payload.deviceId ?? deviceIdRef.current ?? undefined,
    });
  }, []);

  const toggleQrModal = useCallback((open?: boolean) => {
    socketRef.current?.emit(SOCKET_EVENTS.QR_TOGGLE, {
      open,
      deviceId: deviceIdRef.current ?? undefined,
    });
  }, []);

  const toggleLobbySeat = useCallback((seated?: boolean) => {
    socketRef.current?.emit(SOCKET_EVENTS.LOBBY_TOGGLE_SEAT, {
      deviceId: deviceIdRef.current ?? undefined,
      seated,
    });
  }, []);

  const updateSettings = useCallback((patch: AppSettingsPatch) => {
    socketRef.current?.emit(SOCKET_EVENTS.SETTINGS_UPDATE, {
      patch,
      deviceId: deviceIdRef.current ?? undefined,
    });
  }, []);

  const identifyController = useCallback((payload: Omit<ControllerIdentifyPayload, 'deviceId'>) => {
    const deviceId = deviceIdRef.current ?? getOrCreateDeviceId();
    deviceIdRef.current = deviceId;
    socketRef.current?.emit(SOCKET_EVENTS.CONTROLLER_IDENTIFY, {
      ...payload,
      deviceId,
    });
  }, []);

  const deleteFamilyProfile = useCallback((playerId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.FAMILY_DELETE_PROFILE, { playerId });
  }, []);

  const updateFamilyAvatar = useCallback((playerId: string, avatarId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.FAMILY_UPDATE_AVATAR, { playerId, avatarId });
  }, []);

  const updateTvDisplay = useCallback((patch: TvDisplayPatch) => {
    socketRef.current?.emit(SOCKET_EVENTS.ADMIN_UPDATE_TV_DISPLAY, patch);
  }, []);

  const setHost = useCallback((payload: AdminSetHostPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.ADMIN_SET_HOST, payload);
  }, []);

  const emitAudioTelemetry = useCallback((payload: TvAudioTelemetryPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.TV_AUDIO_TELEMETRY, payload);
  }, []);

  const emitTechTelemetry = useCallback((payload: TvTechTelemetryPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.TV_TECH_TELEMETRY, payload);
  }, []);

  const emitLatencyReport = useCallback((payload: PlayerLatencyReportPayload) => {
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_LATENCY_REPORT, payload);
  }, []);

  useEffect(() => {
    const socket: TypedClientSocket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
    socketRef.current = socket;

    const onConnect = (): void => {
      setStatus('connected');
      setSocketId(socket.id ?? null);
      socket.emit(SOCKET_EVENTS.CLIENT_REGISTER, { role });
      socket.emit(SOCKET_EVENTS.SYSTEM_PING, { clientSentAt: Date.now() });

      if (role === 'player') {
        const deviceId = deviceIdRef.current ?? getOrCreateDeviceId();
        deviceIdRef.current = deviceId;
        socket.emit(SOCKET_EVENTS.CONTROLLER_REGISTER, {
          deviceId,
          rememberedPlayerId: readRememberedPlayerId(),
        });

        const storedToken = sessionRef.current?.sessionToken ?? readStoredSessionToken();
        if (storedToken) {
          socket.emit(SOCKET_EVENTS.PLAYER_RECONNECT, { sessionToken: storedToken });
        }
      }

      const currentEntry =
        document
          .querySelector('script[type="module"][src*="/static/index-"]')
          ?.getAttribute('src') ?? null;
      if (currentEntry) {
        void fetch('/api/health', { cache: 'no-store' })
          .then((res) => (res.ok ? (res.json() as Promise<{ webBuildId?: string | null }>) : null))
          .then((data) => {
            const latest = data?.webBuildId ?? null;
            if (
              latest &&
              latest.startsWith('/static/index-') &&
              latest !== currentEntry &&
              window.sessionStorage.getItem('buzz_reloaded_build') !== latest
            ) {
              window.sessionStorage.setItem('buzz_reloaded_build', latest);
              window.location.reload();
            }
          })
          .catch(() => {
            // ignore transient network check errors
          });
      }
    };

    const onDisconnect = (): void => {
      setStatus('disconnected');
      setSocketId(null);
    };

    const onConnectError = (): void => {
      setStatus('disconnected');
    };

    const onPong = (payload: { clientSentAt: number; serverTimestamp: number }): void => {
      const elapsed = Math.max(0, Math.round(Date.now() - payload.clientSentAt));
      if (role === 'player' && socket.connected) {
        socket.emit(SOCKET_EVENTS.PLAYER_LATENCY_REPORT, {
          rttMs: elapsed,
          measuredAtMs: Date.now(),
        });
      }
      if (role !== 'admin') {
        return;
      }
      setRttMs(elapsed);
      setLastPongAt(new Date(payload.serverTimestamp).toLocaleTimeString('fr-FR'));
    };

    const onGameState = (snapshot: GameStateSnapshot): void => {
      setGameState(snapshot);
    };

    const onPlayerSession = (payload: PlayerSessionPayload): void => {
      sessionRef.current = payload;
      setSession(payload);
      setLastError(null);
      if (role === 'player') {
        writeStoredSessionToken(payload.sessionToken);
        writeRememberedPlayerId(payload.playerId);
      }
    };

    const onSystemError = (payload: SystemErrorPayload): void => {
      if (payload.code === 'INVALID_SESSION' || payload.code === 'RECONNECT_FAILED') {
        writeStoredSessionToken(null);
        sessionRef.current = null;
        setSession(null);
        return;
      }
      setLastError(payload);
    };

    const onAudioReplay = (payload: AudioReplayPayload): void => {
      setAudioReplay(payload);
    };

    const onTvDisplayState = (payload: TvDisplayState): void => {
      setTvDisplay(payload);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on(SOCKET_EVENTS.SYSTEM_PONG, onPong);
    socket.on(SOCKET_EVENTS.GAME_STATE, onGameState);
    socket.on(SOCKET_EVENTS.PLAYER_SESSION, onPlayerSession);
    socket.on(SOCKET_EVENTS.SYSTEM_ERROR, onSystemError);
    socket.on(SOCKET_EVENTS.AUDIO_REPLAY, onAudioReplay);
    socket.on(SOCKET_EVENTS.TV_DISPLAY_STATE, onTvDisplayState);

    const pingInterval = window.setInterval(() => {
      if (socket.connected) {
        socket.emit(SOCKET_EVENTS.SYSTEM_PING, { clientSentAt: Date.now() });
      }
    }, 3000);

    return () => {
      window.clearInterval(pingInterval);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off(SOCKET_EVENTS.SYSTEM_PONG, onPong);
      socket.off(SOCKET_EVENTS.GAME_STATE, onGameState);
      socket.off(SOCKET_EVENTS.PLAYER_SESSION, onPlayerSession);
      socket.off(SOCKET_EVENTS.SYSTEM_ERROR, onSystemError);
      socket.off(SOCKET_EVENTS.AUDIO_REPLAY, onAudioReplay);
      socket.off(SOCKET_EVENTS.TV_DISPLAY_STATE, onTvDisplayState);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [role]);

  // Auto-réparation côté joueur si le serveur marque le socket déconnecté ou est revenu au menu
  useEffect(() => {
    if (role !== 'player' || status !== 'connected' || !session || !gameState) {
      return;
    }
    const me = gameState.players.find((p) => p.playerId === session.playerId);
    if (me && !me.connected) {
      socketRef.current?.emit(SOCKET_EVENTS.PLAYER_RECONNECT, {
        sessionToken: session.sessionToken,
      });
    } else if (!me && (gameState.phase === 'LOBBY' || gameState.phase === 'HOME_MENU')) {
      writeStoredSessionToken(null);
      sessionRef.current = null;
      setSession(null);
    }
  }, [role, status, session, gameState]);

  // Mémorise automatiquement le dernier playerId validé sur cette manette
  useEffect(() => {
    if (role !== 'player' || !gameState || !deviceIdRef.current) {
      return;
    }
    const mine = gameState.connectedControllers.find((c) => c.deviceId === deviceIdRef.current);
    if (mine?.status === 'ready' && mine.playerId) {
      writeRememberedPlayerId(mine.playerId);
    }
  }, [role, gameState]);

  return {
    status,
    socketId,
    deviceId: deviceIdRef.current,
    rttMs,
    lastPongAt,
    gameState,
    session,
    lastError,
    audioReplay,
    tvDisplay,
    clearError,
    sendPing,
    joinPlayer,
    leavePlayer,
    selectAvatar,
    updateConfig,
    startGame,
    resetGame,
    selectTheme,
    submitWager: (amount, questionId) =>
      socketRef.current?.emit(SOCKET_EVENTS.PLAYER_WAGER, {
        amount,
        questionId,
        sessionToken: sessionRef.current?.sessionToken,
      }),
    submitAnswer,
    submitAction,
    sendHostControl,
    notifyQuestionAudioEnded,
    navigateMenu,
    selectMenuView,
    toggleQrModal,
    toggleLobbySeat,
    updateSettings,
    identifyController,
    deleteFamilyProfile,
    updateFamilyAvatar,
    updateTvDisplay,
    setHost,
    emitAudioTelemetry,
    emitTechTelemetry,
    emitLatencyReport,
  };
}
