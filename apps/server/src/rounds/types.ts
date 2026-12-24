import type { PlayerInGame, Question, RoundDefinition, RoundPublicState } from '@buzz/shared';

export interface RoundRuntimeContext {
  gameId: string;
  roundIndex: number;
  questionIndex: number;
  players: readonly PlayerInGame[];
  currentQuestion: Question | null;
}

export interface RoundLiveCallbacks {
  startedAtMs: number;
  onLiveStateChange: (signal?: { forceReveal?: boolean }) => void;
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
  onAnsweringStart?(context: RoundRuntimeContext, callbacks: RoundLiveCallbacks): void;
  onAnsweringPause?(paused: boolean, nowMs: number): void;
  onPlayerAnswerSubmitted?(playerId: string, responseTimeMs: number, nowMs: number): void;
  canPlayerAnswer?(playerId: string): boolean;
  onAnswer(context: RoundRuntimeContext, input: RoundAnswerInput): RoundAnswerOutcome;
  onReveal?(context: RoundRuntimeContext): void;
  onAction?(context: RoundRuntimeContext, input: RoundActionInput): void;
  onRoundEnd?(context: RoundRuntimeContext): void;
  shouldEndRoundEarly?(): boolean;
  getPublicRoundState?(): RoundPublicState | null;
  getFinalRankingOrder?(): string[] | null;
  getRecentlyEliminatedPlayerIds?(): string[];
  dispose?(): void;
}
