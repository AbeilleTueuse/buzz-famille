import {
  PLAYTEST_DURATION_VERDICTS,
  PLAYTEST_EDITORIAL_DECISIONS,
  PLAYTEST_FREQUENCY_VERDICTS,
  PLAYTEST_QUESTION_FLAGS,
  type HostLineReviewInput,
  type PlaytestCommentCatalogItem,
  type PlaytestDurationVerdict,
  type PlaytestEditorialDecision,
  type PlaytestFrequencyVerdict,
  type PlaytestGameListItem,
  type PlaytestGameReport,
  type PlaytestGlobalAnalytics,
  type PlaytestQuestionFlag,
  type PlaytestRetentionConfig,
} from '@buzz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

type SubTab = 'history' | 'report' | 'comments' | 'global';

const STATUS_BADGE: Record<string, string> = {
  FINISHED: 'bg-buzz-green text-buzz-navy',
  RUNNING: 'bg-buzz-cyan text-buzz-navy',
  INTERRUPTED: 'bg-buzz-yellow text-buzz-navy',
  ABANDONED: 'bg-buzz-coral text-white',
};

const DECISION_LABEL: Record<PlaytestEditorialDecision, string> = {
  keep: 'À conserver',
  modify: 'À modifier',
  rerecord: 'À réenregistrer',
  delete: 'À supprimer',
  review: 'À revoir',
};

const DURATION_LABEL: Record<PlaytestDurationVerdict, string> = {
  too_short: 'Trop courte',
  adapted: 'Adaptée',
  too_long: 'Trop longue',
};

const FREQUENCY_LABEL: Record<PlaytestFrequencyVerdict, string> = {
  too_rare: 'Trop faible',
  adapted: 'Adaptée',
  too_frequent: 'Trop fréquente',
};

const QUESTION_FLAG_LABEL: Record<PlaytestQuestionFlag, string> = {
  too_hard: 'Trop difficile',
  too_easy: 'Trop facile',
  ambiguous: 'Ambiguë',
  wrong_answer: 'Réponse incorrecte',
  pronunciation_issue: 'Prononciation',
  wording_issue: 'Formulation',
  theme_irrelevant: 'Thème peu pertinent',
};

const CHART_COLORS = [
  '#FF5A5F',
  '#00C2FF',
  '#FFD166',
  '#06D6A0',
  '#9B5DE5',
  '#F15BB5',
  '#FF9F1C',
  '#4CC9F0',
];

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function ScoreEvolutionSvg({ report }: { report: PlaytestGameReport }) {
  const pts = report.scoreProgression;
  if (pts.length < 2 || report.players.length === 0) {
    return <p className="text-xs text-white/60">Données insuffisantes pour la courbe.</p>;
  }
  const w = 680;
  const h = 190;
  const pad = 28;
  const maxScore = Math.max(100, ...pts.flatMap((pt) => Object.values(pt.scores)));
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded-xl bg-black/30 p-2">
        <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="rgba(255,255,255,0.2)" />
        <line x1={pad} y1={pad} x2={pad} y2={h - pad} stroke="rgba(255,255,255,0.2)" />
        {report.players.map((p, idx) => {
          const color = CHART_COLORS[idx % CHART_COLORS.length] ?? '#00C2FF';
          const coords = pts
            .map((pt, i) => {
              const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
              const y = h - pad - ((pt.scores[p.playerId] ?? 0) / maxScore) * (h - pad * 2);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polyline
              key={p.playerId}
              fill="none"
              stroke={color}
              strokeWidth="2.5"
              points={coords}
            />
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-3 text-xs">
        {report.players.map((p, idx) => (
          <span key={p.playerId} className="inline-flex items-center gap-1.5 text-white/85">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
            />
            {p.nameSnapshot} ({p.finalScore})
          </span>
        ))}
      </div>
    </div>
  );
}

function StarPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (val: number | null) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-white/75">{label}</span>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(value === star ? null : star)}
            className={`text-base leading-none transition-opacity ${
              value !== null && star <= value ? 'text-buzz-yellow' : 'text-white/25 hover:text-white/60'
            }`}
            aria-label={`${label} ${star} étoiles`}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );
}

export default function PlaytestReportsPanel() {
  const [activeTab, setActiveTab] = useState<SubTab>('history');
  const [games, setGames] = useState<PlaytestGameListItem[]>([]);
  const [selectedReport, setSelectedReport] = useState<PlaytestGameReport | null>(null);
  const [comments, setComments] = useState<PlaytestCommentCatalogItem[]>([]);
  const [analytics, setAnalytics] = useState<PlaytestGlobalAnalytics | null>(null);
  const [retention, setRetention] = useState<PlaytestRetentionConfig>({
    maxAgeDays: null,
    maxGames: null,
    autoCleanupEnabled: false,
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [anonymizeExport, setAnonymizeExport] = useState(false);

  // Filtres historique
  const [filterDate, setFilterDate] = useState('');
  const [filterPlayer, setFilterPlayer] = useState('');
  const [filterRound, setFilterRound] = useState('');

  // Filtres studio commentaires
  const [commentSearch, setCommentSearch] = useState('');
  const [commentStatus, setCommentStatus] = useState('all');
  const [commentPlayer, setCommentPlayer] = useState('');
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [reviewDraft, setReviewDraft] = useState<HostLineReviewInput>({ lineId: '' });

  // Préécoute locale (strictement indépendante de la TV)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const playLocalPreview = useCallback((url: string | null) => {
    if (!url) {
      setMessage('Aucun fichier audio local disponible pour cette réplique.');
      return;
    }
    try {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      void audio.play().catch(() => {
        setMessage('Impossible de lire cet extrait localement.');
      });
    } catch {
      setMessage('Erreur de lecture locale.');
    }
  }, []);

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
      previewAudioRef.current = null;
    };
  }, []);

  const loadGames = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterDate) params.set('date', filterDate);
      if (filterPlayer) params.set('player', filterPlayer);
      if (filterRound) params.set('roundType', filterRound);
      const res = await fetch(`/api/playtests/games?${params.toString()}`);
      if (!res.ok) throw new Error('HTTP');
      const data = (await res.json()) as { games: PlaytestGameListItem[] };
      setGames(data.games);
    } catch {
      setMessage('Erreur lors du chargement de l’historique.');
    } finally {
      setLoading(false);
    }
  }, [filterDate, filterPlayer, filterRound]);

  const loadReport = useCallback(async (gameId: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/playtests/games/${encodeURIComponent(gameId)}`);
      if (!res.ok) throw new Error('HTTP');
      const data = (await res.json()) as { report: PlaytestGameReport };
      setSelectedReport(data.report);
      setActiveTab('report');
    } catch {
      setMessage('Impossible de charger ce rapport.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadComments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (commentSearch) params.set('search', commentSearch);
      if (commentStatus !== 'all') params.set('status', commentStatus);
      if (commentPlayer) params.set('player', commentPlayer);
      const res = await fetch(`/api/playtests/comments?${params.toString()}`);
      if (!res.ok) throw new Error('HTTP');
      const data = (await res.json()) as { comments: PlaytestCommentCatalogItem[] };
      setComments(data.comments);
    } catch {
      setMessage('Impossible de charger le studio des commentaires.');
    } finally {
      setLoading(false);
    }
  }, [commentSearch, commentStatus, commentPlayer]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, rRes] = await Promise.all([
        fetch('/api/playtests/analytics'),
        fetch('/api/playtests/retention'),
      ]);
      if (aRes.ok) {
        const aData = (await aRes.json()) as { analytics: PlaytestGlobalAnalytics };
        setAnalytics(aData.analytics);
      }
      if (rRes.ok) {
        const rData = (await rRes.json()) as { retention: PlaytestRetentionConfig };
        setRetention(rData.retention);
      }
    } catch {
      setMessage('Impossible de charger l’analyse globale.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'history') void loadGames();
    if (activeTab === 'comments') void loadComments();
    if (activeTab === 'global') void loadAnalytics();
  }, [activeTab, loadGames, loadComments, loadAnalytics]);

  const saveBundleToDisk = async (gameId: string) => {
    try {
      const res = await fetch(`/api/playtests/games/${encodeURIComponent(gameId)}/save-bundle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ anonymizePlayers: anonymizeExport }),
      });
      if (!res.ok) throw new Error('HTTP');
      const data = (await res.json()) as { relativeDir: string; files: string[] };
      setMessage(`Export enregistré dans ${data.relativeDir} (${data.files.join(', ')})`);
    } catch {
      setMessage('Échec de la sauvegarde sur le disque.');
    }
  };

  const downloadBatchAudit = async () => {
    try {
      const res = await fetch('/api/playtests/export-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          anonymizePlayers: anonymizeExport,
          gameIds: games.map((g) => g.gameId),
        }),
      });
      if (!res.ok) throw new Error('HTTP');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'buzz-playtest-batch-audit-ia.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage('Échec de l’export groupé.');
    }
  };

  const openReviewEditor = (item: PlaytestCommentCatalogItem) => {
    setActiveLineId(item.lineId);
    const rev = item.latestReview;
    setReviewDraft({
      lineId: item.lineId,
      occurrenceId: null,
      ratingRelevance: rev?.ratingRelevance ?? null,
      ratingHumor: rev?.ratingHumor ?? null,
      ratingIntonation: rev?.ratingIntonation ?? null,
      ratingAudioQuality: rev?.ratingAudioQuality ?? null,
      ratingOverall: rev?.ratingOverall ?? null,
      durationVerdict: rev?.durationVerdict ?? null,
      frequencyVerdict: rev?.frequencyVerdict ?? null,
      decision: rev?.decision ?? null,
      comment: rev?.comment ?? '',
    });
  };

  const submitReview = async () => {
    if (!reviewDraft.lineId) return;
    try {
      const res = await fetch('/api/playtests/comments/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reviewDraft),
      });
      if (!res.ok) throw new Error('HTTP');
      setMessage(`Évaluation enregistrée pour ${reviewDraft.lineId}.`);
      setActiveLineId(null);
      await loadComments();
    } catch {
      setMessage('Impossible d’enregistrer cette évaluation.');
    }
  };

  const flagQuestion = async (questionId: string, flag: PlaytestQuestionFlag) => {
    if (!selectedReport) return;
    try {
      const res = await fetch('/api/playtests/questions/flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId,
          gameId: selectedReport.game.gameId,
          flag,
        }),
      });
      if (!res.ok) throw new Error('HTTP');
      setMessage(`Question signalée : ${QUESTION_FLAG_LABEL[flag]}`);
      await loadReport(selectedReport.game.gameId);
    } catch {
      setMessage('Impossible de signaler cette question.');
    }
  };

  const saveRetention = async () => {
    try {
      const res = await fetch('/api/playtests/retention', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retention),
      });
      if (!res.ok) throw new Error('HTTP');
      setMessage('Politique de conservation mise à jour.');
    } catch {
      setMessage('Impossible de sauvegarder la politique de conservation.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'history', label: '📋 Historique' },
              { id: 'report', label: '📊 Rapport individuel' },
              { id: 'comments', label: '🎙 Studio des commentaires' },
              { id: 'global', label: '🌐 Analyse globale' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl border-2 px-3.5 py-2 text-xs font-black ${
                activeTab === tab.id
                  ? 'border-buzz-navy bg-buzz-cyan text-buzz-navy shadow-cartoon'
                  : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-white/80">
          <input
            type="checkbox"
            checked={anonymizeExport}
            onChange={(e) => setAnonymizeExport(e.target.checked)}
            className="h-4 w-4 accent-buzz-yellow"
          />
          Anonymiser les prénoms à l&apos;export
        </label>
      </div>

      {message && (
        <div className="flex items-center justify-between rounded-xl border border-buzz-cyan/40 bg-buzz-cyan/15 px-3 py-2 text-xs font-bold text-buzz-cyan">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-white/80">
            ✕
          </button>
        </div>
      )}

      {loading && <p className="text-xs text-white/60">Chargement…</p>}

      {activeTab === 'history' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Filtrer par joueur..."
              value={filterPlayer}
              onChange={(e) => setFilterPlayer(e.target.value)}
              className="rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40"
            />
            <input
              type="text"
              placeholder="Manche (ex. pie-fight)"
              value={filterRound}
              onChange={(e) => setFilterRound(e.target.value)}
              className="rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40"
            />
            <button
              type="button"
              onClick={() => void loadGames()}
              className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
            >
              Actualiser
            </button>
            <button
              type="button"
              disabled={games.length === 0}
              onClick={() => void downloadBatchAudit()}
              className="ml-auto rounded-lg bg-buzz-violet px-3 py-1.5 text-xs font-black text-white disabled:opacity-40"
            >
              Export groupé Audit IA
            </button>
          </div>

          {games.length === 0 ? (
            <p className="rounded-xl bg-black/25 p-4 text-sm text-white/60">
              Aucune partie journalisée pour le moment. Lance une partie avec « Journal détaillé des
              parties » activé.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/10">
              <table className="w-full text-left text-xs">
                <thead className="bg-black/40 text-white/65 uppercase">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Statut</th>
                    <th className="px-3 py-2">Durée</th>
                    <th className="px-3 py-2">Joueurs</th>
                    <th className="px-3 py-2">Vainqueur</th>
                    <th className="px-3 py-2">Manches</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {games.map((g) => (
                    <tr key={g.gameId} className="hover:bg-white/5">
                      <td className="px-3 py-2 font-mono">{g.startedAt.slice(0, 16).replace('T', ' ')}</td>
                      <td className="px-3 py-2 font-mono font-bold text-buzz-yellow">{g.code}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-black ${
                            STATUS_BADGE[g.status] ?? 'bg-white/20'
                          }`}
                        >
                          {g.status}
                        </span>
                      </td>
                      <td className="px-3 py-2">{formatDuration(g.durationMs)}</td>
                      <td className="px-3 py-2">{g.players.map((p) => p.name).join(', ')}</td>
                      <td className="px-3 py-2 font-bold text-buzz-green">{g.winnerName ?? '—'}</td>
                      <td className="px-3 py-2">{g.roundTypes.length}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => void loadReport(g.gameId)}
                          className="rounded-lg bg-buzz-cyan px-2.5 py-1 text-[11px] font-black text-buzz-navy"
                        >
                          Ouvrir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'report' && (
        <div className="space-y-4">
          {!selectedReport ? (
            <p className="rounded-xl bg-black/25 p-4 text-sm text-white/60">
              Sélectionne une partie dans l&apos;onglet Historique pour afficher son rapport complet.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/25 p-4">
                <div>
                  <div className="text-lg font-black text-buzz-yellow">
                    Partie {selectedReport.game.code} · {selectedReport.game.status}
                  </div>
                  <div className="text-xs text-white/65">
                    {selectedReport.game.startedAt.slice(0, 19).replace('T', ' ')} ·{' '}
                    {formatDuration(selectedReport.game.durationMs)} · Format v
                    {selectedReport.exportFormatVersion}
                    {selectedReport.game.gitCommit ? ` · commit ${selectedReport.game.gitCommit}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { fmt: 'ai', label: 'Export pour audit IA' },
                      { fmt: 'json', label: 'JSON' },
                      { fmt: 'html', label: 'HTML' },
                      { fmt: 'xlsx', label: 'Excel (.xlsx)' },
                      { fmt: 'feedback', label: 'Feedback' },
                    ] as const
                  ).map((btn) => (
                    <a
                      key={btn.fmt}
                      href={`/api/playtests/games/${encodeURIComponent(
                        selectedReport.game.gameId,
                      )}/export/${btn.fmt}${anonymizeExport ? '?anonymize=1' : ''}`}
                      className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-bold hover:bg-white/20"
                    >
                      {btn.label}
                    </a>
                  ))}
                  <button
                    type="button"
                    onClick={() => void saveBundleToDisk(selectedReport.game.gameId)}
                    className="rounded-lg bg-buzz-green px-2.5 py-1.5 text-xs font-black text-buzz-navy"
                  >
                    Enregistrer sur disque
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-black/30 p-3">
                  <div className="text-[11px] text-white/60">Vainqueur</div>
                  <div className="text-base font-black text-buzz-green">
                    {selectedReport.game.winnerName ?? '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-black/30 p-3">
                  <div className="text-[11px] text-white/60">Questions / Pauses</div>
                  <div className="text-base font-black text-buzz-cyan">
                    {selectedReport.game.questionsPlayed} / {selectedReport.game.pauseCount}
                  </div>
                </div>
                <div className="rounded-xl bg-black/30 p-3">
                  <div className="text-[11px] text-white/60">Changements de leader</div>
                  <div className="text-base font-black text-buzz-yellow">
                    {selectedReport.leaderChangesTotal}
                  </div>
                </div>
                <div className="rounded-xl bg-black/30 p-3">
                  <div className="text-[11px] text-white/60">FPS moy TV / Latence</div>
                  <div className="text-base font-black text-white">
                    {selectedReport.techDiagnostics.avgFps ?? '—'} /{' '}
                    {selectedReport.techDiagnostics.avgPhoneLatencyMs !== null
                      ? `${selectedReport.techDiagnostics.avgPhoneLatencyMs} ms`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <h3 className="mb-2 text-sm font-black text-buzz-cyan">Évolution des scores</h3>
                <ScoreEvolutionSvg report={selectedReport} />
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <h3 className="mb-2 text-sm font-black text-buzz-yellow">Équilibrage par manche</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-white/60">
                      <tr>
                        <th className="py-1 pr-3">Manche</th>
                        <th className="py-1 pr-3">Q</th>
                        <th className="py-1 pr-3">Créés</th>
                        <th className="py-1 pr-3">Transférés</th>
                        <th className="py-1 pr-3">Retirés</th>
                        <th className="py-1 pr-3">Part %</th>
                        <th className="py-1 pr-3">Δ Écart</th>
                        <th className="py-1 pr-3">Leaders</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {selectedReport.roundBalanceGlobal.map((r) => (
                        <tr key={r.roundIndex}>
                          <td className="py-1.5 pr-3 font-mono">
                            M{r.roundIndex + 1} · {r.roundTypeId}
                          </td>
                          <td className="py-1.5 pr-3">{r.questionsPlayed}</td>
                          <td className="py-1.5 pr-3 text-buzz-green">{r.pointsCreated}</td>
                          <td className="py-1.5 pr-3 text-buzz-cyan">{r.pointsTransferred}</td>
                          <td className="py-1.5 pr-3 text-buzz-coral">{r.pointsRemoved}</td>
                          <td className="py-1.5 pr-3">{r.shareOfPositiveGainsPct}%</td>
                          <td className="py-1.5 pr-3">
                            {r.spreadDelta >= 0 ? `+${r.spreadDelta}` : r.spreadDelta}
                          </td>
                          <td className="py-1.5 pr-3">{r.leaderChanges}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <h3 className="mb-2 text-sm font-black text-buzz-coral">
                  Questions jouées ({selectedReport.questions.length})
                </h3>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {selectedReport.questions.map((q) => (
                    <div key={`${q.roundIndex}-${q.questionId}`} className="rounded-xl bg-black/30 p-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-white">{q.textScreen}</span>
                        <span className="text-white/60">
                          {q.successRatePct}% · {q.category} · {q.difficulty}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {PLAYTEST_QUESTION_FLAGS.map((flag) => (
                          <button
                            key={flag}
                            type="button"
                            onClick={() => void flagQuestion(q.questionId, flag)}
                            className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] hover:bg-buzz-coral/30"
                          >
                            {QUESTION_FLAG_LABEL[flag]}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                <h3 className="mb-2 text-sm font-black text-buzz-violet">
                  Chronologie ({selectedReport.timeline.length} événements)
                </h3>
                <div className="max-h-56 overflow-y-auto font-mono text-[11px] text-white/80">
                  {selectedReport.timeline.map((ev) => (
                    <div key={ev.id} className="flex gap-3 border-b border-white/5 py-1">
                      <span className="w-16 shrink-0 text-buzz-cyan">
                        +{Math.round(ev.relativeMs / 1000)}s
                      </span>
                      <span className="w-40 shrink-0 font-bold text-buzz-yellow">
                        {ev.eventType}
                      </span>
                      <span className="truncate">
                        {ev.actorName ? `${ev.actorName} ` : ''}
                        {ev.targetName ? `→ ${ev.targetName} ` : ''}
                        {ev.pointsDelta !== 0 ? `(${ev.pointsDelta > 0 ? '+' : ''}${ev.pointsDelta})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'comments' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Rechercher une réplique..."
              value={commentSearch}
              onChange={(e) => setCommentSearch(e.target.value)}
              className="min-w-[200px] flex-1 rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40"
            />
            <input
              type="text"
              placeholder="Joueur ciblé..."
              value={commentPlayer}
              onChange={(e) => setCommentPlayer(e.target.value)}
              className="rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40"
            />
            <select
              value={commentStatus}
              onChange={(e) => setCommentStatus(e.target.value)}
              className="rounded-lg border border-white/20 bg-black/30 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">Toutes</option>
              <option value="repeated">Les plus répétées</option>
              <option value="reviewed">Évaluées</option>
              <option value="unreviewed">Non évaluées</option>
              <option value="error">Avec erreurs</option>
            </select>
            <button
              type="button"
              onClick={() => void loadComments()}
              className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
            >
              Filtrer
            </button>
          </div>
          <p className="text-[11px] text-white/60">
            La préécoute est strictement locale à ce navigateur administrateur et n&apos;interrompt
            jamais le son du plateau TV.
          </p>

          <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
            {comments.slice(0, 80).map((item) => (
              <div key={item.lineId} className="rounded-xl border border-white/10 bg-black/25 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white">{item.textScreen}</div>
                    <div className="mt-0.5 text-[11px] text-white/55">
                      <span className="font-mono">{item.lineId}</span> · {item.context} · Jouée{' '}
                      {item.playCount}× · Err {item.errorCount} · Note{' '}
                      {item.avgOverall !== null ? `${item.avgOverall}/5` : '—'}
                      {item.latestReview?.decision
                        ? ` · ${DECISION_LABEL[item.latestReview.decision]}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      disabled={!item.audioAvailable && !item.audioRef}
                      onClick={() => playLocalPreview(item.audioRef)}
                      className="rounded-lg bg-buzz-green px-2.5 py-1 text-[11px] font-black text-buzz-navy disabled:opacity-40"
                    >
                      ▶ Écouter
                    </button>
                    <button
                      type="button"
                      onClick={() => openReviewEditor(item)}
                      className="rounded-lg bg-buzz-yellow px-2.5 py-1 text-[11px] font-black text-buzz-navy"
                    >
                      Noter
                    </button>
                  </div>
                </div>

                {activeLineId === item.lineId && (
                  <div className="mt-3 grid gap-3 rounded-xl border border-buzz-yellow/30 bg-black/40 p-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <StarPicker
                        label="Pertinence"
                        value={reviewDraft.ratingRelevance ?? null}
                        onChange={(v) => setReviewDraft((d) => ({ ...d, ratingRelevance: v }))}
                      />
                      <StarPicker
                        label="Humour"
                        value={reviewDraft.ratingHumor ?? null}
                        onChange={(v) => setReviewDraft((d) => ({ ...d, ratingHumor: v }))}
                      />
                      <StarPicker
                        label="Intonation"
                        value={reviewDraft.ratingIntonation ?? null}
                        onChange={(v) => setReviewDraft((d) => ({ ...d, ratingIntonation: v }))}
                      />
                      <StarPicker
                        label="Qualité audio"
                        value={reviewDraft.ratingAudioQuality ?? null}
                        onChange={(v) => setReviewDraft((d) => ({ ...d, ratingAudioQuality: v }))}
                      />
                      <StarPicker
                        label="Générale"
                        value={reviewDraft.ratingOverall ?? null}
                        onChange={(v) => setReviewDraft((d) => ({ ...d, ratingOverall: v }))}
                      />
                    </div>
                    <div className="space-y-2 text-xs">
                      <select
                        value={reviewDraft.durationVerdict ?? ''}
                        onChange={(e) =>
                          setReviewDraft((d) => ({
                            ...d,
                            durationVerdict: (e.target.value || null) as PlaytestDurationVerdict | null,
                          }))
                        }
                        className="w-full rounded-lg border border-white/20 bg-black/50 px-2 py-1"
                      >
                        <option value="">Durée...</option>
                        {PLAYTEST_DURATION_VERDICTS.map((v) => (
                          <option key={v} value={v}>
                            {DURATION_LABEL[v]}
                          </option>
                        ))}
                      </select>
                      <select
                        value={reviewDraft.frequencyVerdict ?? ''}
                        onChange={(e) =>
                          setReviewDraft((d) => ({
                            ...d,
                            frequencyVerdict: (e.target.value || null) as PlaytestFrequencyVerdict | null,
                          }))
                        }
                        className="w-full rounded-lg border border-white/20 bg-black/50 px-2 py-1"
                      >
                        <option value="">Fréquence...</option>
                        {PLAYTEST_FREQUENCY_VERDICTS.map((v) => (
                          <option key={v} value={v}>
                            {FREQUENCY_LABEL[v]}
                          </option>
                        ))}
                      </select>
                      <select
                        value={reviewDraft.decision ?? ''}
                        onChange={(e) =>
                          setReviewDraft((d) => ({
                            ...d,
                            decision: (e.target.value || null) as PlaytestEditorialDecision | null,
                          }))
                        }
                        className="w-full rounded-lg border border-white/20 bg-black/50 px-2 py-1"
                      >
                        <option value="">Décision éditoriale...</option>
                        {PLAYTEST_EDITORIAL_DECISIONS.map((v) => (
                          <option key={v} value={v}>
                            {DECISION_LABEL[v]}
                          </option>
                        ))}
                      </select>
                      <textarea
                        rows={2}
                        placeholder="Commentaire libre..."
                        value={reviewDraft.comment ?? ''}
                        onChange={(e) => setReviewDraft((d) => ({ ...d, comment: e.target.value }))}
                        className="w-full rounded-lg border border-white/20 bg-black/50 px-2 py-1 text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveLineId(null)}
                          className="rounded-lg bg-white/15 px-3 py-1 font-bold"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={() => void submitReview()}
                          className="rounded-lg bg-buzz-green px-3 py-1 font-black text-buzz-navy"
                        >
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'global' && analytics && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-black/30 p-3">
              <div className="text-[11px] text-white/60">Parties enregistrées</div>
              <div className="text-xl font-black text-buzz-cyan">{analytics.totalGames}</div>
            </div>
            <div className="rounded-xl bg-black/30 p-3">
              <div className="text-[11px] text-white/60">Terminées</div>
              <div className="text-xl font-black text-buzz-green">{analytics.finishedGames}</div>
            </div>
            <div className="rounded-xl bg-black/30 p-3">
              <div className="text-[11px] text-white/60">Interrompues</div>
              <div className="text-xl font-black text-buzz-yellow">{analytics.interruptedGames}</div>
            </div>
            <div className="rounded-xl bg-black/30 p-3">
              <div className="text-[11px] text-white/60">Répliques non évaluées</div>
              <div className="text-xl font-black text-white">{analytics.unreviewedLinesCount}</div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <h3 className="mb-2 text-sm font-black text-buzz-yellow">Répliques les plus répétées</h3>
            {analytics.mostRepeatedLines.length === 0 ? (
              <p className="text-xs text-white/60">Aucune occurrence vocale enregistrée.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {analytics.mostRepeatedLines.slice(0, 8).map((l) => (
                  <li key={l.lineId} className="flex justify-between gap-2 border-b border-white/5 py-1">
                    <span className="truncate">{l.textScreen}</span>
                    <span className="shrink-0 font-mono text-buzz-cyan">{l.playCount}×</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <h3 className="mb-2 text-sm font-black text-buzz-cyan">Conservation des données</h3>
            <p className="mb-2 text-xs text-white/65">
              Aucune suppression automatique n&apos;est effectuée tant que la case n&apos;est pas
              activée explicitement.
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={retention.autoCleanupEnabled}
                  onChange={(e) =>
                    setRetention((r) => ({ ...r, autoCleanupEnabled: e.target.checked }))
                  }
                  className="accent-buzz-yellow"
                />
                Nettoyage auto
              </label>
              <label className="inline-flex items-center gap-1.5">
                Max jours
                <input
                  type="number"
                  min={1}
                  value={retention.maxAgeDays ?? ''}
                  onChange={(e) =>
                    setRetention((r) => ({
                      ...r,
                      maxAgeDays: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-20 rounded border border-white/20 bg-black/40 px-2 py-1"
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                Max parties
                <input
                  type="number"
                  min={1}
                  value={retention.maxGames ?? ''}
                  onChange={(e) =>
                    setRetention((r) => ({
                      ...r,
                      maxGames: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-20 rounded border border-white/20 bg-black/40 px-2 py-1"
                />
              </label>
              <button
                type="button"
                onClick={() => void saveRetention()}
                className="rounded-lg bg-buzz-green px-3 py-1 font-black text-buzz-navy"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
