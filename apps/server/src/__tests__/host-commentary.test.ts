import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getCharacterGender,
  type HostLinesCatalog,
  type HostNameTone,
  type PlayerProfile,
} from '@buzz/shared';
import { describe, expect, it, vi } from 'vitest';
import { MONOREPO_ROOT } from '../config.js';
import { createDatabase, runMigrations } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { GameEngine } from '../engine/game-engine.js';
import {
  classifyPlayerIntroArchetype,
  HostCommentaryDirector,
  type HostAudioLookup,
} from '../engine/host-commentary.js';
import { createDefaultRoundRegistry } from '../rounds/registry.js';
import {
  HostAudioLibrary,
  loadHostLinesCatalog,
  normalizeNameSlug,
  type ResolvedAudioClip,
} from '../tts/host-tts.js';

const CATALOG_PATH = path.resolve(MONOREPO_ROOT, 'data', 'host_lines.json');

function makeProfile(overrides: Partial<PlayerProfile['stats']> = {}, name = 'Alice'): PlayerProfile {
  return {
    id: `p-${name.toLowerCase()}`,
    name,
    avatarId: 'char-1',
    stats: {
      gamesPlayed: 0,
      wins: 0,
      correctAnswers: 0,
      totalAnswers: 0,
      avgResponseTimeMs: 0,
      attacksSent: 0,
      attacksReceived: 0,
      categoryStats: {},
      ...overrides,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function createFakeLookup(
  catalog: HostLinesCatalog,
  availableNames: ReadonlySet<string> = new Set(),
): HostAudioLookup {
  return {
    getCatalog: () => catalog,
    getLineClip: (lineId: string): ResolvedAudioClip => ({
      url: `/audio/tts/host/${lineId}.mp3`,
      durationMs: 3200,
    }),
    getNameClip: (playerName: string, tone: HostNameTone): ResolvedAudioClip | null => {
      if (!availableNames.has(playerName.toLowerCase())) {
        return null;
      }
      return {
        url: `/audio/tts/names/${normalizeNameSlug(playerName)}_${tone}.mp3`,
        durationMs: 850,
      };
    },
  };
}

describe('HostLinesCatalog & HostCommentaryDirector', () => {
  it('valide data/host_lines.json avec IDs uniques et les 10 grandes catégories', () => {
    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    expect(catalog.lines.length).toBeGreaterThanOrEqual(280);

    const uniqueIds = new Set(catalog.lines.map((l) => l.id));
    expect(uniqueIds.size).toBe(catalog.lines.length);

    const contexts = new Set(catalog.lines.map((l) => l.context));
    for (const expected of [
      'game.welcome',
      'intro.reigning_champion',
      'intro.rookie',
      'intro.frequent_loser',
      'intro.low_accuracy',
      'intro.slow_poke',
      'theme.animaux',
      'theme.archeologie',
      'theme.arts',
      'theme.bd',
      'theme.cinema',
      'theme.culture-generale',
      'theme.gastronomie',
      'theme.geographie',
      'theme.histoire',
      'theme.informatique',
      'theme.generic',
    ]) {
      expect(contexts.has(expected), `Contexte manquant: ${expected}`).toBe(true);
    }
  });

  it('résout correctement les grandes catégories vers le contexte theme.*', () => {
    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    const director = new HostCommentaryDirector(createFakeLookup(catalog));

    expect(director.resolveThemeContext('Animaux')).toBe('theme.animaux');
    expect(director.resolveThemeContext('Culture générale')).toBe('theme.culture-generale');
    expect(director.resolveThemeContext('Géographie')).toBe('theme.geographie');
    expect(director.resolveThemeContext('Archéologie')).toBe('theme.archeologie');
    expect(director.resolveThemeContext('Catégorie Inconnue')).toBe('theme.generic');
    expect(director.resolveThemeContext(null)).toBe('theme.generic');
  });

  it('enchaîne [prénom] + [réplique] quand le clip prénom existe et bascule sans prénom sinon', () => {
    const catalog = loadHostLinesCatalog(CATALOG_PATH);

    const withName = new HostCommentaryDirector(
      createFakeLookup(catalog, new Set(['baptiste'])),
    );
    const cueNamed = withName.pickCue('intro.reigning_champion', {
      id: 'p-1',
      name: 'Baptiste',
    });
    expect(cueNamed).not.toBeNull();
    expect(cueNamed?.clips.length).toBe(2);
    expect(cueNamed?.clips.some((c) => c.url.includes('/audio/tts/names/baptiste_'))).toBe(true);
    expect(cueNamed?.totalDurationMs).toBeGreaterThan(4000);

    const withoutName = new HostCommentaryDirector(createFakeLookup(catalog, new Set()));
    const cueGeneric = withoutName.pickCue('intro.reigning_champion', {
      id: 'p-2',
      name: 'Inconnu',
    });
    expect(cueGeneric).not.toBeNull();
    expect(cueGeneric?.clips.length).toBe(1);
    expect(cueGeneric?.clips[0]?.url).toContain('/audio/tts/host/');
  });

  it('applique le shuffle-bag sans répétition avant épuisement du pool', () => {
    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    const director = new HostCommentaryDirector(createFakeLookup(catalog));

    const welcomeCount = catalog.lines.filter((l) => l.context === 'game.welcome').length;
    const seen = new Set<string>();
    for (let i = 0; i < welcomeCount; i += 1) {
      const cue = director.buildWelcomeCue();
      expect(cue).not.toBeNull();
      seen.add(cue!.lineId);
    }
    expect(seen.size).toBe(welcomeCount);
  });

  it('classe les archétypes de présentation selon les statistiques joueur', () => {
    expect(
      classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 5, wins: 3 }), true).context,
    ).toBe('intro.reigning_champion');
    expect(classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 0 }), false).context).toBe(
      'intro.rookie',
    );
    expect(
      classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 5, wins: 0 }), false).context,
    ).toBe('intro.frequent_loser');
    expect(
      classifyPlayerIntroArchetype(
        makeProfile({ gamesPlayed: 2, wins: 1, totalAnswers: 20, correctAnswers: 6 }),
        false,
      ).context,
    ).toBe('intro.low_accuracy');
    expect(
      classifyPlayerIntroArchetype(
        makeProfile({ gamesPlayed: 2, wins: 1, totalAnswers: 20, correctAnswers: 16 }),
        false,
      ).context,
    ).toBe('intro.sharpshooter');
    expect(
      classifyPlayerIntroArchetype(
        makeProfile({
          gamesPlayed: 2,
          wins: 1,
          totalAnswers: 10,
          correctAnswers: 6,
          avgResponseTimeMs: 8500,
        }),
        false,
      ).context,
    ).toBe('intro.slow_poke');
  });

  it('ne déclenche jamais reveal.new_leader quand tout le monde a faux (0 bonne réponse)', () => {
    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    const director = new HostCommentaryDirector(createFakeLookup(catalog, new Set(['alice'])));

    const cue = director.buildRevealCue({
      totalPlayers: 3,
      correctCount: 0,
      isNewLeader: true,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: null,
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 10,
      seed: 1,
    });
    expect(cue).not.toBeNull();
    expect(cue?.lineId.startsWith('reveal-zero-')).toBe(true);
  });

  it('filtre les répliques selon le genre du personnage (m / f / any)', () => {
    expect(getCharacterGender('char-1')).toBe('m');
    expect(getCharacterGender('char-2')).toBe('m');
    expect(getCharacterGender('char-3')).toBe('m');
    expect(getCharacterGender('char-4')).toBe('m');
    expect(getCharacterGender('unknown')).toBe('any');
    expect(getCharacterGender(null)).toBe('any');

    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    const directorF = new HostCommentaryDirector(createFakeLookup(catalog, new Set(['marie'])));
    for (let i = 0; i < 30; i += 1) {
      const cue = directorF.pickCue('intro.reigning_champion', {
        id: 'p-f',
        name: 'Marie',
        gender: 'f',
      });
      const entry = catalog.lines.find((l) => l.id === cue?.lineId);
      expect(entry).toBeDefined();
      expect(entry?.gender).not.toBe('m');
    }

    const directorM = new HostCommentaryDirector(createFakeLookup(catalog, new Set(['paul'])));
    for (let i = 0; i < 30; i += 1) {
      const cue = directorM.pickCue('intro.reigning_champion', {
        id: 'p-m',
        name: 'Paul',
        gender: 'm',
      });
      const entry = catalog.lines.find((l) => l.id === cue?.lineId);
      expect(entry).toBeDefined();
      expect(entry?.gender).not.toBe('f');
    }

    const directorAny = new HostCommentaryDirector(createFakeLookup(catalog, new Set(['alex'])));
    for (let i = 0; i < 20; i += 1) {
      const cue = directorAny.pickCue('intro.reigning_champion', {
        id: 'p-a',
        name: 'Alex',
      });
      const entry = catalog.lines.find((l) => l.id === cue?.lineId);
      expect(entry).toBeDefined();
      expect(entry?.gender ?? 'any').toBe('any');
    }
  });

  it('féminise les libellés d’archétypes quand le genre est f', () => {
    expect(
      classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 5, wins: 3 }), true, 'f')
        .archetypeLabel,
    ).toBe('Championne en titre');
    expect(
      classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 5, wins: 3 }), true, 'm')
        .archetypeLabel,
    ).toBe('Champion en titre');
    expect(
      classifyPlayerIntroArchetype(makeProfile({ gamesPlayed: 5, wins: 0 }), false, 'f')
        .archetypeLabel,
    ).toBe('Abonnée au bas du tableau');
    expect(
      classifyPlayerIntroArchetype(
        makeProfile({ gamesPlayed: 4, wins: 1, attacksSent: 6, attacksReceived: 1 }),
        false,
        'f',
      ).archetypeLabel,
    ).toBe('Reine des coups bas');
  });
});

describe('HostAudioLibrary — synthèse prénoms en temps réel', () => {
  it('génère et met en cache les 3 tons d’un prénom sans dupliquer les appels', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-host-tts-'));
    try {
      const synthesizeFn = vi.fn(async () => ({
        wavBuffer: Buffer.from('RIFF0000WAVEfmt '),
        promptTokens: 10,
        outputTokens: 20,
      }));
      const convertWavToMp3Fn = vi.fn(async (_wav: Buffer, outPath: string) => {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, Buffer.from('FAKE_MP3'));
      });
      const probeDurationMsFn = vi.fn(async () => 920);

      const lib = new HostAudioLibrary({
        ttsStorageDir: tmpDir,
        catalogPath: CATALOG_PATH,
        delayBetweenNameCallsMs: 0,
        synthesizeFn,
        convertWavToMp3Fn,
        probeDurationMsFn,
      });

      await Promise.all([
        lib.ensurePlayerNameTts('Élodie'),
        lib.ensurePlayerNameTts('Élodie'),
      ]);

      expect(synthesizeFn).toHaveBeenCalledTimes(3);
      expect(lib.hasAllNameClips('Élodie')).toBe(true);
      expect(lib.getNameClip('Élodie', 'hype')).toEqual({
        url: '/audio/tts/names/elodie_hype.mp3',
        durationMs: 920,
      });

      // Deuxième appel : 100 % en cache, zéro appel API
      await lib.ensurePlayerNameTts('Élodie');
      expect(synthesizeFn).toHaveBeenCalledTimes(3);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('GameEngine — phase PLAYER_INTRO et transitions synchronisées', () => {
  it('présente l’accueil puis tous les joueurs un par un avant ROUND_INTRO', () => {
    const conn = createDatabase(':memory:');
    runMigrations(conn.db);
    const seedPath = path.resolve(MONOREPO_ROOT, 'data', 'seed_questions.json');
    seedQuestions(conn.db, loadSeedQuestionsFromFile(seedPath));

    const catalog = loadHostLinesCatalog(CATALOG_PATH);
    const director = new HostCommentaryDirector(
      createFakeLookup(catalog, new Set(['alice', 'bob'])),
    );
    const engine = new GameEngine({
      db: conn.db,
      sqlite: conn.sqlite,
      roundRegistry: createDefaultRoundRegistry(),
      onStateChange: () => {},
      hostCommentary: director,
      enablePlayerIntro: true,
    });

    try {
      engine.registerController('s1', { deviceId: 'd1' });
      engine.identifyController('s1', { deviceId: 'd1', name: 'Alice', avatarId: 'char-1' });
      engine.registerController('s2', { deviceId: 'd2' });
      engine.identifyController('s2', { deviceId: 'd2', name: 'Bob', avatarId: 'char-2' });
      engine.enterLobby({ deviceId: 'd1', socketId: 's1' });
      engine.navigateMenu('ok', { deviceId: 'd1', socketId: 's1' });
      engine.toggleLobbySeat('s1', { deviceId: 'd1', seated: true });
      engine.toggleLobbySeat('s2', { deviceId: 'd2', seated: true });

      engine.startGame(true);

      // Étape 0 : Accueil
      let snap = engine.getSnapshot({ tv: 1, player: 2, admin: 0 });
      expect(snap.phase).toBe('PLAYER_INTRO');
      expect(snap.playerIntro?.stepIndex).toBe(0);
      expect(snap.playerIntro?.totalSteps).toBe(3);
      expect(snap.hostAudioCue).not.toBeNull();

      // Étape 1 : Joueur 1 (Alice)
      engine.handleHostControl('skip', true);
      snap = engine.getSnapshot({ tv: 1, player: 2, admin: 0 });
      expect(snap.phase).toBe('PLAYER_INTRO');
      expect(snap.playerIntro?.stepIndex).toBe(1);
      expect(snap.playerIntro?.currentPlayerName).toBe('Alice');
      expect(snap.hostAudioCue?.clips.length).toBe(2);

      // Étape 2 : Joueur 2 (Bob)
      engine.handleHostControl('skip', true);
      snap = engine.getSnapshot({ tv: 1, player: 2, admin: 0 });
      expect(snap.phase).toBe('PLAYER_INTRO');
      expect(snap.playerIntro?.stepIndex).toBe(2);
      expect(snap.playerIntro?.currentPlayerName).toBe('Bob');

      // Étape suivante : ROUND_INTRO
      engine.handleHostControl('skip', true);
      snap = engine.getSnapshot({ tv: 1, player: 2, admin: 0 });
      expect(snap.phase).toBe('ROUND_INTRO');
      expect(snap.playerIntro).toBeNull();
    } finally {
      engine.dispose();
      conn.close();
    }
  });
});
