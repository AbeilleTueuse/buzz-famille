import path from 'node:path';
import { FINAL_COUNTDOWN_CONFIG, PIE_FIGHT_CONFIG, POINT_STEALER_CONFIG } from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine, GameEngineError } from '../engine/game-engine.js';
import { getPieFightPlacementTable } from '../rounds/plugins/pie-fight.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';

const CLIENTS = { tv: 1, player: 4, admin: 0 };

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

describe('Authentic Buzz! ACTION_PHASE rounds (pie-fight 2 lives & 300pt point-stealer)', () => {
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

  it('defines placement bonus tables from 2 to 8 players (4p = [1000, 500, 250, 0])', () => {
    expect(getPieFightPlacementTable(2)).toEqual([1000, 0]);
    expect(getPieFightPlacementTable(3)).toEqual([1000, 500, 0]);
    expect(getPieFightPlacementTable(4)).toEqual([1000, 500, 250, 0]);
    expect(getPieFightPlacementTable(5)).toEqual([1000, 600, 400, 200, 0]);
    expect(getPieFightPlacementTable(6)).toEqual([1000, 700, 500, 300, 150, 0]);
    expect(getPieFightPlacementTable(7)).toEqual([1000, 750, 550, 400, 250, 100, 0]);
    expect(getPieFightPlacementTable(8)).toEqual([1000, 800, 600, 450, 300, 200, 100, 0]);
  });

  it('runs pie-fight with 2 lives, 0 pt per question, eliminations until 1 survivor, and 1000/500/250/0 payout', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    const alice = engine.joinPlayer('sock-a', { name: 'Alice', avatarId: 'char-1' });
    const bob = engine.joinPlayer('sock-b', { name: 'Bob', avatarId: 'char-2' });
    const claire = engine.joinPlayer('sock-c', { name: 'Claire', avatarId: 'char-3' });
    const david = engine.joinPlayer('sock-d', { name: 'David', avatarId: 'char-4' });

    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'pie-fight', questionCount: 2, timeLimitSec: 15 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    // skipThemeSelection: true -> ROUND_INTRO skips straight to QUESTION_READING
    engine.handleHostControl('skip', true);
    expect(engine.getPhase()).toBe('QUESTION_READING');

    const eliminatedSockets = new Set<string>();
    const playerSockets = [
      { id: alice.playerId, sock: 'sock-a' },
      { id: bob.playerId, sock: 'sock-b' },
      { id: claire.playerId, sock: 'sock-c' },
      { id: david.playerId, sock: 'sock-d' },
    ];

    // Ordre d'élimination forcé : David (4e -> 0), Claire (3e -> 250), Bob (2e -> 500), Alice gagne (1re -> 1000)
    const eliminationPlan = [
      david.playerId,
      david.playerId,
      claire.playerId,
      claire.playerId,
      bob.playerId,
      bob.playerId,
    ];

    let stepCount = 0;
    for (let i = 0; i < eliminationPlan.length; i += 1) {
      const targetId = eliminationPlan[i]!;
      expect(engine.getPhase()).toBe('QUESTION_READING');
      engine.handleHostControl('skip', true); // ANSWERING

      const snapAns = engine.getSnapshot(CLIENTS);
      expect(snapAns.roundState?.kind).toBe('pie-fight');
      const qId = snapAns.currentQuestion?.id ?? '';
      const correct = getCorrectIndex(connection, qId);

      // Si David est éliminé, vérifier qu'il ne peut plus répondre
      if (eliminatedSockets.has('sock-d')) {
        expect(() => engine.submitAnswer('sock-d', correct)).toThrowError(GameEngineError);
      }

      // Alice répond juste en premier ; tous les autres vivants répondent juste après
      vi.advanceTimersByTime(100);
      engine.submitAnswer('sock-a', correct);
      vi.advanceTimersByTime(200);
      for (const p of playerSockets) {
        if (p.sock === 'sock-a' || eliminatedSockets.has(p.sock)) {
          continue;
        }
        engine.submitAnswer(p.sock, correct);
      }
      vi.advanceTimersByTime(600);
      expect(engine.getPhase()).toBe('REVEAL');

      // 0 pt gagné en répondant juste !
      const revSnap = engine.getSnapshot(CLIENTS);
      expect(revSnap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(0);
      expect(revSnap.players.find((p) => p.playerId === bob.playerId)?.score).toBe(0);

      // Passage REVEAL -> ACTION_PHASE
      engine.handleHostControl('skip', true);
      const actSnap = engine.getSnapshot(CLIENTS);
      expect(actSnap.phase).toBe('ACTION_PHASE');
      expect(actSnap.roundState?.kind).toBe('pie-fight');
      expect(actSnap.actionPhase?.actorPlayerId).toBe(alice.playerId);

      // Non-actor rejeté
      if (!eliminatedSockets.has('sock-b')) {
        expect(() => engine.submitPlayerAction('sock-b', targetId)).toThrowError(GameEngineError);
      }
      expect(actSnap.actionPhase?.rouletteTargets).toContain(alice.playerId);
      // Les éliminés ne sont plus éligibles
      for (const elimSock of eliminatedSockets) {
        const elimPlayer = playerSockets.find((p) => p.sock === elimSock);
        if (elimPlayer) {
          expect(actSnap.actionPhase?.eligibleTargetIds).not.toContain(elimPlayer.id);
        }
      }

      vi.advanceTimersByTime(actSnap.actionPhase!.rouletteTargets!.indexOf(targetId) * 450);
      engine.submitPlayerAction('sock-a');
      const resSnap = engine.getSnapshot(CLIENTS);
      expect(resSnap.actionPhase?.resolvedTargetId).toBe(targetId);
      expect(resSnap.actionPhase?.actualPointsDelta).toBe(0);
      expect(resSnap.players.find((p) => p.playerId === targetId)?.activeEffects).toContain(
        'pie_splat',
      );
      expect(resSnap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(0);

      const pieAfter =
        resSnap.roundState?.kind === 'pie-fight'
          ? resSnap.roundState.players.find((p) => p.playerId === targetId)
          : null;
      if (pieAfter?.status === 'eliminated') {
        const targetSock = playerSockets.find((p) => p.id === targetId)?.sock;
        if (targetSock) {
          eliminatedSockets.add(targetSock);
        }
      }

      engine.handleHostControl('skip', true);
      stepCount += 1;
    }

    // 6 lancers (donc recharge dynamique après questionCount: 2 !) -> manche terminée sur SCOREBOARD
    expect(stepCount).toBe(6);
    expect(engine.getPhase()).toBe('SCOREBOARD');

    const sbSnap = engine.getSnapshot(CLIENTS);
    expect(sbSnap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(1000);
    expect(sbSnap.players.find((p) => p.playerId === bob.playerId)?.score).toBe(500);
    expect(sbSnap.players.find((p) => p.playerId === claire.playerId)?.score).toBe(250);
    expect(sbSnap.players.find((p) => p.playerId === david.playerId)?.score).toBe(0);
    expect(PIE_FIGHT_CONFIG.INITIAL_LIVES).toBe(2);

    engine.dispose();
  });

  it('runs point-stealer with 0 pt per question for everyone and 300pt steal / bank top-up', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    const alice = engine.joinPlayer('sock-a', { name: 'Alice' });
    const bob = engine.joinPlayer('sock-b', { name: 'Bob' });
    const claire = engine.joinPlayer('sock-c', { name: 'Claire' });

    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 2, timeLimitSec: 15 },
          { roundTypeId: 'point-stealer', questionCount: 2, timeLimitSec: 15 },
        ],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);

    // Manche 1 (2Q Accumul' points) : Alice = 500, Bob = 500, Claire = 0
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // Q1 READING
    for (let q = 0; q < 2; q += 1) {
      engine.handleHostControl('skip', true); // ANSWERING
      const corr = getCorrectIndex(
        connection,
        engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '',
      );
      engine.submitAnswer('sock-a', corr);
      engine.submitAnswer('sock-b', corr);
      engine.submitAnswer('sock-c', (corr + 1) % 4);
      vi.advanceTimersByTime(600);
      engine.handleHostControl('skip', true); // Q2 READING ou SCOREBOARD
    }
    engine.handleHostControl('skip', true); // ROUND_INTRO (point-stealer)
    expect(engine.getSnapshot(CLIENTS).currentRound?.id).toBe('point-stealer');

    // Steal Q1 : Bob #1 (0 pt sur réponse), Alice #2 (0 pt sur réponse !), Claire faux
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
    expect(
      engine.getSnapshot(CLIENTS).players.find((p) => p.playerId === alice.playerId)?.score,
    ).toBe(500);
    expect(
      engine.getSnapshot(CLIENTS).players.find((p) => p.playerId === bob.playerId)?.score,
    ).toBe(500);

    engine.handleHostControl('skip', true); // ACTION_PHASE
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('ACTION_PHASE');
    expect(snap.actionPhase?.kind).toBe('point-steal');

    // Bob vole 300 pts à Alice (500 -> 200, Bob 500 -> 800)
    expect(() => engine.submitPlayerAction('sock-b', bob.playerId)).toThrowError(GameEngineError);
    engine.submitPlayerAction('sock-b', alice.playerId);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.actionPhase?.actualPointsDelta).toBe(POINT_STEALER_CONFIG.STEAL_AMOUNT);
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(200);
    expect(snap.players.find((p) => p.playerId === bob.playerId)?.score).toBe(800);

    // Steal Q2 : Claire #1 vole Alice (200 pts -> Alice tombe à 0, Claire gagne 300 via complément banque)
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
    expect(snap.actionPhase?.actualPointsDelta).toBe(300);
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.score).toBe(0);
    expect(snap.players.find((p) => p.playerId === alice.playerId)?.lastPointsDelta).toBe(-200);
    expect(snap.players.find((p) => p.playerId === claire.playerId)?.score).toBe(300);
    expect(snap.players.find((p) => p.playerId === claire.playerId)?.lastPointsDelta).toBe(300);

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
        rounds: [{ roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 }],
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
    engine.handleHostControl('skip', true); // Q1 READING (skipThemeSelection)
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
    vi.advanceTimersByTime(450);
    engine.submitPlayerAction('sock-h2');

    const resolvedSnap = engine.getSnapshot(CLIENTS);
    expect(resolvedSnap.actionPhase?.resolvedTargetId).toBe(botPlayerId);
    expect(resolvedSnap.players.find((p) => p.playerId === botPlayerId)?.activeEffects).toContain(
      'pie_splat',
    );
    const botPie =
      resolvedSnap.roundState?.kind === 'pie-fight'
        ? resolvedSnap.roundState.players.find((p) => p.playerId === botPlayerId)
        : null;
    expect(botPie?.lives).toBe(1);

    engine.dispose();
  });

  it('plays through the full 5-round Soirée Buzz! preset with pie-fight elimination payout and proportional Sprint Final', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 15 },
          { roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 },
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

    for (let step = 0; step < 150; step += 1) {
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
          if (snap.actionPhase.rouletteTargets) vi.advanceTimersByTime(450);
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

  it('ends solo test pie-fight cleanly once the sole player eliminates themselves', () => {
    const engine = createEngine(connection);
    engine.enterLobby({ isTv: true });
    engine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 },
          { roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 15 },
        ],
        soloTestMode: true,
        selectedCategories: [],
      },
      true,
    );
    const solo = engine.joinPlayer('sock-solo', { name: 'Solo' });
    engine.startGame(true);

    // 2 vies -> 2 auto-entartages -> manche terminée sans boucle infinie
    for (let hit = 0; hit < 2; hit += 1) {
      while (engine.getSnapshot(CLIENTS).phase !== 'ANSWERING') {
        engine.handleHostControl('skip', true);
      }
      const qId = engine.getSnapshot(CLIENTS).currentQuestion?.id ?? '';
      const correct = getCorrectIndex(connection, qId);
      engine.submitAnswer('sock-solo', correct);
      vi.advanceTimersByTime(600);
      engine.handleHostControl('skip', true); // ACTION_PHASE
      const actionSnap = engine.getSnapshot(CLIENTS);
      expect(actionSnap.phase).toBe('ACTION_PHASE');
      expect(actionSnap.actionPhase?.eligibleTargetIds).toEqual([solo.playerId]);
      engine.submitPlayerAction('sock-solo', solo.playerId);
      engine.handleHostControl('skip', true); // fin ACTION_PHASE -> question suivante ou SCOREBOARD
    }

    expect(engine.getSnapshot(CLIENTS).phase).toBe('SCOREBOARD');
    engine.dispose();
  });
});
