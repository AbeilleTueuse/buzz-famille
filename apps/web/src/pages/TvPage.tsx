import type { NetworkInfo, RoundDefinition } from '@buzz/shared';
import confetti from 'canvas-confetti';
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { useSocketConnection } from '../lib/socket';

export function TvPage() {
  const connection = useSocketConnection('tv');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<RoundDefinition[]>([]);

  useEffect(() => {
    const context = gsap.context(() => {
      gsap.from('.tv-reveal', {
        y: 20,
        opacity: 0,
        duration: 0.55,
        stagger: 0.08,
        ease: 'power3.out',
      });
    }, containerRef);

    return () => context.revert();
  }, []);

  useEffect(() => {
    let active = true;
    const loadData = async (): Promise<void> => {
      try {
        const [netRes, roundsRes] = await Promise.all([
          fetch('/api/network-info'),
          fetch('/api/rounds'),
        ]);
        if (!netRes.ok || !roundsRes.ok) {
          throw new Error('Réponse API invalide');
        }
        const netData = (await netRes.json()) as NetworkInfo;
        const roundsData = (await roundsRes.json()) as { rounds: RoundDefinition[] };
        if (active) {
          setNetworkInfo(netData);
          setRounds(roundsData.rounds);
          setNetworkError(null);
        }
      } catch {
        if (active) {
          setNetworkError('Serveur API injoignable (vérifiez que @buzz/server tourne).');
        }
      }
    };

    void loadData();
    return () => {
      active = false;
    };
  }, []);

  const triggerConfetti = (): void => {
    void confetti({
      particleCount: 70,
      spread: 65,
      origin: { y: 0.65 },
    });
  };

  const counts = connection.gameState?.connectedClients ?? { tv: 0, player: 0, admin: 0 };

  return (
    <div ref={containerRef} className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 p-6">
      <header className="tv-reveal flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl font-black tracking-tight">
            Buzz <span className="text-buzz-yellow">Famille</span> — TV
          </h1>
          <p className="text-sm text-white/70">
            Route squelette plein écran — vérification LAN, QR Code et Socket.IO
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={triggerConfetti}
            className="rounded-xl border-2 border-buzz-navy bg-buzz-violet px-4 py-2 text-sm font-extrabold text-white shadow-cartoon transition hover:brightness-110"
          >
            Test confettis
          </button>
          <Link
            to="/"
            className="rounded-xl border-2 border-white/20 bg-white/10 px-4 py-2 text-sm font-bold hover:bg-white/20"
          >
            Accueil
          </Link>
        </div>
      </header>

      <div className="tv-reveal">
        <ConnectionStatusBadge connection={connection} />
      </div>

      <section className="grid flex-1 gap-6 lg:grid-cols-2">
        <div className="tv-reveal flex flex-col items-center justify-center rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-8 text-center shadow-cartoon">
          <h2 className="text-2xl font-black text-buzz-yellow">Rejoindre sur téléphone</h2>
          <p className="mt-1 text-sm text-white/75">
            Scannez ce QR Code sur le Wi-Fi familial pour ouvrir la manette
          </p>

          {networkInfo ? (
            <>
              <div className="mt-6 rounded-2xl bg-white p-4 shadow-lg">
                <img
                  src={networkInfo.qrCodeDataUrl}
                  alt="QR Code pour rejoindre Buzz Famille"
                  className="h-56 w-56"
                />
              </div>
              <p className="mt-4 rounded-xl bg-black/30 px-4 py-2 font-mono text-sm text-buzz-cyan">
                {networkInfo.joinUrl}
              </p>
              <p className="mt-2 text-xs text-white/60">IP LAN détectée : {networkInfo.lanIp}</p>
            </>
          ) : networkError ? (
            <p className="mt-6 rounded-xl bg-buzz-coral/20 px-4 py-3 text-sm font-semibold text-buzz-coral">
              {networkError}
            </p>
          ) : (
            <p className="mt-6 text-sm text-white/60">Génération du QR Code…</p>
          )}
        </div>

        <div className="tv-reveal flex flex-col gap-6">
          <div className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
            <h2 className="text-xl font-black text-buzz-cyan">Appareils connectés</h2>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-black/25 p-4">
                <div className="text-3xl font-black text-buzz-cyan">{counts.tv}</div>
                <div className="mt-1 text-xs font-bold uppercase text-white/70">TV</div>
              </div>
              <div className="rounded-2xl bg-black/25 p-4">
                <div className="text-3xl font-black text-buzz-coral">{counts.player}</div>
                <div className="mt-1 text-xs font-bold uppercase text-white/70">Joueurs</div>
              </div>
              <div className="rounded-2xl bg-black/25 p-4">
                <div className="text-3xl font-black text-buzz-green">{counts.admin}</div>
                <div className="mt-1 text-xs font-bold uppercase text-white/70">Admin</div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-6 shadow-cartoon">
            <h2 className="text-xl font-black text-buzz-green">Manches enregistrées (RoundRegistry)</h2>
            <div className="mt-4 space-y-3">
              {rounds.map((round) => (
                <div
                  key={round.id}
                  className="rounded-2xl border-2 border-white/10 bg-black/20 px-4 py-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-buzz-yellow">{round.name}</span>
                    <span className="font-mono text-xs text-white/60">{round.id}</span>
                  </div>
                  <p className="mt-1 text-xs text-white/75">{round.shortDescription}</p>
                </div>
              ))}
              {rounds.length === 0 && (
                <p className="text-sm text-white/60">Aucune manche chargée pour le moment.</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
