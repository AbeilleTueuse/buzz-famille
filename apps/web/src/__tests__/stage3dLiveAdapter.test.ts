import { director, progressAt, countedScore } from '../stage3d/sequence';
import { questionVoiceKey } from '../lib/questionVoice';
import { fitClip } from '../stage3d/scene/fbxCharacterLoader';
import { towerTop, trapPose } from '../stage3d/scene/roundProps';
import { CHOICE_STYLES, rankRows, voteLabel } from '../components/choiceLabels';
import * as THREE from 'three';
import { createCameraDirector } from '../stage3d/scene/cameraDirector';
import { getSeatArcTransform } from '../stage3d/scene/deskBuilder';
import type { GameStateSnapshot, PlayerInGame } from '@buzz/shared';
import { describe, expect, it } from 'vitest';
import { LiveStage3DTracker } from '../stage3d/liveAdapter';

describe('Mission 7 · synchronisation du plateau', () => {
  it('maintains the first voice through reading and plays each timed turn exactly once', () => {
    const s = makeBaseSnapshot({
      phase: 'QUESTION_READING',
      currentQuestion: {
        id: 'q',
        category: 'Test',
        difficulty: 'easy',
        textScreen: '?',
        textTts: '?',
        choices: ['A', 'B', 'C', 'D'],
        ttsFilename: 'q.mp3',
        ttsDurationMs: 500,
        questionNumber: 1,
        totalQuestionsInRound: 3,
      },
    });
    const bomb = {
      kind: 'pass-the-bomb' as const,
      holderId: 'p-0',
      turnId: 'one',
      previousHolderId: null,
      lastFailed: false,
      changedAt: 1,
      exploded: false,
    };
    s.roundState = bomb;
    const first = questionVoiceKey(s);
    expect(first).toBe('question:0:0:q');
    s.phase = 'ANSWERING';
    expect(questionVoiceKey(s)).toBe(first);
    s.roundState = { ...bomb, previousHolderId: 'p-0', lastFailed: true, turnId: 'two' };
    expect(questionVoiceKey(s)).toBe(first + ':two');
    expect(questionVoiceKey({ ...s })).toBe(first + ':two');
    s.roundState = { ...bomb, previousHolderId: 'p-0', holderId: 'p-1', turnId: 'three' };
    expect(questionVoiceKey(s)).toBe(first + ':three');
    s.roundState.exploded = true;
    expect(questionVoiceKey(s)).toBeNull();
    s.roundState = null;
    expect(questionVoiceKey(s)).toBeNull();
  });
  it('keeps the deck at the hatch at zero and subtracts a constant height for each penalty', () => {
    expect(towerTop(0)).toBe(trapPose(0, 0).y);
    for (const ms of [2200, 2201, 3000, 24000])
      expect(towerTop(ms) - towerTop(ms - 2200)).toBeCloseTo(0.231);
    for (const sole of [-0.16, 0, 0.09, 0.38])
      expect(trapPose(0.2, sole).y + sole).toBeCloseTo(towerTop(0));
    expect(trapPose(0.42, 0).open).toBe(1);
    expect(trapPose(0.42, 0).y).toBeLessThan(towerTop(0));
  });
  it('converts an imported neck rest rotation without mutating the shared clip', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const group = new THREE.Group(),
      neck = new THREE.Bone();
    neck.name = 'Neck';
    group.add(neck);
    const clip = new THREE.AnimationClip('idle', 1, [
      new THREE.QuaternionKeyframeTrack('Neck.quaternion', [0], q.toArray()),
    ]);
    const fitted = fitClip(
      clip,
      new Map([['Neck', q]]),
      group,
      new Map([['Neck', new THREE.Quaternion()]]),
    );
    expect(fitted.tracks[0]?.values[3]).toBeCloseTo(1);
    expect(clip.tracks[0]?.values[3]).toBeCloseTo(Math.SQRT1_2);
  });
  it('reuses the five loaded models without keeping player data on return', () => {
    const tracker = new LiveStage3DTracker();
    const input = {
      studioMood: 'default' as const,
      isHostSpeaking: false,
      nowMs: 1500,
      elapsedSec: 1.5,
      reducedMotion: false,
    };
    const players = Array.from({ length: 5 }, (_, i) =>
      makePlayer(i, { avatarId: 'char-2', score: 900 }),
    );
    tracker.derive({ ...input, snapshot: makeBaseSnapshot({ phase: 'PODIUM_FINAL', players }) });
    const next = tracker.derive({
      ...input,
      snapshot: makeBaseSnapshot({ phase: 'HOME_MENU', players: [] }),
    });
    expect(next.seats).toHaveLength(5);
    expect(
      next.seats.every(
        (p) => p.avatarId === 'char-2' && p.score === 0 && !p.name.startsWith('Player'),
      ),
    ).toBe(true);
  });
});

function makePlayer(idx: number, overrides: Partial<PlayerInGame> = {}): PlayerInGame {
  return {
    playerId: `p-${idx}`,
    name: `Player${idx + 1}`,
    avatarId: `char-${idx + 1}`,
    buzzerSoundId: 'bell',
    seatIndex: idx,
    podiumColor: ['#FF5A5F', '#00C2FF', '#FFD166', '#06D6A0'][idx] ?? '#00C2FF',
    score: 0,
    previousScore: 0,
    connected: true,
    isHost: idx === 0,
    streak: 0,
    maxStreak: 0,
    hasAnswered: false,
    answerOrder: null,
    lastPointsDelta: 0,
    correctCount: 0,
    totalAnswered: 0,
    avgResponseTimeMs: 0,
    rank: idx + 1,
    previousRank: idx + 1,
    pose: 'idle',
    activeEffects: [],
    ...overrides,
  };
}

function makeBaseSnapshot(overrides: Partial<GameStateSnapshot> = {}): GameStateSnapshot {
  return {
    gameId: 'g-1',
    phase: 'LOBBY',
    config: {
      rounds: [{ roundTypeId: 'pie-fight', questionCount: 5, timeLimitSec: 15 }],
      soloTestMode: false,
      selectedCategories: [],
    },
    availableRounds: [],
    roundIndex: 0,
    totalRounds: 1,
    currentRound: {
      id: 'pie-fight',
      name: "L'Entartage",
      shortDescription: 'Test',
      minPlayers: 2,
      maxPlayers: 8,
      defaultQuestionCount: 5,
      defaultTimeLimitSec: 15,
      hasActionPhase: true,
      supportsWager: false,
      skipThemeSelection: true,
      unlimitedUntilWinner: true,
    },
    roundState: null,
    actionPhase: null,
    themeSelection: null,
    currentRoundTheme: null,
    questionIndex: 0,
    currentQuestion: null,
    reveal: null,
    hostAudioCue: null,
    playerIntro: null,
    phaseStartedAt: 1000,
    phaseEndsAt: 16000,
    remainingMsWhenPaused: null,
    awards: [],
    hostPlayerId: 'p-0',
    hostControllerId: 'dev-0',
    hostPlayerName: 'Player1',
    audioReplayCounter: 0,
    nextTtsFilename: null,
    settings: {
      autoOpenQrOnLaunch: true,
      hostVolume: 0.6,
      musicVolume: 0.35,
      sfxVolume: 1,
      muted: false,
      playtestJournalEnabled: true,
    },
    connectedControllers: [],
    menuState: {
      activeView: 'HOME',
      focusIndex: 0,
      lobbyStep: 'SEATING',
      lobbyFocusIndex: 0,
      selectedPresetId: 'short',
      customRoundIds: ['point-builder', 'pie-fight'],
      qrModalOpen: false,
      settingsSavedAt: null,
      familyRevision: 0,
    },
    reigningChampion: null,
    players: [makePlayer(0), makePlayer(1), makePlayer(2), makePlayer(3)],
    hostControls: { paused: false, pausedBy: null, canSkip: true, canReplayAudio: false },
    connectedClients: { tv: 1, player: 4, admin: 0 },
    serverTimestamp: 1000,
    ...overrides,
  };
}

describe('stage3d live adapter', () => {
  it('renders 4 default desks when snapshot is null', () => {
    const tracker = new LiveStage3DTracker();
    const state = tracker.derive({
      snapshot: null,
      studioMood: 'default',
      isHostSpeaking: false,
      nowMs: 1000,
      elapsedSec: 1,
      reducedMotion: false,
    });
    expect(state.seats).toHaveLength(4);
    expect(state.cameraPreset).toBe('wide_establish');
  });

  it('never leaks reveal verdict during ANSWERING phase', () => {
    const tracker = new LiveStage3DTracker();
    const snap = makeBaseSnapshot({
      phase: 'ANSWERING',
      players: [makePlayer(0, { hasAnswered: true }), makePlayer(1, { hasAnswered: false })],
      currentQuestion: {
        id: 'q-1',
        category: 'Test',
        difficulty: 'easy',
        textScreen: 'Question ?',
        textTts: 'Question ?',
        choices: ['A', 'B', 'C', 'D'],
        ttsFilename: null,
        ttsDurationMs: null,
        questionNumber: 1,
        totalQuestionsInRound: 5,
      },
    });
    const state = tracker.derive({
      snapshot: snap,
      studioMood: 'default',
      isHostSpeaking: false,
      nowMs: 2000,
      elapsedSec: 2,
      reducedMotion: false,
    });
    expect(state.cameraPreset).toBe('question_wide');
    expect(state.seats.every((s) => s.revealVerdict === 'none')).toBe(true);
    expect(state.seats[0]?.buzzPressed).toBe(true);
    expect(state.seats[1]?.animState).toBe('thinking');
  });

  it('animates pie-throw trajectory on ACTION_PHASE and suppresses replay on late join', () => {
    const tracker = new LiveStage3DTracker();
    const resolvedSnap = makeBaseSnapshot({
      phase: 'ACTION_PHASE',
      phaseStartedAt: 5000,
      actionPhase: {
        kind: 'pie-throw',
        actorPlayerId: 'p-0',
        actorName: 'Player1',
        actorAvatarId: 'char-1',
        eligibleTargetIds: ['p-1', 'p-2', 'p-3'],
        promptTitle: 'LANCE TA TARTE !',
        promptSubtitle: 'Choisis',
        pointsAmount: 0,
        resolvedTargetId: 'p-2',
        resolvedTargetName: 'Player3',
        actualPointsDelta: 0,
        autoSelected: false,
      },
    });

    // Fresh arrival (nowMs = 5050, serverAge = 50ms) -> plays full animation
    const atStart = tracker.derive({
      snapshot: resolvedSnap,
      studioMood: 'clash',
      isHostSpeaking: false,
      nowMs: 5050,
      elapsedSec: 5,
      reducedMotion: false,
    });
    expect(atStart.cameraPreset).toBe('pie_track');
    expect(atStart.activePie?.isAiming).toBe(true);

    const midFlight = tracker.derive({
      snapshot: resolvedSnap,
      studioMood: 'clash',
      isHostSpeaking: false,
      nowMs: 5600,
      elapsedSec: 5.6,
      reducedMotion: false,
    });
    expect(midFlight.activePie?.isAiming).toBe(false);
    expect(midFlight.activePie?.impacted).toBe(false);
    expect(midFlight.activePie?.progress).toBeGreaterThan(0);

    // Late join on a new tracker (serverAge = 2400ms > 300ms) -> skips directly to impacted
    const lateTracker = new LiveStage3DTracker();
    const lateState = lateTracker.derive({
      snapshot: resolvedSnap,
      studioMood: 'clash',
      isHostSpeaking: false,
      nowMs: 7400,
      elapsedSec: 7.4,
      reducedMotion: false,
    });
    expect(lateState.activePie?.impacted).toBe(true);
    expect(lateState.activePie?.progress).toBe(1);
  });
});

function display(snapshot: GameStateSnapshot, tracker = new LiveStage3DTracker(), nowMs = 1000) {
  return tracker.derive({
    snapshot,
    studioMood: 'default',
    isHostSpeaking: false,
    nowMs,
    elapsedSec: nowMs / 1000,
    reducedMotion: false,
  });
}
describe('Réalisation TV', () => {
  it('cadre le joueur cité uniquement pendant la voix, puis revient au leader', () => {
    const s = makeBaseSnapshot({
      phase: 'SCOREBOARD',
      players: [makePlayer(1), makePlayer(0)],
      phaseEndsAt: 11000,
      serverTimestamp: 7900,
      stageSequence: { variant: 'change', durationMs: 10000, cueOffsetMs: 6500 },
      hostAudioCue: {
        id: 'test',
        lineId: 'test',
        targetPlayerId: 'p-1',
        mood: 'speaking',
        textScreen: 'Bravo !',
        totalDurationMs: 1200,
        clips: [{ url: '/test.mp3', durationMs: 1200, gapAfterMs: 0 }],
      },
    });
    expect(display(s).show).toMatchObject({ comment: true, focus: 1, hero: false });
    s.serverTimestamp = 9100;
    expect(display(s).show).toMatchObject({ comment: false, focus: 0, hero: true });
  });
  it('fige les compteurs en pause et évite le gros plan en cas d’égalité', () => {
    const a = makePlayer(0, { rank: 1, previousRank: 2, previousScore: 50, score: 300 }),
      b = makePlayer(1, { rank: 1, previousRank: 1 });
    const s = makeBaseSnapshot({
      phase: 'SCOREBOARD',
      players: [a, b],
      stageSequence: { variant: 'change', durationMs: 10000, cueOffsetMs: 0 },
      remainingMsWhenPaused: 8000,
    });
    s.hostControls.paused = true;
    expect(progressAt(s, 999999)).toBeCloseTo(0.2);
    expect(countedScore(a, 0.28)).toBe(175);
    expect(director([a, b], 0.8, false)).toMatchObject({ tied: true, hero: false, focus: -1 });
    b.rank = 2;
    expect(director([a, b], 0.5, true).focus).toBe(1);
    expect(director([a, b], 0.8, true)).toMatchObject({ hero: true, focus: 0 });
  });
  it('T01 — les deux mêmes avatars restent au bon siège quand le second passe devant', () => {
    const a = makePlayer(0, { rank: 2, previousRank: 1 });
    const b = makePlayer(1, { avatarId: a.avatarId, rank: 1, previousRank: 2 });
    const snapshot = makeBaseSnapshot({ players: [b, a] });
    expect(display(snapshot).seats.map((s) => [s.name, s.podiumColor, s.rank])).toEqual([
      [a.name, a.podiumColor, 2],
      [b.name, b.podiumColor, 1],
    ]);
    expect(rankRows(snapshot.players, false).map((p) => p.playerId)).toEqual([
      b.playerId,
      a.playerId,
    ]);
  });
  it('T02 — les formes et verdicts restent distincts sans couleur', () => {
    expect(
      [0, 1, 2, 3, null].map((choiceIndex) =>
        voteLabel({ choiceIndex, isCorrect: choiceIndex === 1 }, true),
      ),
    ).toEqual(['● ✕', '■ ✓', '▲ ✕', '◆ ✕', '— Silence']);
  });
  it('T03 — deux dépassements croisés gardent le joueur central immobile', () => {
    const players = [0, 1, 2].map((i) => makePlayer(i, { previousRank: i + 1, rank: 3 - i }));
    const before = rankRows(players, true),
      after = rankRows(players, false);
    expect(after.map((p) => before.indexOf(p) - after.indexOf(p))).toEqual([2, 0, -2]);
    expect(display(makeBaseSnapshot({ players: after })).seats.map((s) => s.playerId)).toEqual(
      players.map((p) => p.playerId),
    );
  });
  const action = {
    kind: 'pie-throw',
    actorPlayerId: 'p-0',
    actorName: 'Player1',
    actorAvatarId: 'char-1',
    eligibleTargetIds: ['p-7'],
    promptTitle: 'Tir',
    promptSubtitle: 'Cible',
    pointsAmount: 0,
    resolvedTargetId: 'p-7',
    resolvedTargetName: 'Player8',
    actualPointsDelta: 0,
    autoSelected: false,
  } as const;
  const players = Array.from({ length: 8 }, (_, i) => makePlayer(i));
  const atImpact = makeBaseSnapshot({
    phase: 'ACTION_PHASE',
    players,
    serverTimestamp: 2020,
    actionPhase: { ...action, eligibleTargetIds: ['p-7'] },
  });
  it('alterne entre le lanceur et son voisin puis joue impact en cas de retour', () => {
    const tracker = new LiveStage3DTracker(),
      targets = ['p-0', 'p-1'];
    const aiming = makeBaseSnapshot({
      phase: 'ACTION_PHASE',
      players: players.slice(0, 2),
      serverTimestamp: 1000,
      actionPhase: {
        ...action,
        eligibleTargetIds: targets,
        rouletteTargets: targets,
        rouletteStepMs: 450,
        rouletteStartedAtMs: 1000,
        resolvedTargetId: null,
        resolvedTargetName: null,
      },
    });
    expect(display(aiming, tracker, 1000).activePie?.targetSeatIndex).toBe(0);
    expect(display(aiming, tracker, 1450).activePie?.targetSeatIndex).toBe(1);
    const hit = makeBaseSnapshot({
      ...aiming,
      phaseStartedAt: 1900,
      serverTimestamp: 1900,
      actionPhase: {
        ...aiming.actionPhase!,
        resolvedTargetId: 'p-0',
        resolvedTargetName: 'Player1',
      },
    });
    display(hit, tracker, 1900);
    const frame = display(hit, tracker, 3000);
    expect(frame.seats[0]?.animState).toBe('impact');
    expect(frame.screenTitle).toBe('AUTO-ENTARTAGE !');
  });
  it('T05 — une TV reconnectée à l’impact ne recrée ni le vol ni la gerbe', () => {
    const tracker = new LiveStage3DTracker();
    for (const time of [100, 150, 500]) {
      const pie = display({ ...atImpact }, tracker, time).activePie;
      expect(pie?.impacted).toBe(true);
      expect(pie?.timeSinceImpactSec).toBeGreaterThan(0.8);
    }
  });
  it('T06 — débit réel et banque sans redémarrage sur duplication du snapshot', () => {
    const snap = makeBaseSnapshot({
      ...atImpact,
      serverTimestamp: 1000,
      players: players.map((p, i) => ({ ...p, lastPointsDelta: i === 7 ? -120 : 0 })),
      actionPhase: {
        ...action,
        kind: 'point-steal',
        eligibleTargetIds: ['p-7'],
        actualPointsDelta: 300,
      },
    });
    const tracker = new LiveStage3DTracker();
    expect(display(snap, tracker).transfer).toMatchObject({
      victim: 7,
      actor: 0,
      debit: 120,
      bank: 180,
      total: 300,
      progress: 0,
    });
    expect(display({ ...snap }, tracker, 1800).transfer?.progress).toBeCloseTo(0.5);
    expect(display({ ...snap }, tracker, 3000).transfer?.progress).toBe(1);
  });
  it('T09 — les cadrages larges et l’impact aux extrémités restent dans le cadre', () => {
    for (const count of [2, 3, 4, 5, 6, 7, 8]) {
      const seats = Array.from({ length: count }, (_, i) => getSeatArcTransform(i, count).position);
      const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.25, 60);
      const director = createCameraDirector(camera);
      const state = display(
        makeBaseSnapshot({ phase: 'ANSWERING', players: players.slice(0, count) }),
      );
      expect(state.seats).toHaveLength(count);
      const origin = new THREE.Vector3();
      const frame = () => {
        for (let i = 0; i < 80; i++) director.update(0.05, state, seats, origin, origin);
        camera.updateMatrixWorld();
      };
      frame();
      for (const seat of seats) expect(Math.abs(seat.clone().project(camera).x)).toBeLessThan(0.44);
      if (count === 8) {
        for (const index of [0, 7]) {
          state.cameraPreset = 'pie_track';
          state.activePie = {
            ...display(atImpact).activePie!,
            actorSeatIndex: 7 - index,
            targetSeatIndex: index,
          };
          frame();
          const point = seats[index]!.clone()
            .add(new THREE.Vector3(0, 1.28, -0.26))
            .project(camera);
          expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.65);
        }
      }
    }
  });
});

it('sépare les ex aequo au podium sans changer leur rang serveur', () => {
  const players = [
    makePlayer(0, { rank: 2 }),
    makePlayer(1, { rank: 2, correctCount: 2 }),
    makePlayer(2, { rank: 1 }),
    makePlayer(3, { rank: 2 }),
  ];
  const state = display(makeBaseSnapshot({ phase: 'PODIUM_FINAL', players }));
  expect(state.seats.map((s) => s.podiumSlot)).toEqual([3, 2, 1, 4]);
  expect(state.seats.map((s) => s.rank)).toEqual([2, 2, 1, 2]);
});

it('anime la passe en direct puis fait éclater la bombe sur le dernier siège', () => {
  const snapshot = makeBaseSnapshot({
    phase: 'ANSWERING',
    players: [makePlayer(0), makePlayer(1)],
    phaseStartedAt: 1000,
    serverTimestamp: 1000,
    roundState: {
      kind: 'pass-the-bomb',
      holderId: 'p-1',
      turnId: crypto.randomUUID(),
      lastFailed: false,
      changedAt: 1000,
      previousHolderId: 'p-0',
      exploded: false,
    },
  });
  const tracker = new LiveStage3DTracker();
  expect(display(snapshot, tracker, 1180).bomb).toMatchObject({ from: 0, to: 1, burst: null });
  snapshot.phase = 'REVEAL';
  if (snapshot.roundState?.kind === 'pass-the-bomb') snapshot.roundState.exploded = true;
  expect(display(snapshot, tracker, 1680).bomb?.burst).toBeGreaterThan(0);
  expect(display(snapshot, tracker, 1680).seats[1]?.animState).toBe('impact');
});

it('partage la palette du plateau dans le bon ordre', () => {
  expect(CHOICE_STYLES.map((c) => c.hex)).toEqual(['#3b82ff', '#ff9524', '#32e832', '#ffe629']);
});
it('ouvre les volets en 600 ms et descend sous le sol même avec un appui invalide', () => {
  expect(trapPose(0, NaN)).toEqual({ open: 0, y: 0.041, visible: true });
  expect(trapPose(2 / 3, 0).open).toBe(1);
  for (const y of [-100, Infinity, 100]) {
    expect(trapPose(1, y).y).toBeLessThan(-2.4);
    expect(trapPose(1, y).visible).toBe(false);
  }
});
