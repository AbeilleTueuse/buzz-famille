import { z } from 'zod';
import {
  BUZZER_SOUNDS,
  WAGER_AMOUNTS,
  ACTION_PHASE_KINDS,
  CHARACTER_GENDERS,
  CHARACTER_POSES,
  CLIENT_ROLES,
  CONTROLLER_STATUSES,
  DIFFICULTIES,
  EFFECT_OVERLAYS,
  GAME_PHASES,
  GAME_PRESET_IDS,
  HOST_ACTIONS,
  HOST_MOODS,
  HOST_NAME_SLOTS,
  HOST_NAME_TONES,
  HOST_STINGERS,
  HOME_MENU_ITEMS,
  LOBBY_MENU_ITEMS,
  LOBBY_STEPS,
  MAX_PLAYERS,
  MENU_NAV_DIRECTIONS,
  MENU_VIEWS,
  MIN_PLAYERS,
  ROUND_TYPE_IDS,
  STAGE3D_QUALITIES,
} from './constants.js';

export const GamePhaseSchema = z.enum(GAME_PHASES);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

export const GamePresetIdSchema = z.enum(GAME_PRESET_IDS);
export type GamePresetId = z.infer<typeof GamePresetIdSchema>;

export const MenuViewSchema = z.enum(MENU_VIEWS);
export type MenuView = z.infer<typeof MenuViewSchema>;

export const HomeMenuItemSchema = z.enum(HOME_MENU_ITEMS);
export type HomeMenuItem = z.infer<typeof HomeMenuItemSchema>;

export const LobbyMenuItemSchema = z.enum(LOBBY_MENU_ITEMS);
export type LobbyMenuItem = z.infer<typeof LobbyMenuItemSchema>;

export const LobbyStepSchema = z.enum(LOBBY_STEPS);
export type LobbyStep = z.infer<typeof LobbyStepSchema>;

export const ControllerStatusSchema = z.enum(CONTROLLER_STATUSES);
export type ControllerStatus = z.infer<typeof ControllerStatusSchema>;

export const MenuNavDirectionSchema = z.enum(MENU_NAV_DIRECTIONS);
export type MenuNavDirection = z.infer<typeof MenuNavDirectionSchema>;

export const AppSettingsSchema = z.object({
  autoOpenQrOnLaunch: z.boolean(),
  hostVolume: z.number().min(0).max(1),
  musicVolume: z.number().min(0).max(1),
  sfxVolume: z.number().min(0).max(1),
  muted: z.boolean(),
  playtestJournalEnabled: z.boolean().default(true),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const AppSettingsPatchSchema = AppSettingsSchema.partial();
export type AppSettingsPatch = z.infer<typeof AppSettingsPatchSchema>;

export const ControllerDeviceSchema = z.object({
  deviceId: z.string().min(1),
  controllerNumber: z.number().int().min(1),
  status: ControllerStatusSchema,
  isHost: z.boolean(),
  label: z.string().min(1).max(32),
  color: z.string().min(1),
  playerId: z.string().min(1).nullable(),
  playerName: z.string().min(1).max(24).nullable(),
  avatarId: z.string().min(1).nullable(),
  connectedAt: z.number().int().positive(),
});
export type ControllerDevice = z.infer<typeof ControllerDeviceSchema>;

export const ReigningChampionSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1).max(24),
  avatarId: z.string().min(1),
  score: z.number().int(),
  wins: z.number().int().min(0),
  playedAt: z.string().min(1),
});
export type ReigningChampion = z.infer<typeof ReigningChampionSchema>;

export const RoundTypeIdSchema = z.enum(ROUND_TYPE_IDS);
export type RoundTypeId = z.infer<typeof RoundTypeIdSchema>;

export const MenuStateSchema = z.object({
  activeView: MenuViewSchema,
  focusIndex: z.number().int().min(0),
  lobbyStep: LobbyStepSchema,
  lobbyFocusIndex: z.number().int().min(0),
  selectedPresetId: GamePresetIdSchema.nullable(),
  customRoundIds: z
    .array(RoundTypeIdSchema)
    .default(['point-builder', 'pie-fight', 'final-countdown']),
  qrModalOpen: z.boolean(),
  settingsSavedAt: z.number().int().positive().nullable(),
  familyRevision: z.number().int().min(0),
});
export type MenuState = z.infer<typeof MenuStateSchema>;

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

export const BuzzerSoundIdSchema = z.enum(BUZZER_SOUNDS);
export type BuzzerSoundId = z.infer<typeof BuzzerSoundIdSchema>;
export const PlayerProfileSchema = z.object({
  buzzerSoundId: BuzzerSoundIdSchema.optional(),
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
  ttsDurationMs: z.number().int().positive().nullable().default(null),
  tags: z.array(z.string()),
});
export type Question = z.infer<typeof QuestionSchema>;

/** Version publique d'une question envoyée aux clients (sans correctIndex). */
export const PublicQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  difficulty: DifficultySchema,
  textScreen: z.string().min(1),
  textTts: z.string().min(1),
  choices: QuestionChoicesSchema,
  ttsFilename: z.string().min(1).nullable(),
  ttsDurationMs: z.number().int().positive().nullable().default(null),
  questionNumber: z.number().int().min(1),
  totalQuestionsInRound: z.number().int().min(1),
});
export type PublicQuestion = z.infer<typeof PublicQuestionSchema>;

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
  skipThemeSelection: z.boolean().optional(),
  unlimitedUntilWinner: z.boolean().optional(),
});
export type RoundDefinition = z.infer<typeof RoundDefinitionSchema>;

export const LobbyRoundConfigSchema = z.object({
  roundTypeId: RoundTypeIdSchema,
  questionCount: z.number().int().min(1).max(20),
  timeLimitSec: z.number().int().min(5).max(60),
});
export type LobbyRoundConfig = z.infer<typeof LobbyRoundConfigSchema>;

export const GameConfigSchema = z.object({
  rounds: z.array(LobbyRoundConfigSchema).min(1).max(10),
  soloTestMode: z.boolean(),
  selectedCategories: z.array(z.string()),
});
export type GameConfig = z.infer<typeof GameConfigSchema>;

export const HostMoodSchema = z.enum(HOST_MOODS);
export type HostMood = z.infer<typeof HostMoodSchema>;

export const HostStingerSchema = z.enum(HOST_STINGERS);
export type HostStinger = z.infer<typeof HostStingerSchema>;

export const HostNameToneSchema = z.enum(HOST_NAME_TONES);
export type HostNameTone = z.infer<typeof HostNameToneSchema>;

export const HostNameSlotSchema = z.enum(HOST_NAME_SLOTS);
export type HostNameSlot = z.infer<typeof HostNameSlotSchema>;

export const CharacterGenderSchema = z.enum(CHARACTER_GENDERS);
export const HostLineGenderSchema = CharacterGenderSchema;
export type HostLineGender = z.infer<typeof HostLineGenderSchema>;

export const HostLineEntrySchema = z.object({
  id: z.string().min(1),
  context: z.string().min(1),
  mood: HostMoodSchema,
  nameSlot: HostNameSlotSchema,
  nameTone: HostNameToneSchema.nullable(),
  gender: HostLineGenderSchema.default('any'),
  textScreen: z.string().min(1),
  textTts: z.string().min(1),
  ttsStyle: z.string().min(1),
});
export type HostLineEntry = z.infer<typeof HostLineEntrySchema>;

export const HostNameToneConfigSchema = z.object({
  template: z.string().min(1),
  ttsStyle: z.string().min(1),
});
export type HostNameToneConfig = z.infer<typeof HostNameToneConfigSchema>;

export const HostLinesCatalogSchema = z.object({
  version: z.number().int().min(1),
  model: z.string().min(1),
  voice: z.string().min(1),
  nameTones: z.record(HostNameToneSchema, HostNameToneConfigSchema),
  lines: z.array(HostLineEntrySchema).min(1),
});
export type HostLinesCatalog = z.infer<typeof HostLinesCatalogSchema>;

export const HostAudioClipSchema = z.object({
  url: z.string().min(1),
  durationMs: z.number().int().positive(),
  gapAfterMs: z.number().int().min(0).default(130),
});
export type HostAudioClip = z.infer<typeof HostAudioClipSchema>;

export const HostAudioCueSchema = z.object({
  id: z.string().min(1),
  lineId: z.string().min(1),
  mood: HostMoodSchema,
  textScreen: z.string().min(1),
  targetPlayerId: z.string().min(1).nullable().default(null),
  clips: z.array(HostAudioClipSchema),
  totalDurationMs: z.number().int().min(0),
});
export type HostAudioCue = z.infer<typeof HostAudioCueSchema>;

export const PlayerIntroStateSchema = z.object({
  stepIndex: z.number().int().min(0),
  totalSteps: z.number().int().min(1),
  currentPlayerId: z.string().min(1).nullable(),
  currentPlayerName: z.string().min(1).nullable(),
  currentPlayerAvatarId: z.string().min(1).nullable(),
  archetypeLabel: z.string().min(1).nullable(),
  statHighlights: z.array(z.string()).default([]),
});
export type PlayerIntroState = z.infer<typeof PlayerIntroStateSchema>;

export const HostReactionSchema = z.object({
  mood: HostMoodSchema,
  line: z.string().min(1),
  stinger: HostStingerSchema,
  targetPlayerId: z.string().min(1).nullable().default(null),
});
export type HostReaction = z.infer<typeof HostReactionSchema>;

export const AssetsManifestSchema = z.object({
  characters: z.array(z.string()),
  host: z.array(z.string()),
  sfx: z.array(z.string()),
});
export type AssetsManifest = z.infer<typeof AssetsManifestSchema>;

export const FinalCountdownTowerStatusSchema = z.enum(['alive', 'frozen', 'eliminated']);
export type FinalCountdownTowerStatus = z.infer<typeof FinalCountdownTowerStatusSchema>;

export const FinalCountdownTowerOutcomeSchema = z.enum([
  'none',
  'boost',
  'saved',
  'drop',
  'eliminated',
]);
export type FinalCountdownTowerOutcome = z.infer<typeof FinalCountdownTowerOutcomeSchema>;

export const FinalCountdownTowerStateSchema = z.object({
  playerId: z.string().min(1),
  altitudeMs: z.number().min(0),
  previousAltitudeMs: z.number().min(0),
  maxAltitudeMs: z.number().positive(),
  status: FinalCountdownTowerStatusSchema,
  eliminatedOrder: z.number().int().min(1).nullable(),
  lastDeltaMs: z.number(),
  lastOutcome: FinalCountdownTowerOutcomeSchema,
});
export type FinalCountdownTowerState = z.infer<typeof FinalCountdownTowerStateSchema>;

export const FinalCountdownRoundStateSchema = z.object({
  kind: z.literal('final-countdown'),
  maxAltitudeMs: z.number().positive(),
  drainRate: z.number().positive(),
  isDraining: z.boolean(),
  drainStartedAtMs: z.number().int().positive().nullable(),
  aliveCount: z.number().int().min(0),
  totalPlayers: z.number().int().min(0),
  winnerPlayerId: z.string().min(1).nullable(),
  recentlyEliminatedIds: z.array(z.string().min(1)),
  towers: z.array(FinalCountdownTowerStateSchema),
});
export type FinalCountdownRoundState = z.infer<typeof FinalCountdownRoundStateSchema>;

export const PieFightPlayerStatusSchema = z.enum(['alive', 'eliminated']);
export type PieFightPlayerStatus = z.infer<typeof PieFightPlayerStatusSchema>;

export const PieFightPlayerStateSchema = z.object({
  playerId: z.string().min(1),
  lives: z.number().int().min(0),
  maxLives: z.number().int().positive(),
  status: PieFightPlayerStatusSchema,
  eliminatedOrder: z.number().int().min(1).nullable(),
  placementBonus: z.number().int().min(0),
});
export type PieFightPlayerState = z.infer<typeof PieFightPlayerStateSchema>;

export const PieFightRoundStateSchema = z.object({
  kind: z.literal('pie-fight'),
  maxLives: z.number().int().positive(),
  aliveCount: z.number().int().min(0),
  totalPlayers: z.number().int().min(0),
  winnerPlayerId: z.string().min(1).nullable(),
  recentlyEliminatedIds: z.array(z.string().min(1)),
  players: z.array(PieFightPlayerStateSchema),
});
export type PieFightRoundState = z.infer<typeof PieFightRoundStateSchema>;

export const WagerSchema = z.union([
  z.literal(WAGER_AMOUNTS[0]),
  z.literal(WAGER_AMOUNTS[1]),
  z.literal(WAGER_AMOUNTS[2]),
]);
export type Wager = z.infer<typeof WagerSchema>;
export const PlayerWagerPayloadSchema = z.object({
  amount: WagerSchema,
  questionId: z.string().min(1),
  sessionToken: z.string().min(1).optional(),
});
export type PlayerWagerPayload = z.infer<typeof PlayerWagerPayloadSchema>;
export const BombStateSchema = z.object({
  kind: z.literal('pass-the-bomb'),
  holderId: z.string().min(1),
  turnId: z.string().uuid(),
  previousHolderId: z.string().nullable(),
  lastFailed: z.boolean(),
  changedAt: z.number(),
  exploded: z.boolean(),
});
export const StakesStateSchema = z.object({
  kind: z.literal('high-stakes'),
  wagers: z.record(z.string(), WagerSchema),
});
export const RoundPublicStateSchema = z.discriminatedUnion('kind', [
  FinalCountdownRoundStateSchema,
  PieFightRoundStateSchema,
  BombStateSchema,
  StakesStateSchema,
]);
export type RoundPublicState = z.infer<typeof RoundPublicStateSchema>;

export const ActionPhaseKindSchema = z.enum(ACTION_PHASE_KINDS);
export type ActionPhaseKind = z.infer<typeof ActionPhaseKindSchema>;

export const ActionPhaseStateSchema = z.object({
  kind: ActionPhaseKindSchema,
  actorPlayerId: z.string().min(1),
  actorName: z.string().min(1).max(24),
  actorAvatarId: z.string().min(1),
  rouletteTargets: z.array(z.string().min(1)).min(1).max(8).optional(),
  rouletteStartedAtMs: z.number().int().optional(),
  roulettePausedAtMs: z.number().int().optional(),
  rouletteStepMs: z.number().int().positive().optional(),
  eligibleTargetIds: z.array(z.string().min(1)),
  promptTitle: z.string().min(1),
  promptSubtitle: z.string().min(1),
  pointsAmount: z.number().int().min(0),
  resolvedTargetId: z.string().min(1).nullable(),
  resolvedTargetName: z.string().min(1).nullable(),
  actualPointsDelta: z.number().int(),
  autoSelected: z.boolean(),
});
export type ActionPhaseState = z.infer<typeof ActionPhaseStateSchema>;

export const PlayerAnswerSummarySchema = z.object({
  playerId: z.string().min(1),
  choiceIndex: z.number().int().min(0).max(3).nullable(),
  isCorrect: z.boolean(),
  responseTimeMs: z.number().int().min(0).nullable(),
  pointsEarned: z.number().int(),
  streakBonus: z.number().int().min(0),
  newStreak: z.number().int().min(0),
  previousScore: z.number().int(),
  score: z.number().int(),
  previousRank: z.number().int().min(1),
  rank: z.number().int().min(1),
  rankDelta: z.number().int(),
  speedRank: z.number().int().min(1).nullable(),
  towerDeltaMs: z.number().nullable().optional(),
});
export type PlayerAnswerSummary = z.infer<typeof PlayerAnswerSummarySchema>;

export const QuestionRevealSchema = z.object({
  questionId: z.string().min(1),
  correctIndex: z.number().int().min(0).max(3),
  choiceCounts: z.tuple([
    z.number().int().min(0),
    z.number().int().min(0),
    z.number().int().min(0),
    z.number().int().min(0),
  ]),
  playerResults: z.array(PlayerAnswerSummarySchema),
  isNewLeader: z.boolean(),
  newLeaderId: z.string().min(1).nullable(),
  questionWinnerId: z.string().min(1).nullable(),
  fastestCorrectPlayerId: z.string().min(1).nullable(),
  hostReaction: HostReactionSchema,
});
export type QuestionReveal = z.infer<typeof QuestionRevealSchema>;

export const GameAwardSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  playerId: z.string().min(1),
  playerName: z.string().min(1),
  avatarId: z.string().min(1),
  valueLabel: z.string().min(1),
});
export type GameAward = z.infer<typeof GameAwardSchema>;

export const PlayerInGameSchema = z.object({
  buzzerSoundId: BuzzerSoundIdSchema,
  playerId: z.string().min(1),
  name: z.string().min(1).max(24),
  avatarId: z.string().min(1),
  seatIndex: z
    .number()
    .int()
    .min(0)
    .max(MAX_PLAYERS - 1),
  podiumColor: z.string().min(1),
  score: z.number().int(),
  previousScore: z.number().int(),
  connected: z.boolean(),
  isHost: z.boolean(),
  streak: z.number().int().min(0),
  maxStreak: z.number().int().min(0),
  hasAnswered: z.boolean(),
  answerOrder: z.number().int().min(1).nullable(),
  lastPointsDelta: z.number().int(),
  correctCount: z.number().int().min(0),
  totalAnswered: z.number().int().min(0),
  avgResponseTimeMs: z.number().int().min(0),
  rank: z.number().int().min(1),
  previousRank: z.number().int().min(1),
  pose: CharacterPoseSchema,
  activeEffects: z.array(EffectOverlaySchema),
});
export type PlayerInGame = z.infer<typeof PlayerInGameSchema>;

export const HostControlsStateSchema = z.object({
  paused: z.boolean(),
  pausedBy: z.string().min(1).nullable().default(null),
  waitingForReconnect: z.boolean().optional(),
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

export const ThemeSelectionSchema = z.object({
  chooserPlayerId: z.string().min(1),
  chooserName: z.string().min(1).max(24),
  chooserAvatarId: z.string().min(1),
  categories: z.array(z.string().min(1)).min(1).max(4),
  selectedCategory: z.string().min(1).nullable(),
});
export type ThemeSelection = z.infer<typeof ThemeSelectionSchema>;

export const StageSequenceSchema = z.object({
  variant: z.enum(['intro', 'steady', 'change', 'turnaround']),
  durationMs: z.number().nonnegative(),
  cueOffsetMs: z.number().nonnegative(),
});
export const GameStateSnapshotSchema = z.object({
  stageSequence: StageSequenceSchema.optional(),
  gameId: z.string().min(1).nullable(),
  phase: GamePhaseSchema,
  config: GameConfigSchema,
  availableRounds: z.array(RoundDefinitionSchema),
  roundIndex: z.number().int().min(0),
  totalRounds: z.number().int().min(0),
  currentRound: RoundDefinitionSchema.nullable(),
  roundState: RoundPublicStateSchema.nullable().default(null),
  actionPhase: ActionPhaseStateSchema.nullable().default(null),
  themeSelection: ThemeSelectionSchema.nullable(),
  currentRoundTheme: z.string().min(1).nullable(),
  questionIndex: z.number().int().min(0),
  currentQuestion: PublicQuestionSchema.nullable(),
  reveal: QuestionRevealSchema.nullable(),
  hostAudioCue: HostAudioCueSchema.nullable().default(null),
  playerIntro: PlayerIntroStateSchema.nullable().default(null),
  phaseStartedAt: z.number().int().positive(),
  phaseEndsAt: z.number().int().positive().nullable(),
  remainingMsWhenPaused: z.number().int().min(0).nullable(),
  awards: z.array(GameAwardSchema),
  hostPlayerId: z.string().min(1).nullable(),
  hostControllerId: z.string().min(1).nullable(),
  hostPlayerName: z.string().min(1).max(24).nullable(),
  audioReplayCounter: z.number().int().min(0),
  nextTtsFilename: z.string().min(1).nullable(),
  settings: AppSettingsSchema,
  connectedControllers: z.array(ControllerDeviceSchema),
  menuState: MenuStateSchema,
  reigningChampion: ReigningChampionSchema.nullable(),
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
  webBuildId: z.string().nullable().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const PlayerRecentGameSchema = z.object({
  gameId: z.string().min(1),
  code: z.string().min(1),
  score: z.number().int(),
  rank: z.number().int().min(1).nullable(),
  correctAnswers: z.number().int().min(0),
  totalAnswers: z.number().int().min(0),
  avgResponseTimeMs: z.number().int().min(0),
  playedAt: z.string().min(1),
});
export type PlayerRecentGame = z.infer<typeof PlayerRecentGameSchema>;

export const PlayerStatsDetailSchema = z.object({
  player: PlayerProfileSchema,
  recentGames: z.array(PlayerRecentGameSchema),
});
export type PlayerStatsDetail = z.infer<typeof PlayerStatsDetailSchema>;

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

export const PlayerJoinPayloadSchema = z
  .object({
    playerId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(24).optional(),
    avatarId: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.playerId || data.name), {
    message: 'Un playerId ou un prénom est requis.',
  });
export type PlayerJoinPayload = z.infer<typeof PlayerJoinPayloadSchema>;

export const PlayerReconnectPayloadSchema = z.object({
  sessionToken: z.string().min(1),
});
export type PlayerReconnectPayload = z.infer<typeof PlayerReconnectPayloadSchema>;

export const PlayerSelectAvatarPayloadSchema = z.object({
  avatarId: z.string().min(1),
  sessionToken: z.string().min(1).optional(),
});
export type PlayerSelectAvatarPayload = z.infer<typeof PlayerSelectAvatarPayloadSchema>;

export const PlayerSessionPayloadSchema = z.object({
  sessionToken: z.string().min(1),
  playerId: z.string().min(1),
  name: z.string().min(1).max(24),
  avatarId: z.string().min(1),
  isHost: z.boolean(),
});
export type PlayerSessionPayload = z.infer<typeof PlayerSessionPayloadSchema>;

export const LobbyUpdateConfigPayloadSchema = z.object({
  config: GameConfigSchema,
});
export type LobbyUpdateConfigPayload = z.infer<typeof LobbyUpdateConfigPayloadSchema>;

export const LobbyToggleSeatPayloadSchema = z.object({
  deviceId: z.string().min(1).optional(),
  seated: z.boolean().optional(),
});
export type LobbyToggleSeatPayload = z.infer<typeof LobbyToggleSeatPayloadSchema>;

export const PlayerSelectThemePayloadSchema = z.object({
  categoryIndex: z.number().int().min(0).max(3),
  sessionToken: z.string().min(1).optional(),
});
export type PlayerSelectThemePayload = z.infer<typeof PlayerSelectThemePayloadSchema>;

export const PlayerAnswerPayloadSchema = z.object({
  turnId: z.string().uuid().optional(),
  choiceIndex: z.number().int().min(0).max(3),
  sessionToken: z.string().min(1).optional(),
});
export type PlayerAnswerPayload = z.infer<typeof PlayerAnswerPayloadSchema>;

export const PlayerActionPayloadSchema = z.object({
  targetPlayerId: z.string().min(1).optional(),
  sessionToken: z.string().min(1).optional(),
});
export type PlayerActionPayload = z.infer<typeof PlayerActionPayloadSchema>;

export const TvQuestionAudioEndedPayloadSchema = z.object({
  questionId: z.string().min(1),
});
export type TvQuestionAudioEndedPayload = z.infer<typeof TvQuestionAudioEndedPayloadSchema>;

export const ControllerRegisterPayloadSchema = z.object({
  deviceId: z.string().min(1).max(128),
  rememberedPlayerId: z.string().min(1).optional(),
});
export type ControllerRegisterPayload = z.infer<typeof ControllerRegisterPayloadSchema>;

export const ControllerIdentifyPayloadSchema = z
  .object({
    buzzerSoundId: BuzzerSoundIdSchema.nullish(),
    deviceId: z.string().min(1).max(128),
    playerId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(24).optional(),
    avatarId: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.playerId || data.name), {
    message: 'Un profil existant ou un prénom est requis.',
  });
export type ControllerIdentifyPayload = z.infer<typeof ControllerIdentifyPayloadSchema>;

export const MenuNavigatePayloadSchema = z.object({
  direction: MenuNavDirectionSchema,
  deviceId: z.string().min(1).optional(),
});
export type MenuNavigatePayload = z.infer<typeof MenuNavigatePayloadSchema>;

export const MenuSelectViewPayloadSchema = z.object({
  view: MenuViewSchema.optional(),
  focusIndex: z.number().int().min(0).optional(),
  enterLobby: z.boolean().optional(),
  returnHome: z.boolean().optional(),
  openCustomRounds: z.boolean().optional(),
  toggleCustomRound: RoundTypeIdSchema.optional(),
  confirmCustomRounds: z.boolean().optional(),
  deviceId: z.string().min(1).optional(),
});
export type MenuSelectViewPayload = z.infer<typeof MenuSelectViewPayloadSchema>;

export const QrTogglePayloadSchema = z.object({
  open: z.boolean().optional(),
  deviceId: z.string().min(1).optional(),
});
export type QrTogglePayload = z.infer<typeof QrTogglePayloadSchema>;

export const SettingsUpdatePayloadSchema = z.object({
  patch: AppSettingsPatchSchema,
  deviceId: z.string().min(1).optional(),
});
export type SettingsUpdatePayload = z.infer<typeof SettingsUpdatePayloadSchema>;

export const FamilyDeleteProfilePayloadSchema = z.object({
  playerId: z.string().min(1),
});
export type FamilyDeleteProfilePayload = z.infer<typeof FamilyDeleteProfilePayloadSchema>;

export const FamilyUpdateAvatarPayloadSchema = z.object({
  playerId: z.string().min(1),
  avatarId: z.string().min(1),
});
export type FamilyUpdateAvatarPayload = z.infer<typeof FamilyUpdateAvatarPayloadSchema>;

export const AudioReplayPayloadSchema = z.object({
  questionId: z.string().min(1),
  ttsFilename: z.string().min(1).nullable(),
  textTts: z.string().min(1),
  replayCounter: z.number().int().min(1),
});
export type AudioReplayPayload = z.infer<typeof AudioReplayPayloadSchema>;

export const SystemPowerStatusResponseSchema = z.object({
  available: z.boolean(),
});
export type SystemPowerStatusResponse = z.infer<typeof SystemPowerStatusResponseSchema>;

export const SystemPoweroffRequestSchema = z.object({
  deviceId: z.string().min(1).max(128).optional(),
});
export type SystemPoweroffRequest = z.infer<typeof SystemPoweroffRequestSchema>;

export const SystemPoweroffResponseSchema = z.object({
  ok: z.boolean(),
  message: z.string().min(1),
});
export type SystemPoweroffResponse = z.infer<typeof SystemPoweroffResponseSchema>;

export const Stage3DQualitySchema = z.enum(STAGE3D_QUALITIES);
export type Stage3DQuality = z.infer<typeof Stage3DQualitySchema>;

export const TvDisplayStateSchema = z.object({
  stage3dEnabled: z.boolean(),
  quality: Stage3DQualitySchema,
  benchmark: z.boolean(),
  benchmarkRunId: z.number().int().min(0),
  showFps: z.boolean(),
});
export type TvDisplayState = z.infer<typeof TvDisplayStateSchema>;

export const TvDisplayPatchSchema = z.object({
  stage3dEnabled: z.boolean().optional(),
  quality: Stage3DQualitySchema.optional(),
  benchmark: z.boolean().optional(),
  restartBenchmark: z.boolean().optional(),
  showFps: z.boolean().optional(),
});
export type TvDisplayPatch = z.infer<typeof TvDisplayPatchSchema>;

export const AdminSetHostPayloadSchema = z
  .object({
    deviceId: z.string().min(1).optional(),
    playerId: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.deviceId || data.playerId), {
    message: 'Un deviceId ou un playerId est requis.',
  });
export type AdminSetHostPayload = z.infer<typeof AdminSetHostPayloadSchema>;

export function rouletteTarget(action: ActionPhaseState, serverTime: number) {
  const { rouletteTargets: ids, rouletteStartedAtMs: start, rouletteStepMs: step } = action;
  if (!ids?.length || start === undefined || !step) return undefined;
  const elapsed = Math.max(0, (action.roulettePausedAtMs ?? serverTime) - start);
  return ids[Math.floor(elapsed / step) % ids.length];
}
