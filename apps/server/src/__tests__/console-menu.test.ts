import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { updateAppSettings } from '../db/settings.js';
import { GameEngine } from '../engine/game-engine.js';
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

describe('Console HOME_MENU, QR pairing modal & controller navigation', () => {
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

  it('auto-opens QR modal when autoOpenQrOnLaunch=true and keeps it open after 1st controller connects', () => {
    const engine = createEngine(connection);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('HOME_MENU');
    expect(snap.menuState.qrModalOpen).toBe(true);

    // Cannot close via controller OK when 0 controllers are connected
    const closedEmpty = engine.navigateMenu('ok', { deviceId: 'ghost' });
    expect(closedEmpty).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // 1st controller connects -> modal MUST stay open
    const c1 = engine.registerController('sock-1', { deviceId: 'dev-1' });
    expect(c1.controllerNumber).toBe(1);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.connectedControllers).toHaveLength(1);
    expect(snap.menuState.qrModalOpen).toBe(true);

    // Explicit OK closes the modal
    vi.advanceTimersByTime(150);
    const closed = engine.navigateMenu('ok', { deviceId: 'dev-1' });
    expect(closed).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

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
    engine.toggleQrModal(false, { deviceId: 'dev-1' });
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    // Disconnect last controller -> stays closed during 3s grace period
    engine.handleDisconnect('sock-1');
    vi.advanceTimersByTime(2500);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    // After 3s -> reopens automatically
    vi.advanceTimersByTime(600);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // During active gameplay, disconnecting last controller must NEVER open QR modal
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.enterLobby({ deviceId: 'dev-2' });
    engine.joinPlayer('sock-2', { name: 'Solo' });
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

  it('supports synchronized menu navigation with 120ms anti-spam and HOME_MENU -> LOBBY -> HOME_MENU', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });

    // Move down once -> focusIndex 1 (family)
    expect(engine.navigateMenu('down', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);
    expect(engine.getSnapshot(CLIENTS).menuState.lastActor?.deviceId).toBe('dev-1');

    // Immediate duplicate inside 120ms throttle is ignored
    expect(engine.navigateMenu('down', { deviceId: 'dev-1' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);

    // After throttle -> enter FAMILY, then back to HOME
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.activeView).toBe('FAMILY');

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.activeView).toBe('HOME');
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);

    // Navigate up to play (0) and enter LOBBY, then back to HOME_MENU
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('up', { deviceId: 'dev-1' })).toBe(true);
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getPhase()).toBe('LOBBY');

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.dispose();
  });
});
