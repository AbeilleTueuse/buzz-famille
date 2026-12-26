import { DEFAULT_TV_DISPLAY_STATE, type HealthResponse, type NetworkInfo } from '@buzz/shared';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { FamilyStatsPanel } from '../components/FamilyStatsPanel';
import { LobbyConfigurator } from '../components/LobbyConfigurator';
import { useSocketConnection } from '../lib/socket';

const LazyPlaytestReportsPanel = lazy(() => import('../components/PlaytestReportsPanel'));

export function AdminPage() {
  const connection = useSocketConnection('admin');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const snapshot = connection.gameState;
  const tvDisplay = connection.tvDisplay ?? DEFAULT_TV_DISPLAY_STATE;
  const connectedTvCount = snapshot?.connectedClients.tv ?? 0;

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

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-buzz-cyan">
              Affichage TV (Plateau 3D &amp; Benchmark PS4)
            </h2>
            <p className="mt-0.5 text-xs text-white/70">
              Pilote l&apos;écran <span className="font-mono text-white/90">/tv</span> à distance
              sans modifier l&apos;URL ni la config de la PS4.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase">
            <span className="rounded-lg border border-white/20 bg-black/40 px-2.5 py-1 text-white/85">
              TV connectée{connectedTvCount > 1 ? 's' : ''} : {connectedTvCount}
            </span>
            <span
              className={`rounded-lg border-2 border-buzz-navy px-2.5 py-1 ${
                tvDisplay.stage3dEnabled
                  ? 'bg-buzz-green text-buzz-navy'
                  : 'bg-white/15 text-white'
              }`}
            >
              {tvDisplay.stage3dEnabled
                ? `3D · ${tvDisplay.quality.toUpperCase()}`
                : '2.5D (Repli)'}
            </span>
            {tvDisplay.benchmark && (
              <span className="rounded-lg border-2 border-buzz-navy bg-buzz-yellow px-2.5 py-1 text-buzz-navy">
                Benchmark 60 s
              </span>
            )}
            {tvDisplay.showFps && (
              <span className="rounded-lg border border-buzz-cyan/50 bg-buzz-cyan/15 px-2.5 py-1 text-buzz-cyan">
                FPS ON
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() =>
              connection.updateTvDisplay({ stage3dEnabled: false, benchmark: false })
            }
            className={`rounded-xl border-2 px-4 py-2 text-sm font-black ${
              !tvDisplay.stage3dEnabled
                ? 'border-buzz-yellow bg-buzz-yellow text-buzz-navy shadow-cartoon'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            2.5D (Repli)
          </button>
          {(
            [
              { id: 'low', label: '3D · Low' },
              { id: 'medium', label: '3D · Medium' },
              { id: 'high', label: '3D · High (Défaut)' },
            ] as const
          ).map((preset) => {
            const active = tvDisplay.stage3dEnabled && tvDisplay.quality === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  connection.updateTvDisplay({
                    stage3dEnabled: true,
                    quality: preset.id,
                  })
                }
                className={`rounded-xl border-2 px-4 py-2 text-sm font-black ${
                  active
                    ? 'border-buzz-navy bg-buzz-green text-buzz-navy shadow-cartoon'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={() => connection.updateTvDisplay({ showFps: !tvDisplay.showFps })}
            className={`rounded-xl border-2 px-4 py-2 text-sm font-black ${
              tvDisplay.showFps
                ? 'border-buzz-navy bg-buzz-cyan text-buzz-navy shadow-cartoon'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {tvDisplay.showFps ? '📊 HUD FPS : Activé' : '📊 HUD FPS : Désactivé'}
          </button>

          {!tvDisplay.benchmark ? (
            <button
              type="button"
              onClick={() =>
                connection.updateTvDisplay({
                  stage3dEnabled: true,
                  benchmark: true,
                  restartBenchmark: true,
                  showFps: true,
                })
              }
              className="rounded-xl border-2 border-buzz-navy bg-buzz-violet px-4 py-2 text-sm font-black text-white shadow-cartoon hover:brightness-110"
            >
              ▶ Lancer Benchmark 60 s ({tvDisplay.quality.toUpperCase()})
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  connection.updateTvDisplay({
                    stage3dEnabled: true,
                    benchmark: true,
                    restartBenchmark: true,
                    showFps: true,
                  })
                }
                className="rounded-xl border-2 border-buzz-navy bg-buzz-yellow px-4 py-2 text-sm font-black text-buzz-navy shadow-cartoon"
              >
                ↺ Relancer Benchmark 60 s
              </button>
              <button
                type="button"
                onClick={() => connection.updateTvDisplay({ benchmark: false })}
                className="rounded-xl border-2 border-buzz-navy bg-buzz-coral px-4 py-2 text-sm font-black text-white shadow-cartoon"
              >
                ⏹ Quitter Benchmark
              </button>
            </>
          )}
        </div>
      </section>

      {snapshot && (
        <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black text-buzz-yellow">👑 Hôte &amp; Joueurs connectés</h2>
            <span className="rounded-lg border border-buzz-yellow/50 bg-buzz-yellow/15 px-3 py-1 text-xs font-black uppercase text-buzz-yellow">
              Hôte actuel : {snapshot.hostPlayerName ?? 'Aucun'}
            </span>
          </div>
          {(() => {
            const readyCtrls = snapshot.connectedControllers.filter((c) => c.status === 'ready');
            const ctrlPlayerIds = new Set(
              readyCtrls.map((c) => c.playerId).filter((id): id is string => Boolean(id)),
            );
            const fallbackPlayers = snapshot.players.filter(
              (p) => !ctrlPlayerIds.has(p.playerId),
            );
            if (readyCtrls.length === 0 && fallbackPlayers.length === 0) {
              return (
                <p className="text-sm text-white/60">
                  Aucun joueur connecté pour le moment.
                </p>
              );
            }
            return (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {readyCtrls.map((ctrl) => {
                  const isCurrentHost =
                    ctrl.isHost ||
                    (snapshot.hostControllerId !== null &&
                      snapshot.hostControllerId === ctrl.deviceId);
                  return (
                    <div
                      key={ctrl.deviceId}
                      className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-2.5 ${
                        isCurrentHost
                          ? 'border-buzz-yellow bg-buzz-yellow/15'
                          : 'border-white/15 bg-black/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                            style={{ backgroundColor: ctrl.color }}
                          />
                          <span className="truncate font-black text-white">
                            {ctrl.playerName ?? ctrl.label}
                          </span>
                        </div>
                        <div className="text-xs text-white/60">
                          Manette #{ctrl.controllerNumber}
                        </div>
                      </div>
                      {isCurrentHost ? (
                        <span className="shrink-0 rounded-lg bg-buzz-yellow px-2.5 py-1 text-xs font-black text-buzz-navy">
                          ★ Hôte
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            connection.setHost({
                              deviceId: ctrl.deviceId,
                              ...(ctrl.playerId ? { playerId: ctrl.playerId } : {}),
                            })
                          }
                          className="shrink-0 rounded-lg border border-buzz-cyan/60 bg-buzz-cyan/20 px-3 py-1 text-xs font-black text-buzz-cyan hover:bg-buzz-cyan hover:text-buzz-navy"
                        >
                          Désigner hôte
                        </button>
                      )}
                    </div>
                  );
                })}
                {fallbackPlayers.map((player) => {
                  const isCurrentHost =
                    player.isHost ||
                    (snapshot.hostPlayerId !== null && snapshot.hostPlayerId === player.playerId);
                  return (
                    <div
                      key={player.playerId}
                      className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-2.5 ${
                        isCurrentHost
                          ? 'border-buzz-yellow bg-buzz-yellow/15'
                          : 'border-white/15 bg-black/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                            style={{ backgroundColor: player.podiumColor }}
                          />
                          <span className="truncate font-black text-white">{player.name}</span>
                        </div>
                        <div className="text-xs text-white/60">
                          {player.connected ? 'En partie' : 'Déconnecté'} · {player.score} pts
                        </div>
                      </div>
                      {isCurrentHost ? (
                        <span className="shrink-0 rounded-lg bg-buzz-yellow px-2.5 py-1 text-xs font-black text-buzz-navy">
                          ★ Hôte
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => connection.setHost({ playerId: player.playerId })}
                          className="shrink-0 rounded-lg border border-buzz-cyan/60 bg-buzz-cyan/20 px-3 py-1 text-xs font-black text-buzz-cyan hover:bg-buzz-cyan hover:text-buzz-navy"
                        >
                          Désigner hôte
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>
      )}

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
                disabled={
                  snapshot.phase === 'HOME_MENU' ||
                  snapshot.phase === 'PODIUM_FINAL'
                }
                onClick={() => connection.sendHostControl('skip_round')}
                className="rounded-xl border-2 border-buzz-navy bg-amber-400 px-4 py-2 text-sm font-black text-buzz-navy disabled:opacity-40"
              >
                ⏭⏭ Passer la manche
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-buzz-green">
              Journal détaillé des parties
            </h2>
            <p className="mt-0.5 text-xs text-white/70">
              Enregistre automatiquement la chronologie, les commentaires vocaux réellement joués,
              l&apos;équilibrage et les métriques techniques en local (SQLite). S&apos;applique à
              partir de la prochaine partie.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`rounded-lg border-2 border-buzz-navy px-2.5 py-1 text-xs font-black uppercase ${
                (snapshot?.settings.playtestJournalEnabled ?? true)
                  ? 'bg-buzz-green text-buzz-navy'
                  : 'bg-white/15 text-white'
              }`}
            >
              {(snapshot?.settings.playtestJournalEnabled ?? true) ? 'Activé' : 'Désactivé'}
            </span>
            <button
              type="button"
              onClick={() =>
                connection.updateSettings({
                  playtestJournalEnabled: !(snapshot?.settings.playtestJournalEnabled ?? true),
                })
              }
              className="rounded-xl border-2 border-buzz-navy bg-buzz-yellow px-4 py-2 text-sm font-black text-buzz-navy shadow-cartoon"
            >
              {(snapshot?.settings.playtestJournalEnabled ?? true) ? 'Désactiver' : 'Activer'}
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
        <h2 className="mb-4 text-xl font-black text-buzz-cyan">📋 Rapports de parties</h2>
        <Suspense fallback={<p className="text-sm text-white/60">Chargement des rapports…</p>}>
          <LazyPlaytestReportsPanel />
        </Suspense>
      </section>

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
        <h2 className="mb-4 text-xl font-black text-buzz-yellow">🏆 Classement & Stats famille</h2>
        <FamilyStatsPanel />
      </section>
    </main>
  );
}
