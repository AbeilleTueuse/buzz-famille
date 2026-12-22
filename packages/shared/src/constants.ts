export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const OPTIMAL_SINGLE_ROW_PLAYERS = 6;

export const GAME_PHASES = [
  'LOBBY',
  'ROUND_INTRO',
  'QUESTION_READING',
  'ANSWERING',
  'REVEAL',
  'ACTION_PHASE',
  'SCOREBOARD',
  'PODIUM_FINAL',
] as const;

export const ROUND_TYPE_IDS = [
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

export const HOST_ACTIONS = ['pause', 'resume', 'skip', 'replay_audio'] as const;

export interface CharacterDescriptor {
  id: string;
  name: string;
  accentColor: string;
  tagline: string;
}

export const DEFAULT_CHARACTERS: readonly CharacterDescriptor[] = [
  { id: 'char-1', name: 'Milo', accentColor: '#FF5A5F', tagline: 'Le sprinter du buzzer' },
  { id: 'char-2', name: 'Zoé', accentColor: '#00C2FF', tagline: 'Cerveau turbo' },
  { id: 'char-3', name: 'Léon', accentColor: '#FFD166', tagline: 'Roi de la tarte' },
  { id: 'char-4', name: 'Nora', accentColor: '#06D6A0', tagline: 'Toujours zen' },
  { id: 'char-5', name: 'Paco', accentColor: '#9B5DE5', tagline: 'As du bluff' },
  { id: 'char-6', name: 'Iris', accentColor: '#F15BB5', tagline: 'Reine des séries' },
  { id: 'char-7', name: 'Téo', accentColor: '#FF9F1C', tagline: 'Fan de cinéma' },
  { id: 'char-8', name: 'Lina', accentColor: '#4CC9F0', tagline: 'Chasseuse de records' },
];

export const SOCKET_EVENTS = {
  CLIENT_REGISTER: 'client:register',
  SYSTEM_PING: 'system:ping',
  SYSTEM_PONG: 'system:pong',
  SYSTEM_ERROR: 'system:error',
  GAME_STATE: 'game:state',
  HOST_CONTROL: 'host:control',
} as const;
