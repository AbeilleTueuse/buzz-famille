export const WAGER_AMOUNTS = [100, 250, 500] as const;
export const BUZZER_SOUNDS = [
  'klaxon',
  'cow',
  'train',
  'boing',
  'laser',
  'bell',
  'duck',
  'siren',
] as const;
export function defaultBuzzer(seatIndex: number) {
  return BUZZER_SOUNDS[seatIndex % BUZZER_SOUNDS.length] ?? BUZZER_SOUNDS[0];
}
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const OPTIMAL_SINGLE_ROW_PLAYERS = 6;

export const GAME_PHASES = [
  'HOME_MENU',
  'LOBBY',
  'PLAYER_INTRO',
  'ROUND_INTRO',
  'THEME_SELECT',
  'QUESTION_READING',
  'ANSWERING',
  'REVEAL',
  'ACTION_PHASE',
  'SCOREBOARD',
  'PODIUM_FINAL',
] as const;

export const MENU_VIEWS = ['HOME', 'FAMILY', 'TROPHIES', 'SETTINGS'] as const;

export const HOME_MENU_ITEMS = ['play', 'family', 'trophies', 'pair', 'settings'] as const;

export const LOBBY_STEPS = ['SELECT_PRESET', 'CUSTOM_ROUNDS', 'SEATING'] as const;

export const LOBBY_MENU_ITEMS = ['start'] as const;

export const GAME_PRESET_IDS = ['short', 'long', 'custom'] as const;

export const ACTION_PHASE_KINDS = ['pie-throw', 'point-steal'] as const;

export const PIE_FIGHT_CONFIG = {
  INITIAL_LIVES: 2,
  ACTION_TIMEOUT_MS: 12_000,
  MAX_QUESTIONS_SAFETY_CAP: 60,
  PLACEMENT_POINTS_BY_PLAYER_COUNT: {
    2: [1000, 0],
    3: [1000, 500, 0],
    4: [1000, 500, 250, 0],
    5: [1000, 600, 400, 200, 0],
    6: [1000, 700, 500, 300, 150, 0],
    7: [1000, 750, 550, 400, 250, 100, 0],
    8: [1000, 800, 600, 450, 300, 200, 100, 0],
  },
} as const;

export const POINT_STEALER_CONFIG = {
  OTHER_CORRECT_POINTS: 0,
  STEAL_AMOUNT: 300,
  VICTIM_LOSS_AMOUNT: 300,
  EMPTY_BANK_FALLBACK_POINTS: 300,
  ACTION_TIMEOUT_MS: 12_000,
} as const;

export const SPEED_BUZZER_TIER_POINTS = [500, 350, 250, 175, 125, 100, 75, 50] as const;

export const FINAL_COUNTDOWN_CONFIG = {
  MAX_ALTITUDE_MS: 30_000,
  DEFAULT_EQUAL_START_MS: 18_000,
  LEADER_START_MS: 24_000,
  MIN_START_MS: 3_000,
  ZERO_SCORE_FLOOR_MS: 3_000,
  FASTEST_BOOST_MS: 2_000,
  CORRECT_BOOST_MS: 800,
  WRONG_DROP_MS: 2_200,
  BASE_DRAIN_RATE: 0.85,
  DRAIN_RATE_STEP: 0.12,
  MAX_DRAIN_RATE: 1.85,
} as const;

export const HOST_MOODS = [
  'idle',
  'speaking',
  'celebrate',
  'impressed',
  'sarcastic',
  'clash',
  'shocked',
] as const;

export const HOST_STINGERS = ['none', 'fahh', 'new_leader', 'sweep', 'speed_king'] as const;

export const HOST_NAME_TONES = ['hype', 'tease', 'question'] as const;
export const HOST_NAME_SLOTS = ['none', 'prefix', 'suffix'] as const;

export interface PresetRoundSpec {
  roundTypeId: (typeof ROUND_TYPE_IDS)[number];
  questionCount: number;
  timeLimitSec: number;
}

export interface GamePresetDescriptor {
  id: (typeof GAME_PRESET_IDS)[number];
  label: string;
  detail: string;
  rounds: readonly PresetRoundSpec[];
  soloTestMode: boolean;
}

export const GAME_PRESETS: readonly GamePresetDescriptor[] = [
  {
    id: 'short',
    label: 'Partie courte',
    detail: '2 manches + Sprint Final',
    rounds: [
      { roundTypeId: 'point-builder', questionCount: 6, timeLimitSec: 15 },
      { roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 },
      { roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 12 },
    ],
    soloTestMode: false,
  },
  {
    id: 'long',
    label: 'Partie longue',
    detail: '4 manches + Sprint Final',
    rounds: [
      { roundTypeId: 'point-builder', questionCount: 6, timeLimitSec: 15 },
      { roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 },
      { roundTypeId: 'speed-buzzer', questionCount: 6, timeLimitSec: 12 },
      { roundTypeId: 'point-stealer', questionCount: 5, timeLimitSec: 15 },
      { roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 12 },
    ],
    soloTestMode: false,
  },
  {
    id: 'custom',
    label: 'Partie personnalisée',
    detail: 'Choisis tes manches à la carte',
    rounds: [
      { roundTypeId: 'point-builder', questionCount: 6, timeLimitSec: 15 },
      { roundTypeId: 'pie-fight', questionCount: 20, timeLimitSec: 15 },
      { roundTypeId: 'final-countdown', questionCount: 15, timeLimitSec: 12 },
    ],
    soloTestMode: false,
  },
];

export const CONTROLLER_STATUSES = ['identifying', 'ready'] as const;

export const MENU_NAV_DIRECTIONS = ['up', 'down', 'left', 'right', 'ok', 'back'] as const;

export const CONTROLLER_COLORS = [
  '#FF5A5F',
  '#00C2FF',
  '#FFD166',
  '#06D6A0',
  '#9B5DE5',
  '#F15BB5',
  '#FF9F1C',
  '#4CC9F0',
] as const;

export const DEFAULT_APP_SETTINGS = {
  autoOpenQrOnLaunch: true,
  hostVolume: 0.6,
  musicVolume: 0.35,
  sfxVolume: 1,
  muted: false,
  playtestJournalEnabled: true,
} as const;

export const ROUND_TYPE_IDS = [
  'point-builder',
  'classic',
  'speed-buzzer',
  'pie-fight',
  'pass-the-bomb',
  'point-stealer',
  'high-stakes',
  'stop-the-clock',
  'true-or-false',
  'mystery-box',
  'final-countdown',
] as const;

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

export const CLIENT_ROLES = ['tv', 'player', 'admin'] as const;

export const CHARACTER_POSES = ['idle', 'happy', 'shocked', 'thinking'] as const;

export const EFFECT_OVERLAYS = ['pie_splat', 'smoke', 'confetti', 'crown'] as const;

export const HOST_ACTIONS = ['pause', 'resume', 'skip', 'skip_round', 'replay_audio', 'restart', 'quit'] as const;

export const STAGE3D_QUALITIES = ['low', 'medium', 'high'] as const;

export const DEFAULT_TV_DISPLAY_STATE = {
  stage3dEnabled: true,
  quality: 'high' as const,
  benchmark: false,
  benchmarkRunId: 0,
  showFps: false,
} as const;

export const CHARACTER_GENDERS = ['m', 'f', 'any'] as const;
export type CharacterGender = (typeof CHARACTER_GENDERS)[number];

export interface CharacterDescriptor {
  id: string;
  name: string;
  accentColor: string;
  tagline: string;
  gender: CharacterGender;
}

export const DEFAULT_CHARACTERS: readonly CharacterDescriptor[] = [
  {
    id: 'char-1',
    name: 'Bébé',
    accentColor: '#4CC9F0',
    tagline: 'Mini format, maxi réflexes',
    gender: 'm',
  },
  {
    id: 'char-2',
    name: 'Alien',
    accentColor: '#06D6A0',
    tagline: "Venu d'ailleurs pour buzzer",
    gender: 'm',
  },
  {
    id: 'char-3',
    name: 'Prof de Sport',
    accentColor: '#FF5A5F',
    tagline: 'Prêt pour le sprint final',
    gender: 'm',
  },
  {
    id: 'char-4',
    name: 'Croco',
    accentColor: '#FFD166',
    tagline: 'Croque les points à pleines dents',
    gender: 'm',
  },
];

export function getCharacterGender(avatarId: string | null | undefined): CharacterGender {
  if (!avatarId) {
    return 'any';
  }
  const found = DEFAULT_CHARACTERS.find((c) => c.id === avatarId);
  return found?.gender ?? 'any';
}

export const SOCKET_EVENTS = {
  CLIENT_REGISTER: 'client:register',
  CONTROLLER_REGISTER: 'controller:register',
  CONTROLLER_IDENTIFY: 'controller:identify',
  SYSTEM_PING: 'system:ping',
  SYSTEM_PONG: 'system:pong',
  SYSTEM_ERROR: 'system:error',
  GAME_STATE: 'game:state',
  HOST_CONTROL: 'host:control',
  MENU_NAVIGATE: 'menu:navigate',
  MENU_SELECT_VIEW: 'menu:select_view',
  QR_TOGGLE: 'qr:toggle',
  SETTINGS_UPDATE: 'settings:update',
  FAMILY_DELETE_PROFILE: 'family:delete_profile',
  FAMILY_UPDATE_AVATAR: 'family:update_avatar',
  PLAYER_JOIN: 'player:join',
  PLAYER_RECONNECT: 'player:reconnect',
  PLAYER_LEAVE: 'player:leave',
  PLAYER_SELECT_AVATAR: 'player:select_avatar',
  PLAYER_SESSION: 'player:session',
  LOBBY_UPDATE_CONFIG: 'lobby:update_config',
  LOBBY_TOGGLE_SEAT: 'lobby:toggle_seat',
  GAME_START: 'game:start',
  GAME_RESET: 'game:reset',
  PLAYER_SELECT_THEME: 'player:select_theme',
  PLAYER_WAGER: 'player:wager',
  PLAYER_ANSWER: 'player:answer',
  PLAYER_ACTION: 'player:action',
  AUDIO_REPLAY: 'audio:replay',
  TV_QUESTION_AUDIO_ENDED: 'tv:question_audio_ended',
  TV_AUDIO_TELEMETRY: 'tv:audio_telemetry',
  TV_TECH_TELEMETRY: 'tv:tech_telemetry',
  PLAYER_LATENCY_REPORT: 'player:latency_report',
  TV_DISPLAY_STATE: 'tv:display_state',
  ADMIN_UPDATE_TV_DISPLAY: 'admin:update_tv_display',
  ADMIN_SET_HOST: 'admin:set_host',
} as const;
