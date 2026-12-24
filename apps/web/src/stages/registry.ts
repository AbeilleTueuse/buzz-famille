import { SPEED_BUZZER_TIER_POINTS, type QuestionReveal, type RoundTypeId } from '@buzz/shared';
import { TvFinalCountdownStage } from '../components/TvFinalCountdownStage';
import { TvQuestionStage } from '../components/TvQuestionStage';
import { audioEngine } from '../lib/audio';
import { tvFx } from '../lib/fxCanvas';
import type { TvRoundStageConfig } from './types';

function triggerCommonRevealFx(reveal: QuestionReveal, rapidStyle = false): void {
  if (reveal.hostReaction.stinger === 'fahh') {
    tvFx.burstClashShock(0.5, 0.44);
    return;
  }
  if (reveal.isNewLeader) {
    tvFx.burstConfetti(0.82, 0.3, 68, ['#FFD166', '#FDE047', '#FFFFFF', '#00E5FF']);
    return;
  }
  if (reveal.hostReaction.stinger === 'sweep') {
    tvFx.burstConfetti(0.5, 0.36, 54, ['#06D6A0', '#FFD166', '#FFFFFF']);
    return;
  }
  if (rapidStyle && reveal.fastestCorrectPlayerId) {
    tvFx.burstSpeedSparks(0.5, 0.46, '#00E5FF', 28);
  }
}

const DEFAULT_STAGE_CONFIG: TvRoundStageConfig = {
  id: 'default',
  badgeLabel: 'MANCHE',
  badgeClass: 'bg-buzz-violet text-white',
  studioMood: 'default',
  musicMode: 'game',
  introTagline: 'Prêts à buzzer ?',
  showSpeedLadder: false,
  QuestionStageComponent: TvQuestionStage,
  formatBuzzPill: () => '⚡',
  formatRevealPoints: (result) => (result.isCorrect ? `+${result.pointsEarned}` : '✗'),
  triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
};

const STAGE_REGISTRY = new Map<RoundTypeId, TvRoundStageConfig>([
  [
    'point-builder',
    {
      id: 'point-builder',
      badgeLabel: "ACCUMUL' POINTS",
      badgeClass: 'bg-buzz-green text-buzz-navy',
      studioMood: 'default',
      musicMode: 'game',
      introTagline: '250 pts par bonne réponse — zéro faute !',
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '✓',
      formatRevealPoints: (result) => (result.isCorrect ? `+${result.pointsEarned}` : '✗'),
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
  [
    'pie-fight',
    {
      id: 'pie-fight',
      badgeLabel: "L'ENTARTAGE",
      badgeClass: 'bg-pink-400 text-buzz-navy',
      studioMood: 'clash',
      musicMode: 'game',
      introTagline: 'Le plus rapide entarte un rival (-300 pts) !',
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '🥧',
      formatRevealPoints: (result) =>
        result.isCorrect
          ? result.speedRank === 1
            ? `🥧 +${result.pointsEarned}`
            : `+${result.pointsEarned}`
          : '✗',
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
  [
    'point-stealer',
    {
      id: 'point-stealer',
      badgeLabel: 'VOLEUR DE POINTS',
      badgeClass: 'bg-amber-400 text-buzz-navy',
      studioMood: 'gold',
      musicMode: 'game',
      introTagline: 'Le plus rapide vole jusqu’à 400 pts à un rival !',
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '💰',
      formatRevealPoints: (result) =>
        result.isCorrect
          ? result.speedRank === 1
            ? '💰 VOL !'
            : `+${result.pointsEarned}`
          : '✗',
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
  [
    'speed-buzzer',
    {
      id: 'speed-buzzer',
      badgeLabel: 'RAPID-O-BUZZER',
      badgeClass: 'bg-buzz-cyan text-buzz-navy',
      studioMood: 'rapid',
      musicMode: 'game',
      introTagline: 'Le plus rapide rafle 500 pts !',
      showSpeedLadder: true,
      speedTierPoints: SPEED_BUZZER_TIER_POINTS,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: (player) => (player.answerOrder ? `⚡ #${player.answerOrder}` : '⚡'),
      formatRevealPoints: (result) => {
        if (!result.isCorrect) {
          return '✗';
        }
        return result.speedRank ? `#${result.speedRank} +${result.pointsEarned}` : `+${result.pointsEarned}`;
      },
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, true),
    },
  ],
  [
    'classic',
    {
      id: 'classic',
      badgeLabel: 'CLASSIQUE',
      badgeClass: 'bg-buzz-yellow text-buzz-navy',
      studioMood: 'gold',
      musicMode: 'game',
      introTagline: '500 à 1 000 pts + bonus de série !',
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '⚡',
      formatRevealPoints: (result) => (result.isCorrect ? `+${result.pointsEarned}` : '✗'),
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
  [
    'final-countdown',
    {
      id: 'final-countdown',
      badgeLabel: 'SPRINT FINAL · OR',
      badgeClass: 'bg-buzz-yellow text-buzz-navy',
      studioMood: 'gold',
      musicMode: 'final',
      introTagline: 'Épreuve en or : vos points deviennent votre hauteur — dernier debout gagne !',
      showSpeedLadder: false,
      QuestionStageComponent: TvFinalCountdownStage,
      onIntroAudio: () => audioEngine.playFinalCountdownIntro(),
      formatBuzzPill: () => '🛡️',
      formatRevealPoints: (result) => (result.isCorrect ? '✓' : '✗'),
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
]);

export function getTvRoundStageConfig(roundTypeId: RoundTypeId | null | undefined): TvRoundStageConfig {
  if (!roundTypeId) {
    return DEFAULT_STAGE_CONFIG;
  }
  return STAGE_REGISTRY.get(roundTypeId) ?? DEFAULT_STAGE_CONFIG;
}
