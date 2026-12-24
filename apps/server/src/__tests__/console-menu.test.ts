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
      hostDisconnectGraceMs: 3000,
      menuNavThrottleMs: throttleMs,
    },
  });
}

describe('Console HOME_MENU, single-host remote, non-host waiting view & auto-failover', () => {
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

  it('assigns host automatically to the first ready controller and updates hostPlayerName live', () => {
    const engine = createEngine(connection);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControllerId).toBeNull();
    expect(snap.hostPlayerName).toBeNull();

    // Connecting without identifying does not assign host
    const c1 = engine.registerController('sock-1', { deviceId: 'dev-1' });
    expect(c1.isHost).toBe(false);
    expect(engine.getSnapshot(CLIENTS).hostControllerId).toBeNull();

    // dev-2 validates first -> dev-2 becomes host even though dev-1 connected earlier
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    const c2Ready = engine.identifyController('sock-2', {
      deviceId: 'dev-2',
      name: 'Alice',
      avatarId: 'char-1',
    });
    expect(c2Ready.isHost).toBe(true);

    const c1Ready = engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Bob',
      avatarId: 'char-2',
    });
    expect(c1Ready.isHost).toBe(false);

    snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControllerId).toBe('dev-2');
    expect(snap.hostPlayerName).toBe('Alice');
    expect(snap.connectedControllers.find((c) => c.deviceId === 'dev-2')?.isHost).toBe(true);
    expect(snap.connectedControllers.find((c) => c.deviceId === 'dev-1')?.isHost).toBe(false);

    // Host updates profile name -> hostPlayerName updates in real time
    engine.identifyController('sock-2', {
      deviceId: 'dev-2',
      name: 'Alicia',
      avatarId: 'char-4',
    });
    expect(engine.getSnapshot(CLIENTS).hostPlayerName).toBe('Alicia');

    engine.dispose();
  });

  it('distinguishes identifying vs ready controllers in QR modal and keeps modal open until explicit host Retour', () => {
    const engine = createEngine(connection);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.phase).toBe('HOME_MENU');
    expect(snap.menuState.qrModalOpen).toBe(true);

    // Connecting without identifying sets status='identifying' and cannot close QR modal
    const c1 = engine.registerController('sock-1', { deviceId: 'dev-1' });
    expect(c1.controllerNumber).toBe(1);
    expect(c1.status).toBe('identifying');
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // Identifying transitions controller to 'ready' (and host) but modal MUST stay open
    const identified = engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Alice',
      avatarId: 'char-1',
    });
    expect(identified.status).toBe('ready');
    expect(identified.isHost).toBe(true);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.menuState.qrModalOpen).toBe(true);

    // OK no longer closes the QR modal; Retour closes it
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    engine.dispose();
  });

  it('rejects menu/QR/settings commands from non-host controllers strictly on server', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Host' });
    engine.identifyController('sock-2', { deviceId: 'dev-2', name: 'Guest' });

    // Non-host cannot close QR modal
    expect(engine.navigateMenu('back', { deviceId: 'dev-2' })).toBe(false);
    engine.toggleQrModal(false, { deviceId: 'dev-2' });
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(true);

    // Host closes QR modal via Retour
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    // Non-host cannot move cursor, switch view, reopen QR, enter lobby, or change settings
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('down', { deviceId: 'dev-2' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(0);

    engine.selectMenuView({ view: 'SETTINGS' }, { deviceId: 'dev-2' });
    expect(engine.getSnapshot(CLIENTS).menuState.activeView).toBe('HOME');

    engine.selectMenuView({ enterLobby: true }, { deviceId: 'dev-2' });
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.toggleQrModal(true, { deviceId: 'dev-2' });
    expect(engine.getSnapshot(CLIENTS).menuState.qrModalOpen).toBe(false);

    expect(() =>
      engine.updateSettings({ autoOpenQrOnLaunch: false }, { deviceId: 'dev-2' }),
    ).toThrowError(GameEngineError);

    // Host still works normally
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('down', { deviceId: 'dev-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.focusIndex).toBe(1);

    engine.dispose();
  });

  it('allows non-host to join and leave podium via toggleLobbySeat without controlling lobby options', () => {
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
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyStep).toBe('SELECT_PRESET');

    // Before host picks a preset, players CANNOT mount podiums
    expect(() =>
      engine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: true }),
    ).toThrowError(GameEngineError);
    try {
      engine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: true });
    } catch (error) {
      expect((error as GameEngineError).code).toBe('PRESET_NOT_SELECTED');
    }

    // Host confirms default preset 'short' (Partie courte : 2 manches + Sprint Final, index 0) -> transitions to SEATING
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).menuState.selectedPresetId).toBe('short');
    expect(engine.getSnapshot(CLIENTS).config.rounds).toHaveLength(3);
    expect(engine.getSnapshot(CLIENTS).config.rounds.map((r) => r.roundTypeId)).toEqual([
      'point-builder',
      'pie-fight',
      'final-countdown',
    ]);
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyStep).toBe('SEATING');

    // Now non-host Bob joins podium via dedicated toggleLobbySeat (duplicate avatar allowed)
    const joinRes = engine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: true });
    expect(joinRes.seated).toBe(true);
    expect(joinRes.session?.isHost).toBe(false);
    expect(engine.getSnapshot(CLIENTS).players).toHaveLength(1);

    // Non-host Bob CANNOT navigate lobby menu, change config, or start game
    expect(engine.navigateMenu('down', { deviceId: 'dev-2', socketId: 'sock-2' })).toBe(false);
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyFocusIndex).toBe(0);
    expect(engine.isSocketHost('sock-2', 'dev-2')).toBe(false);
    expect(engine.isSocketHost('sock-1', 'dev-1')).toBe(true);
    expect(engine.navigateMenu('back', { deviceId: 'dev-2', socketId: 'sock-2' })).toBe(false);
    expect(engine.getPhase()).toBe('LOBBY');

    // Non-host Bob leaves podium via toggleLobbySeat
    const leaveRes = engine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: false });
    expect(leaveRes.seated).toBe(false);
    expect(engine.getSnapshot(CLIENTS).players).toHaveLength(0);

    // Host Alice mounts via OK; back steps down first, then returns to SELECT_PRESET, then HOME_MENU
    vi.advanceTimersByTime(150);
    let seatedHostPlayerId: string | null = null;
    expect(
      engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' }, (session) => {
        seatedHostPlayerId = session.playerId;
      }),
    ).toBe(true);
    expect(seatedHostPlayerId).not.toBeNull();
    expect(engine.getSnapshot(CLIENTS).players[0]?.isHost).toBe(true);

    // 1st back -> Alice steps down from podium, stays in SEATING
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getSnapshot(CLIENTS).players).toHaveLength(0);
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyStep).toBe('SEATING');

    // 2nd back -> returns to SELECT_PRESET
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getPhase()).toBe('LOBBY');
    expect(engine.getSnapshot(CLIENTS).menuState.lobbyStep).toBe('SELECT_PRESET');

    // 3rd back -> returns to HOME_MENU
    vi.advanceTimersByTime(150);
    expect(engine.navigateMenu('back', { deviceId: 'dev-1', socketId: 'sock-1' })).toBe(true);
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.dispose();
  });

  it('transfers host automatically after 3s grace delay on disconnect and clears when empty', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Alice' });
    vi.advanceTimersByTime(50);
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.identifyController('sock-2', { deviceId: 'dev-2', name: 'Bob' });
    vi.advanceTimersByTime(50);
    engine.registerController('sock-3', { deviceId: 'dev-3' });
    engine.identifyController('sock-3', { deviceId: 'dev-3', name: 'Claire' });

    expect(engine.getSnapshot(CLIENTS).hostControllerId).toBe('dev-1');

    // Host disconnects -> still Alice during the 3s grace period
    engine.handleDisconnect('sock-1');
    vi.advanceTimersByTime(2500);
    expect(engine.getSnapshot(CLIENTS).hostControllerId).toBe('dev-1');

    // After 3s -> promotes oldest remaining ready controller (Bob / dev-2)
    vi.advanceTimersByTime(600);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControllerId).toBe('dev-2');
    expect(snap.hostPlayerName).toBe('Bob');
    expect(snap.connectedControllers.find((c) => c.deviceId === 'dev-2')?.isHost).toBe(true);

    // Bob reconnects within grace after dropping -> keeps host role
    engine.handleDisconnect('sock-2');
    vi.advanceTimersByTime(1000);
    engine.registerController('sock-2-new', { deviceId: 'dev-2' });
    engine.identifyController('sock-2-new', { deviceId: 'dev-2', name: 'Bob' });
    vi.advanceTimersByTime(3000);
    expect(engine.getSnapshot(CLIENTS).hostControllerId).toBe('dev-2');

    // Disconnect Bob and Claire -> hostControllerId returns to null after grace
    engine.handleDisconnect('sock-2-new');
    engine.handleDisconnect('sock-3');
    vi.advanceTimersByTime(3100);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControllerId).toBeNull();
    expect(snap.hostPlayerName).toBeNull();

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
    const bob = engine.identifyController('sock-2', {
      deviceId: 'dev-2',
      name: 'Bob',
      avatarId: 'char-3',
    });
    expect(alice.avatarId).toBe('char-3');
    expect(bob.avatarId).toBe('char-3');
    expect(alice.color).not.toBe(bob.color);

    expect(() =>
      engine.identifyController('sock-2', {
        deviceId: 'dev-2',
        playerId: alice.playerId ?? undefined,
      }),
    ).toThrowError(GameEngineError);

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
    engine.handleHostControl('skip', true); // THEME_SELECT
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

  it('allows any player in an active match to pause, resume, restart, and quit via universal menu', () => {
    const engine = createEngine(connection, 120);
    engine.registerController('sock-1', { deviceId: 'dev-1' });
    engine.registerController('sock-2', { deviceId: 'dev-2' });
    engine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Alice' });
    engine.identifyController('sock-2', { deviceId: 'dev-2', name: 'Bob' });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });
    engine.enterLobby({ deviceId: 'dev-1' });
    engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' }); // SELECT_PRESET -> SEATING
    engine.toggleLobbySeat('sock-1', { deviceId: 'dev-1', seated: true });
    engine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: true });
    engine.startGame(true);
    engine.handleHostControl('skip', true); // THEME_SELECT
    engine.handleHostControl('skip', true); // QUESTION_READING
    engine.handleHostControl('skip', true); // ANSWERING

    // Non-host Bob is authorized during active match
    expect(engine.isPlayerInActiveMatch('sock-2', 'dev-2')).toBe(true);
    const bobName = engine.getActorDisplayName('sock-2', 'dev-2');
    expect(bobName).toBe('Bob');

    engine.handleHostControl('pause', true, bobName);
    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControls.paused).toBe(true);
    expect(snap.hostControls.pausedBy).toBe('Bob');

    engine.handleHostControl('resume', true, bobName);
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.hostControls.paused).toBe(false);
    expect(snap.hostControls.pausedBy).toBeNull();

    engine.handleHostControl('restart', true, bobName);
    expect(engine.getPhase()).toBe('LOBBY');

    // Back in LOBBY, non-host is no longer in active match
    expect(engine.isPlayerInActiveMatch('sock-2', 'dev-2')).toBe(false);

    // Start again and test quit -> HOME_MENU
    engine.startGame(true);
    engine.handleHostControl('quit', true, bobName);
    expect(engine.getPhase()).toBe('HOME_MENU');

    engine.dispose();
  });

  it('supports CUSTOM_ROUNDS selection via remote and TV payloads (keeping Sprint Final last)', () => {
    const engine = createEngine(connection);
    engine.identifyController('sock-1', {
      deviceId: 'dev-1',
      name: 'Alice',
      avatarId: 'char-1',
    });
    engine.toggleQrModal(false, { deviceId: 'dev-1' });
    engine.enterLobby({ deviceId: 'dev-1' });

    // Navigue vers "Partie personnalisée" (index 2: short=0, long=1, custom=2)
    engine.navigateMenu('down', { deviceId: 'dev-1', socketId: 'sock-1' });
    vi.advanceTimersByTime(150);
    engine.navigateMenu('down', { deviceId: 'dev-1', socketId: 'sock-1' });
    vi.advanceTimersByTime(150);
    engine.navigateMenu('ok', { deviceId: 'dev-1', socketId: 'sock-1' });

    let snap = engine.getSnapshot(CLIENTS);
    expect(snap.menuState.lobbyStep).toBe('CUSTOM_ROUNDS');
    expect(snap.menuState.selectedPresetId).toBe('custom');
    expect(snap.menuState.customRoundIds).toEqual([
      'point-builder',
      'pie-fight',
      'final-countdown',
    ]);

    // Ajoute point-stealer via payload TV -> Sprint Final reste en dernier
    engine.selectMenuView({ toggleCustomRound: 'point-stealer' }, { isTv: true });
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.menuState.customRoundIds).toEqual([
      'point-builder',
      'pie-fight',
      'point-stealer',
      'final-countdown',
    ]);

    // Retire point-builder
    engine.selectMenuView({ toggleCustomRound: 'point-builder' }, { isTv: true });
    expect(engine.getSnapshot(CLIENTS).menuState.customRoundIds).toEqual([
      'pie-fight',
      'point-stealer',
      'final-countdown',
    ]);

    // Valide -> passe en SEATING avec les manches choisies
    engine.selectMenuView({ confirmCustomRounds: true }, { isTv: true });
    snap = engine.getSnapshot(CLIENTS);
    expect(snap.menuState.lobbyStep).toBe('SEATING');
    expect(snap.config.rounds.map((r) => r.roundTypeId)).toEqual([
      'pie-fight',
      'point-stealer',
      'final-countdown',
    ]);

    engine.dispose();
  });
});
