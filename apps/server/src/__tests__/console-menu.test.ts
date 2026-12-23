import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { updateAppSettings } from '../db/settings.js';
import { GameEngine, GameEngineError } from '../engine/game-engine.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';

const CLIENTS = { tv: 1, player: 0, admin: 0 };

function createEngine(connection: DatabaseConnection, throttleMs = 120): GameEngine {
  return new GameEngine({
    db: connection.db,
    sqlite: connection.sqlite,
    roundRegistry: createDefaultRoundRegistry(),
    onStateChange: () => {},
    timings: {
      qrDisconnectGraceMs: 3000,
      menuNavThrottleMs: throttleMs,
    },
  });
}

describe('Console HOME_MENU, 2-mode controller, QR modal & TV-driven LOBBY', () => {
  let connection: DatabaseConnection;

  beforeEach(() => {
    vi.useFakeTimers();
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
    const seedPath = path.resolve(MONOREPO_ROOT, 'data/seed_questions.json');
    seedQuestions(connection.db, loadSeedQuestionsFromFile(seedPath));
  });

  afterEach(() => {
    vi.useRealTimers();
    connection.close();
  });

  it('distinguishes identifying vs ready controllers in QR modal and keeps modal open until explicit OK', () => {
    const engine = createEngine(connection);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('HOME_MENU');
    expect(snap.menuState.qrModalOpen).toBe(true);

    // Connecting without identifying sets status='identifying' and cannot close QR modal
    const c1 = engine.registerController('sock-1', { deviceId: 'dev-1' });
    expect(c1.controllerNumber).toBe(1);
    expect(c1.status).toBe('identifying');
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // Identifying transitions controller to 'ready' but modal MUST stay open
    const identified = engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Alice',
      avatarId: 'char-1',
    });
    expect(identified.status).toBe('ready');
    expect(identified.playerName).toBe('Alice');
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.menuState.qrModalOpen).toBe(true);

    // Explicit OK closes the modal once >= 1 controller is ready
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    engine.dispose();
  });

  it('allows duplicate avatars across controllers while blocking duplicate active playerId', () => {
    const engine = createEngine(connection);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.registerController('sock-2', { deviceId: 'dev-2' });

    const alice = engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Alice',
      avatarId: 'char-3',
    });
    // Bob picks the EXACT same avatar -> allowed!
    const bob = engine.identifyController('sock-2', {
      deviceId: 'dev-2',
      name: 'Bob',
      avatarId: 'char-3',
    });
    expect(alice.avatarId).toBe('char-3');
    expect(bob.avatarId).toBe('char-3');
    expect(alice.color).not.toBe(bob.color);

    // Trying to hijack Alice's active playerId from dev-2 -> rejected with PROFILE_IN_USE
    expect(() =>
      engine.identifyController('sock-2', {
        deviceId: 'dev-2',
        playerId: alice.playerId ?? undefined,
      }),
    ).toThrowError(GameEngineError);

    try {
      engine.identifyController('sock-2', {
        deviceId: 'dev-2',
        playerId: alice.playerId ?? undefined,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(GameEngineError);
      expect((error as GameEngineError).code).toBe('PROFILE_IN_USE');
    }

    // Deleting a connected ready profile must be refused
    expect(() => engine.deleteFamilyProfile(alice.playerId ?? '')).toThrowError(GameEngineError);

    engine.dispose();
  });

  it('does NOT open QR modal on launch or disconnect when autoOpenQrOnLaunch=false', () => {
    updateAppSettings(connection.db, { autoOpenQrOnLaunch: false });
    const engine = createEngine(connection);

    expect(engine.getPhase()).toBe('HOME_MENU');
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.handleDisconnect('sock-1');
    vi.advanceTimersByTime(4000);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    engine.dispose();
  });

  it('reopens QR modal after 3s grace delay when last controller disconnects in menus only', () => {
    const engine = createEngine(connection);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Solo' });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });

    engine.handleDisconnect('sock-1');
    vi.advanceTimersByTime(2500);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    vi.advanceTimersByTime(600);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // During active gameplay, disconnecting last controller must NEVER open QR modal
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.identifyController('sock-2', { deviceId: 'dev-2', name: 'Solo2' });
    engine.enterLobby({ deviceId: 'dev-2' });
    engine.joinPlayer('sock-2', { name: 'Solo2' });
    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'classic', questionCount: 2, timeLimitSec: 15 }],
        soloTestMode: true,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    expect(engine.getPhase()).toBe('ROUND_INTRO');

    engine.handleDisconnect('sock-2');
    vi.advanceTimersByTime(5000);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    engine.dispose();
  });

  it('handles 2-stage TV-driven LOBBY navigation (unseated OK -> seated menu -> leaveSeat -> back guard)', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Alice',
      avatarId: 'char-1',
    });
    engine.identifyController('sock-2', {
      deviceId: 'dev-2',
      name: 'Bob',
      avatarId: 'char-1',
    });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });
    engine.enterLobby({ deviceId: 'dev-1' });

    // Unseated arrows are ignored
    expect(engine.navigateMenu('down', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyFocusIndex).toBe(0);

    // Unseated OK mounts Alice onto a podium (duplicate avatar allowed)
    let seatedSessionPlayerId: string | null = null;
    vi.advanceTimersByTime(150);
    expect(
      engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' }, (session) => {
        seatedSessionPlayerId = session.playerId;
      }),
    ).toBe(true);
    expect(seatedSessionPlayerId).not.toBeNull();
    expect(engine.getSnapshot(CLIENTS).players).toHaveLength(1);

    // Unseated Bob pressing back must NOT kick Alice out of LOBBY
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-2', socketId: 'sock-2' })).toBe(false);
    expect(engine.getPhase()).toBe('LOBBY');

    // Seated Alice navigates down to leaveSeat (index 4) and leaves
    for (let i = 0; i < 4; i += 1) {
      vi.advanceTimersByTime(150);
      expect(engine.navigateMenu('down', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    }
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyFocusIndex).toBe(4);
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).players).toHaveLength(0);

    // Now that 0 players are seated, back returns cleanly to HOME_MENU
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.dispose();
  });

  it('supports synchronized HOME_MENU navigation with 120ms anti-spam and PODIUM_FINAL toggle', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Claire' });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });

    expect(engine.navigateMenu('down', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);
    expect(engine.navigateMenu('down', { deviceId: 'dev-1' })).toBe(false);

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.activeView).toBe('FAMILY');

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.activeView).toBe('HOME');

    // Quick solo match -> PODIUM_FINAL -> toggle Rejouer (0) / Menu principal (1)
    engine.enterLobby({ deviceId: 'dev-1' });
    engine.joinPlayer('sock-1', { name: 'Claire' });
    engine.updateConfig(
      {
        rounds: [{ roundTypeId: 'classic', questionCount: 1, timeLimitSec: 10 }],
        soloTestMode: true,
        selectedCategories: [],
      },
      true,
    );
    engine.startGame(true);
    engine.handleHostControl('skip', true); // QUESTION_READING
    engine.handleHostControl('skip', true); // ANSWERING
    engine.handleHostControl('skip', true); // REVEAL
    engine.handleHostControl('skip', true); // SCOREBOARD
    engine.handleHostControl('skip', true); // PODIUM_FINAL
    expect(engine.getPhase()).toBe('PODIUM_FINAL');

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('right', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.dispose();
  });
});
