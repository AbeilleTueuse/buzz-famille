import fs from 'node:fs';
import path from 'node:path';
import {
  PLAYTEST_EXPORT_FORMAT_VERSION,
  type HostLineReviewRecord,
  type PlaytestGameReport,
  type PlaytestGlobalAnalytics,
} from '@buzz/shared';
import { buildXlsxWorkbook, type XlsxSheetInput } from './xlsx.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Anonymise les pseudonymes et prénoms dans un rapport avant export externe.
 */
export function anonymizePlaytestReport(report: PlaytestGameReport): PlaytestGameReport {
  const cloned = structuredClone(report);
  const nameMap = new Map<string, string>();
  const idMap = new Map<string, string>();

  cloned.players.forEach((p, idx) => {
    const alias = `Joueur ${idx + 1}`;
    const aliasId = `player-${idx + 1}`;
    nameMap.set(p.nameSnapshot, alias);
    idMap.set(p.playerId, aliasId);
    p.nameSnapshot = alias;
    p.playerId = aliasId;
  });

  const replaceName = (raw: string | null): string | null => {
    if (!raw) return raw;
    let out = raw;
    for (const [orig, alias] of nameMap.entries()) {
      if (orig.length >= 2) {
        out = out.split(orig).join(alias);
      }
    }
    return out;
  };

  if (cloned.game.winnerPlayerId) {
    cloned.game.winnerPlayerId = idMap.get(cloned.game.winnerPlayerId) ?? cloned.game.winnerPlayerId;
  }
  cloned.game.winnerName = replaceName(cloned.game.winnerName);
  cloned.game.awards = cloned.game.awards.map((a) => ({
    ...a,
    playerId: idMap.get(a.playerId) ?? a.playerId,
    playerName: replaceName(a.playerName) ?? a.playerName,
  }));

  cloned.roundBalanceByPlayer = cloned.roundBalanceByPlayer.map((r) => ({
    ...r,
    playerId: idMap.get(r.playerId) ?? r.playerId,
    playerName: replaceName(r.playerName) ?? r.playerName,
  }));

  cloned.questions = cloned.questions.map((q) => ({
    ...q,
    playerAnswers: q.playerAnswers.map((a) => ({
      ...a,
      playerId: idMap.get(a.playerId) ?? a.playerId,
      playerName: replaceName(a.playerName) ?? a.playerName,
    })),
  }));

  cloned.audioOccurrences = cloned.audioOccurrences.map((o) => ({
    ...o,
    targetPlayerId: o.targetPlayerId ? (idMap.get(o.targetPlayerId) ?? o.targetPlayerId) : null,
    targetPlayerName: replaceName(o.targetPlayerName),
    playerFirstName: replaceName(o.playerFirstName),
    textExact: replaceName(o.textExact) ?? o.textExact,
  }));

  const replaceDeep = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const idMapped = idMap.get(value);
      if (idMapped) return idMapped;
      return replaceName(value);
    }
    if (Array.isArray(value)) {
      return value.map(replaceDeep);
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = replaceDeep(v);
      }
      return out;
    }
    return value;
  };

  cloned.timeline = cloned.timeline.map((ev) => ({
    ...ev,
    actorPlayerId: ev.actorPlayerId ? (idMap.get(ev.actorPlayerId) ?? ev.actorPlayerId) : null,
    actorName: replaceName(ev.actorName),
    targetPlayerId: ev.targetPlayerId ? (idMap.get(ev.targetPlayerId) ?? ev.targetPlayerId) : null,
    targetName: replaceName(ev.targetName),
    payload: replaceDeep(ev.payload) as Record<string, unknown>,
  }));

  cloned.scoreProgression = cloned.scoreProgression.map((pt) => {
    const newScores: Record<string, number> = {};
    const newRanks: Record<string, number> = {};
    for (const [pid, val] of Object.entries(pt.scores)) {
      newScores[idMap.get(pid) ?? pid] = val;
    }
    for (const [pid, val] of Object.entries(pt.ranks)) {
      newRanks[idMap.get(pid) ?? pid] = val;
    }
    return { ...pt, scores: newScores, ranks: newRanks };
  });

  if (cloned.sprintFinalSummary) {
    cloned.sprintFinalSummary.standingsBefore = cloned.sprintFinalSummary.standingsBefore.map((s) => ({
      ...s,
      playerId: idMap.get(s.playerId) ?? s.playerId,
      playerName: replaceName(s.playerName) ?? s.playerName,
    }));
    cloned.sprintFinalSummary.initialAltitudesMs = cloned.sprintFinalSummary.initialAltitudesMs.map((s) => ({
      ...s,
      playerId: idMap.get(s.playerId) ?? s.playerId,
      playerName: replaceName(s.playerName) ?? s.playerName,
    }));
    cloned.sprintFinalSummary.eliminationOrder = cloned.sprintFinalSummary.eliminationOrder.map((s) => ({
      ...s,
      playerId: idMap.get(s.playerId) ?? s.playerId,
      playerName: replaceName(s.playerName) ?? s.playerName,
    }));
    cloned.sprintFinalSummary.finalStandings = cloned.sprintFinalSummary.finalStandings.map((s) => ({
      ...s,
      playerId: idMap.get(s.playerId) ?? s.playerId,
      playerName: replaceName(s.playerName) ?? s.playerName,
    }));
  }

  return cloned;
}

export function buildReportXlsx(report: PlaytestGameReport): Buffer {
  const sheets: XlsxSheetInput[] = [
    {
      name: 'Resume',
      headers: ['Champ', 'Valeur'],
      rows: [
        ['Version format', report.exportFormatVersion],
        ['ID partie', report.game.gameId],
        ['Code', report.game.code],
        ['Statut', report.game.status],
        ['Début', report.game.startedAt],
        ['Fin', report.game.endedAt ?? ''],
        ['Durée (ms)', report.game.durationMs],
        ['Preset', report.game.presetId ?? 'custom'],
        ['Joueurs', report.game.playerCount],
        ['Questions jouées', report.game.questionsPlayed],
        ['Pauses', report.game.pauseCount],
        ['Temps en pause (ms)', report.game.totalPauseMs],
        ['Vainqueur', report.game.winnerName ?? ''],
        ['Qualité TV', report.game.tvQuality ?? ''],
        ['3D activée', report.game.tvStage3dEnabled === null ? '' : report.game.tvStage3dEnabled ? 'Oui' : 'Non'],
        ['Changements de leader', report.leaderChangesTotal],
        ['Écart final', report.scoreSpreadFinal],
        ['Dispersion (écart-type)', report.scoreDispersionStdDev],
        ['Version app', report.game.appVersion ?? ''],
        ['Commit Git', report.game.gitCommit ?? ''],
      ],
    },
    {
      name: 'Joueurs',
      headers: [
        'Rang',
        'Joueur',
        'Siège',
        'Score final',
        'Bonnes réponses',
        'Total réponses',
        'Temps moy (ms)',
        'Temps médian (ms)',
        'Attaques envoyées',
        'Attaques reçues',
        'Déconnexions',
      ],
      rows: report.players.map((p) => [
        p.finalRank,
        p.nameSnapshot,
        p.seatIndex + 1,
        p.finalScore,
        p.correctAnswers,
        p.totalAnswers,
        p.avgResponseTimeMs,
        p.medianResponseTimeMs,
        p.attacksSent,
        p.attacksReceived,
        p.disconnectCount,
      ]),
    },
    {
      name: 'Equilibrage',
      headers: [
        'Manche #',
        'Type',
        'Questions',
        'Gain net moy',
        'Gain max',
        'Pts créés',
        'Pts transférés',
        'Pts retirés',
        'Part gains %',
        'Écart avant',
        'Écart après',
        'Δ Écart',
        'Changements leader',
      ],
      rows: report.roundBalanceGlobal.map((r) => [
        r.roundIndex + 1,
        r.roundTypeId,
        r.questionsPlayed,
        r.avgNetGain,
        r.maxGainObserved,
        r.pointsCreated,
        r.pointsTransferred,
        r.pointsRemoved,
        r.shareOfPositiveGainsPct,
        r.spreadBefore,
        r.spreadAfter,
        r.spreadDelta,
        r.leaderChanges,
      ]),
    },
    {
      name: 'Questions',
      headers: [
        'Manche #',
        'Type',
        'Catégorie',
        'Difficulté',
        'Question',
        'Bonne réponse',
        'Réussite %',
        'Sans réponse',
        'Pts gagnés',
        'Pts perdus',
        'Signalements',
      ],
      rows: report.questions.map((q) => [
        q.roundIndex + 1,
        q.roundType,
        q.category,
        q.difficulty,
        q.textScreen,
        q.correctIndex !== null ? (q.choices[q.correctIndex] ?? '') : 'Masquée (en cours)',
        q.successRatePct,
        q.noAnswerCount,
        q.totalPointsGained,
        q.totalPointsLost,
        q.flags.map((f) => f.flag).join(', '),
      ]),
    },
    {
      name: 'Themes',
      headers: ['Thème', 'Proposé', 'Sélectionné', 'Répétitions', 'Réutilisé soirée', 'Stock questions'],
      rows: report.themes.map((t) => [
        t.theme,
        t.offeredCount,
        t.selectedCount,
        t.repeatCount,
        t.reusedSameEvening ? 'Oui' : 'Non',
        t.availableQuestionsCount ?? '',
      ]),
    },
    {
      name: 'Commentaires',
      headers: [
        'Type',
        'Réplique ID',
        'Contexte',
        'Statut',
        'Joueur ciblé',
        'Texte exact',
        'Durée théo (ms)',
        'Durée réelle (ms)',
        'Répét. partie',
        'Répét. soirée',
        'Chevauchement',
        'Note gén.',
        'Décision',
      ],
      rows: report.audioOccurrences.map((o) => [
        o.kind,
        o.lineId,
        o.context ?? '',
        o.status,
        o.targetPlayerName ?? '',
        o.textExact,
        o.theoreticalDurationMs,
        o.actualDurationMs ?? '',
        o.occurrencesInGame,
        o.occurrencesInEvening,
        o.overlapDetected ? 'Oui' : 'Non',
        o.review?.ratingOverall ?? '',
        o.review?.decision ?? '',
      ]),
    },
    {
      name: 'Chronologie',
      headers: ['Temps (ms)', 'Horodatage', 'Événement', 'Manche #', 'Type manche', 'Acteur', 'Cible', 'Δ Pts'],
      rows: report.timeline.map((ev) => [
        ev.relativeMs,
        ev.occurredAt,
        ev.eventType,
        ev.roundIndex !== null ? ev.roundIndex + 1 : '',
        ev.roundType ?? '',
        ev.actorName ?? '',
        ev.targetName ?? '',
        ev.pointsDelta,
      ]),
    },
    {
      name: 'Technique',
      headers: ['Indicateur', 'Valeur'],
      rows: [
        ['FPS moyens', report.techDiagnostics.avgFps ?? ''],
        ['FPS min (fenêtre)', report.techDiagnostics.minFpsWindow ?? ''],
        ['1% low FPS', report.techDiagnostics.onePercentLowFps ?? ''],
        ['Frame moy (ms)', report.techDiagnostics.avgFrameMs ?? ''],
        ['p95 frame (ms)', report.techDiagnostics.p95FrameMs ?? ''],
        ['p99 frame (ms)', report.techDiagnostics.p99FrameMs ?? ''],
        ['Images longues', report.techDiagnostics.longFramesCount],
        ['Draw calls moy', report.techDiagnostics.avgDrawCalls ?? ''],
        ['Draw calls pic', report.techDiagnostics.peakDrawCalls ?? ''],
        ['Triangles moy', report.techDiagnostics.avgTriangles ?? ''],
        ['Triangles pic', report.techDiagnostics.peakTriangles ?? ''],
        ['Résolution', report.techDiagnostics.resolution ?? ''],
        ['Erreurs WebGL', report.techDiagnostics.webglErrors],
        ['Pertes contexte WebGL', report.techDiagnostics.webglContextLost],
        ['Erreurs audio', report.techDiagnostics.audioErrors],
        ['Assets manquants', report.techDiagnostics.missingAssets.join(', ')],
        ['Latence moy téléphones (ms)', report.techDiagnostics.avgPhoneLatencyMs ?? ''],
        ['Déconnexions', report.techDiagnostics.disconnectCount],
        ['Temps moy reconnexion (ms)', report.techDiagnostics.avgReconnectMs ?? ''],
      ],
    },
  ];

  return buildXlsxWorkbook(sheets);
}

function buildScoreChartSvg(report: PlaytestGameReport): string {
  const pts = report.scoreProgression;
  if (pts.length < 2 || report.players.length === 0) {
    return '<p class="muted">Pas assez de points pour tracer la courbe.</p>';
  }
  const w = 720;
  const h = 220;
  const pad = 34;
  const maxScore = Math.max(
    100,
    ...pts.flatMap((pt) => Object.values(pt.scores)),
  );
  const colors = ['#FF5A5F', '#00C2FF', '#FFD166', '#06D6A0', '#9B5DE5', '#F15BB5', '#FF9F1C', '#4CC9F0'];

  const lines = report.players
    .map((p, idx) => {
      const color = colors[idx % colors.length] ?? '#00C2FF';
      const coords = pts
        .map((pt, i) => {
          const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
          const y = h - pad - ((pt.scores[p.playerId] ?? 0) / maxScore) * (h - pad * 2);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${coords}" />`;
    })
    .join('');

  const legend = report.players
    .map((p, idx) => {
      const color = colors[idx % colors.length] ?? '#00C2FF';
      return `<span class="legend-item"><i style="background:${color}"></i>${escapeHtml(p.nameSnapshot)} (${p.finalScore})</span>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${w} ${h}" class="chart" role="img" aria-label="Évolution des scores">
    <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="#334155" stroke-width="1"/>
    <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${h - pad}" stroke="#334155" stroke-width="1"/>
    ${lines}
  </svg><div class="legend">${legend}</div>`;
}

export function buildStandaloneHtmlReport(report: PlaytestGameReport): string {
  const playerRows = report.players
    .map(
      (p) => `<tr>
        <td>#${p.finalRank}</td>
        <td><strong>${escapeHtml(p.nameSnapshot)}</strong></td>
        <td>${p.finalScore}</td>
        <td>${p.correctAnswers}/${p.totalAnswers}</td>
        <td>${p.avgResponseTimeMs} ms</td>
        <td>${p.attacksSent} / ${p.attacksReceived}</td>
        <td>${p.disconnectCount}</td>
      </tr>`,
    )
    .join('');

  const roundRows = report.roundBalanceGlobal
    .map(
      (r) => `<tr>
        <td>M${r.roundIndex + 1} · ${escapeHtml(r.roundTypeId)}</td>
        <td>${r.questionsPlayed}</td>
        <td>${r.pointsCreated}</td>
        <td>${r.pointsTransferred}</td>
        <td>${r.pointsRemoved}</td>
        <td>${r.shareOfPositiveGainsPct}%</td>
        <td>${r.spreadDelta >= 0 ? '+' : ''}${r.spreadDelta}</td>
        <td>${r.leaderChanges}</td>
      </tr>`,
    )
    .join('');

  const audioRows = report.audioOccurrences
    .map(
      (o) => `<tr>
        <td>${escapeHtml(o.kind)}</td>
        <td><code>${escapeHtml(o.lineId)}</code></td>
        <td>${escapeHtml(o.status)}</td>
        <td>${escapeHtml(o.textExact)}</td>
        <td>${o.occurrencesInGame} / ${o.occurrencesInEvening}</td>
        <td>${o.actualDurationMs ?? o.theoreticalDurationMs} ms</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8"/>
<title>Rapport Playtest — ${escapeHtml(report.game.code)} (${escapeHtml(report.game.startedAt.slice(0, 10))})</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1224;color:#f1f5f9;margin:0;padding:24px;line-height:1.45}
  .wrap{max-width:1100px;margin:0 auto}
  h1,h2{margin:0 0 12px}
  h1{font-size:28px;color:#ffd166}
  h2{font-size:18px;color:#00c2ff;margin-top:26px}
  .card{background:#131f3b;border:1px solid #263861;border-radius:14px;padding:16px;margin-top:14px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
  .kpi{background:#0e1730;border-radius:10px;padding:12px}
  .kpi span{display:block;font-size:12px;color:#94a3b8}
  .kpi strong{font-size:20px;color:#f8fafc}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th,td{padding:8px 10px;border-bottom:1px solid #243558;text-align:left;vertical-align:top}
  th{color:#94a3b8;font-size:12px;text-transform:uppercase}
  .chart{width:100%;height:auto;background:#0e1730;border-radius:10px}
  .legend{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;font-size:12px}
  .legend-item{display:flex;align-items:center;gap:6px}
  .legend-item i{display:inline-block;width:10px;height:10px;border-radius:50%}
  .muted{color:#94a3b8;font-size:12px}
  code{background:#0e1730;padding:1px 5px;border-radius:4px;font-size:12px}
</style>
</head>
<body>
<div class="wrap">
  <h1>Rapport de partie — ${escapeHtml(report.game.code)}</h1>
  <p class="muted">Statut : <strong>${escapeHtml(report.game.status)}</strong> · Début : ${escapeHtml(report.game.startedAt)} · Format : v${escapeHtml(report.exportFormatVersion)}${report.game.gitCommit ? ` · Commit : ${escapeHtml(report.game.gitCommit)}` : ''}</p>
  <div class="grid">
    <div class="kpi"><span>Durée</span><strong>${formatDuration(report.game.durationMs)}</strong></div>
    <div class="kpi"><span>Joueurs</span><strong>${report.game.playerCount}</strong></div>
    <div class="kpi"><span>Questions</span><strong>${report.game.questionsPlayed}</strong></div>
    <div class="kpi"><span>Vainqueur</span><strong>${escapeHtml(report.game.winnerName ?? '—')}</strong></div>
    <div class="kpi"><span>Pauses</span><strong>${report.game.pauseCount}</strong></div>
    <div class="kpi"><span>FPS moy TV</span><strong>${report.techDiagnostics.avgFps ?? '—'}</strong></div>
  </div>
  <div class="card">
    <h2>Évolution des scores</h2>
    ${buildScoreChartSvg(report)}
  </div>
  <div class="card">
    <h2>Classement final</h2>
    <table><thead><tr><th>Rang</th><th>Joueur</th><th>Score</th><th>Bonnes</th><th>Temps moy</th><th>Attaques E/R</th><th>Déco</th></tr></thead><tbody>${playerRows}</tbody></table>
  </div>
  <div class="card">
    <h2>Équilibrage par manche</h2>
    <table><thead><tr><th>Manche</th><th>Q</th><th>Créés</th><th>Transférés</th><th>Retirés</th><th>Part %</th><th>Δ Écart</th><th>Chg. leader</th></tr></thead><tbody>${roundRows}</tbody></table>
  </div>
  <div class="card">
    <h2>Journal des commentaires vocaux</h2>
    <p class="muted">Note : les références audio (<code>/audio/tts/...</code>) pointent vers les fichiers locaux du dossier <code>storage/tts/</code> du projet et ne sont pas dupliquées dans ce fichier.</p>
    <table><thead><tr><th>Type</th><th>ID</th><th>Statut</th><th>Texte</th><th>Répét. P/S</th><th>Durée</th></tr></thead><tbody>${audioRows}</tbody></table>
  </div>
</div>
</body>
</html>`;
}

export function buildAiAuditBundle(
  report: PlaytestGameReport,
  globalAnalytics?: PlaytestGlobalAnalytics,
) {
  return {
    exportFormatVersion: PLAYTEST_EXPORT_FORMAT_VERSION,
    generatedAt: new Date().toISOString(),
    documentation: {
      purpose:
        'Audit structuré Buzz Famille (équilibrage des manches, qualité et répétition des commentaires vocaux, questions et diagnostic technique PS4/PC).',
      privacy: 'Aucune clé API, aucun token de session, aucun cookie, aucune variable .env.',
      audioStatuses: {
        selected: 'Sélectionné par le serveur',
        received: 'Reçu par la TV',
        started: 'Lecture effectivement démarrée',
        completed: 'Lecture terminée',
        interrupted: 'Lecture interrompue',
        error: 'Erreur de chargement/lecture',
        unavailable: 'Fichier audio indisponible',
        blocked: 'Autoplay bloqué',
      },
      pointsAccounting:
        'pointsCreated = points injectés par le jeu/banque ; pointsTransferred = points pris à une victime et donnés au voleur ; pointsRemoved = points retirés (mise perdue, bombe).',
    },
    report,
    globalAnalytics: globalAnalytics ?? null,
  };
}

function isSafePathSegment(segment: string): boolean {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(segment);
}

export function writeGameExportBundleToDisk(options: {
  storageRoot: string;
  report: PlaytestGameReport;
  reviews: readonly HostLineReviewRecord[];
}): { dir: string; files: string[] } {
  const dateFolder = options.report.game.startedAt.slice(0, 10);
  const gameId = options.report.game.gameId;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFolder) || !isSafePathSegment(gameId)) {
    throw new Error('Identifiant de dossier d’export invalide.');
  }

  const baseDir = path.resolve(options.storageRoot, 'playtests');
  const targetDir = path.resolve(baseDir, dateFolder, gameId);
  if (!targetDir.startsWith(baseDir + path.sep)) {
    throw new Error('Chemin d’export hors du répertoire autorisé.');
  }

  fs.mkdirSync(targetDir, { recursive: true });

  const summary = {
    exportFormatVersion: options.report.exportFormatVersion,
    generatedAt: options.report.generatedAt,
    game: options.report.game,
    players: options.report.players,
    roundBalanceGlobal: options.report.roundBalanceGlobal,
    leaderChangesTotal: options.report.leaderChangesTotal,
    scoreSpreadFinal: options.report.scoreSpreadFinal,
    scoreDispersionStdDev: options.report.scoreDispersionStdDev,
    techDiagnostics: options.report.techDiagnostics,
  };

  const feedback = {
    exportFormatVersion: options.report.exportFormatVersion,
    generatedAt: options.report.generatedAt,
    reviews: options.reviews,
  };

  fs.writeFileSync(path.join(targetDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(targetDir, 'timeline.json'),
    JSON.stringify(
      {
        exportFormatVersion: options.report.exportFormatVersion,
        gameId,
        timeline: options.report.timeline,
      },
      null,
      2,
    ),
    'utf8',
  );
  fs.writeFileSync(
    path.join(targetDir, 'report.html'),
    buildStandaloneHtmlReport(options.report),
    'utf8',
  );
  fs.writeFileSync(
    path.join(targetDir, 'statistics.xlsx'),
    buildReportXlsx(options.report),
  );
  fs.writeFileSync(
    path.join(targetDir, 'feedback.json'),
    JSON.stringify(feedback, null, 2),
    'utf8',
  );

  return {
    dir: targetDir,
    files: ['summary.json', 'timeline.json', 'report.html', 'statistics.xlsx', 'feedback.json'],
  };
}
