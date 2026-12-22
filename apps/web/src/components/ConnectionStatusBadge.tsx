import type { SocketConnectionState } from '../lib/socket';

interface ConnectionStatusBadgeProps {
  connection: SocketConnectionState;
}

export function ConnectionStatusBadge({ connection }: ConnectionStatusBadgeProps) {
  const isConnected = connection.status === 'connected';
  const isConnecting = connection.status === 'connecting';

  const dotColor = isConnected
    ? 'bg-buzz-green'
    : isConnecting
      ? 'bg-buzz-yellow'
      : 'bg-buzz-coral';

  const statusLabel = isConnected
    ? 'Socket.IO connecté'
    : isConnecting
      ? 'Connexion…'
      : 'Déconnecté';

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-white/15 bg-buzz-surface/90 px-4 py-3 shadow-cartoon">
      <div className="flex items-center gap-2">
        <span className={`h-3 w-3 rounded-full ${dotColor} ${isConnected ? 'animate-pulse' : ''}`} />
        <span className="font-bold">{statusLabel}</span>
      </div>

      <span className="rounded-lg bg-black/25 px-2.5 py-1 text-xs font-semibold text-buzz-cyan">
        Ping: {connection.rttMs !== null ? `${connection.rttMs} ms` : '—'}
      </span>

      <span className="rounded-lg bg-black/25 px-2.5 py-1 text-xs font-semibold text-buzz-yellow">
        Phase: {connection.gameState?.phase ?? '—'}
      </span>

      {connection.socketId && (
        <span className="hidden rounded-lg bg-black/25 px-2.5 py-1 font-mono text-xs text-white/70 sm:inline">
          ID: {connection.socketId.slice(0, 8)}
        </span>
      )}

      {connection.lastPongAt && (
        <span className="hidden text-xs text-white/60 md:inline">
          Dernier pong : {connection.lastPongAt}
        </span>
      )}

      <button
        type="button"
        onClick={connection.sendPing}
        disabled={!isConnected}
        className="ml-auto rounded-xl border-2 border-buzz-navy bg-buzz-yellow px-3 py-1 text-xs font-extrabold text-buzz-navy transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      >
        Ping
      </button>
    </div>
  );
}
