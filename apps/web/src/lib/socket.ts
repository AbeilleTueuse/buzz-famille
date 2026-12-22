import {
  SOCKET_EVENTS,
  type ClientRole,
  type ClientToServerEvents,
  type GameStateSnapshot,
  type ServerToClientEvents,
} from '@buzz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';
export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface SocketConnectionState {
  status: ConnectionStatus;
  socketId: string | null;
  rttMs: number | null;
  lastPongAt: string | null;
  gameState: GameStateSnapshot | null;
  sendPing: () => void;
}

export function useSocketConnection(role: ClientRole): SocketConnectionState {
  const socketRef = useRef<TypedClientSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [socketId, setSocketId] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [lastPongAt, setLastPongAt] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GameStateSnapshot | null>(null);

  const sendPing = useCallback(() => {
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit(SOCKET_EVENTS.SYSTEM_PING, { clientSentAt: Date.now() });
    }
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

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on(SOCKET_EVENTS.SYSTEM_PONG, onPong);
    socket.on(SOCKET_EVENTS.GAME_STATE, onGameState);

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
    sendPing,
  };
}
