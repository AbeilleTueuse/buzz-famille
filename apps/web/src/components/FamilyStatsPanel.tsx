import type { PlayerProfile, PlayerStatsDetail } from '@buzz/shared';
import { useEffect, useState } from 'react';
import { CharacterAvatar } from './CharacterAvatar';

interface FamilyStatsPanelProps {
  compact?: boolean;
}

export function FamilyStatsPanel({ compact = false }: FamilyStatsPanelProps) {
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlayerStatsDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadLeaderboard = async (): Promise<void> => {
      try {
        const res = await fetch('/api/stats/leaderboard');
        if (!res.ok) {
          throw new Error('HTTP error');
        }
        const data = (await res.json()) as { players: PlayerProfile[] };
        if (active) {
          setPlayers(data.players);
          if (data.players[0] && !selectedId) {
            setSelectedId(data.players[0].id);
          }
        }
      } catch {
        // silent
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void loadLeaderboard();
    return () => {
      active = false;
    };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let active = true;
    const loadDetail = async (): Promise<void> => {
      try {
        const res = await fetch(`/api/players/${encodeURIComponent(selectedId)}/stats`);
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as PlayerStatsDetail;
        if (active) {
          setDetail(data);
        }
      } catch {
        // silent
      }
    };
    void loadDetail();
    return () => {
      active = false;
    };
  }, [selectedId]);

  if (loading) {
    return <p className="text-base text-white/65">Chargement du classement famille…</p>;
  }

  if (players.length === 0) {
    return (
      <p className="rounded-2xl bg-black/25 p-5 text-lg text-white/75">
        Aucun profil enregistré pour le moment. Rejoignez une partie depuis <code>/play</code> !
      </p>
    );
  }

  return (
    <div className={`grid gap-6 ${compact ? 'lg:grid-cols-2' : 'md:grid-cols-2'}`}>
      <div className="space-y-3">
        <h3 className="text-lg font-black uppercase tracking-wider text-buzz-yellow">
          Classement général
        </h3>
        <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
          {players.map((player, index) => {
            const accuracy =
              player.stats.totalAnswers > 0
                ? Math.round((player.stats.correctAnswers / player.stats.totalAnswers) * 100)
                : 0;
            const isSelected = player.id === selectedId;
            return (
              <button
                key={player.id}
                type="button"
                onClick={() => setSelectedId(player.id)}
                className={`flex w-full items-center gap-4 rounded-2xl border-2 px-4 py-3 text-left transition ${
                  isSelected
                    ? 'border-buzz-yellow bg-buzz-yellow/15'
                    : 'border-white/10 bg-black/25 hover:bg-white/10'
                }`}
              >
                <span className="w-8 text-center text-xl font-black text-buzz-cyan">
                  #{index + 1}
                </span>
                <CharacterAvatar avatarId={player.avatarId} size={52} animated={false} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-extrabold">{player.name}</div>
                  <div className="text-sm text-white/70">
                    {player.stats.wins} vict. · {player.stats.gamesPlayed} part. · {accuracy}%
                  </div>
                </div>
                <span className="rounded-xl bg-black/30 px-3 py-1.5 text-sm font-bold text-buzz-green">
                  {player.stats.avgResponseTimeMs > 0
                    ? `${(player.stats.avgResponseTimeMs / 1000).toFixed(2)}s`
                    : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border-2 border-white/10 bg-black/25 p-4">
        {detail ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <CharacterAvatar
                avatarId={detail.player.avatarId}
                pose="happy"
                size={56}
                animated={false}
              />
              <div>
                <h3 className="text-xl font-black text-buzz-yellow">{detail.player.name}</h3>
                <p className="text-xs text-white/70">
                  {detail.player.stats.gamesPlayed} partie(s) · {detail.player.stats.wins}{' '}
                  victoire(s)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/5 p-2">
                <div className="text-lg font-black text-buzz-green">
                  {detail.player.stats.totalAnswers > 0
                    ? `${Math.round(
                        (detail.player.stats.correctAnswers / detail.player.stats.totalAnswers) *
                          100,
                      )}%`
                    : '—'}
                </div>
                <div className="text-[10px] font-bold uppercase text-white/60">Précision</div>
              </div>
              <div className="rounded-xl bg-white/5 p-2">
                <div className="text-lg font-black text-buzz-cyan">
                  {detail.player.stats.correctAnswers}/{detail.player.stats.totalAnswers}
                </div>
                <div className="text-[10px] font-bold uppercase text-white/60">Bonnes rép.</div>
              </div>
              <div className="rounded-xl bg-white/5 p-2">
                <div className="text-lg font-black text-buzz-yellow">
                  {detail.player.stats.avgResponseTimeMs > 0
                    ? `${(detail.player.stats.avgResponseTimeMs / 1000).toFixed(2)}s`
                    : '—'}
                </div>
                <div className="text-[10px] font-bold uppercase text-white/60">Temps moy.</div>
              </div>
            </div>

            {Object.keys(detail.player.stats.categoryStats).length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-black uppercase text-white/70">
                  Précision par catégorie
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(detail.player.stats.categoryStats).map(([category, stat]) => (
                    <span
                      key={category}
                      className="rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold"
                    >
                      {category}: {stat.correct}/{stat.total}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {detail.recentGames.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-black uppercase text-white/70">
                  Dernières parties
                </h4>
                <div className="space-y-1 text-xs">
                  {detail.recentGames.slice(0, 5).map((game) => (
                    <div
                      key={game.gameId}
                      className="flex items-center justify-between rounded-lg bg-white/5 px-2.5 py-1.5"
                    >
                      <span className="font-mono text-white/70">#{game.rank ?? '?'}</span>
                      <span className="font-bold text-buzz-yellow">{game.score} pts</span>
                      <span className="text-white/60">
                        {game.correctAnswers}/{game.totalAnswers} bonnes
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-white/60">Sélectionnez un joueur pour voir ses stats.</p>
        )}
      </div>
    </div>
  );
}
