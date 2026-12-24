import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { getPlayerStatsDetail } from '../db/players.js';
import { playedQuestions, questions } from '../db/schema.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine } from '../engine/game-engine.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';
import { eq } from 'drizzle-orm';

const EMPTY_CLIENTS = { tv: 1, player: 2, admin: 0 };

describe('GameEngine authoritative state machine', () => {
  let connection: DatabaseConnection;
  let engine: GameEngine;
  let replayEvents = 0;

  beforeEach(() => {
    replayEvents = 0;
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
    const seedPath = path.resolve(MONOREPO_ROOT, 'data/seed_questions.json');
    seedQuestions(connection.db, loadSeedQuestionsFromFile(seedPath));

    engine = new GameEngine({
      db: connection.db,
      sqlite: connection.sqlite,
      roundRegistry: createDefaultRoundRegistry(),
      onStateChange: () => {},
      onAudioReplay: () => {
        replayEvents += 1;
      },
      timings: {
        roundIntroMs: 60_000,
        questionReadingMinMs: 60_000,
        questionReadingMaxMs: 60_000,
        readingMsPerChar: 100,
        revealMs: 60_000,
        scoreboardMs: 60_000,
        allAnsweredDelayMs: 60_000,
      },
    });
  });

  afterEach(() => {
    engine.dispose();
    connection.close();
  });

  it('runs a full classic match, hides correctIndex before REVEAL, supports pause/resume/reconnect, and persists stats', () => {
    engine.enterLobby({ isTv: true });
    const s1 = engine.joinPlayer('sock-1', { name: 'Alice', avatarId: 'char-1' });
    const s2 = engine.joinPlayer('sock-2', { name: 'Bob', avatarId: 'char-2' });

    expect(s1.isHost).toBe(true);
    expect(s2.isHost).toBe(false);

    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'classic', questionCount: 2, timeLimitSec: 15 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );

    engine.startGame(true);
    expect(engine.getPhase()).toBe('ROUND_INTRO');

    // Skip to THEME_SELECT and verify chooser + 4 categories + strict category filtering
    engine.handleHostControl('skip', true);
    let snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.phase).toBe('THEME_SELECT');
    expect(snap.phaseEndsAt).toBeNull();
    expect(snap.themeSelection).not.toBeNull();
    expect(snap.themeSelection?.categories).toHaveLength(4);
    const chooserId = snap.themeSelection?.chooserPlayerId as string;
    const chooserSock = chooserId === s1.playerId ? 'sock-1' : 'sock-2';
    const otherSock = chooserId === s1.playerId ? 'sock-2' : 'sock-1';
    const chosenCategory = snap.themeSelection?.categories[0] as string;

    // Non-chooser is rejected
    expect(() => engine.selectRoundTheme(otherSock, 0)).toThrow(/thème/i);

    // Chooser picks theme index 0
    engine.selectRoundTheme(chooserSock, 0);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.themeSelection?.selectedCategory).toBe(chosenCategory);
    expect(snap.currentRoundTheme).toBe(chosenCategory);

    // Skip to QUESTION_READING
    engine.handleHostControl('skip', true);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.phase).toBe('QUESTION_READING');
    expect(snap.reveal).toBeNull();
    expect(snap.currentQuestion).not.toBeNull();
    expect(snap.currentQuestion?.category).toBe(chosenCategory);
    expect('correctIndex' in (snap.currentQuestion ?? {})).toBe(false);

    // Replay audio triggers callback
    engine.handleHostControl('replay_audio', true);
    expect(replayEvents).toBe(1);

    // Advance to ANSWERING via audio end (micro-pause 400ms -> skip/advance)
    const q1Id = snap.currentQuestion?.id as string;
    engine.handleQuestionAudioEnded(q1Id);
    engine.handleHostControl('skip', true);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.phase).toBe('ANSWERING');

    // Pause / Resume freezes timer
    engine.handleHostControl('pause', true);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.hostControls.paused).toBe(true);
    expect(snap.phaseEndsAt).toBeNull();
    expect(snap.remainingMsWhenPaused).toBeGreaterThan(0);

    engine.handleHostControl('resume', true);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.hostControls.paused).toBe(false);
    expect(snap.phaseEndsAt).not.toBeNull();

    // Lookup actual correct answer strictly on server side for deterministic test
    const q1Row = connection.db.select().from(questions).where(eq(questions.id, q1Id)).get();
    const q1Correct = q1Row?.correctIndex ?? 0;
    const q1Wrong = (q1Correct + 1) % 4;

    engine.submitAnswer('sock-1', q1Correct);
    engine.submitAnswer('sock-2', q1Wrong);

    // Disconnect and reconnect Alice before REVEAL
    engine.handleDisconnect('sock-1');
    const reconnected = engine.reconnectPlayer('sock-1-new', s1.sessionToken);
    expect(reconnected.playerId).toBe(s1.playerId);
    expect(reconnected.isHost).toBe(true);

    // Skip to REVEAL
    engine.handleHostControl('skip', true);
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.phase).toBe('REVEAL');
    expect(snap.reveal?.correctIndex).toBe(q1Correct);

    const aliceAfterQ1 = snap.players.find((p) => p.playerId === s1.playerId);
    const bobAfterQ1 = snap.players.find((p) => p.playerId === s2.playerId);
    expect(aliceAfterQ1?.score).toBeGreaterThanOrEqual(500);
    expect(bobAfterQ1?.score).toBe(0);
    expect(aliceAfterQ1?.pose).toBe('happy');
    expect(bobAfterQ1?.pose).toBe('shocked');

    // Question 2
    engine.handleHostControl('skip', true); // Q2 QUESTION_READING
    const q2Id = engine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
    expect(q2Id).not.toBe(q1Id);
    engine.handleQuestionAudioEnded(q2Id);
    engine.handleHostControl('skip', true); // Q2 ANSWERING
    const q2Row = connection.db.select().from(questions).where(eq(questions.id, q2Id)).get();
    engine.submitAnswer('sock-1-new', q2Row?.correctIndex ?? 0);
    engine.handleHostControl('skip', true); // Q2 REVEAL
    engine.handleHostControl('skip', true); // SCOREBOARD
    expect(engine.getPhase()).toBe('SCOREBOARD');

    engine.handleHostControl('skip', true); // PODIUM_FINAL
    snap = engine.getSnapshot(EMPTY_CLIENTS);
    expect(snap.phase).toBe('PODIUM_FINAL');
    expect(snap.awards.length).toBeGreaterThanOrEqual(2);

    // Verify SQLite stats persistence
    const aliceStats = getPlayerStatsDetail(connection.db, s1.playerId);
    expect(aliceStats?.player.stats.gamesPlayed).toBe(1);
    expect(aliceStats?.player.stats.wins).toBe(1);
    expect(aliceStats?.player.stats.correctAnswers).toBe(2);
    expect(aliceStats?.player.stats.totalAnswers).toBe(2);
    expect(aliceStats?.recentGames).toHaveLength(1);

    const bobStats = getPlayerStatsDetail(connection.db, s2.playerId);
    expect(bobStats?.player.stats.gamesPlayed).toBe(1);
    expect(bobStats?.player.stats.wins).toBe(0);

    // Verify played_questions recorded both questions
    const playedRows = connection.db.select().from(playedQuestions).all();
    const playedIds = new Set(playedRows.map((r) => r.questionId));
    expect(playedIds.has(q1Id)).toBe(true);
    expect(playedIds.has(q2Id)).toBe(true);

    // Start a second match and verify no repeated questions
    engine.resetToLobby(true);
    engine.startGame(true);
    engine.handleHostControl('skip', true); // Game 2 THEME_SELECT
    engine.handleHostControl('skip', true); // Game 2 Q1 reading
    const g2q1 = engine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
    expect(playedIds.has(g2q1)).toBe(false);
  });

  it('transitions QUESTION_READING -> ANSWERING on tv:question_audio_ended after micro-pause and via safety fallback timer', () => {
    vi.useFakeTimers();
    try {
      const localEngine = new GameEngine({
        db: connection.db,
        sqlite: connection.sqlite,
        roundRegistry: createDefaultRoundRegistry(),
        onStateChange: () => {},
        onAudioReplay: () => {
          replayEvents += 1;
        },
        timings: {
          roundIntroMs: 500,
          questionReadingMinMs: 2000,
          questionReadingMaxMs: 4000,
          readingMsPerChar: 50,
          audioEndMicroPauseMs: 400,
          ttsSafetyBufferMs: 3000,
          revealMs: 5000,
          scoreboardMs: 5000,
          allAnsweredDelayMs: 500,
        },
      });

      localEngine.enterLobby({ isTv: true });
      localEngine.joinPlayer('s-1', { name: 'Claire', avatarId: 'char-1' });
      localEngine.updateConfig(
        {
          rounds: [{ roundTypeId: 'classic', questionCount: 2, timeLimitSec: 10 }],
          soloTestMode: true,
          selectedCategories: [],
        },
        true,
      );
      localEngine.startGame(true);
      vi.advanceTimersByTime(500);
      expect(localEngine.getPhase()).toBe('THEME_SELECT');
      localEngine.handleHostControl('skip', true); // Auto-pick theme -> QUESTION_READING
      expect(localEngine.getPhase()).toBe('QUESTION_READING');

      const q1Id = localEngine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
      localEngine.handleQuestionAudioEnded(q1Id);
      // Still reading during the 400ms micro-pause
      expect(localEngine.getPhase()).toBe('QUESTION_READING');
      vi.advanceTimersByTime(400);
      expect(localEngine.getPhase()).toBe('ANSWERING');

      // Replay audio while answering does not break phase
      localEngine.handleHostControl('replay_audio', true);
      expect(replayEvents).toBe(1);
      expect(localEngine.getPhase()).toBe('ANSWERING');

      // Advance to Q2 reading and test safety fallback timer (TV silent)
      localEngine.handleHostControl('skip', true); // REVEAL
      localEngine.handleHostControl('skip', true); // Q2 QUESTION_READING
      expect(localEngine.getPhase()).toBe('QUESTION_READING');
      vi.advanceTimersByTime(4000);
      expect(localEngine.getPhase()).toBe('ANSWERING');

      localEngine.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto-rebinds a player socket mid-game when submitAnswer includes sessionToken', () => {
    engine.enterLobby({ isTv: true });
    const s1 = engine.joinPlayer('sock-initial', { name: 'Maya', avatarId: 'char-4' });
    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'classic', questionCount: 1, timeLimitSec: 15 }],
        soloTestMode: true,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // QUESTION_READING
    engine.handleHostControl('skip', true); // ANSWERING

    const qId = engine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
    const qRow = connection.db.select().from(questions).where(eq(questions.id, qId)).get();
    const correctIndex = qRow?.correctIndex ?? 0;

    // Simulate mobile socket drop + reconnect with a brand-new socket.id without prior reconnect event
    engine.handleDisconnect('sock-initial');
    expect(() => engine.submitAnswer('sock-reconnected', correctIndex)).toThrow(/rejoindre/i);

    engine.submitAnswer('sock-reconnected', correctIndex, s1.sessionToken);
    expect(engine.getPlayerIdBySocket('sock-reconnected')).toBe(s1.playerId);

    engine.handleHostControl('skip', true); // REVEAL
    const snap = engine.getSnapshot(EMPTY_CLIENTS);
    const maya = snap.players.find((p) => p.playerId === s1.playerId);
    expect(maya?.connected).toBe(true);
    expect(maya?.score).toBeGreaterThanOrEqual(500);
  });

  it('runs a speed-buzzer (Rapid-O-Buzzer) round with answerOrder, speedRank, leader swaps, and Rick fahh reactions', () => {
    vi.useFakeTimers();
    try {
      engine.enterLobby({ isTv: true });
      const s1 = engine.joinPlayer('sock-1', { name: 'Alice', avatarId: 'char-1' });
      const s2 = engine.joinPlayer('sock-2', { name: 'Bob', avatarId: 'char-2' });
      const s3 = engine.joinPlayer('sock-3', { name: 'Chloé', avatarId: 'char-3' });

      engine.updateConfig(
        {
          rounds: [{ roundTypeId: 'speed-buzzer', questionCount: 2, timeLimitSec: 12 }],
          soloTestMode: false,
          selectedCategories: [],
        },
        true,
      );

      engine.startGame(true);
      engine.handleHostControl('skip', true); // THEME_SELECT
      engine.handleHostControl('skip', true); // Q1 READING
      engine.handleHostControl('skip', true); // Q1 ANSWERING

      const q1Id = engine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
      const q1Row = connection.db.select().from(questions).where(eq(questions.id, q1Id)).get();
      const q1Correct = q1Row?.correctIndex ?? 0;
      const q1Wrong = (q1Correct + 1) % 4;

      // Bob buzzes first (wrong), Chloé second (correct @500ms), Alice third (correct @1500ms)
      vi.advanceTimersByTime(300);
      engine.submitAnswer('sock-2', q1Wrong);
      vi.advanceTimersByTime(200);
      engine.submitAnswer('sock-3', q1Correct);
      vi.advanceTimersByTime(1000);
      engine.submitAnswer('sock-1', q1Correct);

      let snap = engine.getSnapshot(EMPTY_CLIENTS);
      expect(snap.players.find((p) => p.playerId === s2.playerId)?.answerOrder).toBe(1);
      expect(snap.players.find((p) => p.playerId === s3.playerId)?.answerOrder).toBe(2);
      expect(snap.players.find((p) => p.playerId === s1.playerId)?.answerOrder).toBe(3);

      engine.handleHostControl('skip', true); // Q1 REVEAL
      snap = engine.getSnapshot(EMPTY_CLIENTS);
      expect(snap.reveal?.isNewLeader).toBe(true);
      expect(snap.reveal?.newLeaderId).toBe(s3.playerId);
      expect(snap.reveal?.fastestCorrectPlayerId).toBe(s3.playerId);
      expect(snap.reveal?.hostReaction.stinger).toBe('new_leader');

      const chloeR1 = snap.reveal?.playerResults.find((r) => r.playerId === s3.playerId);
      const aliceR1 = snap.reveal?.playerResults.find((r) => r.playerId === s1.playerId);
      const bobR1 = snap.reveal?.playerResults.find((r) => r.playerId === s2.playerId);
      expect(chloeR1?.speedRank).toBe(1);
      expect(chloeR1?.pointsEarned).toBe(500);
      expect(aliceR1?.speedRank).toBe(2);
      expect(aliceR1?.pointsEarned).toBe(350);
      expect(bobR1?.speedRank).toBeNull();
      expect(bobR1?.pointsEarned).toBe(0);
      expect(bobR1?.previousScore).toBe(0);

      // Q2: everyone gets it wrong -> guaranteed clash reaction; "fahh" is throttled/rare
      engine.handleHostControl('skip', true); // Q2 READING
      engine.handleHostControl('skip', true); // Q2 ANSWERING
      const q2Id = engine.getSnapshot(EMPTY_CLIENTS).currentQuestion?.id as string;
      const q2Row = connection.db.select().from(questions).where(eq(questions.id, q2Id)).get();
      const q2Wrong = ((q2Row?.correctIndex ?? 0) + 1) % 4;
      engine.submitAnswer('sock-1', q2Wrong);
      engine.submitAnswer('sock-2', q2Wrong);
      engine.submitAnswer('sock-3', q2Wrong);

      engine.handleHostControl('skip', true); // Q2 REVEAL
      snap = engine.getSnapshot(EMPTY_CLIENTS);
      expect(snap.reveal?.hostReaction.mood).toBe('clash');
      expect(['none', 'fahh']).toContain(snap.reveal?.hostReaction.stinger);
      expect(snap.reveal?.hostReaction.line.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
