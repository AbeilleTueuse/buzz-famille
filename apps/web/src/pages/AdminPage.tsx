import type { HealthResponse, NetworkInfo } from '@buzz/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { FamilyStatsPanel } from '../components/FamilyStatsPanel';
import { LobbyConfigurator } from '../components/LobbyConfigurator';
import { useSocketConnection } from '../lib/socket';

export function AdminPage() {
  const connection = useSocketConnection('admin');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const snapshot = connection.gameState;

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const [healthRes, networkRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/network-info'),
        ]);
        if (!healthRes.ok || !networkRes.ok) {
          throw new Error('Erreur HTTP');
        }
        const healthData = (await healthRes.json()) as HealthResponse;
        const networkData = (await networkRes.json()) as NetworkInfo;
        if (active) {
          setHealth(healthData);
          setNetwork(networkData);
          setError(null);
        }
      } catch {
        if (active) {
          setError('Impossible de charger les diagnostics du serveur.');
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black">
            Buzz <span className="text-buzz-green">Admin</span>
          </h1>
          <p className="text-sm text-white/70">
            Panneau hôte, santé serveur & statistiques familiales
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/tv"
            className="rounded-xl border-2 border-buzz-navy bg-buzz-cyan px-4 py-2 text-sm font-black text-buzz-navy shadow-cartoon"
          >
            Ouvrir /tv
          </Link>
          <Link
            to="/"
            className="rounded-xl border-2 border-white/20 bg-white/10 px-4 py-2 text-sm font-bold hover:bg-white/20"
          >
            Accueil
          </Link>
        </div>
      </header>

      <ConnectionStatusBadge connection={connection} />

      {error && (
        <div className="rounded-2xl border-2 border-buzz-coral bg-buzz-coral/20 p-4 text-sm font-semibold text-buzz-coral">
          {error}
        </div>
      )}

      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
          <h2 className="text-xl font-black text-buzz-yellow">Santé du serveur</h2>
          {health ? (
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-white/70">Statut API</dt>
                <dd className="font-bold text-buzz-green">{health.status}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/70">SQLite</dt>
                <dd className="font-bold text-buzz-green">{health.db}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/70">Questions en base</dt>
                <dd className="font-bold text-buzz-cyan">{health.questionCount}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/70">Manches enregistrées</dt>
                <dd className="font-mono text-xs text-white/90">
                  {health.registeredRounds.join(', ')}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/70">Joueurs dans la partie</dt>
                <dd className="font-bold text-buzz-yellow">{snapshot?.players.length ?? 0} / 8</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-sm text-white/60">Chargement…</p>
          )}
        </div>

        <div className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
          <h2 className="text-xl font-black text-buzz-cyan">Réseau LAN</h2>
          {network ? (
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-white/70">IP LAN</dt>
                <dd className="font-mono font-bold">{network.lanIp}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-white/70">URL TV</dt>
                <dd className="truncate font-mono text-xs text-buzz-cyan">{network.tvUrl}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-white/70">URL Joueurs (QR)</dt>
                <dd className="truncate font-mono text-xs text-buzz-yellow">{network.joinUrl}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-sm text-white/60">Chargement…</p>
          )}
        </div>
      </section>

      {snapshot && (
        <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
          <h2 className="mb-3 text-xl font-black text-buzz-coral">Contrôle de partie (Hôte)</h2>
          {snapshot.phase === 'LOBBY' ? (
            <LobbyConfigurator
              config={snapshot.config}
              availableRounds={snapshot.availableRounds}
              playerCount={snapshot.players.length}
              onUpdateConfig={connection.updateConfig}
              onStartGame={connection.startGame}
            />
          ) : (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={snapshot.phase === 'PODIUM_FINAL'}
                onClick={() =>
                  connection.sendHostControl(snapshot.hostControls.paused ? 'resume' : 'pause')
                }
                className="rounded-xl border-2 border-buzz-navy bg-buzz-yellow px-4 py-2 text-sm font-black text-buzz-navy disabled:opacity-40"
              >
                {snapshot.hostControls.paused ? '▶ Reprendre' : '⏸ Pause'}
              </button>
              <button
                type="button"
                disabled={!snapshot.hostControls.canSkip}
                onClick={() => connection.sendHostControl('skip')}
                className="rounded-xl border-2 border-buzz-navy bg-buzz-cyan px-4 py-2 text-sm font-black text-buzz-navy disabled:opacity-40"
              >
                ⏭ Passer l&apos;étape
              </button>
              <button
                type="button"
                disabled={!snapshot.hostControls.canReplayAudio}
                onClick={() => connection.sendHostControl('replay_audio')}
                className="rounded-xl border-2 border-buzz-navy bg-buzz-violet px-4 py-2 text-sm font-black text-white disabled:opacity-40"
              >
                🔊 Relire l&apos;audio TTS
              </button>
              <button
                type="button"
                onClick={connection.resetGame}
                className="ml-auto rounded-xl border-2 border-buzz-navy bg-buzz-coral px-4 py-2 text-sm font-black text-white"
              >
                ↺ Retour au lobby
              </button>
            </div>
          )}
        </section>
      )}

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
        <h2 className="mb-4 text-xl font-black text-buzz-yellow">🏆 Classement & Stats famille</h2>
        <FamilyStatsPanel />
      </section>
    </main>
  );
}
