import path from 'node:path';
import { FINAL_COUNTDOWN_CONFIG, type PlayerInGame } from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine, GameEngineError } from '../engine/game-engine.js';
import {
  computeInitialTowerAltitudeMs,
  createFinalCountdownRoundPlugin,
} from '../rounds/plugins/final-countdown.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';

const CLIENTS = { tv: 1, player: 2, admin: 0 };

function createEngine(connection: DatabaseConnection): GameEngine {
  return new GameEngine({
    db: connection.db,
    sqlite: connection.sqlite,
    roundRegistry: createDefaultRoundRegistry(),
    onStateChange: () => {},
  });
}

function getCorrectIndex(connection: DatabaseConnection, questionId: string): number {
  const row = connection.sqlite
    .prepare('SELECT correct_index FROM questions WHERE id = ?')
    .get(questionId) as { correct_index: number } | undefined;
  if (!row) {
    throw new Error(`Question introuvable : ${questionId}`);
  }
  return row.correct_index;
}

function makePlayer(
  overrides: Partial<PlayerInGame> & Pick<PlayerInGame, 'playerId' | 'name' | 'seatIndex'>,
): PlayerInGame {
  return {
    avatarId: 'char-1',
    buzzerSoundId: 'train',
    podiumColor: '#00C2FF',
    score: 0,
    previousScore: 0,
    connected: true,
    isHost: false,
    streak: 0,
    maxStreak: 0,
    hasAnswered: false,
    answerOrder: null,
    lastPointsDelta: 0,
    correctCount: 0,
    totalAnswered: 0,
    avgResponseTimeMs: 0,
    rank: overrides.seatIndex + 1,
    previousRank: overrides.seatIndex + 1,
    pose: 'idle',
    activeEffects: [],
    ...overrides,
  };
}

describe('final-countdown (Sprint Final)', () => {
  let connection: DatabaseConnection;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
    const seedPath = path.resolve(MONOREPO_ROOT, 'data/seed_questions.json');
    seedQuestions(connection.db, loadSeedQuestionsFromFile(seedPath));
  });

  afterEach(() => {
    vi.useRealTimers();
    connection.close();
  });

  it('converts pre-round scores into strictly proportional tower altitudes with floor and equal start at zero', () => {
    expect(computeInitialTowerAltitudeMs(0, 0)).toBe(FINAL_COUNTDOWN_CONFIG.DEFAULT_EQUAL_START_MS);
    expect(computeInitialTowerAltitudeMs(500, 0)).toBe(
      FINAL_COUNTDOWN_CONFIG.DEFAULT_EQUAL_START_MS,
    );
    expect(computeInitialTowerAltitudeMs(5000, 5000)).toBe(FINAL_COUNTDOWN_CONFIG.LEADER_START_MS);
    expect(computeInitialTowerAltitudeMs(2500, 5000)).toBe(
      FINAL_COUNTDOWN_CONFIG.LEADER_START_MS / 2,
    );
    expect(computeInitialTowerAltitudeMs(0, 5000)).toBe(FINAL_COUNTDOWN_CONFIG.ZERO_SCORE_FLOOR_MS);
  });

  it('handles plugin live drain, pause/resume exact freeze, boosts, drops, and elimination', () => {
    const plugin = createFinalCountdownRoundPlugin();
    const liveChanges: Array<{ forceReveal?: boolean }> = [];

    const players: PlayerInGame[] = [
      makePlayer({
        playerId: 'p1',
        name: 'Alice',
        avatarId: 'char-1',
        score: 5000,
        seatIndex: 0,
        isHost: true,
      }),
      makePlayer({
        playerId: 'p2',
        name: 'Bob',
        avatarId: 'char-2',
        score: 2500,
        seatIndex: 1,
        isHost: false,
      }),
    ];

    plugin.onRoundStart?.({
      gameId: 'g-1',
      roundIndex: 0,
      questionIndex: 0,
      players,
      currentQuestion: null,
    });

    plugin.onQuestionStart?.({
      gameId: 'g-1',
      roundIndex: 0,
      questionIndex: 0,
      players,
      currentQuestion: null,
    });

    let state = plugin.getPublicRoundState?.();
    expect(state?.kind).toBe('final-countdown');
    if (state?.kind === 'final-countdown') {
      expect(state.towers[0]?.altitudeMs).toBe(FINAL_COUNTDOWN_CONFIG.LEADER_START_MS);
      expect(state.towers[1]?.altitudeMs).toBe(FINAL_COUNTDOWN_CONFIG.LEADER_START_MS / 2);
    }

    const startMs = Date.now();
    plugin.onAnsweringStart?.(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players,
        currentQuestion: null,
      },
      {
        startedAtMs: startMs,
        onLiveStateChange: (opts) => {
          liveChanges.push(opts ?? {});
        },
      },
    );

    // After 2s live drain at 0.85x, pause freezes exact altitude
    vi.advanceTimersByTime(2000);
    plugin.onAnsweringPause?.(true, Date.now());
    state = plugin.getPublicRoundState?.();
    const bobAfter2s = state?.kind === 'final-countdown' ? (state.towers[1]?.altitudeMs ?? 0) : 0;
    expect(bobAfter2s).toBe(
      FINAL_COUNTDOWN_CONFIG.LEADER_START_MS / 2 -
        Math.round(2000 * FINAL_COUNTDOWN_CONFIG.BASE_DRAIN_RATE),
    );

    // Waiting 5s while paused must NOT drain
    vi.advanceTimersByTime(5000);
    plugin.onAnsweringPause?.(false, Date.now());
    state = plugin.getPublicRoundState?.();
    expect(state?.kind === 'final-countdown' ? state.towers[1]?.altitudeMs : null).toBe(bobAfter2s);

    // Alice answers quickly -> her tower freezes, drainStartedAtMs re-anchors to flush timestamp (no double-subtraction)
    plugin.onPlayerAnswerSubmitted?.('p1', 2100, Date.now());
    state = plugin.getPublicRoundState?.();
    expect(state?.kind).toBe('final-countdown');
    if (state?.kind === 'final-countdown') {
      expect(state.drainStartedAtMs).toBe(Date.now());
      expect(state.drainStartedAtMs).not.toBe(startMs);
    }
    vi.advanceTimersByTime(3000);

    // Reveal: Alice fastest correct (+3800ms), Bob wrong (-4200ms)
    const aliceOutcome = plugin.onAnswer(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players,
        currentQuestion: null,
      },
      {
        playerId: 'p1',
        choiceIndex: 0,
        responseTimeMs: 2100,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 1,
        totalCorrectCount: 1,
        answerOrder: 1,
      },
    );
    expect(aliceOutcome.metadata?.towerDeltaMs).toBe(FINAL_COUNTDOWN_CONFIG.FASTEST_BOOST_MS);

    const bobOutcome = plugin.onAnswer(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players,
        currentQuestion: null,
      },
      {
        playerId: 'p2',
        choiceIndex: 1,
        responseTimeMs: 5000,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: false,
        correctSpeedRank: null,
        totalCorrectCount: 1,
        answerOrder: 2,
      },
    );
    expect(bobOutcome.metadata?.towerDeltaMs).toBe(-FINAL_COUNTDOWN_CONFIG.WRONG_DROP_MS);
    expect(bobOutcome.metadata?.eliminated).toBe(false);

    // Verify saved boost (+1000ms) on second player with correctSpeedRank 2
    const secondCorrect = plugin.onAnswer(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 0,
        players,
        currentQuestion: null,
      },
      {
        playerId: 'p2',
        choiceIndex: 0,
        responseTimeMs: 6000,
        timeLimitMs: 12000,
        currentStreak: 0,
        isCorrect: true,
        correctSpeedRank: 2,
        totalCorrectCount: 2,
        answerOrder: 2,
      },
    );
    expect(secondCorrect.metadata?.towerDeltaMs).toBe(FINAL_COUNTDOWN_CONFIG.CORRECT_BOOST_MS);

    // Drain Bob down to 0 via live crash timer
    plugin.onQuestionStart?.({
      gameId: 'g-1',
      roundIndex: 0,
      questionIndex: 1,
      players,
      currentQuestion: null,
    });
    plugin.onAnsweringStart?.(
      {
        gameId: 'g-1',
        roundIndex: 0,
        questionIndex: 1,
        players,
        currentQuestion: null,
      },
      {
        startedAtMs: Date.now(),
        onLiveStateChange: (opts) => {
          liveChanges.push(opts ?? {});
        },
      },
    );
    plugin.onPlayerAnswerSubmitted?.('p1', 100, Date.now());

    // Advance enough for Bob (~6350ms left at 0.97x rate) to crash into the floor
    vi.advanceTimersByTime(8000);
    expect(plugin.canPlayerAnswer?.('p2')).toBe(false);
    expect(plugin.shouldEndRoundEarly?.()).toBe(true);
    expect(plugin.getFinalRankingOrder?.()).toEqual(['p1', 'p2']);
    expect(liveChanges.some((c) => c.forceReveal === true)).toBe(true);
    const afterCrash = plugin.getPublicRoundState?.();
    expect(afterCrash?.kind).toBe('final-countdown');
    if (afterCrash?.kind === 'final-countdown') {
      const bobTower = afterCrash.towers.find((t) => t.playerId === 'p2');
      expect(bobTower?.status).toBe('eliminated');
      expect(bobTower?.lastDeltaMs).toBe(0);
    }

    plugin.dispose?.();
  });

  it('skips THEME_SELECT, rejects eliminated players, triggers Rick FAAAAHHHHH!, and crowns the last survivor #1 even if trailing on points', () => {
    const engine = createEngine(connection);
    engine.registerController('sock-a', { deviceId: 'dev-a' });
    engine.registerController('sock-b', { deviceId: 'dev-b' });
    engine.identifyController('sock-a', { deviceId: 'dev-a', name: 'Alice', avatarId: 'char-1' });
    engine.identifyController('sock-b', { deviceId: 'dev-b', name: 'Bob', avatarId: 'char-2' });
    engine.toggleQrModal(false, { deviceId: 'dev-a' });
    engine.enterLobby({ deviceId: 'dev-a' });
    engine.joinPlayer('sock-a', { name: 'Alice', avatarId: 'char-1' });
    const bobSession = engine.joinPlayer('sock-b', { name: 'Bob', avatarId: 'char-2' });
    const aliceId = engine.getSnapshot(CLIENTS).players[0]?.playerId ?? '';
    const bobId = bobSession.playerId;

    // 1-round quick score builder? Use direct config: first round point-builder (1Q) so Alice leads on points, then final-countdown (15Q)
    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 12 },
          { roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 12 },
        ],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);

    // Round 1 (point-builder): Alice right (+250), Bob wrong (0)
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // QUESTION_READING
    engine.handleHostControl('skip', true); // ANSWERING
    const q1Id = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
    const q1Correct = getCorrectIndex(connection, q1Id);
    engine.submitAnswer('sock-a', q1Correct);
    engine.submitAnswer('sock-b', (q1Correct + 1) % 4);
    vi.advanceTimersByTime(1000);
    expect(engine.getPhase()).toBe('REVEAL');

    engine.handleHostControl('skip', true); // SCOREBOARD
    engine.handleHostControl('skip', true); // ROUND_INTRO (final-countdown)
    expect(engine.getPhase()).toBe('ROUND_INTRO');
    expect(engine.getSnapshot(CLIENTS).currentRound?.id).toBe('final-countdown');

    // skipThemeSelection: skipping ROUND_INTRO jumps straight to QUESTION_READING
    engine.handleHostControl('skip', true);
    expect(engine.getPhase()).toBe('QUESTION_READING');
    expect(engine.getSnapshot(CLIENTS).roundState?.kind).toBe('final-countdown');

    // Now Alice leads with 24s altitude, Bob trails with 11s altitude.
    // Let's eliminate Alice over several wrong answers while Bob answers correctly,
    // proving Bob wins #1 on survival!
    for (let q = 0; q < 14; q++) {
      if (engine.getPhase() === 'PODIUM_FINAL') {
        break;
      }
      if (engine.getPhase() === 'QUESTION_READING') {
        engine.handleHostControl('skip', true); // ANSWERING
      }
      if (engine.getPhase() !== 'ANSWERING') {
        break;
      }
      const qId = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
      const correctIdx = getCorrectIndex(connection, qId);
      const wrongIdx = (correctIdx + 1) % 4;
      engine.submitAnswer('sock-b', correctIdx);
      engine.submitAnswer('sock-a', wrongIdx);
      vi.advanceTimersByTime(1000);
      expect(engine.getPhase()).toBe('REVEAL');

      if (engine.getSnapshot(CLIENTS).roundState?.kind === 'final-countdown') {
        const rs = engine.getSnapshot(CLIENTS).roundState;
        if (rs?.kind === 'final-countdown' && rs.recentlyEliminatedIds.includes(aliceId)) {
          // When Alice is eliminated, Bob is the sole survivor, so sprintWinnerName wins priority
          const hostReaction = engine.getSnapshot(CLIENTS).reveal?.hostReaction;
          expect(hostReaction?.mood).toBe('celebrate');
          expect(hostReaction?.line).toContain('Bob');
          // Early end advances straight to PODIUM_FINAL
          engine.handleHostControl('skip', true);
          break;
        }
      }
      engine.handleHostControl('skip', true); // next QUESTION_READING
    }

    expect(engine.getPhase()).toBe('PODIUM_FINAL');
    const finalSnap = engine.getSnapshot(CLIENTS);
    const ranked = [...finalSnap.players].sort((a, b) => a.rank - b.rank);
    expect(ranked[0]?.playerId).toBe(bobId);
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[1]?.playerId).toBe(aliceId);
    expect(ranked[1]?.rank).toBe(2);

    engine.dispose();
  });

  it('rejects submitAnswer with PLAYER_ELIMINATED when a player has already crashed', () => {
    const engine = createEngine(connection);
    engine.registerController('sock-a', { deviceId: 'dev-a' });
    engine.registerController('sock-b', { deviceId: 'dev-b' });
    engine.registerController('sock-c', { deviceId: 'dev-c' });
    engine.identifyController('sock-a', { deviceId: 'dev-a', name: 'Alice' });
    engine.identifyController('sock-b', { deviceId: 'dev-b', name: 'Bob' });
    engine.identifyController('sock-c', { deviceId: 'dev-c', name: 'Claire' });
    engine.toggleQrModal(false, { deviceId: 'dev-a' });
    engine.enterLobby({ deviceId: 'dev-a' });
    engine.joinPlayer('sock-a', { name: 'Alice' });
    engine.joinPlayer('sock-b', { name: 'Bob' });
    engine.joinPlayer('sock-c', { name: 'Claire' });

    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 30 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    engine.handleHostControl('skip', true); // QUESTION_READING (skipThemeSelection)
    engine.handleHostControl('skip', true); // ANSWERING

    // Everyone starts equal at 18s; Alice & Bob answer fast, Claire waits and drains at 0.85x to 0 (~21.2s)!
    const q1 = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
    const q1Correct = getCorrectIndex(connection, q1);
    engine.submitAnswer('sock-a', q1Correct);
    engine.submitAnswer('sock-b', q1Correct);

    // Advance 22.5s so Claire crashes live during ANSWERING, then early-advance transitions to REVEAL
    vi.advanceTimersByTime(22500);
    const snapMid = engine.getSnapshot(CLIENTS);
    expect(snapMid.phase).toBe('REVEAL');
    expect(snapMid.roundState?.kind).toBe('final-countdown');
    if (snapMid.roundState?.kind === 'final-countdown') {
      expect(snapMid.roundState.aliveCount).toBe(2);
    }
    expect(snapMid.reveal?.hostReaction.stinger).toBe('fahh');
    expect(snapMid.reveal?.hostReaction.mood).toBe('clash');

    // Advance to next question where Alice & Bob still play, Claire is eliminated
    engine.handleHostControl('skip', true); // QUESTION_READING
    engine.handleHostControl('skip', true); // ANSWERING
    expect(engine.getPhase()).toBe('ANSWERING');

    expect(() => engine.submitAnswer('sock-c', 0)).toThrowError(GameEngineError);
    try {
      engine.submitAnswer('sock-c', 0);
    } catch (error) {
      expect((error as GameEngineError).code).toBe('PLAYER_ELIMINATED');
    }

    engine.dispose();
  });
});
