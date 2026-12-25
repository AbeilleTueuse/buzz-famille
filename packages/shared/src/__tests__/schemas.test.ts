import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ControllerDeviceSchema,
  ControllerIdentifyPayloadSchema,
  CreatePlayerInputSchema,
  DEFAULT_CHARACTERS,
  GameConfigSchema,
  GameStateSnapshotSchema,
  HostActionSchema,
  LobbyToggleSeatPayloadSchema,
  PlayerJoinPayloadSchema,
  PlayerProfileSchema,
  PlayerSelectThemePayloadSchema,
  RoundDefinitionSchema,
  SeedQuestionsFileSchema,
} from '../index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const seedQuestionsPath = path.resolve(currentDir, '../../../../data/seed_questions.json');

describe('@buzz/shared schemas', () => {
  it('validates a PlayerProfile, join payloads, and rejects empty player names', () => {
    const profile = PlayerProfileSchema.parse({
      id: 'p-1',
      name: 'Camille',
      avatarId: 'char-1',
      stats: {
        gamesPlayed: 3,
        wins: 1,
        correctAnswers: 24,
        totalAnswers: 30,
        avgResponseTimeMs: 2450,
        attacksSent: 2,
        attacksReceived: 1,
        categoryStats: {
          Sciences: { correct: 5, total: 6 },
        },
      },
      createdAt: '2026-12-22T20:00:00.000Z',
      updatedAt: '2026-12-22T20:00:00.000Z',
    });

    expect(profile.name).toBe('Camille');
    expect(profile.stats.categoryStats['Sciences']?.correct).toBe(5);
    expect(DEFAULT_CHARACTERS).toHaveLength(8);
    expect(() => CreatePlayerInputSchema.parse({ name: '   ' })).toThrow();
    expect(() => PlayerJoinPayloadSchema.parse({})).toThrow();
    expect(PlayerJoinPayloadSchema.parse({ name: 'Léa' }).name).toBe('Léa');
    expect(() => ControllerIdentifyPayloadSchema.parse({ deviceId: 'dev-1' })).toThrow();
    expect(ControllerIdentifyPayloadSchema.parse({ deviceId: 'dev-1', name: 'Tom' }).name).toBe(
      'Tom',
    );
    expect(
      ControllerDeviceSchema.parse({
        deviceId: 'dev-1',
        controllerNumber: 1,
        status: 'ready',
        isHost: true,
        label: 'Tom',
        color: '#FF5A5F',
        playerId: 'p-1',
        playerName: 'Tom',
        avatarId: 'char-1',
        connectedAt: Date.now(),
      }).isHost,
    ).toBe(true);
    expect(LobbyToggleSeatPayloadSchema.parse({ deviceId: 'dev-1', seated: true }).seated).toBe(
      true,
    );
    expect(HostActionSchema.parse('restart')).toBe('restart');
    expect(HostActionSchema.parse('quit')).toBe('quit');
    expect(PlayerSelectThemePayloadSchema.parse({ categoryIndex: 2 }).categoryIndex).toBe(2);
    expect(() => PlayerSelectThemePayloadSchema.parse({ categoryIndex: 4 })).toThrow();
  });

  it('validates RoundDefinition, GameConfig, and GameStateSnapshot', () => {
    const classicDef = RoundDefinitionSchema.parse({
      id: 'classic',
      name: 'Classique',
      shortDescription: 'Manche classique',
      minPlayers: 2,
      maxPlayers: 8,
      defaultQuestionCount: 5,
      defaultTimeLimitSec: 15,
      hasActionPhase: false,
      supportsWager: false,
    });

    const config = GameConfigSchema.parse({
      rounds: [{ roundTypeId: 'classic', questionCount: 5, timeLimitSec: 15 }],
      soloTestMode: false,
      selectedCategories: [],
    });

    const now = Date.now();
    const snapshot = GameStateSnapshotSchema.parse({
      gameId: null,
      phase: 'LOBBY',
      config,
      availableRounds: [classicDef],
      roundIndex: 0,
      totalRounds: 1,
      currentRound: null,
      themeSelection: null,
      currentRoundTheme: null,
      questionIndex: 0,
      currentQuestion: null,
      reveal: null,
      phaseStartedAt: now,
      phaseEndsAt: null,
      remainingMsWhenPaused: null,
      awards: [],
      hostPlayerId: null,
      hostControllerId: null,
      hostPlayerName: null,
      audioReplayCounter: 0,
      nextTtsFilename: null,
      settings: {
        autoOpenQrOnLaunch: true,
        hostVolume: 1,
        musicVolume: 0.4,
        sfxVolume: 0.85,
        muted: false,
      },
      connectedControllers: [],
      menuState: {
        activeView: 'HOME',
        focusIndex: 0,
        lobbyStep: 'SELECT_PRESET',
        lobbyFocusIndex: 0,
        selectedPresetId: 'short',
        customRoundIds: ['point-builder', 'pie-fight', 'final-countdown'],
        qrModalOpen: true,
        settingsSavedAt: null,
        familyRevision: 0,
      },
      reigningChampion: null,
      players: [],
      hostControls: {
        paused: false,
        pausedBy: null,
        canSkip: false,
        canReplayAudio: false,
      },
      connectedClients: { tv: 1, player: 2, admin: 0 },
      serverTimestamp: now,
    });

    expect(snapshot.phase).toBe('LOBBY');
    expect(snapshot.availableRounds[0]?.id).toBe('classic');
  });

  it('validates data/seed_questions.json (40 varied French questions)', () => {
    const raw = fs.readFileSync(seedQuestionsPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const questions = SeedQuestionsFileSchema.parse(parsed);

    expect(questions).toHaveLength(40);
    const uniqueIds = new Set(questions.map((q) => q.id));
    expect(uniqueIds.size).toBe(40);

    const categories = new Set(questions.map((q) => q.category));
    expect(categories.size).toBeGreaterThanOrEqual(7);

    for (const q of questions) {
      expect(q.choices).toHaveLength(4);
      expect(q.correct_index).toBeGreaterThanOrEqual(0);
      expect(q.correct_index).toBeLessThanOrEqual(3);
      expect(q.text_screen.trim().length).toBeGreaterThan(0);
      expect(q.text_tts.trim().length).toBeGreaterThan(0);
    }
  });
});
