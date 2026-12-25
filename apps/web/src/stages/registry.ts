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
  introIcon: '🎬',
  introAccentHex: '#00C2FF',
  introRulesPills: ['4 choix', '1 bonne réponse'],
  introHostLines: [
    'On entre dans le vif du sujet ! Préparez vos pouces… et votre dignité.',
    'Nouvelle manche ! Essayez au moins de ne pas buzzer au hasard.',
  ],
  showSpeedLadder: false,
  QuestionStageComponent: TvQuestionStage,
  formatBuzzPill: () => '⚡',
  formatRevealPoints: (result) => (result.isCorrect ? `+${result.pointsEarned}` : '✗'),
  triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
};

const STAGE_REGISTRY = new Map<RoundTypeId, TvRoundStageConfig>([
  [
    'stop-the-clock',
    {
      ...DEFAULT_STAGE_CONFIG,
      id: 'stop-the-clock',
      badgeLabel: 'STOP CHRONO',
      badgeClass: 'bg-buzz-cyan text-buzz-navy',
      introTagline: '500 → 100 pts. Le temps file !',
      introIcon: '⏱️',
      introAccentHex: '#06D6A0',
      introRulesPills: ['Jusqu’à 500 pts', 'Chaque milliseconde compte'],
      introHostLines: [
        'Stop Chrono ! Chaque dixième de seconde compte — les hésitants vont regarder les points fondre !',
        'Ici, pas le temps de consulter Google dans votre tête. Plus vite vous répondez, plus ça rapporte !',
      ],
    },
  ],
  [
    'pass-the-bomb',
    {
      ...DEFAULT_STAGE_CONFIG,
      id: 'pass-the-bomb',
      badgeLabel: 'CHAUD DEVANT',
      studioMood: 'clash',
      badgeClass: 'bg-buzz-coral text-buzz-navy',
      introTagline:
        'Seul le porteur joue. Réponds juste pour passer à droite ! −300 à l’explosion.',
      introIcon: '💣',
      introAccentHex: '#FF5A1F',
      introRulesPills: ['1 seul porteur', 'Juste → passe à droite', 'BOUM → −300 pts'],
      introHostLines: [
        'Chaud devant ! Une bonne réponse pour refiler la bombe à droite… sinon, BOUM et moins 300 points !',
        'J’espère que vous aimez vos voisins, parce que cette mèche ne va pas s’éteindre toute seule.',
      ],
      formatRevealPoints: (r) => (r.pointsEarned < 0 ? r.pointsEarned + ' pts' : '✓'),
    },
  ],
  [
    'high-stakes',
    {
      ...DEFAULT_STAGE_CONFIG,
      id: 'high-stakes',
      badgeLabel: 'FAITES VOS JEUX',
      badgeClass: 'bg-buzz-yellow text-buzz-navy',
      introTagline: '100, 250 ou 500 ? Gagne ou perds ta mise.',
      introIcon: '🎰',
      introAccentHex: '#10B981',
      introRulesPills: ['Mise 100 / 250 / 500', '+mise si juste', '−mise si faux'],
      introHostLines: [
        'Faites vos jeux ! On va vite voir qui a du cran… et qui bluffe depuis le début de la soirée !',
        'Misez gros si vous êtes sûrs de vous. Et si vous vous trompez… promettez-moi de sourire quand même.',
      ],
      formatRevealPoints: (r) => (r.pointsEarned > 0 ? '+' : '') + r.pointsEarned + ' pts',
    },
  ],
  [
    'point-builder',
    {
      id: 'point-builder',
      badgeLabel: "ACCUMUL' POINTS",
      badgeClass: 'bg-buzz-green text-buzz-navy',
      studioMood: 'default',
      musicMode: 'game',
      introTagline: '250 pts par bonne réponse — zéro faute !',
      introIcon: '⚡',
      introAccentHex: '#00C2FF',
      introRulesPills: ['+250 pts / bonne réponse', 'Pas de malus'],
      introHostLines: [
        'Accumul’ points ! Un échauffement en douceur… enfin, pour ceux qui connaissent les réponses !',
        '250 points par bonne réponse, zéro piège. Autrement dit : aucune excuse si vous finissez à zéro.',
      ],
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
      introTagline: '2 vies chacun — le dernier debout rafle 1 000 pts !',
      introIcon: '🥧',
      introAccentHex: '#FFD166',
      introRulesPills: ['2 vies chacun', 'Roulette timing', 'Auto-entartage possible'],
      introHostLines: [
        'Bienvenue dans L’Entartage ! Attention au timing de la roulette : la crème chantilly n’épargne même pas son propre lanceur…',
        'Le premier qui trouve vise un rival… ou se colle lui-même une tarte en pleine figure ! Préparez les serviettes.',
      ],
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '🥧',
      formatRevealPoints: (result) =>
        result.isCorrect ? (result.speedRank === 1 ? '🥧 TARTE !' : '✓') : '✗',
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
      introTagline: '0 pt par question — le #1 vole 300 pts à un rival !',
      introIcon: '💰',
      introAccentHex: '#F59E0B',
      introRulesPills: ['0 pt par question', 'Le #1 vole 300 pts'],
      introHostLines: [
        'Voleur de points ! Ici on ne gagne rien tout seul : le plus rapide vient se servir directement chez le voisin.',
        'Règlements de comptes autorisés ! Surveillez votre score… et surtout celui qui a un sourire trop innocent.',
      ],
      showSpeedLadder: false,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: () => '💰',
      formatRevealPoints: (result) =>
        result.isCorrect ? (result.speedRank === 1 ? '💰 VOL !' : '✓') : '✗',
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
      introIcon: '🚀',
      introAccentHex: '#D946EF',
      introRulesPills: ['Réflexes avant tout', '500 pts au #1'],
      introHostLines: [
        'Rapid-O-Buzzer ! Réfléchir c’est bien, dégainer plus vite que la famille c’est mieux !',
        'Tout le monde peut trouver… mais seul le plus rapide rafle le gros lot !',
      ],
      showSpeedLadder: true,
      speedTierPoints: SPEED_BUZZER_TIER_POINTS,
      QuestionStageComponent: TvQuestionStage,
      formatBuzzPill: (player) => (player.answerOrder ? `⚡ #${player.answerOrder}` : '⚡'),
      formatRevealPoints: (result) => {
        if (!result.isCorrect) {
          return '✗';
        }
        return result.speedRank
          ? `#${result.speedRank} +${result.pointsEarned}`
          : `+${result.pointsEarned}`;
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
      introIcon: '🎯',
      introAccentHex: '#FFD166',
      introRulesPills: ['500 → 1 000 pts', 'Bonus de série'],
      introHostLines: [
        'Manche Classique ! Enchaînez les bonnes réponses pour faire grimper le bonus de série.',
        'Rien de mieux qu’un bon vieux classique pour départager les génies des chanceux !',
      ],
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
      introIcon: '👑',
      introAccentHex: '#FF1E38',
      introRulesPills: ['Hauteur = vos points', 'Dernier debout gagne', 'Sol = trappe rouge'],
      introHostLines: [
        'C’est le Sprint Final ! Vos points deviennent votre hauteur… et en bas, la trappe rouge attend déjà les étourdis !',
        'Plus personne n’est à l’abri ! Une bonne réponse pour grimper, une erreur pour plonger. Que le meilleur survive !',
      ],
      showSpeedLadder: false,
      QuestionStageComponent: TvFinalCountdownStage,
      onIntroAudio: () => audioEngine.playFinalCountdownIntro(),
      formatBuzzPill: () => '🛡️',
      formatRevealPoints: (result) => (result.isCorrect ? '✓' : '✗'),
      triggerRevealFx: (reveal) => triggerCommonRevealFx(reveal, false),
    },
  ],
]);

export function getTvRoundStageConfig(
  roundTypeId: RoundTypeId | null | undefined,
): TvRoundStageConfig {
  if (!roundTypeId) {
    return DEFAULT_STAGE_CONFIG;
  }
  return STAGE_REGISTRY.get(roundTypeId) ?? DEFAULT_STAGE_CONFIG;
}
