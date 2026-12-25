import type { PlayerAnswerSummary, PlayerInGame, QuestionReveal, RoundTypeId } from '@buzz/shared';
import type { ComponentType } from 'react';
import type { StudioMood } from '../components/BuzzStudioBackdrop';
import type { TvQuestionStageProps } from '../components/TvQuestionStage';
import type { BgMusicMode } from '../lib/audio';

export interface TvRoundStageConfig {
  id: RoundTypeId | 'default';
  badgeLabel: string;
  badgeClass: string;
  studioMood: StudioMood;
  musicMode: BgMusicMode;
  introTagline: string;
  introIcon: string;
  introAccentHex: string;
  introRulesPills: readonly string[];
  introHostLines: readonly string[];
  showSpeedLadder: boolean;
  speedTierPoints?: readonly number[];
  QuestionStageComponent: ComponentType<TvQuestionStageProps>;
  onIntroAudio?: () => void;
  formatBuzzPill: (player: PlayerInGame) => string;
  formatRevealPoints: (result: PlayerAnswerSummary) => string;
  triggerRevealFx: (reveal: QuestionReveal) => void;
}
