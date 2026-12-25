import {
  DEFAULT_CHARACTERS,
  MAX_PLAYERS,
  WAGER_AMOUNTS,
  RoundTypeIdSchema,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type GameStateSnapshot,
  type PlayerProfile,
  type PlayerSessionPayload,
  type RoundTypeId,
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
  playerId: string | null;
  answeredQuestionIds: Set<string>;
}

const SERVER_URL = process.env['SERVER_URL'] || 'http://127.0.0.1:3001';
const BOT_COUNT = Math.max(
  1,
  Math.min(8, Number.parseInt(process.env['BOT_COUNT'] ?? '4', 10) || 4),
);
const QUESTION_COUNT = Math.max(
  1,
  Math.min(10, Number.parseInt(process.env['QUESTIONS'] ?? '4', 10) || 4),
);
const TIME_LIMIT_SEC = Math.max(
  5,
  Math.min(20, Number.parseInt(process.env['TIME_LIMIT'] ?? '6', 10) || 6),
);
const TIMEOUT_MS = Number.parseInt(process.env['SIM_TIMEOUT_MS'] ?? '90000', 10) || 90_000;
const RAW_ROUNDS = (process.env['ROUNDS'] ?? '').trim();
const SIM_ROUNDS: RoundTypeId[] = (() => {
  if (!RAW_ROUNDS) {
    return ['classic'];
  }
  const parsed: RoundTypeId[] = [];
  for (const part of RAW_ROUNDS.split(',')) {
    const trimmed = part.trim();
    const res = RoundTypeIdSchema.safeParse(trimmed);
    if (res.success) {
      parsed.push(res.data);
    } else if (trimmed.length > 0) {
      console.warn(`[sim:bots] Manche ignorée (inconnue) : ${trimmed}`);
    }
  }
  return parsed.length > 0 ? parsed : ['classic'];
})();

const BOT_NAMES = [
  'BotMamie',
  'BotRock',
  'BotAstro',
  'BotPirate',
  'BotSavant',
  'BotCatch',
  'BotSherlock',
  'BotChef',
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function resolveBotPlayerId(bot: BotInstance, snapshot: GameStateSnapshot): string | null {
  if (bot.session?.playerId) {
    return bot.session.playerId;
  }
  const ctrl = snapshot.connectedControllers.find((c) => c.deviceId === bot.deviceId);
  if (ctrl?.playerId) {
    bot.playerId = ctrl.playerId;
    return ctrl.playerId;
  }
  return bot.playerId;
}

function isBotEliminatedInRound(playerId: string, snapshot: GameStateSnapshot): boolean {
  if (snapshot.roundState?.kind === 'final-countdown') {
    const tower = snapshot.roundState.towers.find((t) => t.playerId === playerId);
    return tower?.status === 'eliminated';
  }
  if (snapshot.roundState?.kind === 'pie-fight') {
    const piePlayer = snapshot.roundState.players.find((p) => p.playerId === playerId);
    return piePlayer?.status === 'eliminated';
  }
  return false;
}

function waitForSnapshot(
  socket: BotSocket,
  predicate: (snap: GameStateSnapshot) => boolean,
  label: string,
  timeoutMs = 10_000,
): Promise<GameStateSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(SOCKET_EVENTS.GAME_STATE, handler);
      reject(new Error(`Timeout attente snapshot : ${label}`));
    }, timeoutMs);
    const handler = (snap: GameStateSnapshot): void => {
      if (predicate(snap)) {
        clearTimeout(timer);
        socket.off(SOCKET_EVENTS.GAME_STATE, handler);
        resolve(snap);
      }
    };
    socket.on(SOCKET_EVENTS.GAME_STATE, handler);
  });
}

async function run(): Promise<void> {
  console.log(`[sim:bots] Connexion de ${BOT_COUNT} bot(s) sur ${SERVER_URL}...`);

  const bots: BotInstance[] = [];
  const botDeviceIds = new Set<string>();
  let latestSnapshot: GameStateSnapshot | null = null;
  let lastPhase = '';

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
        playerId: null,
        answeredQuestionIds: new Set(),
      };

      socket.on(SOCKET_EVENTS.PLAYER_SESSION, (session) => {
        bot.session = session;
        bot.playerId = session.playerId;
      });
      socket.on(SOCKET_EVENTS.GAME_STATE, (snap) => {
        latestSnapshot = snap;
        const ctrl = snap.connectedControllers.find((c) => c.deviceId === bot.deviceId);
        if (ctrl?.playerId) {
          bot.playerId = ctrl.playerId;
        }
      });
      socket.on(SOCKET_EVENTS.SYSTEM_ERROR, (err) => {
        console.error(`[sim:bots][${name}] Erreur serveur (${err.code}): ${err.message}`);
      });

      socket.emit(SOCKET_EVENTS.CONTROLLER_REGISTER, { deviceId });
      socket.emit(SOCKET_EVENTS.CONTROLLER_IDENTIFY, { deviceId, name, avatarId });
      botDeviceIds.add(deviceId);
      bots.push(bot);
      console.log(`[sim:bots] ${name} identifié (device=${deviceId}, avatar=${avatarId})`);

      // Laisse le 1er bot récupérer l'hôte de façon déterministe si aucun hôte humain n'est là
      if (i === 0) {
        await sleep(120);
      }
    }

    const primaryBot = bots[0];
    if (!primaryBot) {
      throw new Error('Aucun bot créé.');
    }

    const initialSnap = await waitForSnapshot(
      primaryBot.socket,
      (snap) =>
        snap.hostControllerId !== null &&
        bots.every((b) =>
          snap.connectedControllers.some((c) => c.deviceId === b.deviceId && c.status === 'ready'),
        ),
      'identification de tous les bots',
    );
    latestSnapshot = initialSnap;

    const isCompanionMode = Boolean(
      initialSnap.hostControllerId && !botDeviceIds.has(initialSnap.hostControllerId),
    );

    const pickedThemeRounds = new Set<number>();
    const actedActionKeys = new Set<string>();
    const seatRequestedAt = new Map<string, number>();

    const handleGameplay = (snapshot: GameStateSnapshot): void => {
      if (snapshot.hostControls.paused) return;
      // Les délais simulés peuvent dépasser la question, le tour ou la survie du bot.
      const currentPhase = () => {
        const live = latestSnapshot;
        return live &&
          live.gameId === snapshot.gameId &&
          live.phase === snapshot.phase &&
          live.roundIndex === snapshot.roundIndex &&
          live.questionIndex === snapshot.questionIndex &&
          live.phaseStartedAt === snapshot.phaseStartedAt
          ? live
          : null;
      };
      if (snapshot.phase !== lastPhase) {
        lastPhase = snapshot.phase;
        const qInfo = snapshot.currentQuestion
          ? ` (Q${snapshot.currentQuestion.questionNumber}/${snapshot.currentQuestion.totalQuestionsInRound})`
          : '';
        const roundInfo = snapshot.currentRound ? ` [${snapshot.currentRound.id}]` : '';
        console.log(`[sim:bots] Phase -> ${snapshot.phase}${roundInfo}${qInfo}`);
      }

      if (
        snapshot.phase === 'THEME_SELECT' &&
        snapshot.themeSelection &&
        !snapshot.themeSelection.selectedCategory
      ) {
        if (pickedThemeRounds.has(snapshot.roundIndex)) {
          return;
        }
        const chooser = bots.find(
          (b) => resolveBotPlayerId(b, snapshot) === snapshot.themeSelection?.chooserPlayerId,
        );
        if (chooser) {
          pickedThemeRounds.add(snapshot.roundIndex);
          const cats = snapshot.themeSelection.categories;
          const categoryIndex = Math.floor(Math.random() * cats.length);
          setTimeout(() => {
            if (chooser.socket.connected) {
              console.log(
                `[sim:bots] ${chooser.name} choisit le thème : ${cats[categoryIndex] ?? '?'}`,
              );
              chooser.socket.emit(SOCKET_EVENTS.PLAYER_SELECT_THEME, {
                categoryIndex,
                sessionToken: chooser.session?.sessionToken,
              });
            }
          }, 350);
        }
        return;
      }

      if (snapshot.phase === 'ANSWERING' && snapshot.currentQuestion) {
        const questionId = snapshot.currentQuestion.id;
        const turn = snapshot.roundState?.kind === 'pass-the-bomb' ? snapshot.roundState : null;
        const answerInstanceKey = `${turn?.turnId ?? ''}-${snapshot.gameId ?? 'g'}-${snapshot.roundIndex}-${snapshot.questionIndex}-${questionId}-${snapshot.phaseStartedAt}`;
        const seatedIds = new Set(snapshot.players.map((p) => p.playerId));
        for (const bot of bots) {
          const pid = resolveBotPlayerId(bot, snapshot);
          if (!pid || (turn && pid !== turn.holderId) || !seatedIds.has(pid)) {
            continue;
          }
          if (isBotEliminatedInRound(pid, snapshot)) {
            continue;
          }
          if (bot.answeredQuestionIds.has(answerInstanceKey)) {
            continue;
          }
          bot.answeredQuestionIds.add(answerInstanceKey);
          const delayMs = isCompanionMode
            ? 2400 + Math.floor(Math.random() * 3400)
            : 350 + Math.floor(Math.random() * 1150);
          if (snapshot.currentRound?.supportsWager) {
            bot.socket.emit(SOCKET_EVENTS.PLAYER_WAGER, {
              amount: WAGER_AMOUNTS[Math.floor(Math.random() * WAGER_AMOUNTS.length)] ?? 100,
              questionId,
              sessionToken: bot.session?.sessionToken,
            });
          }
          const choiceIndex = Math.floor(Math.random() * 4);
          setTimeout(() => {
            const live = currentPhase();
            if (live?.hostControls.paused) {
              bot.answeredQuestionIds.delete(answerInstanceKey);
              return;
            }
            if (
              live?.phase === 'ANSWERING' &&
              live.currentQuestion?.id === questionId &&
              (!turn ||
                (live.roundState?.kind === 'pass-the-bomb' &&
                  live.roundState.turnId === turn.turnId &&
                  live.roundState.holderId === pid)) &&
              bot.socket.connected &&
              !isBotEliminatedInRound(pid, live) &&
              live.players.some((p) => p.playerId === pid && !p.hasAnswered)
            ) {
              bot.socket.emit(SOCKET_EVENTS.PLAYER_ANSWER, {
                turnId: turn?.turnId,
                choiceIndex,
                sessionToken: bot.session?.sessionToken,
              });
            }
          }, delayMs);
        }
        return;
      }

      if (
        snapshot.phase === 'ACTION_PHASE' &&
        snapshot.actionPhase &&
        !snapshot.actionPhase.resolvedTargetId
      ) {
        const action = snapshot.actionPhase;
        const actionKey = `${snapshot.gameId ?? 'g'}-${snapshot.roundIndex}-${snapshot.questionIndex}-${action.kind}-${action.actorPlayerId}-${snapshot.phaseStartedAt}`;
        if (actedActionKeys.has(actionKey)) {
          return;
        }
        actedActionKeys.add(actionKey);
        console.log(`[sim:bots] ACTION_PHASE (${action.kind}) — acteur : ${action.actorName}`);
        const actorBot = bots.find((b) => resolveBotPlayerId(b, snapshot) === action.actorPlayerId);
        if (actorBot && action.eligibleTargetIds.length > 0) {
          const targetPlayerId =
            action.eligibleTargetIds[Math.floor(Math.random() * action.eligibleTargetIds.length)] ??
            action.eligibleTargetIds[0];
          if (targetPlayerId) {
            const actionDelayMs = action.rouletteStepMs
              ? Math.floor(
                  (Math.random() * action.eligibleTargetIds.length + 1) * action.rouletteStepMs,
                )
              : isCompanionMode
                ? 1800
                : 700;
            setTimeout(() => {
              const live = currentPhase();
              if (live?.hostControls.paused) {
                actedActionKeys.delete(actionKey);
                return;
              }
              if (
                actorBot.socket.connected &&
                live?.actionPhase?.actorPlayerId === action.actorPlayerId &&
                !live.actionPhase.resolvedTargetId
              ) {
                console.log(
                  `[sim:bots] ${actorBot.name} déclenche ${action.kind} -> ${action.rouletteTargets ? 'roulette' : targetPlayerId}`,
                );
                actorBot.socket.emit(SOCKET_EVENTS.PLAYER_ACTION, {
                  ...(action.rouletteTargets ? {} : { targetPlayerId }),
                  sessionToken: actorBot.session?.sessionToken,
                });
              }
            }, actionDelayMs);
          }
        }
      }
    };

    const ensureBotsSeated = (snapshot: GameStateSnapshot): void => {
      const seatedIds = new Set(snapshot.players.map((p) => p.playerId));
      let availableSeats = Math.max(0, MAX_PLAYERS - seatedIds.size);
      const now = Date.now();

      for (const bot of bots) {
        const pid = resolveBotPlayerId(bot, snapshot);
        if (pid && seatedIds.has(pid)) {
          seatRequestedAt.delete(bot.deviceId);
          continue;
        }
        if (availableSeats <= 0) {
          break;
        }
        const lastReq = seatRequestedAt.get(bot.deviceId) ?? 0;
        if (now - lastReq < 1500) {
          continue;
        }
        seatRequestedAt.set(bot.deviceId, now);
        availableSeats -= 1;
        bot.socket.emit(SOCKET_EVENTS.LOBBY_TOGGLE_SEAT, {
          deviceId: bot.deviceId,
          seated: true,
        });
        console.log(`[sim:bots] ${bot.name} monte sur le plateau`);
      }
    };

    if (isCompanionMode) {
      const hostName = initialSnap.hostPlayerName ?? initialSnap.hostControllerId ?? 'Hôte humain';
      console.log(
        `[sim:bots] Mode compagnon actif (hôte humain : ${hostName}) — les bots rejoignent automatiquement ton salon dès le choix de partie. Ctrl+C pour arrêter.`,
      );

      const handleCompanionSnapshot = (snap: GameStateSnapshot): void => {
        if (
          snap.phase === 'HOME_MENU' ||
          (snap.phase === 'LOBBY' && snap.menuState.lobbyStep === 'SELECT_PRESET')
        ) {
          seatRequestedAt.clear();
          pickedThemeRounds.clear();
          actedActionKeys.clear();
          for (const bot of bots) {
            bot.answeredQuestionIds.clear();
          }
        } else if (snap.phase === 'LOBBY' && snap.menuState.lobbyStep === 'SEATING') {
          pickedThemeRounds.clear();
          actedActionKeys.clear();
          for (const bot of bots) {
            bot.answeredQuestionIds.clear();
          }
          ensureBotsSeated(snap);
        }
        handleGameplay(snap);
      };

      primaryBot.socket.on(SOCKET_EVENTS.GAME_STATE, handleCompanionSnapshot);
      handleCompanionSnapshot(latestSnapshot);

      await new Promise<void>((resolve) => {
        const shutdown = (): void => {
          console.log('\n[sim:bots] Arrêt du mode compagnon.');
          cleanup();
          resolve();
        };
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      });
      process.exit(0);
    }

    // === MODE AUTONOME (aucun hôte humain connecté) ===
    console.log(
      `[sim:bots] Mode autonome (manches=${SIM_ROUNDS.join(',')}, ${QUESTION_COUNT} questions, ${TIME_LIMIT_SEC}s/question, hôte=${primaryBot.name})...`,
    );

    if (latestSnapshot.phase !== 'HOME_MENU' && latestSnapshot.phase !== 'LOBBY') {
      console.log(
        `[sim:bots] Partie précédente détectée (${latestSnapshot.phase}) — réinitialisation vers le salon...`,
      );
      const resetPromise = waitForSnapshot(
        primaryBot.socket,
        (snap) => snap.phase === 'LOBBY' || snap.phase === 'HOME_MENU',
        'retour au salon après réinitialisation',
      );
      primaryBot.socket.emit(SOCKET_EVENTS.GAME_RESET);
      latestSnapshot = await resetPromise;
    }

    if (latestSnapshot.phase === 'HOME_MENU') {
      if (latestSnapshot.menuState.qrModalOpen) {
        primaryBot.socket.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
          direction: 'back',
          deviceId: primaryBot.deviceId,
        });
        await sleep(180);
      }
      primaryBot.socket.emit(SOCKET_EVENTS.MENU_SELECT_VIEW, {
        enterLobby: true,
        deviceId: primaryBot.deviceId,
      });
      await sleep(180);
    }

    if (
      latestSnapshot.phase === 'LOBBY' &&
      latestSnapshot.menuState.lobbyStep === 'SELECT_PRESET'
    ) {
      const seatingPromise = waitForSnapshot(
        primaryBot.socket,
        (snap) => snap.phase === 'LOBBY' && snap.menuState.lobbyStep === 'SEATING',
        'passage à SEATING',
      );
      primaryBot.socket.emit(SOCKET_EVENTS.MENU_NAVIGATE, {
        direction: 'ok',
        deviceId: primaryBot.deviceId,
      });
      latestSnapshot = await seatingPromise;
    }

    // Installe tous les bots via LOBBY_TOGGLE_SEAT (hôte et non-hôtes)
    const allSeatedPromise = waitForSnapshot(
      primaryBot.socket,
      (snap) =>
        bots.every((b) => {
          const pid = resolveBotPlayerId(b, snap);
          return Boolean(pid && snap.players.some((p) => p.playerId === pid));
        }),
      'tous les bots installés sur les pupitres',
    );
    ensureBotsSeated(latestSnapshot);
    latestSnapshot = await allSeatedPromise;

    await new Promise<void>((resolve, reject) => {
      let resolved = false;
      const timeout = setTimeout(() => {
        reject(
          new Error(`Simulation interrompue : PODIUM_FINAL non atteint après ${TIMEOUT_MS}ms.`),
        );
      }, TIMEOUT_MS);

      const onState = (snapshot: GameStateSnapshot): void => {
        handleGameplay(snapshot);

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

      primaryBot.socket.on(SOCKET_EVENTS.GAME_STATE, onState);

      setTimeout(() => {
        primaryBot.socket.emit(SOCKET_EVENTS.LOBBY_UPDATE_CONFIG, {
          config: {
            rounds: SIM_ROUNDS.map((roundTypeId) => ({
              roundTypeId,
              questionCount: QUESTION_COUNT,
              timeLimitSec: TIME_LIMIT_SEC,
            })),
            soloTestMode: false,
            selectedCategories: [],
          },
        });
      }, 150);

      setTimeout(() => {
        console.log('[sim:bots] Lancement de la partie par', primaryBot.name);
        primaryBot.socket.emit(SOCKET_EVENTS.GAME_START);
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
