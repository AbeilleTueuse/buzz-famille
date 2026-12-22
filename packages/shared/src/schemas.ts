import { z } from 'zod';
import {
  CHARACTER_POSES,
  CLIENT_ROLES,
  DIFFICULTIES,
  EFFECT_OVERLAYS,
  GAME_PHASES,
  HOST_ACTIONS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROUND_TYPE_IDS,
} from './constants.js';

export const GamePhaseSchema = z.enum(GAME_PHASES);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

export const RoundTypeIdSchema = z.enum(ROUND_TYPE_IDS);
export type RoundTypeId = z.infer<typeof RoundTypeIdSchema>;

export const DifficultySchema = z.enum(DIFFICULTIES);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const ClientRoleSchema = z.enum(CLIENT_ROLES);
export type ClientRole = z.infer<typeof ClientRoleSchema>;

export const CharacterPoseSchema = z.enum(CHARACTER_POSES);
export type CharacterPose = z.infer<typeof CharacterPoseSchema>;

export const EffectOverlaySchema = z.enum(EFFECT_OVERLAYS);
export type EffectOverlay = z.infer<typeof EffectOverlaySchema>;

export const HostActionSchema = z.enum(HOST_ACTIONS);
export type HostAction = z.infer<typeof HostActionSchema>;

export const CategoryStatSchema = z.object({
  correct: z.number().int().min(0),
  total: z.number().int().min(0),
});
export type CategoryStat = z.infer<typeof CategoryStatSchema>;

export const PlayerStatsSchema = z.object({
  gamesPlayed: z.number().int().min(0),
  wins: z.number().int().min(0),
  correctAnswers: z.number().int().min(0),
  totalAnswers: z.number().int().min(0),
  avgResponseTimeMs: z.number().min(0),
  attacksSent: z.number().int().min(0),
  attacksReceived: z.number().int().min(0),
  categoryStats: z.record(z.string(), CategoryStatSchema),
});
export type PlayerStats = z.infer<typeof PlayerStatsSchema>;

export const PlayerProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(24),
  avatarId: z.string().min(1),
  stats: PlayerStatsSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type PlayerProfile = z.infer<typeof PlayerProfileSchema>;

export const CreatePlayerInputSchema = z.object({
  name: z.string().trim().min(1).max(24),
  avatarId: z.string().min(1).optional(),
});
export type CreatePlayerInput = z.infer<typeof CreatePlayerInputSchema>;

export const QuestionChoicesSchema = z.tuple([
  z.string().min(1),
  z.string().min(1),
  z.string().min(1),
  z.string().min(1),
]);

export const QuestionSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  difficulty: DifficultySchema,
  textScreen: z.string().min(1),
  textTts: z.string().min(1),
  choices: QuestionChoicesSchema,
  correctIndex: z.number().int().min(0).max(3),
  ttsFilename: z.string().min(1).nullable(),
  tags: z.array(z.string()),
});
export type Question = z.infer<typeof QuestionSchema>;

export const SeedQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  difficulty: DifficultySchema,
  text_screen: z.string().min(1),
  text_tts: z.string().min(1),
  choices: QuestionChoicesSchema,
  correct_index: z.number().int().min(0).max(3),
  tts_filename: z.string().min(1).nullable(),
  tags: z.array(z.string()),
});
export type SeedQuestion = z.infer<typeof SeedQuestionSchema>;

export const SeedQuestionsFileSchema = z.array(SeedQuestionSchema).min(1);

export const RoundDefinitionSchema = z.object({
  id: RoundTypeIdSchema,
  name: z.string().min(1),
  shortDescription: z.string().min(1),
  minPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  defaultQuestionCount: z.number().int().min(1).max(30),
  defaultTimeLimitSec: z.number().int().min(3).max(120),
  hasActionPhase: z.boolean(),
  supportsWager: z.boolean(),
});
export type RoundDefinition = z.infer<typeof RoundDefinitionSchema>;

export const PlayerInGameSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1).max(24),
  avatarId: z.string().min(1),
  seatIndex: z.number().int().min(0).max(MAX_PLAYERS - 1),
  score: z.number().int(),
  connected: z.boolean(),
  pose: CharacterPoseSchema,
  activeEffects: z.array(EffectOverlaySchema),
});
export type PlayerInGame = z.infer<typeof PlayerInGameSchema>;

export const HostControlsStateSchema = z.object({
  paused: z.boolean(),
  canSkip: z.boolean(),
  canReplayAudio: z.boolean(),
});
export type HostControlsState = z.infer<typeof HostControlsStateSchema>;

export const ConnectedClientsCountSchema = z.object({
  tv: z.number().int().min(0),
  player: z.number().int().min(0),
  admin: z.number().int().min(0),
});
export type ConnectedClientsCount = z.infer<typeof ConnectedClientsCountSchema>;

export const GameStateSnapshotSchema = z.object({
  gameId: z.string().min(1).nullable(),
  phase: GamePhaseSchema,
  roundIndex: z.number().int().min(0),
  totalRounds: z.number().int().min(0),
  currentRound: RoundDefinitionSchema.nullable(),
  players: z.array(PlayerInGameSchema),
  hostControls: HostControlsStateSchema,
  connectedClients: ConnectedClientsCountSchema,
  serverTimestamp: z.number().int().positive(),
});
export type GameStateSnapshot = z.infer<typeof GameStateSnapshotSchema>;

export const NetworkInfoSchema = z.object({
  lanIp: z.string().min(1),
  serverPort: z.number().int().positive(),
  webPort: z.number().int().positive(),
  joinUrl: z.string().url(),
  tvUrl: z.string().url(),
  adminUrl: z.string().url(),
  qrCodeDataUrl: z.string().startsWith('data:image/png;base64,'),
  qrCodeSvg: z.string().includes('<svg'),
});
export type NetworkInfo = z.infer<typeof NetworkInfoSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  timestamp: z.string().min(1),
  uptimeSec: z.number().min(0),
  db: z.literal('ok'),
  questionCount: z.number().int().min(0),
  registeredRounds: z.array(RoundTypeIdSchema),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ClientRegisterPayloadSchema = z.object({
  role: ClientRoleSchema,
  playerId: z.string().min(1).optional(),
});
export type ClientRegisterPayload = z.infer<typeof ClientRegisterPayloadSchema>;

export const PingPayloadSchema = z.object({
  clientSentAt: z.number().finite(),
});
export type PingPayload = z.infer<typeof PingPayloadSchema>;

export const PongPayloadSchema = z.object({
  clientSentAt: z.number().finite(),
  serverTimestamp: z.number().int().positive(),
});
export type PongPayload = z.infer<typeof PongPayloadSchema>;

export const HostControlPayloadSchema = z.object({
  action: HostActionSchema,
});
export type HostControlPayload = z.infer<typeof HostControlPayloadSchema>;

export const SystemErrorPayloadSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});
export type SystemErrorPayload = z.infer<typeof SystemErrorPayloadSchema>;
