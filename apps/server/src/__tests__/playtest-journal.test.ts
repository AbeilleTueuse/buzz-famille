import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_APP_SETTINGS, PLAYTEST_EXPORT_FORMAT_VERSION, type Question } from '@buzz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerApp } from '../app.js';
import { createDatabase, runMigrations } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { getAppSettings, updateAppSettings } from '../db/settings.js';
import {
  anonymizePlaytestReport,
  buildAiAuditBundle,
  buildReportXlsx,
  buildStandaloneHtmlReport,
  writeGameExportBundleToDisk,
} from '../playtest/exports.js';
import { PlaytestJournalService } from '../playtest/journal.js';
import { sanitizeSpreadsheetText } from '../playtest/xlsx.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-playtest-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('PlaytestJournalService', () => {
  it('active le journal par défaut et persiste la désactivation', () => {
    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      expect(getAppSettings(conn.db).playtestJournalEnabled).toBe(true);
      expect(DEFAULT_APP_SETTINGS.playtestJournalEnabled).toBe(true);

      const updated = updateAppSettings(conn.db, { playtestJournalEnabled: false });
      expect(updated.playtestJournalEnabled).toBe(false);
      expect(getAppSettings(conn.db).playtestJournalEnabled).toBe(false);
    } finally {
      conn.close();
    }
  });

  it('crée, dédoublonne, masque correctIndex en cours, puis finalise une session', () => {
    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      const journal = new PlaytestJournalService({ db: conn.db, sqlite: conn.sqlite });
      const gameId = 'game-test-1';
      const startedAtIso = '2026-12-25T20:00:00.000Z';

      journal.startSession({
        gameId,
        code: 'ABCD',
        presetId: 'short',
        config: {
          rounds: [
            { roundTypeId: 'point-builder', questionCount: 2, timeLimitSec: 15 },
            { roundTypeId: 'point-stealer', questionCount: 1, timeLimitSec: 15 },
          ],
          soloTestMode: false,
          selectedCategories: [],
        },
        startedAtIso,
        players: [
          {
            playerId: 'p1',
            name: 'Alice',
            avatarId: 'char-1',
            seatIndex: 0,
            podiumColor: '#FF5A5F',
            score: 0,
            rank: 1,
            correctCount: 0,
            totalAnswered: 0,
            avgResponseTimeMs: 0,
            attacksSent: 0,
            attacksReceived: 0,
          },
          {
            playerId: 'p2',
            name: 'Bob',
            avatarId: 'char-2',
            seatIndex: 1,
            podiumColor: '#00C2FF',
            score: 0,
            rank: 1,
            correctCount: 0,
            totalAnswered: 0,
            avgResponseTimeMs: 0,
            attacksSent: 0,
            attacksReceived: 0,
          },
        ],
        tvQuality: 'high',
        tvStage3dEnabled: true,
      });

      // Dédoublonnage strict par eventKey
      journal.recordTimelineEvent({
        gameId,
        eventKey: 'round_started-0',
        eventType: 'round_started',
        occurredAtMs: Date.parse(startedAtIso) + 1000,
        roundIndex: 0,
        roundType: 'point-builder',
      });
      journal.recordTimelineEvent({
        gameId,
        eventKey: 'round_started-0',
        eventType: 'round_started',
        occurredAtMs: Date.parse(startedAtIso) + 2000,
        roundIndex: 0,
        roundType: 'point-builder',
      });

      const q1: Question = {
        id: 'q-1',
        category: 'Cinéma',
        difficulty: 'easy',
        textScreen: 'Quel film ?',
        textTts: 'Quel film ?',
        choices: ['A', 'B', 'C', 'D'],
        correctIndex: 2,
        ttsFilename: null,
        ttsDurationMs: null,
        tags: [],
      };
      journal.recordQuestionOutcome({
        gameId,
        roundIndex: 0,
        roundType: 'point-builder',
        questionIndex: 0,
        question: q1,
        theme: 'Cinéma',
        answers: [
          {
            playerId: 'p1',
            playerName: 'Alice',
            choiceIndex: 2,
            isCorrect: true,
            responseTimeMs: 1800,
            pointsDelta: 250,
          },
          {
            playerId: 'p2',
            playerName: 'Bob',
            choiceIndex: 1,
            isCorrect: false,
            responseTimeMs: 2400,
            pointsDelta: 0,
          },
        ],
        createdAtIso: '2026-12-25T20:00:15.000Z',
      });

      // En cours de partie, correctIndex doit être null
      const runningReport = journal.buildGameReport(gameId);
      expect(runningReport?.game.status).toBe('RUNNING');
      expect(runningReport?.questions[0]?.correctIndex).toBeNull();
      expect(
        runningReport?.timeline.filter((e) => e.eventKey === 'round_started-0').length,
      ).toBe(1);

      // Vol de points (250 pris à p1, 50 de la banque pour total +300 à p2)
      journal.recordTimelineEvent({
        gameId,
        eventKey: 'action-1-0-point-steal',
        eventType: 'point_steal',
        occurredAtMs: Date.parse(startedAtIso) + 30_000,
        roundIndex: 1,
        roundType: 'point-stealer',
        actorPlayerId: 'p2',
        actorName: 'Bob',
        targetPlayerId: 'p1',
        targetName: 'Alice',
        pointsDelta: 250,
        payload: { actorPointsDelta: 300, targetPointsDelta: -250 },
      });

      journal.finalizeSession({
        gameId,
        status: 'FINISHED',
        endedAtIso: '2026-12-25T20:02:00.000Z',
        players: [
          {
            playerId: 'p2',
            name: 'Bob',
            avatarId: 'char-2',
            seatIndex: 1,
            podiumColor: '#00C2FF',
            score: 300,
            rank: 1,
            correctCount: 0,
            totalAnswered: 1,
            avgResponseTimeMs: 2400,
            attacksSent: 1,
            attacksReceived: 0,
          },
          {
            playerId: 'p1',
            name: 'Alice',
            avatarId: 'char-1',
            seatIndex: 0,
            podiumColor: '#FF5A5F',
            score: 0,
            rank: 2,
            correctCount: 1,
            totalAnswered: 1,
            avgResponseTimeMs: 1800,
            attacksSent: 0,
            attacksReceived: 1,
          },
        ],
        winnerPlayerId: 'p2',
        winnerName: 'Bob',
        awards: [],
        questionsPlayed: 1,
        pauseCount: 1,
        totalPauseMs: 5000,
      });

      const finalReport = journal.buildGameReport(gameId)!;
      expect(finalReport.exportFormatVersion).toBe(PLAYTEST_EXPORT_FORMAT_VERSION);
      expect(finalReport.game.status).toBe('FINISHED');
      expect(finalReport.questions[0]?.correctIndex).toBe(2);
      expect(finalReport.game.pauseCount).toBe(1);
      expect(finalReport.game.totalPauseMs).toBe(5000);

      // Comptabilité exacte des transferts de points
      const stealRound = finalReport.roundBalanceGlobal.find((r) => r.roundTypeId === 'point-stealer');
      expect(stealRound?.pointsTransferred).toBe(250);
      expect(stealRound?.pointsCreated).toBe(50);
      expect(stealRound?.pointsRemoved).toBe(0);
    } finally {
      conn.close();
    }
  });

  it('marque les sessions RUNNING comme INTERRUPTED au redémarrage du serveur', () => {
    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      const journal = new PlaytestJournalService({ db: conn.db, sqlite: conn.sqlite });
      journal.startSession({
        gameId: 'orphan-1',
        code: 'ORPH',
        presetId: 'short',
        config: { rounds: [], soloTestMode: false, selectedCategories: [] },
        startedAtIso: '2026-12-25T21:00:00.000Z',
        players: [],
        tvQuality: 'medium',
        tvStage3dEnabled: true,
      });

      const interrupted = journal.interruptOrphanRunningSessions();
      expect(interrupted).toBe(1);
      const report = journal.buildGameReport('orphan-1');
      expect(report?.game.status).toBe('INTERRUPTED');
      expect(report?.timeline.some((e) => e.eventType === 'game_interrupted')).toBe(true);
    } finally {
      conn.close();
    }
  });

  it('suit le cycle de vie audio réel sans rétrogradation et enregistre les évaluations', () => {
    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      const journal = new PlaytestJournalService({ db: conn.db, sqlite: conn.sqlite });
      const gameId = 'audio-game-1';
      journal.startSession({
        gameId,
        code: 'AUD1',
        presetId: 'short',
        config: { rounds: [], soloTestMode: false, selectedCategories: [] },
        startedAtIso: '2026-12-25T22:00:00.000Z',
        players: [],
        tvQuality: 'high',
        tvStage3dEnabled: true,
      });

      journal.recordAudioSelected({
        gameId,
        occurrenceKey: 'host:cue-1',
        kind: 'host',
        lineId: 'reveal.all_correct.01',
        category: 'reveal',
        textExact: 'Sans-faute général !',
        audioRef: '/audio/tts/host/reveal.all_correct.01.mp3',
        context: 'reveal.all_correct',
        theoreticalDurationMs: 2200,
      });

      journal.applyAudioTelemetry(gameId, {
        occurrenceKey: 'host:cue-1',
        kind: 'host',
        lineId: 'reveal.all_correct.01',
        status: 'started',
        eventAtMs: Date.parse('2026-12-25T22:00:05.000Z'),
        startedAtMs: Date.parse('2026-12-25T22:00:05.000Z'),
      });

      journal.applyAudioTelemetry(gameId, {
        occurrenceKey: 'host:cue-1',
        kind: 'host',
        lineId: 'reveal.all_correct.01',
        status: 'completed',
        eventAtMs: Date.parse('2026-12-25T22:00:07.300Z'),
        endedAtMs: Date.parse('2026-12-25T22:00:07.300Z'),
        actualDurationMs: 2300,
      });

      // Un événement "received" tardif d'un second onglet TV ne doit jamais écraser "completed"
      journal.applyAudioTelemetry(gameId, {
        occurrenceKey: 'host:cue-1',
        kind: 'host',
        lineId: 'reveal.all_correct.01',
        status: 'received',
        eventAtMs: Date.parse('2026-12-25T22:00:08.000Z'),
      });

      const review = journal.upsertHostLineReview({
        lineId: 'reveal.all_correct.01',
        ratingRelevance: 5,
        ratingHumor: 4,
        ratingIntonation: 5,
        ratingAudioQuality: 5,
        ratingOverall: 5,
        durationVerdict: 'adapted',
        frequencyVerdict: 'adapted',
        decision: 'keep',
        comment: 'Très efficace en début de partie.',
      });
      expect(review.decision).toBe('keep');

      const report = journal.buildGameReport(gameId)!;
      expect(report.audioOccurrences[0]?.status).toBe('completed');
      expect(report.audioOccurrences[0]?.actualDurationMs).toBe(2300);
      expect(report.audioOccurrences[0]?.review?.ratingOverall).toBe(5);

      const catalog = journal.listCommentsCatalog({ search: 'Sans-faute' });
      expect(catalog.length).toBe(1);
      expect(catalog[0]?.avgOverall).toBe(5);
    } finally {
      conn.close();
    }
  });

  it('génère des exports JSON/HTML/XLSX/Audit IA sûrs, anonymisés et sans injection de formule', () => {
    expect(sanitizeSpreadsheetText('=CMD|calc')).toBe("'=CMD|calc");
    expect(sanitizeSpreadsheetText('+1+2')).toBe("'+1+2");
    expect(sanitizeSpreadsheetText('Texte normal')).toBe('Texte normal');

    const conn = createDatabase(':memory:');
    const tmp = makeTempDir();
    try {
      runMigrations(conn.db);
      const journal = new PlaytestJournalService({ db: conn.db, sqlite: conn.sqlite });
      const gameId = 'exp-1';
      journal.startSession({
        gameId,
        code: 'EXP1',
        presetId: 'short',
        config: { rounds: [], soloTestMode: false, selectedCategories: [] },
        startedAtIso: '2026-12-25T23:00:00.000Z',
        players: [
          {
            playerId: 'secret-p1',
            name: 'Marie',
            avatarId: 'char-1',
            seatIndex: 0,
            podiumColor: '#FF5A5F',
            score: 500,
            rank: 1,
            correctCount: 2,
            totalAnswered: 2,
            avgResponseTimeMs: 1200,
            attacksSent: 0,
            attacksReceived: 0,
          },
        ],
        tvQuality: 'high',
        tvStage3dEnabled: true,
      });
      journal.finalizeSession({
        gameId,
        status: 'FINISHED',
        endedAtIso: '2026-12-25T23:05:00.000Z',
        players: [
          {
            playerId: 'secret-p1',
            name: 'Marie',
            avatarId: 'char-1',
            seatIndex: 0,
            podiumColor: '#FF5A5F',
            score: 500,
            rank: 1,
            correctCount: 2,
            totalAnswered: 2,
            avgResponseTimeMs: 1200,
            attacksSent: 0,
            attacksReceived: 0,
          },
        ],
        winnerPlayerId: 'secret-p1',
        winnerName: 'Marie',
        awards: [],
        questionsPlayed: 0,
        pauseCount: 0,
        totalPauseMs: 0,
      });

      const report = journal.buildGameReport(gameId)!;
      const anon = anonymizePlaytestReport(report);
      expect(JSON.stringify(anon)).not.toContain('Marie');
      expect(JSON.stringify(anon)).toContain('Joueur 1');

      const bundle = buildAiAuditBundle(anon);
      expect(bundle.exportFormatVersion).toBe(PLAYTEST_EXPORT_FORMAT_VERSION);
      expect(JSON.stringify(bundle)).not.toContain('GEMINI_API_KEY');

      const html = buildStandaloneHtmlReport(anon);
      expect(html).toContain('<!doctype html>');
      expect(html).not.toContain('https://cdn.');

      const xlsx = buildReportXlsx(anon);
      expect(xlsx.subarray(0, 2).toString('utf8')).toBe('PK');

      const saved = writeGameExportBundleToDisk({
        storageRoot: tmp,
        report: anon,
        reviews: [],
      });
      expect(saved.files).toEqual([
        'summary.json',
        'timeline.json',
        'report.html',
        'statistics.xlsx',
        'feedback.json',
      ]);
      expect(fs.existsSync(path.join(saved.dir, 'statistics.xlsx'))).toBe(true);
    } finally {
      conn.close();
    }
  });

  it('expose les endpoints REST /api/playtests/* et valide les paramètres', async () => {
    const server = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
    });
    try {
      const seedPath = path.resolve(process.cwd(), 'data/seed_questions.json');
      seedQuestions(server.db, loadSeedQuestionsFromFile(seedPath));

      const listRes = await server.app.inject({ method: 'GET', url: '/api/playtests/games' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json()).toEqual({ games: [] });

      const badIdRes = await server.app.inject({
        method: 'GET',
        url: '/api/playtests/games/..%2F..%2Fetc%2Fpasswd',
      });
      expect(badIdRes.statusCode).toBe(400);

      const analyticsRes = await server.app.inject({
        method: 'GET',
        url: '/api/playtests/analytics',
      });
      expect(analyticsRes.statusCode).toBe(200);

      const reviewRes = await server.app.inject({
        method: 'POST',
        url: '/api/playtests/comments/review',
        payload: {
          lineId: 'game.welcome.01',
          ratingOverall: 4,
          decision: 'keep',
        },
      });
      expect(reviewRes.statusCode).toBe(200);
    } finally {
      await server.close();
    }
  });
});
