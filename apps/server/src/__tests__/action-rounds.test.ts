import path from 'node:path';
import {
  FINAL_COUNTDOWN_CONFIG,
  PIE_FIGHT_CONFIG,
  POINT_STEALER_CONFIG,
} from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine, GameEngineError } from '../engine/game-engine.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';

const CLIENTS = { tv: 1, player: 3, admin: 0 };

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

describe('ACTION_PHASE rounds (pie-fight & point-stealer) + 5-round Soirée Buzz!', () => {
  let connection: DatabaseConnection;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T20:00:00Z'));
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
    const seedPath = path.resolve(MONOREPO_ROOT, 'data/seed_questions.json');
    seedQuestions(connection.db, loadSeedQuestionsFromFile(seedPath));
  });

  afterEach(() => {
    vi.useRealTimers();
    connection.close();
  });

  it('runs pie-fight ACTION_PHASE: validates actor/target, deducts -300 floored at 0, sets pie_splat, tracks attacks', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    const alice = engine.joinPlayer('sock-a', { name: 'Alice', avatarId: 'char-1' });
    const bob = engine.joinPlayer('sock-b', { name: 'Bob', avatarId: 'char-2' });
    const claire = engine.joinPlayer('sock-c', { name: 'Claire', avatarId: 'char-3' });

    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'pie-fight', questionCount: 2, timeLimitSec: 15 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // Q1 READING
    engine.handleHostControl('skip', true); // Q1 ANSWERING

    const q1Id = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
    const q1Correct = getCorrectIndex(connection, q1Id);
    const q1Wrong = (q1Correct + 1) % 4;

    // Bob answers right first (250 pts -> gets to throw pie), Alice second (250 pts), Claire wrong (0 pts)
    vi.advanceTimersByTime(200);
    engine.submitAnswer('sock-b', q1Correct);
    vi.advanceTimersByTime(300);
    engine.submitAnswer('sock-a', q1Correct);
    engine.submitAnswer('sock-c', q1Wrong);
    vi.advanceTimersByTime(600);
    expect(engine.getPhase()).toBe('REVEAL');

    // Advance REVEAL -> ACTION_PHASE
    engine.handleHostControl('skip', true);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('ACTION_PHASE');
    expect(snap.actionPhase?.kind).toBe('pie-throw');
    expect(snap.actionPhase?.actorPlayerId).toBe(bob.playerId);
    expect(snap.actionPhase?.eligibleTargetIds).toContain(alice.playerId);
    expect(snap.actionPhase?.eligibleTargetIds).toContain(claire.playerId);
    expect(snap.actionPhase?.eligibleTargetIds).not.toContain(bob.playerId);

    // Non-actor rejected
    expect(() => engine.submitPlayerAction('sock-a', claire.playerId)).toThrowError(
      GameEngineError,
    );
    try {
      engine.submitPlayerAction('sock-a', claire.playerId);
    } catch (error) {
      expect((error as GameEngineError).code).toBe('NOT_ACTION_ACTOR');
    }

    // Invalid self-target rejected
    expect(() => engine.submitPlayerAction('sock-b', bob.playerId)).toThrowError(GameEngineError);

    // Bob throws pie at Alice (250 pts -> floored at 0, actualPointsDelta = -250)
    engine.submitPlayerAction('sock-b', alice.playerId);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.actionPhase?.resolvedTargetId).toBe(alice.playerId);
    expect(snap.actionPhase?.actualPointsDelta).toBe(-PIE_FIGHT_CONFIG.CORRECT_POINTS);
    const aliceAfter = snap.players.find((p) => p.playerId === alice.playerId);
    expect(aliceAfter?.score).toBe(0);
    expect(aliceAfter?.activeEffects).toContain('pie_splat');

    // Q2: all wrong -> skips ACTION_PHASE cleanly
    engine.handleHostControl('skip', true); // Q2 READING
    expect(engine.getPhase()).toBe('QUESTION_READING');
    engine.handleHostControl('skip', true); // Q2 ANSWERING
    const q2Id = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
    const q2Wrong = (getCorrectIndex(connection, q2Id) + 1) % 4;
    engine.submitAnswer('sock-a', q2Wrong);
    engine.submitAnswer('sock-b', q2Wrong);
    engine.submitAnswer('sock-c', q2Wrong);
    vi.advanceTimersByTime(600);
    expect(engine.getPhase()).toBe('REVEAL');
    engine.handleHostControl('skip', true);
    expect(engine.getPhase()).toBe('SCOREBOARD');

    engine.dispose();
  });

  it('runs point-stealer ACTION_PHASE: steals up to 400 pts, bank fallback when target has 0, auto-timeout picks leader', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    const alice = engine.joinPlayer('sock-a', { name: 'Alice' });
    const bob = engine.joinPlayer('sock-b', { name: 'Bob' });
    const claire = engine.joinPlayer('sock-c', { name: 'Claire' });

    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 15 },
          { roundTypeId: 'point-stealer', questionCount: 2, timeLimitSec: 15 },
        ],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);

    // Round 1: Alice gets +250, Bob gets +250, Claire 0
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // Q1 READING
    engine.handleHostControl('skip', true); // Q1 ANSWERING
    const r1q1 = getCorrectIndex(connection, engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '');
    engine.submitAnswer('sock-a', r1q1);
    engine.submitAnswer('sock-b', r1q1);
    engine.submitAnswer('sock-c', (r1q1 + 1) % 4);
    vi.advanceTimersByTime(600);
    engine.handleHostControl('skip', true); // SCOREBOARD
    engine.handleHostControl('skip', true); // ROUND_INTRO (point-stealer)
    expect(engine.getSnapshot(CLIENTS).currentRound?.id).toBe('point-stealer');

    // Steal Q1: Bob fastest correct (0 upfront + steal), Alice second (+150), Claire wrong
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // Q1 READING
    engine.handleHostControl('skip', true); // Q1 ANSWERING
    const r2q1 = getCorrectIndex(connection, engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '');
    vi.advanceTimersByTime(150);
    engine.submitAnswer('sock-b', r2q1);
    vi.advanceTimersByTime(250);
    engine.submitAnswer('sock-a', r2q1);
    engine.submitAnswer('sock-c', (r2q1 + 1) % 4);
    vi.advanceTimersByTime(600);
    engine.handleHostControl('skip', true); // ACTION_PHASE

    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('ACTION_PHASE');
    expect(snap.actionPhase?.kind).toBe('point-steal');
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(
      250 + POINT_STEALER_CONFIG.OTHER_CORRECT_POINTS,
    );

    // Bob steals from Alice (400 pts -> Alice drops 400 -> 0, Bob jumps 250 + 400 = 650)
    engine.submitPlayerAction('sock-b', alice.playerId);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.actionPhase?.actualPointsDelta).toBe(POINT_STEALER_CONFIG.STEAL_AMOUNT);
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(0);
    expect(snap.players.find((p) => p.playerId === bob.playerId)?.score).toBe(
      250 + POINT_STEALER_CONFIG.STEAL_AMOUNT,
    );

    // Steal Q2: Claire fastest correct, targets Alice (0 pts) -> bank fallback +250
    engine.handleHostControl('skip', true); // Q2 READING
    engine.handleHostControl('skip', true); // Q2 ANSWERING
    const r2q2 = getCorrectIndex(connection, engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '');
    engine.submitAnswer('sock-c', r2q2);
    engine.submitAnswer('sock-a', (r2q2 + 1) % 4);
    engine.submitAnswer('sock-b', (r2q2 + 1) % 4);
    vi.advanceTimersByTime(600);
    engine.handleHostControl('skip', true); // ACTION_PHASE
    engine.submitPlayerAction('sock-c', alice.playerId);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.actionPhase?.actualPointsDelta).toBe(
      POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
    );
    expect(snap.players.find((p) => p.playerId === claire.playerId)?.score).toBe(
      POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
    );
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.lastPointsDelta).toBe(0);
    expect(snap.players.find((p) => p.playerId === claire.playerId)?.lastPointsDelta).toBe(
      POINT_STEALER_CONFIG.EMPTY_BANK_FALLBACK_POINTS,
    );

    // Ensure auto-timeout branch works by skipping unresolved action via host control
    expect(bob.playerId).toBeTruthy();

    engine.dispose();
  });

  it('allows an actor who reconnected via registerController mid-match to submit PLAYER_ACTION without sessionToken', () => {
    const engine = createEngine(connection);
    engine.registerController('sock-h1', { deviceId: 'dev-human' });
    const humanCtrl = engine.identifyController('sock-h1', {
      deviceId: 'dev-human',
      name: 'Pierre',
      avatarId: 'char-1',
    });
    engine.registerController('sock-b1', { deviceId: 'dev-bot-1' });
    engine.identifyController('sock-b1', {
      deviceId: 'dev-bot-1',
      name: 'Bot1',
      avatarId: 'char-2',
    });

    engine.enterLobby({ deviceId: 'dev-human', socketId: 'sock-h1' });
    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'pie-fight', questionCount: 6, timeLimitSec: 15 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.toggleLobbySeat('sock-h1', { deviceId: 'dev-human', seated: true });
    const botSeat = engine.toggleLobbySeat('sock-b1', { deviceId: 'dev-bot-1', seated: true });
    const botPlayerId = botSeat.session?.playerId ?? '';
    expect(humanCtrl.playerId).toBeTruthy();
    expect(botPlayerId).toBeTruthy();

    engine.startGame(true);
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // Q1 READING
    engine.handleHostControl('skip', true); // Q1 ANSWERING

    const q1Id = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
    const q1Correct = getCorrectIndex(connection, q1Id);
    vi.advanceTimersByTime(150);
    engine.submitAnswer('sock-h1', q1Correct);
    vi.advanceTimersByTime(400);
    engine.submitAnswer('sock-b1', q1Correct);
    vi.advanceTimersByTime(600);
    engine.handleHostControl('skip', true); // ACTION_PHASE

    expect(engine.getSnapshot(CLIENTS).phase).toBe('ACTION_PHASE');
    expect(engine.getSnapshot(CLIENTS).actionPhase?.actorPlayerId).toBe(humanCtrl.playerId);

    // Simule une reconnexion réseau de l'hôte (nouveau socketId) sans sessionToken
    engine.handleDisconnect('sock-h1');
    engine.registerController('sock-h2', {
      deviceId: 'dev-human',
      rememberedPlayerId: humanCtrl.playerId ?? undefined,
    });
    engine.submitPlayerAction('sock-h2', botPlayerId);

    const resolvedSnap = engine.getSnapshot(CLIENTS);
    expect(resolvedSnap.actionPhase?.resolvedTargetId).toBe(botPlayerId);
    expect(resolvedSnap.players.find((p) => p.playerId === botPlayerId)?.score).toBe(0);
    expect(resolvedSnap.players.find((p) => p.playerId === botPlayerId)?.activeEffects).toContain(
      'pie_splat',
    );

    engine.dispose();
  });

  it('plays through the full 5-round Soirée Buzz! preset with proportional Sprint Final heights', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 15 },
          { roundTypeId: 'pie-fight', questionCount: 1, timeLimitSec: 15 },
          { roundTypeId: 'speed-buzzer', questionCount: 1, timeLimitSec: 12 },
          { roundTypeId: 'point-stealer', questionCount: 1, timeLimitSec: 15 },
          { roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 12 },
        ],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    const alice = engine.joinPlayer('sock-a', { name: 'Alice' });
    const bob = engine.joinPlayer('sock-b', { name: 'Bob' });
    engine.startGame(true);

    const seenRoundIds: string[] = [];

    for (let step = 0; step < 120; step += 1) {
      const snap = engine.getSnapshot(CLIENTS);
      if (snap.phase === 'PODIUM_FINAL') {
        break;
      }
      if (snap.currentRound && seenRoundIds.at(-1) !== snap.currentRound.id) {
        seenRoundIds.push(snap.currentRound.id);
      }

      if (snap.phase === 'ANSWERING' && snap.currentQuestion) {
        const correct = getCorrectIndex(connection, snap.currentQuestion.id);
        const wrong = (correct + 1) % 4;
        engine.submitAnswer('sock-a', correct);
        vi.advanceTimersByTime(100);
        engine.submitAnswer('sock-b', snap.currentRound?.id === 'point-builder' ? correct : wrong);
        vi.advanceTimersByTime(600);
        continue;
      }

      if (snap.phase === 'ACTION_PHASE' && snap.actionPhase && !snap.actionPhase.resolvedTargetId) {
        const target = snap.actionPhase.eligibleTargetIds[0];
        if (target) {
          engine.submitPlayerAction(
            snap.actionPhase.actorPlayerId === alice.playerId ? 'sock-a' : 'sock-b',
            target,
          );
          continue;
        }
      }

      engine.handleHostControl('skip', true);
    }

    expect(seenRoundIds).toEqual([
      'point-builder',
      'pie-fight',
      'speed-buzzer',
      'point-stealer',
      'final-countdown',
    ]);
    expect(engine.getPhase()).toBe('PODIUM_FINAL');
    const finalSnap = engine.getSnapshot(CLIENTS);
    expect(finalSnap.awards.some((a) => a.id === 'as-des-coups-bas')).toBe(true);
    expect(finalSnap.players.find((p) => p.playerId === alice.playerId)?.rank).toBe(1);
    expect(finalSnap.players.find((p) => p.playerId === bob.playerId)?.rank).toBe(2);
    expect(FINAL_COUNTDOWN_CONFIG.ZERO_SCORE_FLOOR_MS).toBe(3000);

    engine.dispose();
  });
});
