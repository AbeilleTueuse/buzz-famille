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

function pickLine(lines: readonly string[], seed: number): string {
  const idx = Math.abs(Math.floor(seed)) % lines.length;
  return lines[idx] ?? lines[0] ?? 'On continue !';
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

  // 0a. Vainqueur du Sprint Final (dernier survivant debout !)
  if (sprintWinnerName) {
    return {
      mood: 'celebrate',
      stinger: 'new_leader',
      targetPlayerId: newLeaderId,
      line: pickLine(
        [
          `${sprintWinnerName} survit au Sprint Final ! Roi incontesté du plateau !`,
          `Incroyable ! ${sprintWinnerName} tient debout jusqu’au bout !`,
          `Champagne interdimensionnel pour ${sprintWinnerName} !`,
        ],
        seed,
      ),
    };
  }

  // 0b. Élimination au Sprint Final : clash garanti + "FAAAAHHHHH !"
  if (eliminatedNames.length > 0) {
    const namesLabel =
      eliminatedNames.length === 1
        ? (eliminatedNames[0] ?? 'Un joueur')
        : eliminatedNames.join(' et ');
    return {
      mood: 'clash',
      stinger: 'fahh',
      targetPlayerId: null,
      line: pickLine(
        [
          `${namesLabel} s’écrase au sol ! ÉLIMINÉ… FAAAAHHHHH !`,
          `Atterrissage forcé pour ${namesLabel} ! Retour en dimension zéro… FAAAAHHHHH !`,
          `Plancher touché pour ${namesLabel} ! Rideau… FAAAAHHHHH !`,
        ],
        seed,
      ),
    };
  }

  // 1. Zéro bonne réponse : clash garanti + stinger "FAAAAHHHHH !"
  if (correctCount === 0) {
    return {
      mood: 'clash',
      stinger: 'fahh',
      targetPlayerId: null,
      line: pickLine(
        [
          'Personne ?! Zéro sur toute la ligne… FAAAAHHHHH !',
          'Même un Jerry aurait cliqué au hasard… FAAAAHHHHH !',
          'La dimension C-137 a honte de vous… FAAAAHHHHH !',
          'Je sors le pistolet portail, niveau zéro absolu… FAAAAHHHHH !',
        ],
        seed,
      ),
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
          `Nouveau leader : ${newLeaderName} prend les commandes du vaisseau !`,
          `${newLeaderName} détrône le chef ! Le multivers tremble !`,
          `Incroyable retournement : ${newLeaderName} passe #1 !`,
        ],
        seed,
      ),
    };
  }

  // 3. Gros flop ou série >= 3 brisée avec cooldown anti-spam pour "fahh"
  const wrongRatio = totalPlayers > 0 ? (totalPlayers - correctCount) / totalPlayers : 0;
  const bigBrokenStreak =
    brokenStreakPlayer !== null && brokenStreakPlayer.previousStreak >= 3;
  const heavyFail = totalPlayers >= 2 && wrongRatio >= 0.6;

  if ((bigBrokenStreak || heavyFail) && questionsSinceLastFahh >= 2) {
    if (bigBrokenStreak && brokenStreakPlayer) {
      return {
        mood: 'clash',
        stinger: 'fahh',
        targetPlayerId: brokenStreakPlayer.playerId,
        line: pickLine(
          [
            `Adieu la série de ${brokenStreakPlayer.previousStreak}, ${brokenStreakPlayer.name}… FAAAAHHHHH !`,
            `${brokenStreakPlayer.name} s'est cru génie, grosse chute… FAAAAHHHHH !`,
            `Oups ${brokenStreakPlayer.name}, le cerveau a déconnecté… FAAAAHHHHH !`,
          ],
          seed,
        ),
      };
    }

    return {
      mood: 'clash',
      stinger: 'fahh',
      targetPlayerId: null,
      line: pickLine(
        [
          'Presque tout le monde dans le mur… FAAAAHHHHH !',
          'C’était pourtant pas sorcier… FAAAAHHHHH !',
          'Mes capteurs détectent un gros naufrage collectif… FAAAAHHHHH !',
        ],
        seed,
      ),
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
          'Sans-faute général ! Wubba Lubba Dub Dub !',
          '100 % de bonnes réponses ? Vous avez triché dans une autre timeline ?',
          'Brillant ! J’augmente la tension sur la prochaine !',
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
          `${fastestCorrectPlayer.name} en ${secLabel} s ! Plus rapide qu’un portail !`,
          `Éclair absolu : ${fastestCorrectPlayer.name} claque ${secLabel} s !`,
        ],
        seed,
      ),
    };
  }

  // 6. Réaction par défaut (alternance enthousiaste / sarcastique)
  const useSarcastic = seed % 2 === 1;
  if (useSarcastic) {
    return {
      mood: 'sarcastic',
      stinger: 'none',
      targetPlayerId: fastestCorrectPlayer?.playerId ?? null,
      line: pickLine(
        [
          'Pas mal pour des humains de cette galaxie.',
          'Allez, on accélère avant que je m’endorme.',
          'Certains ont du potentiel… d’autres ont juste de la chance.',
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
          ? `Bien joué ${fastestCorrectPlayer.name} ! On enchaîne !`
          : 'Bien joué ! La pression monte sur le plateau !',
        'Joli coup ! Les scores bougent !',
        'Parfait, la mécanique est lancée !',
      ],
      seed,
    ),
  };
}
