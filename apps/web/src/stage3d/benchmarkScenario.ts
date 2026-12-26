import type { HostMood } from '@buzz/shared';
import type { StudioMood } from '../components/BuzzStudioBackdrop';
import type {
  Stage3DBenchmarkHudState,
  Stage3DBenchmarkPlayerHud,
  Stage3DCameraPreset,
  Stage3DCharacterAnimState,
  Stage3DPieEvent,
  Stage3DSceneState,
  Stage3DSeatViewModel,
} from './types';

export const BENCHMARK_DURATION_SEC = 60;

interface BenchPlayerSeed {
  playerId: string;
  name: string;
  avatarId: string;
  podiumColor: string;
  baseScore: number;
  choiceIndex: number;
  buzzAtSec: number;
  isCorrect: boolean;
  pointsDelta: number;
}

const BENCH_PLAYERS: readonly BenchPlayerSeed[] = [
  {
    playerId: 'bench-1',
    name: 'Léa',
    avatarId: 'char-1',
    podiumColor: '#FF5A5F',
    baseScore: 1250,
    choiceIndex: 1,
    buzzAtSec: 19,
    isCorrect: true,
    pointsDelta: 500,
  },
  {
    playerId: 'bench-2',
    name: 'Tom',
    avatarId: 'char-2',
    podiumColor: '#00C2FF',
    baseScore: 1500,
    choiceIndex: 2,
    buzzAtSec: 21,
    isCorrect: false,
    pointsDelta: 0,
  },
  {
    playerId: 'bench-3',
    name: 'Chloé',
    avatarId: 'char-3',
    podiumColor: '#FFD166',
    baseScore: 1000,
    choiceIndex: 1,
    buzzAtSec: 23,
    isCorrect: true,
    pointsDelta: 350,
  },
  {
    playerId: 'bench-4',
    name: 'Hugo',
    avatarId: 'char-4',
    podiumColor: '#06D6A0',
    baseScore: 750,
    choiceIndex: 0,
    buzzAtSec: 25,
    isCorrect: false,
    pointsDelta: 0,
  },
];

const BENCH_QUESTION = {
  category: 'Culture Générale',
  text: 'Quelle planète du Système solaire possède les anneaux les plus spectaculaires ?',
  choices: ['Mars', 'Saturne', 'Mercure', 'Vénus'] as const,
  correctIndex: 1,
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function getSegmentMeta(t: number): { id: string; label: string } {
  if (t < 8) return { id: 'opening', label: 'Ouverture Studio' };
  if (t < 16) return { id: 'closeups', label: 'Gros plans & Axes' };
  if (t < 28) return { id: 'question', label: 'Question & Buzz' };
  if (t < 38) return { id: 'reveal', label: 'Révélation & Réactions' };
  if (t < 52) return { id: 'pie-fight', label: 'Entartages 3D' };
  return { id: 'finale', label: 'Travelling Final' };
}

export interface BenchmarkFrameOutput {
  scene: Stage3DSceneState;
  hud: Stage3DBenchmarkHudState;
  segmentId: string;
  segmentLabel: string;
  done: boolean;
}

/**
 * Scénario benchmark 100 % déterministe de 60 secondes (zéro Math.random).
 * Permet de comparer exactement low / medium / high dans les mêmes conditions sur PS4.
 */
export function evaluateBenchmarkFrame(
  rawElapsedSec: number,
  reducedMotion = false,
): BenchmarkFrameOutput {
  const done = rawElapsedSec >= BENCHMARK_DURATION_SEC;
  const t = Math.max(0, Math.min(BENCHMARK_DURATION_SEC, rawElapsedSec));
  const seg = getSegmentMeta(t);

  const isRevealActive = t >= 28;
  const isQuestionHud = t >= 16 && t < 38;
  const isPieSection = t >= 38 && t < 52;

  // Scores & rangs déterministes (Tom mène au départ, Léa passe #1 à 28s)
  const hudPlayersBase: Stage3DBenchmarkPlayerHud[] = BENCH_PLAYERS.map((seed, idx) => {
    const score = isRevealActive ? seed.baseScore + seed.pointsDelta : seed.baseScore;
    let lives = 2;
    // Tir #1 : impact à 41.0s sur Chloé (seat 2)
    if (idx === 2 && t >= 41.0) {
      lives = 1;
    }
    // Tir #2 : impact à 48.0s sur Hugo (seat 3) -> 0 vie (éliminé)
    if (idx === 3 && t >= 48.0) {
      lives = 0;
    }
    return {
      playerId: seed.playerId,
      name: seed.name,
      avatarId: seed.avatarId,
      podiumColor: seed.podiumColor,
      score,
      previousScore: seed.baseScore,
      rank: 1,
      hasAnswered: t >= seed.buzzAtSec,
      choiceIndex: isRevealActive ? seed.choiceIndex : null,
      isCorrect: isRevealActive ? seed.isCorrect : false,
      pointsDelta: isRevealActive ? seed.pointsDelta : 0,
      lives,
      maxLives: 2,
      eliminated: lives === 0,
    };
  });

  const sortedForRank = [...hudPlayersBase].sort(
    (a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId),
  );
  sortedForRank.forEach((p, idx) => {
    p.rank = idx + 1;
  });

  // Événements d'entartage déterministes
  let activePie: Stage3DPieEvent | null = null;
  let pieBanner: Stage3DBenchmarkHudState['pieBanner'] = null;

  if (t >= 38 && t < 45.5) {
    const localT = t - 38;
    const isAiming = localT < 1.8;
    const flightDuration = 1.2;
    const flightU = clamp01((localT - 1.8) / flightDuration);
    const impacted = localT >= 3.0;
    activePie = {
      id: 'bench-pie-1',
      actorSeatIndex: 0,
      targetSeatIndex: 2,
      progress: impacted ? 1 : isAiming ? 0 : flightU,
      isAiming,
      impacted,
      timeSinceImpactSec: impacted ? localT - 3.0 : 0,
    };
    pieBanner = {
      actorName: 'Léa',
      targetName: 'Chloé',
      statusText: impacted
        ? 'SPLAAATCH ! Chloé perd 1 vie (❤️)'
        : isAiming
          ? 'Léa arme la catapulte !'
          : 'Tarte en vol vers Chloé…',
      impacted,
    };
  } else if (t >= 45.5 && t < 52) {
    const localT = t - 45.5;
    const isAiming = localT < 1.4;
    const flightDuration = 1.1;
    const flightU = clamp01((localT - 1.4) / flightDuration);
    const impacted = localT >= 2.5;
    activePie = {
      id: 'bench-pie-2',
      actorSeatIndex: 1,
      targetSeatIndex: 3,
      progress: impacted ? 1 : isAiming ? 0 : flightU,
      isAiming,
      impacted,
      timeSinceImpactSec: impacted ? localT - 2.5 : 0,
    };
    pieBanner = {
      actorName: 'Tom',
      targetName: 'Hugo',
      statusText: impacted
        ? 'SPLAAATCH ! Hugo est ÉLIMINÉ !'
        : isAiming
          ? 'Tom vise Hugo…'
          : 'Contre-attaque vers Hugo !',
      impacted,
    };
  }

  // Caméra, ambiance, écran panoramique
  let cameraPreset: Stage3DCameraPreset = 'wide_establish';
  let cameraFocusSeatIndex = 0;
  let cameraLerpSpeed = 3.2;
  let studioMood: StudioMood = 'default';
  let screenTitle = 'BUZZ FAMILY';
  let screenSubtitle = 'BENCHMARK PLATEAU 3D';
  let accentHex = '#00C2FF';
  let crowdExcitement = 0.25;
  let rickMood: HostMood = 'celebrate';
  let rickSpeaking = false;
  let rickWave = false;
  let rickHighlight = false;

  if (t < 8) {
    cameraPreset = 'wide_establish';
    rickWave = true;
    rickMood = 'celebrate';
    crowdExcitement = 0.55;
    screenTitle = 'BUZZ FAMILY';
    screenSubtitle = 'LE GRAND PLATEAU 3D';
    accentHex = '#FFD166';
  } else if (t < 16) {
    cameraLerpSpeed = 3.6;
    if (t < 10.7) {
      cameraPreset = 'player_closeup';
      cameraFocusSeatIndex = 0;
      screenTitle = 'LÉA';
      screenSubtitle = 'PUPITRE #1';
      accentHex = '#FF5A5F';
    } else if (t < 13.4) {
      cameraPreset = 'host_closeup';
      rickHighlight = true;
      rickSpeaking = true;
      rickMood = 'speaking';
      screenTitle = 'EN DIRECT';
      screenSubtitle = 'PRÉSENTATEUR';
      accentHex = '#00C2FF';
    } else {
      cameraPreset = 'player_closeup';
      cameraFocusSeatIndex = 2;
      screenTitle = 'CHLOÉ';
      screenSubtitle = 'PUPITRE #3';
      accentHex = '#FFD166';
    }
    crowdExcitement = 0.35;
  } else if (t < 28) {
    cameraPreset = 'question_wide';
    cameraLerpSpeed = 3.0;
    studioMood = 'rapid';
    rickMood = t < 18.5 ? 'speaking' : 'idle';
    rickSpeaking = t < 18.5;
    screenTitle = 'RAPID-O-BUZZER';
    screenSubtitle = 'QUESTION EN COURS';
    accentHex = '#00C2FF';
    crowdExcitement = 0.25;
  } else if (t < 38) {
    studioMood = 'correct';
    crowdExcitement = 0.85;
    screenTitle = 'SATURNE !';
    screenSubtitle = 'LÉA PREND LA TÊTE';
    accentHex = '#06D6A0';
    if (t < 33.2) {
      cameraPreset = 'player_closeup';
      cameraFocusSeatIndex = 0;
      rickMood = 'celebrate';
    } else {
      cameraPreset = 'player_closeup';
      cameraFocusSeatIndex = 1;
      rickMood = 'sarcastic';
    }
    cameraLerpSpeed = 3.4;
  } else if (t < 52) {
    cameraPreset = 'pie_track';
    cameraLerpSpeed = 4.6;
    studioMood = 'clash';
    screenTitle = "L'ENTARTAGE";
    screenSubtitle = activePie?.impacted ? 'SPLAAATCH !' : 'PRÉPAREZ-VOUS !';
    accentHex = '#FF5A5F';
    crowdExcitement = activePie?.impacted ? 1.0 : 0.6;
    rickMood = activePie?.impacted ? 'clash' : 'sarcastic';
  } else {
    cameraPreset = 'podium_sweep';
    cameraLerpSpeed = 2.6;
    studioMood = 'gold';
    screenTitle = 'LÉA EN TÊTE !';
    screenSubtitle = 'FIN DU BENCHMARK 60S';
    accentHex = '#FFD166';
    crowdExcitement = 0.95;
    rickMood = 'celebrate';
    rickWave = true;
  }

  // États d'animation des 4 personnages articulés
  const seats: Stage3DSeatViewModel[] = BENCH_PLAYERS.map((seed, seatIndex) => {
    const p = hudPlayersBase[seatIndex]!;
    let animState: Stage3DCharacterAnimState = 'idle';
    let animProgress = 0;
    let buzzPressed = false;
    let lookAtSeatIndex: number | null = null;
    let highlighted = false;

    if (t >= 16 && t < 28) {
      if (t >= seed.buzzAtSec) {
        const sinceBuzz = t - seed.buzzAtSec;
        animState = sinceBuzz < 0.75 ? 'buzz_lock' : 'idle';
        animProgress = clamp01(sinceBuzz / 0.75);
        buzzPressed = true;
      } else {
        animState = 'thinking';
      }
    } else if (t >= 28 && t < 38) {
      animState = seed.isCorrect ? 'joy' : 'disappointment';
      highlighted = seatIndex === (t < 33.2 ? 0 : 1);
    } else if (activePie) {
      if (seatIndex === activePie.actorSeatIndex) {
        animState = activePie.impacted ? 'joy' : 'aiming';
        animProgress = activePie.isAiming
          ? clamp01((t - (activePie.id === 'bench-pie-1' ? 38 : 45.5)) / 1.4)
          : 1;
        lookAtSeatIndex = activePie.targetSeatIndex;
        highlighted = true;
      } else if (seatIndex === activePie.targetSeatIndex) {
        if (activePie.impacted) {
          animState = p.eliminated && activePie.timeSinceImpactSec > 1.3 ? 'eliminated' : 'impact';
          animProgress = clamp01(activePie.timeSinceImpactSec / 1.6);
        } else {
          animState = 'thinking';
          lookAtSeatIndex = activePie.actorSeatIndex;
        }
        highlighted = true;
      } else if (activePie.impacted && activePie.timeSinceImpactSec < 1.2) {
        animState = 'neighbor_flinch';
        animProgress = clamp01(activePie.timeSinceImpactSec / 1.2);
        lookAtSeatIndex = activePie.targetSeatIndex;
      } else if (p.eliminated) {
        animState = 'eliminated';
      }
    } else if (t >= 52) {
      if (p.eliminated) {
        animState = 'eliminated';
      } else if (p.rank === 1) {
        animState = 'joy';
        highlighted = true;
      } else if (p.rank === 2) {
        animState = 'idle';
      } else {
        animState = 'disappointment';
      }
    } else if (cameraPreset === 'player_closeup' && cameraFocusSeatIndex === seatIndex) {
      highlighted = true;
      animState = 'joy';
    }

    const hasPieSplat = (seatIndex === 2 && t >= 41.0) || (seatIndex === 3 && t >= 48.0);

    return {
      seatIndex,
      playerId: p.playerId,
      name: p.name,
      avatarId: p.avatarId,
      podiumColor: p.podiumColor,
      score: p.score,
      rank: p.rank,
      hasAnswered: p.hasAnswered,
      buzzPressed,
      animState,
      animProgress,
      hasPieSplat,
      lives: isPieSection || t >= 52 ? p.lives : null,
      maxLives: isPieSection || t >= 52 ? 2 : null,
      eliminated: p.eliminated,
      lookAtSeatIndex,
      highlighted,
      revealVerdict: isRevealActive && t < 38 ? (seed.isCorrect ? 'correct' : 'wrong') : 'none',
    };
  });

  const timerRatio = t < 16 ? 1 : t < 28 ? clamp01(1 - (t - 16) / 12) : 0;

  return {
    scene: {
      cameraPreset,
      cameraFocusSeatIndex,
      cameraTimeSec: t,
      cameraLerpSpeed,
      studioMood,
      screenTitle,
      screenSubtitle,
      accentHex,
      crowdExcitement,
      rick: {
        mood: rickMood,
        speaking: rickSpeaking,
        highlight: rickHighlight,
        wave: rickWave,
      },
      seats,
      activePie,
      reducedMotion,
    },
    hud: {
      elapsedSec: t,
      durationSec: BENCHMARK_DURATION_SEC,
      segmentId: seg.id,
      segmentLabel: seg.label,
      mode: isPieSection
        ? 'pie'
        : t >= 28 && t < 38
          ? 'reveal'
          : isQuestionHud
            ? 'question'
            : 'none',
      questionText: BENCH_QUESTION.text,
      questionCategory: BENCH_QUESTION.category,
      choices: BENCH_QUESTION.choices,
      correctIndex: BENCH_QUESTION.correctIndex,
      timerRatio,
      players: hudPlayersBase,
      pieBanner,
      done,
    },
    segmentId: seg.id,
    segmentLabel: seg.label,
    done,
  };
}
