import {
  DEFAULT_CHARACTERS,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type GameStateSnapshot,
  type PlayerProfile,
  type PlayerSessionPayload,
  type ServerToClientEvents,
} from '@buzz/shared';
import { io, type Socket } from 'socket.io-client';

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface BotInstance {
  deviceId: string;
  name: string;
  avatarId: string;
  socket: BotSocket;
  session: PlayerSessionPayload | null;
  answeredQuestionIds: Set<string>;
}

const SERVER_URL = process.env['SERVER_URL'] || 'http://127.0.0.1:3001';
const BOT_COUNT = Math.max(2, Math.min(8, Number.parseInt(process.env['BOT_COUNT'] ?? '4', 10) || 4));
const QUESTION_COUNT = Math.max(
  1,
  Math.min(10, Number.parseInt(process.env['QUESTIONS'] ?? '4', 10) || 4),
);
const TIME_LIMIT_SEC = Math.max(
  5,
  Math.min(20, Number.parseInt(process.env['TIME_LIMIT'] ?? '6', 10) || 6),
);
const TIMEOUT_MS = Number.parseInt(process.env['SIM_TIMEOUT_MS'] ?? '90000', 10) || 90_000;

const BOT_NAMES = ['BotMamie', 'BotRock', 'BotAstro', 'BotPirate', 'BotSavant', 'BotCatch', 'BotSherlock', 'BotChef'];

function waitForConnect(socket: BotSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.connected) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('Timeout connexion Socket.IO')), 8000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForSession(bot: BotInstance): Promise<PlayerSessionPayload> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout session pour ${bot.name}`)),
      8000,
    );
    bot.socket.once(SOCKET_EVENTS.PLAYER_SESSION, (session) => {
      clearTimeout(timer);
      bot.session = session;
      resolve(session);
    });
  });
}

async function run(): Promise<void> {
  console.log(
    `[sim:bots] Connexion de ${BOT_COUNT} bots sur ${SERVER_URL} (${QUESTION_COUNT} questions, ${TIME_LIMIT_SEC}s/question)...`,
  );

  const bots: BotInstance[] = [];
  let lastPhase = '';
  let resolved = false;

  const cleanup = (): void => {
    for (const bot of bots) {
      bot.socket.disconnect();
    }
  };

  try {
    for (let i = 0; i < BOT_COUNT; i += 1) {
      const deviceId = `sim-bot-device-${i + 1}`;
      const name = BOT_NAMES[i] ?? `Bot${i + 1}`;
      const avatarId = DEFAULT_CHARACTERS[i % DEFAULT_CHARACTERS.length]?.id ?? 'char-1';
      const socket: BotSocket = io(SERVER_URL, {
        transports: ['websocket', 'polling'],
        autoConnect: true,
      });
      await waitForConnect(socket);

      const bot: BotInstance = {
        deviceId,
        name,
        avatarId,
        socket,
        session: null,
        answeredQuestionIds: new Set(),
      };
      socket.on(SOCKET_EVENTS.SYSTEM_ERROR, (err) => {
        console.error(`[sim:bots][${name}] Erreur serveur (${err.code}): ${err.message}`);
      });

      socket.emit(SOCKET_EVENTS.CONTROLLER_REGISTER, { deviceId });
      socket.emit(SOCKET_EVENTS.CONTROLLER_IDENTIFY, { deviceId, name, avatarId });
      console.log(`[sim:bots] ${name} identifié (device=${deviceId}, avatar=${avatarId})`);
      bots.push(bot);
      // Laisse le 1er bot obtenir de façon déterministe le rôle d'hôte unique
      if (i === 0) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    const hostBot = bots[0];
    if (!hostBot) {
      throw new Error('Aucun bot hôte créé.');
    }

    await new Promise((r) => setTimeout(r, 200));

    // Fermeture explicite du modal QR par Retour puis entrée dans le LOBBY par l'hôte unique
    hostBot.socket.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
      direction: 'back',
      deviceId: hostBot.deviceId,
    });
    await new Promise((r) => setTimeout(r, 180));
    hostBot.socket.emit(SOCKET_EVENTS.MENU_SELECT_VIEW, {
      enterLobby: true,
      deviceId: hostBot.deviceId,
    });
    await new Promise((r) => setTimeout(r, 180));

    // Étape 1 du LOBBY : l'hôte choisit le type de partie (SELECT_PRESET -> SEATING)
    hostBot.socket.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
      direction: 'ok',
      deviceId: hostBot.deviceId,
    });
    await new Promise((r) => setTimeout(r, 180));

    // Étape 2 du LOBBY : l'hôte monte via OK ; les non-hôtes montent via LOBBY_TOGGLE_SEAT
    for (let i = 0; i < bots.length; i += 1) {
      const bot = bots[i];
      if (!bot) continue;
      const sessionPromise = waitForSession(bot);
      if (i === 0) {
        bot.socket.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
          direction: 'ok',
          deviceId: bot.deviceId,
        });
      } else {
        bot.socket.emit(SOCKET_EVENTS.LOBBY_TOGGLE_SEAT, {
          deviceId: bot.deviceId,
          seated: true,
        });
      }
      const session = await sessionPromise;
      console.log(
        `[sim:bots] ${bot.name} est monté sur le plateau (avatar=${session.avatarId}, host=${session.isHost})`,
      );
      await new Promise((r) => setTimeout(r, 180));
    }

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Simulation interrompue : PODIUM_FINAL non atteint après ${TIMEOUT_MS}ms.`));
      }, TIMEOUT_MS);
      const pickedThemeRounds = new Set<number>();

      const onState = (snapshot: GameStateSnapshot): void => {
        if (snapshot.phase !== lastPhase) {
          lastPhase = snapshot.phase;
          const qInfo = snapshot.currentQuestion
            ? ` (Q${snapshot.currentQuestion.questionNumber}/${snapshot.currentQuestion.totalQuestionsInRound})`
            : '';
          console.log(`[sim:bots] Phase -> ${snapshot.phase}${qInfo}`);
        }

        if (snapshot.phase === 'HOME_MENU') {
          if (snapshot.menuState.qrModalOpen) {
            hostBot.socket.emit(SOCKET_EVENTS.QR_TOGGLE, { open: false });
          }
          hostBot.socket.emit(SOCKET_EVENTS.MENU_SELECT_VIEW, { enterLobby: true });
          return;
        }

        if (
          snapshot.phase === 'THEME_SELECT' &&
          snapshot.themeSelection &&
          !snapshot.themeSelection.selectedCategory &&
          !pickedThemeRounds.has(snapshot.roundIndex)
        ) {
          const chooser = bots.find(
            (b) => b.session?.playerId === snapshot.themeSelection?.chooserPlayerId,
          );
          if (chooser) {
            pickedThemeRounds.add(snapshot.roundIndex);
            const categoryIndex = Math.floor(
              Math.random() * snapshot.themeSelection.categories.length,
            );
            setTimeout(() => {
              if (chooser.socket.connected) {
                console.log(
                  `[sim:bots] ${chooser.name} choisit le thème : ${snapshot.themeSelection?.categories[categoryIndex] ?? '?'}`,
                );
                chooser.socket.emit(SOCKET_EVENTS.PLAYER_SELECT_THEME, { categoryIndex });
              }
            }, 300);
          }
        }

        if (snapshot.phase === 'ANSWERING' && snapshot.currentQuestion) {
          const questionId = snapshot.currentQuestion.id;
          for (const bot of bots) {
            if (bot.answeredQuestionIds.has(questionId)) {
              continue;
            }
            bot.answeredQuestionIds.add(questionId);
            const delayMs = 250 + Math.floor(Math.random() * 1200);
            const choiceIndex = Math.floor(Math.random() * 4);
            setTimeout(() => {
              if (bot.socket.connected) {
                bot.socket.emit(SOCKET_EVENTS.PLAYER_ANSWER, { choiceIndex });
              }
            }, delayMs);
          }
        }

        if (snapshot.phase === 'PODIUM_FINAL' && !resolved) {
          resolved = true;
          clearTimeout(timeout);
          console.log('[sim:bots] === PODIUM FINAL ===');
          const ordered = [...snapshot.players].sort((a, b) => a.rank - b.rank);
          for (const p of ordered) {
            console.log(
              `  #${p.rank} ${p.name} — ${p.score} pts (${p.correctCount}/${p.totalAnswered} bonnes, moy. ${(p.avgResponseTimeMs / 1000).toFixed(2)}s)`,
            );
          }
          if (snapshot.awards.length > 0) {
            console.log('[sim:bots] Récompenses :');
            for (const award of snapshot.awards) {
              console.log(`  - ${award.title} : ${award.playerName} (${award.valueLabel})`);
            }
          }
          resolve();
        }
      };

      hostBot.socket.on(SOCKET_EVENTS.GAME_STATE, onState);

      setTimeout(() => {
        hostBot.socket.emit(SOCKET_EVENTS.LOBBY_UPDATE_CONFIG, {
          config: {
            rounds: [
              {
                roundTypeId: 'classic',
                questionCount: QUESTION_COUNT,
                timeLimitSec: TIME_LIMIT_SEC,
              },
            ],
            soloTestMode: false,
            selectedCategories: [],
          },
        });
      }, 150);

      setTimeout(() => {
        console.log('[sim:bots] Lancement de la partie par', hostBot.name);
        hostBot.socket.emit(SOCKET_EVENTS.GAME_START);
      }, 450);
    });

    const res = await fetch(`${SERVER_URL}/api/stats/leaderboard`);
    if (!res.ok) {
      throw new Error(`Impossible de lire /api/stats/leaderboard (${res.status})`);
    }
    const leaderboard = (await res.json()) as { players: PlayerProfile[] };
    const botNamesSet = new Set(bots.map((b) => b.name));
    const persistedBots = leaderboard.players.filter((p) => botNamesSet.has(p.name));
    console.log(
      `[sim:bots] Stats persistées vérifiées pour ${persistedBots.length}/${bots.length} bots.`,
    );

    cleanup();
    process.exit(0);
  } catch (error) {
    console.error('[sim:bots] Échec :', error);
    cleanup();
    process.exit(1);
  }
}

void run();
