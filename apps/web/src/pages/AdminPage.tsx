import type { HealthResponse, NetworkInfo } from '@buzz/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { useSocketConnection } from '../lib/socket';

export function AdminPage() {
  const connection = useSocketConnection('admin');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black">
            Buzz <span className="text-buzz-green">Admin</span>
          </h1>
          <p className="text-sm text-white/70">Diagnostic technique & futur panneau hôte</p>
        </div>
        <Link
          to="/"
          className="rounded-xl border-2 border-white/20 bg-white/10 px-4 py-2 text-sm font-bold hover:bg-white/20"
        >
          Accueil
        </Link>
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
                <dt className="text-white/70">Uptime</dt>
                <dd className="font-bold">{health.uptimeSec}s</dd>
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

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
        <h2 className="text-xl font-black text-buzz-coral">Contrôles hôte (bientôt actifs)</h2>
        <p className="mt-1 text-sm text-white/70">
          Ces contrôles piloteront la partie automatique dès la V1.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled
            className="rounded-xl bg-buzz-yellow/30 px-4 py-2 text-sm font-bold text-white/60"
          >
            Pause / Reprendre
          </button>
          <button
            type="button"
            disabled
            className="rounded-xl bg-buzz-cyan/30 px-4 py-2 text-sm font-bold text-white/60"
          >
            Passer l&apos;étape
          </button>
          <button
            type="button"
            disabled
            className="rounded-xl bg-buzz-violet/30 px-4 py-2 text-sm font-bold text-white/60"
          >
            Relire l&apos;audio TTS
          </button>
        </div>
      </section>
    </main>
  );
}
