import {
  SOCKET_EVENTS,
  type AudioReplayPayload,
  type ClientRole,
  type ClientToServerEvents,
  type GameConfig,
  type GameStateSnapshot,
  type HostAction,
  type PlayerJoinPayload,
  type PlayerSessionPayload,
  type ServerToClientEvents,
  type SystemErrorPayload,
} from '@buzz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';
export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SESSION_STORAGE_KEY = 'buzz_famille_session';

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

export interface SocketConnectionState {
  status: ConnectionStatus;
  socketId: string | null;
  rttMs: number | null;
  lastPongAt: string | null;
  gameState: GameStateSnapshot | null;
  session: PlayerSessionPayload | null;
  lastError: SystemErrorPayload | null;
  audioReplay: AudioReplayPayload | null;
  clearError: () => void;
  sendPing: () => void;
  joinPlayer: (payload: PlayerJoinPayload) => void;
  leavePlayer: () => void;
  selectAvatar: (avatarId: string) => void;
  updateConfig: (config: GameConfig) => void;
  startGame: () => void;
  resetGame: () => void;
  submitAnswer: (choiceIndex: number) => void;
  sendHostControl: (action: HostAction) => void;
  notifyQuestionAudioEnded: (questionId: string) => void;
}

export function useSocketConnection(role: ClientRole): SocketConnectionState {
  const socketRef = useRef<TypedClientSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [socketId, setSocketId] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [lastPongAt, setLastPongAt] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GameStateSnapshot | null>(null);
  const [session, setSession] = useState<PlayerSessionPayload | null>(null);
  const [lastError, setLastError] = useState<SystemErrorPayload | null>(null);
  const [audioReplay, setAudioReplay] = useState<AudioReplayPayload | null>(null);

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
    setSession(null);
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_LEAVE);
  }, []);

  const selectAvatar = useCallback((avatarId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_SELECT_AVATAR, { avatarId });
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

  const submitAnswer = useCallback((choiceIndex: number) => {
    socketRef.current?.emit(SOCKET_EVENTS.PLAYER_ANSWER, { choiceIndex });
  }, []);

  const sendHostControl = useCallback((action: HostAction) => {
    socketRef.current?.emit(SOCKET_EVENTS.HOST_CONTROL, { action });
  }, []);

  const notifyQuestionAudioEnded = useCallback((questionId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.TV_QUESTION_AUDIO_ENDED, { questionId });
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
        const storedToken = readStoredSessionToken();
        if (storedToken) {
          socket.emit(SOCKET_EVENTS.PLAYER_RECONNECT, { sessionToken: storedToken });
        }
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
      setRttMs(elapsed);
      setLastPongAt(new Date(payload.serverTimestamp).toLocaleTimeString('fr-FR'));
    };

    const onGameState = (snapshot: GameStateSnapshot): void => {
      setGameState(snapshot);
    };

    const onPlayerSession = (payload: PlayerSessionPayload): void => {
      setSession(payload);
      setLastError(null);
      if (role === 'player') {
        writeStoredSessionToken(payload.sessionToken);
      }
    };

    const onSystemError = (payload: SystemErrorPayload): void => {
      if (payload.code === 'INVALID_SESSION' || payload.code === 'RECONNECT_FAILED') {
        writeStoredSessionToken(null);
        setSession(null);
        return;
      }
      setLastError(payload);
    };

    const onAudioReplay = (payload: AudioReplayPayload): void => {
      setAudioReplay(payload);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on(SOCKET_EVENTS.SYSTEM_PONG, onPong);
    socket.on(SOCKET_EVENTS.GAME_STATE, onGameState);
    socket.on(SOCKET_EVENTS.PLAYER_SESSION, onPlayerSession);
    socket.on(SOCKET_EVENTS.SYSTEM_ERROR, onSystemError);
    socket.on(SOCKET_EVENTS.AUDIO_REPLAY, onAudioReplay);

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
      socket.disconnect();
      socketRef.current = null;
    };
  }, [role]);

  return {
    status,
    socketId,
    rttMs,
    lastPongAt,
    gameState,
    session,
    lastError,
    audioReplay,
    clearError,
    sendPing,
    joinPlayer,
    leavePlayer,
    selectAvatar,
    updateConfig,
    startGame,
    resetGame,
    submitAnswer,
    sendHostControl,
    notifyQuestionAudioEnded,
  };
}
