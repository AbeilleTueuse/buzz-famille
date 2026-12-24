import type { PlayerInGame, Question, RoundDefinition } from '@buzz/shared';

export interface RoundRuntimeContext {
  gameId: string;
  roundIndex: number;
  questionIndex: number;
  players: readonly PlayerInGame[];
  currentQuestion: Question | null;
}

export interface RoundAnswerInput {
  playerId: string;
  choiceIndex: number;
  responseTimeMs: number;
  timeLimitMs: number;
  currentStreak: number;
  isCorrect: boolean;
  correctSpeedRank: number | null;
  totalCorrectCount: number;
  answerOrder: number | null;
}

export interface RoundAnswerOutcome {
  pointsDelta: number;
  streakBonus: number;
  newStreak: number;
  triggersActionPhase: boolean;
  metadata?: Record<string, unknown>;
}

export interface RoundActionInput {
  actorPlayerId: string;
  targetPlayerId: string;
  actionType: string;
}

export interface RoundPlugin {
  readonly definition: RoundDefinition;
  onRoundStart?(context: RoundRuntimeContext): void;
  onQuestionStart?(context: RoundRuntimeContext): void;
  onAnswer(context: RoundRuntimeContext, input: RoundAnswerInput): RoundAnswerOutcome;
  onReveal?(context: RoundRuntimeContext): void;
  onAction?(context: RoundRuntimeContext, input: RoundActionInput): void;
  onRoundEnd?(context: RoundRuntimeContext): void;
}
