import type { PlayerAnswerSummary, PlayerInGame, QuestionReveal, RoundTypeId } from '@buzz/shared';
import type { StudioMood } from '../components/BuzzStudioBackdrop';

export interface TvRoundStageConfig {
  id: RoundTypeId | 'default';
  badgeLabel: string;
  badgeClass: string;
  studioMood: StudioMood;
  introTagline: string;
  showSpeedLadder: boolean;
  speedTierPoints?: readonly number[];
  formatBuzzPill: (player: PlayerInGame) => string;
  formatRevealPoints: (result: PlayerAnswerSummary) => string;
  triggerRevealFx: (reveal: QuestionReveal) => void;
}
