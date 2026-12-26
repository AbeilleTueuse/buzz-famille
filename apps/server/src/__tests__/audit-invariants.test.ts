import path from 'node:path';
import type { RoundTypeId } from '@buzz/shared';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine } from '../engine/game-engine.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';

describe('Audit P0 — moteur et plugins réels', () => {
  let db: DatabaseConnection;
  let engine: GameEngine;
  let registry: ReturnType<typeof createDefaultRoundRegistry>;
  beforeEach(() => {
    vi.useFakeTimers();
    db = createDatabase(':memory:');
    runMigrations(db.db);
    seedQuestions(
      db.db,
      loadSeedQuestionsFromFile(path.resolve(MONOREPO_ROOT, 'data/seed_questions.json')),
    );
    registry = createDefaultRoundRegistry();
    engine = new GameEngine({
      db: db.db,
      sqlite: db.sqlite,
      roundRegistry: registry,
      onStateChange: () => {},
    });
    engine.enterLobby({ isTv: true });
  });
  afterEach(() => {
    engine.dispose();
    db.close();
    vi.useRealTimers();
  });
  const snapshot = () =>
    engine.getSnapshot({ tv: 1, player: engine['playersById'].size, admin: 0 });
  const skip = () => engine.handleHostControl('skip', true);
  function reading() {
    expect(engine.getPhase()).toBe('ROUND_INTRO');
    skip();
    if (engine.getPhase() === 'THEME_SELECT') skip();
    expect(engine.getPhase()).toBe('QUESTION_READING');
  }
  function start(count: number, ...rounds: RoundTypeId[]) {
    return startMatch(count, 1, rounds);
  }
  function startMatch(count: number, questionCount: number, rounds: RoundTypeId[]) {
    const sessions = Array.from({ length: count }, (_, i) =>
      engine.joinPlayer(String(i), { name: 'Joueur ' + i, avatarId: 'char-' + (i + 1) }),
    );
    engine.updateConfig(
      {
        rounds: rounds.map((roundTypeId) => ({
          roundTypeId,
          questionCount: roundTypeId === 'final-countdown' ? 15 : questionCount,
          timeLimitSec: 12,
        })),
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    reading();
    return sessions;
  }
  it('diffuse le bilan de manche puis le renversement du classement', () => {
    start(2, 'point-builder', 'speed-buzzer', 'point-builder');
    let correct = answering();
    play('0', correct);
    play('1', (correct + 1) % 4);
    reveal();
    skip();
    expect(snapshot().stageSequence).toEqual({
      variant: 'change',
      durationMs: 11500,
      cueOffsetMs: 0,
    });
    expect(snapshot().players.map((p) => p.previousScore)).toEqual([0, 0]);
    skip();
    expect(snapshot().stageSequence?.variant).toBe('intro');
    reading();
    correct = answering();
    play('1', correct);
    play('0', (correct + 1) % 4);
    reveal();
    skip();
    expect(snapshot().stageSequence?.variant).toBe('turnaround');
    expect(snapshot().players.map((p) => [p.previousRank, p.previousScore, p.rank])).toEqual([
      [1, 250, 2],
      [2, 0, 1],
    ]);
    engine.handleHostControl('pause', true);
    const remaining = snapshot().remainingMsWhenPaused;
    vi.advanceTimersByTime(18000);
    expect(snapshot().remainingMsWhenPaused).toBe(remaining);
    expect(engine.getPhase()).toBe('SCOREBOARD');
  });
  it('suspend la lecture puis les réponses pour chaque téléphone absent, sans oublier un vote', () => {
    const sessions = start(2, 'point-builder');
    engine.handleDisconnect('1');
    expect(snapshot().hostControls.waitingForReconnect).toBe(true);
    vi.advanceTimersByTime(60000);
    expect(engine.getPhase()).toBe('QUESTION_READING');
    engine.reconnectPlayer('b', sessions[1]!.sessionToken);
    expect(snapshot().hostControls.paused).toBe(false);
    const c = answering();
    play('0', c);
    engine.handleDisconnect('b');
    engine.handleDisconnect('0');
    vi.advanceTimersByTime(30000);
    engine.reconnectPlayer('bb', sessions[1]!.sessionToken);
    expect(() => play('bb', c)).toThrow(/pause/);
    engine.reconnectPlayer('a', sessions[0]!.sessionToken);
    expect(snapshot().players[0]?.hasAnswered).toBe(true);
    play('bb', c);
    reveal();
    expect(scores()).toEqual([250, 250]);
  });
  it('une reconnexion respecte la pause manuelle et ne relance pas le chrono', () => {
    const sessions = start(2, 'point-builder');
    answering();
    engine.handleHostControl('pause', true);
    engine.handleDisconnect('1');
    engine.reconnectPlayer('b', sessions[1]!.sessionToken);
    expect(snapshot().hostControls.paused).toBe(true);
    expect(snapshot().hostControls.waitingForReconnect).toBe(false);
  });
  it('Sprint sans échéance globale après reconnexion, une tour non figée tombe', () => {
    const sessions = start(2, 'final-countdown');
    const c = answering();
    play('0', c);
    expect(snapshot().phaseEndsAt).toBeNull();
    engine.handleDisconnect('1');
    const frozen = heights();
    vi.advanceTimersByTime(30000);
    expect(heights()).toEqual(frozen);
    engine.reconnectPlayer('b', sessions[1]!.sessionToken);
    expect(snapshot().phaseEndsAt).toBeNull();
    vi.advanceTimersByTime(12500);
    expect(engine.getPhase()).toBe('ANSWERING');
    const sprint = snapshot().roundState;
    if (sprint?.kind !== 'final-countdown') throw Error('Tours absentes');
    vi.advanceTimersByTime(Math.ceil(frozen[1]! / sprint.drainRate) - 12500 + 10);
    expect(engine.getPhase()).toBe('REVEAL');
  });
  it('Accumul Points conserve les totaux des deux révélations jusqu’au bilan', () => {
    startMatch(2, 2, ['point-builder']);
    const first = answering();
    play('0', first);
    play('1', (first + 1) % 4);
    reveal();
    expect(scores()).toEqual([250, 0]);
    skip();
    expect(scores()).toEqual([250, 0]);
    const next = answering();
    play('0', next);
    play('1', next);
    reveal();
    expect(scores()).toEqual([500, 250]);
    skip();
    expect(scores()).toEqual([500, 250]);
  });
  function turnId() {
    const state = snapshot().roundState;
    return state?.kind === 'pass-the-bomb' ? state.turnId : undefined;
  }
  function play(id: string, choice: number) {
    engine.submitAnswer(id, choice, undefined, turnId());
  }
  function answering() {
    expect(engine.getPhase()).toBe('QUESTION_READING');
    skip();
    expect(engine.getPhase()).toBe('ANSWERING');
    return solution();
  }
  function solution() {
    const row = db.sqlite
      .prepare('SELECT correct_index FROM questions WHERE id = ?')
      .get(snapshot().currentQuestion?.id) as { correct_index: number };
    return row.correct_index;
  }
  function reveal() {
    vi.advanceTimersByTime(600);
    expect(engine.getPhase()).toBe('REVEAL');
  }
  const scores = () => snapshot().players.map((p) => p.score);
  function checkHidden(value: unknown) {
    if (!value || typeof value !== 'object') return;
    expect(Object.keys(value)).not.toContain('correctIndex');
    for (const nested of Object.values(value)) checkHidden(nested);
  }
  it.each([
    'classic',
    'pass-the-bomb',
    'stop-the-clock',
    'high-stakes',
    'point-builder',
    'speed-buzzer',
    'pie-fight',
    'point-stealer',
    'final-countdown',
  ] as const)('%s garde la solution hors du snapshot avant REVEAL', (round) => {
    start(2, round);
    expect(snapshot().currentQuestion?.id).toBeTruthy();
    checkHidden(snapshot());
    const correct = answering();
    checkHidden(snapshot());
    play('0', correct);
    if (round === 'pass-the-bomb') answering();
    expect(snapshot().phase).toBe('ANSWERING');
    checkHidden(snapshot());
    play('1', correct);
    checkHidden(snapshot());
    const finalSolution = solution();
    if (round === 'pass-the-bomb') {
      answering();
      vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
    }
    reveal();
    expect(snapshot().reveal?.correctIndex).toBe(finalSolution);
  });
  it('point-builder crédite 250 une seule fois et conserve le premier choix', () => {
    start(2, 'point-builder');
    const c = answering(),
      wrong = (c + 1) % 4;
    engine.submitAnswer('0', c);
    engine.submitAnswer('0', wrong);
    engine.submitAnswer('1', wrong);
    engine.submitAnswer('1', c);
    reveal();
    expect(scores()).toEqual([250, 0]);
  });
  it.each([false, true])(
    'speed-buzzer classe uniquement les bonnes réponses (erreur initiale %s)',
    (miss) => {
      start(8, 'speed-buzzer');
      const c = answering();
      for (let i = 0; i < 8; i++) {
        vi.advanceTimersByTime(25);
        engine.submitAnswer(String(i), miss && i === 0 ? (c + 1) % 4 : c);
      }
      reveal();
      expect(scores()).toEqual(
        miss ? [0, 500, 350, 250, 175, 125, 100, 75] : [500, 350, 250, 175, 125, 100, 75, 50],
      );
    },
  );
  it('T04 T05 T08 — pie-fight applique deux vies, les cibles valides, le statut après reconnexion et les primes', () => {
    const sessions = start(4, 'pie-fight', 'point-builder');
    const ids = sessions.map((s) => s.playerId);
    const lives = () => {
      const state = snapshot().roundState;
      if (state?.kind !== 'pie-fight') throw Error('État entartage absent');
      return state.players.map((p) => p.lives);
    };
    expect(lives()).toEqual([2, 2, 2, 2]);
    for (const [turn, target] of [3, 3, 2, 2, 1, 1].entries()) {
      const c = answering();
      if (turn === 2) {
        engine.handleDisconnect('3');
        expect(engine.reconnectPlayer('retour', sessions[3]!.sessionToken).playerId).toBe(ids[3]);
      }
      if (turn >= 2)
        expect(() => engine.submitAnswer('retour', c)).toThrowError(
          expect.objectContaining({ code: 'PLAYER_ELIMINATED' }),
        );
      // L'erreur la plus rapide ne donne aucun droit de tir.
      engine.submitAnswer('1', (c + 1) % 4);
      vi.advanceTimersByTime(50);
      engine.submitAnswer('0', c);
      for (let i = 2; i <= target; i++) {
        vi.advanceTimersByTime(50);
        engine.submitAnswer(String(i), c);
      }
      reveal();
      expect(scores()).toEqual([0, 0, 0, 0]);
      skip();
      expect(snapshot().actionPhase?.actorPlayerId).toBe(ids[0]);
      const action = snapshot().actionPhase!;
      expect(action.rouletteTargets).toEqual(ids.slice(0, target + 1));
      vi.advanceTimersByTime(target * action.rouletteStepMs!);
      expect(lives()[target]).toBe(2 - (turn % 2));
      engine.submitPlayerAction('0');
      engine.submitPlayerAction('0'); // Réémission, le résultat doit rester identique.
      expect(snapshot().actionPhase?.resolvedTargetId).toBe(ids[target]);
      expect(lives()[target]).toBe(1 - (turn % 2));
      skip();
    }
    expect(engine.getPhase()).toBe('SCOREBOARD');
    expect(scores()).toEqual([1000, 500, 250, 0]);
    skip();
    reading();
    const c = answering();
    engine.submitAnswer('retour', c);
    for (let i = 0; i < 3; i++) engine.submitAnswer(String(i), c);
    reveal();
    expect(scores()[3]).toBe(250);
  });
  it('T06 — point-stealer complète les 120 de la victime par 180 de la banque', () => {
    const sessions = start(2, 'point-stealer');
    const victim = sessions[1]!.playerId;
    // Seule la mise de départ est injectée, ce solde est inaccessible avec les paliers de 25.
    engine['playersById'].get(victim)!.score = 120;
    const c = answering();
    engine.submitAnswer('0', c);
    vi.advanceTimersByTime(50);
    engine.submitAnswer('1', c);
    reveal();
    expect(scores()).toEqual([0, 120]);
    skip();
    expect(snapshot().actionPhase?.actorPlayerId).toBe(sessions[0]!.playerId);
    engine.submitPlayerAction('0', victim);
    engine.submitPlayerAction('0', victim); // Réémission, le résultat doit rester identique.
    expect(scores()).toEqual([300, 0]);
    expect(snapshot().players.map((p) => p.lastPointsDelta)).toEqual([300, -120]);
  });
  it('roulette : pause, auto-entartage fatal et délai serveur', () => {
    const ids = start(2, 'pie-fight');
    for (let i = 0; i < 2; i++) {
      const c = answering();
      engine.submitAnswer('0', c);
      engine.submitAnswer('1', (c + 1) % 4);
      reveal();
      skip();
      const action = snapshot().actionPhase!;
      expect(action.rouletteStepMs).toBe(450);
      if (!i) {
        vi.advanceTimersByTime(449);
        engine.handleHostControl('pause', true);
        vi.advanceTimersByTime(4700);
        engine.handleHostControl('resume', true);
        engine.submitPlayerAction('0', ids[1]!.playerId);
      } else {
        vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
        expect(snapshot().actionPhase?.autoSelected).toBe(true);
      }
      expect(snapshot().actionPhase?.resolvedTargetId).toBe(ids[0]!.playerId);
      skip();
    }
    expect(scores()).toEqual([0, 1000]);
  });
  it('conserve la signature du profil et attribue le son du siège par défaut', () => {
    engine.registerController('a', { deviceId: 'phone-a' });
    const ctrl = engine.identifyController('a', {
      deviceId: 'phone-a',
      name: 'Aline',
      buzzerSoundId: 'duck',
    });
    engine.joinPlayer('a', { playerId: ctrl.playerId! });
    engine.joinPlayer('b', { name: 'Bob' });
    expect(snapshot().players.map((p) => p.buzzerSoundId)).toEqual(['duck', 'cow']);
    engine.identifyController('a', {
      deviceId: 'phone-a',
      playerId: ctrl.playerId!,
      buzzerSoundId: null,
    });
    expect(snapshot().players[0]?.buzzerSoundId).toBe('klaxon');
  });
  it('Stop Chrono calcule à la milliseconde et ignore la pause', () => {
    start(4, 'stop-the-clock');
    const c = answering();
    engine.submitAnswer('0', c);
    vi.advanceTimersByTime(3018);
    engine.handleHostControl('pause', true);
    vi.advanceTimersByTime(7000);
    engine.handleHostControl('resume', true);
    engine.submitAnswer('1', c);
    engine.submitAnswer('2', (c + 1) % 4);
    vi.advanceTimersByTime(8981);
    engine.submitAnswer('3', c);
    reveal();
    expect(scores()).toEqual([500, 399, 0, 100]);
  });
  it('Faites vos jeux refuse les mises hors barème, périmées, en pause ou après réponse', () => {
    const [a, b] = start(2, 'high-stakes');
    engine['playersById'].get(b!.playerId)!.score = 120;
    const questionId = snapshot().currentQuestion!.id;
    const bet = { questionId, amount: 500 } as const;
    expect(() => engine.submitWager('0', { ...bet, questionId: 'autre' })).toThrow();
    expect(() => engine.submitWager('0', { questionId, amount: 999 as 500 })).toThrow();
    engine.submitWager('0', bet);
    const c = answering();
    engine.handleHostControl('pause', true);
    expect(() => engine.submitWager('1', bet)).toThrow();
    engine.handleHostControl('resume', true);
    engine.submitWager('1', { questionId, amount: 250 });
    expect(snapshot().roundState).toMatchObject({
      wagers: { [a!.playerId]: 500, [b!.playerId]: 250 },
    });
    engine.submitAnswer('0', c);
    expect(() => engine.submitWager('0', bet)).toThrow();
    engine.submitAnswer('1', (c + 1) % 4);
    reveal();
    expect(scores()).toEqual([500, 0]);
    expect(snapshot().players[1]?.lastPointsDelta).toBe(-120);
  });
  it('Chaud devant réserve le tour, passe à droite, bloque sur erreur et gèle la mèche en pause', () => {
    const [a, b, c] = start(3, 'pass-the-bomb');
    for (const p of [a!, b!, c!]) engine['playersById'].get(p.playerId)!.score = 450;
    const answer = answering(),
      deadline = snapshot().phaseEndsAt!,
      id = turnId(),
      first = snapshot().currentQuestion?.id;
    expect(() => play('1', answer)).toThrow();
    vi.advanceTimersByTime(3100);
    play('0', (answer + 1) % 4);
    expect(snapshot().roundState).toMatchObject({ holderId: a!.playerId, lastFailed: true });
    expect(snapshot().currentQuestion?.id).not.toBe(first);
    expect(() => engine.submitAnswer('0', solution(), undefined, id)).toThrow();
    expect(snapshot().phase).toBe('QUESTION_READING');
    expect(() => play('0', solution())).toThrow();
    play('0', answering());
    expect(snapshot().roundState).toMatchObject({ holderId: b!.playerId, lastFailed: false });
    play('1', answering());
    checkHidden(snapshot());
    const remaining = deadline - Date.now();
    answering();
    engine.handleHostControl('pause', true);
    vi.advanceTimersByTime(20000);
    expect(() => play('2', solution())).toThrow();
    engine.handleHostControl('resume', true);
    vi.advanceTimersByTime(remaining - 1);
    expect(snapshot().phase).toBe('ANSWERING');
    vi.advanceTimersByTime(1);
    expect(snapshot().roundState).toMatchObject({ holderId: c!.playerId, exploded: true });
    expect(scores()).toEqual([450, 450, 150]);
    skip();
    expect(scores()).toEqual([450, 450, 150]);
  });
  it('revient au premier siège et plafonne la perte au solde', () => {
    const [a] = start(2, 'pass-the-bomb');
    engine['playersById'].get(a!.playerId)!.score = 170;
    play('0', answering());
    play('1', answering());
    answering();
    vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
    expect(snapshot().roundState).toMatchObject({ holderId: a!.playerId, exploded: true });
    expect(scores()).toEqual([0, 0]);
  });
  it('protège le nouveau porteur après lecture, même si la mèche finit pendant la voix', () => {
    start(2, 'pass-the-bomb');
    const correct = answering();
    const fuse = snapshot().phaseEndsAt! - Date.now();
    expect(fuse).toBeGreaterThanOrEqual(22000);
    expect(fuse).toBeLessThanOrEqual(30000);
    vi.advanceTimersByTime(fuse - 100);
    play('0', correct);
    expect(() => play('1', solution())).toThrow();
    vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
    expect(snapshot().phase).toBe('ANSWERING');
    expect(snapshot().phaseEndsAt! - Date.now()).toBe(2000);
    vi.advanceTimersByTime(1999);
    expect(snapshot().phase).toBe('ANSWERING');
    vi.advanceTimersByTime(1);
    expect(snapshot().roundState).toMatchObject({ exploded: true });
  });
  it('ne recharge pas la mèche après erreur et exclut une pause en lecture', () => {
    start(2, 'pass-the-bomb');
    const wrong = (answering() + 1) % 4;
    const end = snapshot().phaseEndsAt!;
    play('0', wrong);
    engine.handleHostControl('pause', true);
    vi.advanceTimersByTime(45000);
    engine.handleHostControl('resume', true);
    vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
    expect(snapshot().phaseEndsAt).toBe(end + 45000);
    vi.advanceTimersByTime(end + 45000 - Date.now() - 100);
    play('0', (solution() + 1) % 4);
    vi.advanceTimersByTime(snapshot().phaseEndsAt! - Date.now());
    expect(snapshot().roundState).toMatchObject({ exploded: true });
  });
  it('Chaud devant ne pénalise pas un saut manuel avant le gong', () => {
    const [a] = start(2, 'pass-the-bomb');
    engine['playersById'].get(a!.playerId)!.score = 150;
    answering();
    skip();
    expect(scores()).toEqual([150, 0]);
    expect(snapshot().roundState).toMatchObject({ exploded: false });
  });
  function heights() {
    const state = snapshot().roundState;
    if (state?.kind !== 'final-countdown') throw Error('Tours absentes');
    return state.towers.map((t) => t.altitudeMs);
  }
  it('final-countdown démarre à 18 s à égalité nulle et suspend réellement la descente', () => {
    start(2, 'final-countdown');
    expect(heights()).toEqual([18000, 18000]);
    answering();
    vi.advanceTimersByTime(1000);
    engine.handleHostControl('pause', true);
    const frozen = heights();
    expect(frozen[0]).toBeLessThan(18000);
    vi.advanceTimersByTime(30000);
    expect(heights()).toEqual(frozen);
    engine.handleHostControl('resume', true);
    expect(heights()).toEqual(frozen);
    vi.advanceTimersByTime(500);
    engine.handleHostControl('pause', true);
    expect(heights()[0]).toBeLessThan(frozen[0]!);
  });
  it('final-countdown place le leader à 24 s, le dernier à 3 s et impose son ordre au podium', () => {
    const sessions = start(2, 'point-builder', 'final-countdown');
    const c = answering();
    engine.submitAnswer('0', c);
    engine.submitAnswer('1', (c + 1) % 4);
    reveal();
    skip();
    skip();
    reading();
    expect(heights()).toEqual([24000, 3000]);
    const final = registry.get('final-countdown')!;
    const order = vi.spyOn(final, 'getFinalRankingOrder');
    for (let i = 0; i < 15 && engine.getPhase() === 'QUESTION_READING'; i++) {
      const correct = answering();
      engine.submitAnswer('1', correct);
      engine.submitAnswer('0', (correct + 1) % 4);
      reveal();
      skip();
    }
    expect(engine.getPhase()).toBe('PODIUM_FINAL');
    expect(scores()).toEqual([250, 0]);
    const expected = [sessions[1]!.playerId, sessions[0]!.playerId];
    expect(order).toHaveReturnedWith(expected);
    expect(
      snapshot()
        .players.sort((a, b) => a.rank - b.rank)
        .map((p) => p.playerId),
    ).toEqual(expected);
  });

  it('T07 — pause de dix secondes à moins d’une seconde du sol', () => {
    start(2, 'point-builder', 'final-countdown');
    const correct = answering();
    engine.submitAnswer('0', correct);
    engine.submitAnswer('1', (correct + 1) % 4);
    reveal();
    skip();
    skip();
    reading();
    answering();
    const st = snapshot().roundState;
    if (st?.kind !== 'final-countdown') throw Error('Tours absentes');
    vi.advanceTimersByTime(Math.floor(2500 / st.drainRate));
    engine.handleHostControl('pause', true);
    const before = heights();
    expect(before[1]).toBeCloseTo(500, -1);
    vi.advanceTimersByTime(10000);
    engine.handleHostControl('resume', true);
    expect(heights()).toEqual(before);
    vi.advanceTimersByTime(100);
    engine.handleHostControl('pause', true);
    expect(heights()[1]).toBeCloseTo(500 - 100 * st.drainRate, -1);
  });

  it('T10 — le contrôleur hôte termine sans audio ni intention de la TV', () => {
    engine.registerController('a', { deviceId: 'phone-a' });
    engine.identifyController('a', { deviceId: 'phone-a', name: 'Alice', avatarId: 'char-1' });
    engine.registerController('b', { deviceId: 'phone-b' });
    engine.identifyController('b', { deviceId: 'phone-b', name: 'Bob', avatarId: 'char-2' });
    const host = () => engine.isSocketHost('a', 'phone-a');
    expect(host()).toBe(true);
    engine.updateSettings({ muted: true }, { deviceId: 'phone-a', socketId: 'a' });
    engine.enterLobby({ deviceId: 'phone-a', socketId: 'a' });
    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'point-builder', questionCount: 1, timeLimitSec: 12 }],
        soloTestMode: false,
        selectedCategories: [],
      },
      host(),
    );
    engine.toggleLobbySeat('a', { deviceId: 'phone-a', seated: true });
    engine.toggleLobbySeat('b', { deviceId: 'phone-b', seated: true });
    engine.startGame(host());
    const next = () => engine.handleHostControl('skip', host());
    next();
    next();
    expect(engine.getPhase()).toBe('QUESTION_READING');
    vi.advanceTimersByTime(8000);
    expect(engine.getPhase()).toBe('ANSWERING');
    engine.submitAnswer('a', 0);
    engine.submitAnswer('b', 1);
    reveal();
    next();
    next();
    expect(snapshot().settings.muted).toBe(true);
    expect(engine.getPhase()).toBe('PODIUM_FINAL');
  });

  it('termine après 60 questions sans gagnant malgré les répétitions de la démo', () => {
    start(2, 'pie-fight');
    const ids = new Set<string>();
    for (let i = 0; i < 60; i++) {
      ids.add(snapshot().currentQuestion!.id);
      const c = answering();
      engine.submitAnswer('0', (c + 1) % 4);
      engine.submitAnswer('1', (c + 1) % 4);
      reveal();
      skip();
    }
    expect(ids.size).toBeLessThan(60);
    expect(engine.getPhase()).toBe('SCOREBOARD');
  });

  it('ignore la fin audio précédente et suspend à 50 ms de l’échéance', () => {
    start(2, 'point-builder');
    const id = snapshot().currentQuestion!.id;
    const end = snapshot().phaseEndsAt!;
    engine.handleQuestionAudioEnded(id + '-stale');
    expect(snapshot().phaseEndsAt).toBe(end);
    vi.advanceTimersByTime(end - Date.now() - 50);
    engine.handleHostControl('pause', true);
    vi.advanceTimersByTime(3000);
    engine.handleHostControl('resume', true);
    vi.advanceTimersByTime(49);
    expect(engine.getPhase()).toBe('QUESTION_READING');
    vi.advanceTimersByTime(1);
    expect(engine.getPhase()).toBe('ANSWERING');
  });
  it('classe les deux derniers concurrents tombés ensemble sans doublon', () => {
    const sessions = start(2, 'final-countdown');
    for (let i = 0; i < 4; i++) {
      answering();
      const state = snapshot().roundState;
      if (state?.kind !== 'final-countdown') throw Error('Tours absentes');
      const [left, right] = heights();
      expect(left).toEqual(right);
      const untilGround = Math.ceil(left! / state.drainRate) + 10;
      vi.advanceTimersByTime(untilGround);
      expect(engine.getPhase()).toBe('REVEAL');
      if (heights().every((h) => h === 0)) break;
      skip();
    }
    expect(heights()).toEqual([0, 0]);
    skip();
    expect(engine.getPhase()).toBe('PODIUM_FINAL');
    const order = snapshot()
      .players.sort((a, b) => a.rank - b.rank)
      .map((p) => p.playerId);
    expect(new Set(order)).toEqual(new Set(sessions.map((s) => s.playerId)));
    expect(order).toEqual(registry.get('final-countdown')!.getFinalRankingOrder?.());
  });
});
