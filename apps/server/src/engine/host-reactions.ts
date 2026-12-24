import type { HostReaction } from '@buzz/shared';

export interface HostReactionInput {
  totalPlayers: number;
  correctCount: number;
  isNewLeader: boolean;
  newLeaderId: string | null;
  newLeaderName: string | null;
  fastestCorrectPlayer: {
    playerId: string;
    name: string;
    responseTimeMs: number;
  } | null;
  brokenStreakPlayer: {
    playerId: string;
    name: string;
    previousStreak: number;
  } | null;
  questionsSinceLastFahh: number;
  seed: number;
  eliminatedNames?: readonly string[];
  sprintWinnerName?: string | null;
}

const FAHH_COOLDOWN_QUESTIONS = 5;

function pickLine(lines: readonly string[], seed: number): string {
  const idx = Math.abs(Math.floor(seed)) % lines.length;
  return lines[idx] ?? lines[0] ?? 'On continue !';
}

function shouldTriggerFahh(
  questionsSinceLastFahh: number,
  seed: number,
  forceCheck = false,
): boolean {
  if (questionsSinceLastFahh < FAHH_COOLDOWN_QUESTIONS) {
    return false;
  }
  return forceCheck ? Math.abs(seed) % 2 === 0 : Math.abs(seed) % 3 === 0;
}

export function buildHostReaction(input: HostReactionInput): HostReaction {
  const {
    totalPlayers,
    correctCount,
    isNewLeader,
    newLeaderId,
    newLeaderName,
    fastestCorrectPlayer,
    brokenStreakPlayer,
    questionsSinceLastFahh,
    seed,
    eliminatedNames = [],
    sprintWinnerName = null,
  } = input;

  // 0a. Vainqueur du Sprint Final
  if (sprintWinnerName) {
    return {
      mood: 'celebrate',
      stinger: 'new_leader',
      targetPlayerId: newLeaderId,
      line: pickLine(
        [
          `${sprintWinnerName} survit jusqu’au bout ! Chapeau bas !`,
          `Incroyable ! ${sprintWinnerName} décroche la couronne ce soir !`,
          `C’est plié ! ${sprintWinnerName} met tout le monde d’accord !`,
        ],
        seed,
      ),
    };
  }

  // 0b. Élimination : clash garanti, "FAAAAHHHHH !" rare et surprenant
  if (eliminatedNames.length > 0) {
    const namesLabel =
      eliminatedNames.length === 1
        ? (eliminatedNames[0] ?? 'Un joueur')
        : eliminatedNames.join(' et ');
    const withFahh = shouldTriggerFahh(questionsSinceLastFahh, seed, true);
    const baseLine = pickLine(
      [
        `${namesLabel} prend la porte ! Merci d’être venu.`,
        `Fin de partie pour ${namesLabel}… ça pique un peu !`,
        `${namesLabel} retourne dans le public ! Sans pitié.`,
      ],
      seed,
    );
    return {
      mood: 'clash',
      stinger: withFahh ? 'fahh' : 'none',
      targetPlayerId: null,
      line: withFahh ? `${baseLine} FAAAAHHHHH !` : baseLine,
    };
  }

  // 1. Zéro bonne réponse : clash garanti, "FAAAAHHHHH !" soumis au cooldown
  if (correctCount === 0) {
    const withFahh = shouldTriggerFahh(questionsSinceLastFahh, seed, true);
    const baseLine = pickLine(
      [
        'Personne ?! Zéro sur toute la ligne…',
        'Même en cliquant les yeux fermés on faisait mieux !',
        'Allez, avouez que personne ne savait.',
        'Grand silence sur le plateau… c’est gênant.',
      ],
      seed,
    );
    return {
      mood: 'clash',
      stinger: withFahh ? 'fahh' : 'none',
      targetPlayerId: null,
      line: withFahh ? `${baseLine} FAAAAHHHHH !` : baseLine,
    };
  }

  // 2. Changement de leader en tête du plateau
  if (isNewLeader && newLeaderName) {
    return {
      mood: 'celebrate',
      stinger: 'new_leader',
      targetPlayerId: newLeaderId,
      line: pickLine(
        [
          `Nouveau patron : ${newLeaderName} passe en tête !`,
          `${newLeaderName} pique la première place sans prévenir !`,
          `Retournement de situation : ${newLeaderName} prend le trône !`,
        ],
        seed,
      ),
    };
  }

  // 3. Gros flop ou série >= 3 brisée : clash taquin, "FAAAAHHHHH !" rare
  const wrongRatio = totalPlayers > 0 ? (totalPlayers - correctCount) / totalPlayers : 0;
  const bigBrokenStreak =
    brokenStreakPlayer !== null && brokenStreakPlayer.previousStreak >= 3;
  const heavyFail = totalPlayers >= 2 && wrongRatio >= 0.6;

  if (bigBrokenStreak && brokenStreakPlayer) {
    const withFahh = shouldTriggerFahh(questionsSinceLastFahh, seed, false);
    const baseLine = pickLine(
      [
        `Adieu la série de ${brokenStreakPlayer.previousStreak}, ${brokenStreakPlayer.name} !`,
        `Retour sur terre pour ${brokenStreakPlayer.name}… ça calme.`,
        `On s’est un peu enflammé, ${brokenStreakPlayer.name} ?`,
      ],
      seed,
    );
    return {
      mood: 'clash',
      stinger: withFahh ? 'fahh' : 'none',
      targetPlayerId: brokenStreakPlayer.playerId,
      line: withFahh ? `${baseLine} FAAAAHHHHH !` : baseLine,
    };
  }

  if (heavyFail && questionsSinceLastFahh >= 2) {
    const withFahh = shouldTriggerFahh(questionsSinceLastFahh, seed, false);
    const baseLine = pickLine(
      [
        'Presque tout le monde dans le mur… joli tir groupé.',
        'Elle n’était pourtant pas piégeuse celle-là !',
        'Ça transpire fort dans le salon ce soir.',
      ],
      seed,
    );
    return {
      mood: 'clash',
      stinger: withFahh ? 'fahh' : 'none',
      targetPlayerId: null,
      line: withFahh ? `${baseLine} FAAAAHHHHH !` : baseLine,
    };
  }

  // 4. Sans-faute collectif
  if (totalPlayers >= 2 && correctCount === totalPlayers) {
    return {
      mood: 'impressed',
      stinger: 'sweep',
      targetPlayerId: null,
      line: pickLine(
        [
          'Sans-faute général ! Facile, celle-là.',
          'Tout le monde a bon ? Quelqu’un a soufflé !',
          '100 % de réussite… on va corser le niveau !',
        ],
        seed,
      ),
    };
  }

  // 5. Réflexe éclair
  if (fastestCorrectPlayer && fastestCorrectPlayer.responseTimeMs <= 2500) {
    const secLabel = (fastestCorrectPlayer.responseTimeMs / 1000).toFixed(2).replace('.', ',');
    return {
      mood: 'impressed',
      stinger: 'speed_king',
      targetPlayerId: fastestCorrectPlayer.playerId,
      line: pickLine(
        [
          `${fastestCorrectPlayer.name} en ${secLabel} s ! Le buzzer a chauffé.`,
          `Réflexe de sniper : ${fastestCorrectPlayer.name} claque ${secLabel} s !`,
        ],
        seed,
      ),
    };
  }

  // 6. Réaction par défaut (taquin / cash / rythmé)
  const useSarcastic = seed % 2 === 1;
  if (useSarcastic) {
    return {
      mood: 'sarcastic',
      stinger: 'none',
      targetPlayerId: fastestCorrectPlayer?.playerId ?? null,
      line: pickLine(
        [
          'Certains assurent, d’autres tentent au feeling.',
          'On accélère avant que le dessert ne refroidisse.',
          'Pas mal… mais on a déjà vu plus convaincant.',
          'La chance du débutant, ça ne dure jamais.',
        ],
        seed,
      ),
    };
  }

  return {
    mood: 'celebrate',
    stinger: 'none',
    targetPlayerId: fastestCorrectPlayer?.playerId ?? null,
    line: pickLine(
      [
        fastestCorrectPlayer
          ? `Propre ${fastestCorrectPlayer.name} ! On enchaîne !`
          : 'Bien joué ! Ça bouge au classement !',
        'Joli coup ! La tension monte.',
        'Carré ! Place à la suivante.',
      ],
      seed,
    ),
  };
}
