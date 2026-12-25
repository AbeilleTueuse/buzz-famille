import type { HostMood } from '@buzz/shared';
import type { StudioMood } from '../components/BuzzStudioBackdrop';

export type Stage3DCameraPreset =
  | 'wide_establish'
  | 'question_wide'
  | 'player_closeup'
  | 'host_closeup'
  | 'pie_track'
  | 'sprint'
  | 'podium'
  | 'podium_sweep';

export type Stage3DCharacterAnimState =
  | 'idle'
  | 'thinking'
  | 'buzz_lock'
  | 'joy'
  | 'disappointment'
  | 'aiming'
  | 'impact'
  | 'neighbor_flinch'
  | 'eliminated';

export interface Stage3DPieEvent {
  id: string;
  actorSeatIndex: number;
  targetSeatIndex: number;
  /** 0..1 : progression du vol de la tarte entre catapulte et cible. */
  progress: number;
  /** True pendant la phase d'armement / visée avant le départ du projectile. */
  isAiming: boolean;
  /** True dès l'impact (gerbe crème + recul). */
  impacted: boolean;
  /** Secondes écoulées depuis l'impact (0 si non impacté). */
  timeSinceImpactSec: number;
}

export type Stage3DTowerVisualState =
  'draining' | 'frozen' | 'correct' | 'wrong' | 'stabilized' | 'eliminated';

export interface Stage3DSeatViewModel {
  seatIndex: number;
  playerId: string;
  name: string;
  avatarId: string;
  podiumColor: string;
  score: number;
  podiumSlot?: number;
  lift?: number;
  rank: number;
  hasAnswered: boolean;
  buzzPressed: boolean;
  animState: Stage3DCharacterAnimState;
  /** Progression 0..1 de l'animation active (impact, buzz_lock, aiming). */
  animProgress: number;
  /** Trace de crème persistante sur le buste/visage. */
  hasPieSplat: boolean;
  /** Vies restantes en mode pie-fight (null hors pie-fight). */
  lives: number | null;
  maxLives: number | null;
  eliminated: boolean;
  /** Orientation optionnelle du regard/buste vers un autre siège. */
  tower?: {
    fallProgress?: number;
    altitude: number;
    frozen: boolean;
    outcome: import('@buzz/shared').FinalCountdownTowerOutcome;
    visualState?: Stage3DTowerVisualState;
  };
  lookAtHost?: boolean;
  lookAtSeatIndex: number | null;
  /** Mise en valeur du pupitre (leader, cible, décideur). */
  highlighted: boolean;
  /** Résultat discret du pupitre uniquement en phase REVEAL (jamais avant). */
  revealVerdict: 'none' | 'correct' | 'wrong';
}

export interface Stage3DRickViewModel {
  mood: HostMood;
  speaking: boolean;
  highlight: boolean;
  wave: boolean;
}

export interface Stage3DSceneState {
  cameraPreset: Stage3DCameraPreset;
  /** Index du siège visé par player_closeup. */
  cameraFocusSeatIndex: number;
  /** Progression locale normalisée (0..1) pour le travelling caméra interne. */
  cameraTimeSec: number;
  /** Vitesse d'amortissement caméra (plus haute = transition plus nerveuse). */
  cameraLerpSpeed: number;
  studioMood: StudioMood;
  /** Texte principal affiché sur l'écran panoramique courbe. */
  screenTitle: string;
  /** Sous-titre secondaire sur l'écran panoramique. */
  screenSubtitle: string;
  /** Accent hex sur l'écran panoramique et les néons de plateau. */
  accentHex: string;
  /** Identifiant optionnel de manche pour le motif de l'écran panoramique. */
  roundThemeId?: string;
  /** Intensité de réaction du public (0 = calme, 1 = acclamation). */
  crowdExcitement: number;
  rick: Stage3DRickViewModel;
  seats: Stage3DSeatViewModel[];
  transfer?: {
    actor: number;
    victim: number;
    debit: number;
    total: number;
    bank: number;
    progress: number;
  };
  podium?: boolean;
  show?: ReturnType<typeof import('./sequence').director>;
  introProgress?: number;
  closingProgress?: number;
  paused?: boolean;
  aliveCount?: number;
  phaseAgeSec?: number;
  bomb?: { from: number; to: number; progress: number; burst: number | null; fuse: number };
  activePie: Stage3DPieEvent | null;
  /** Vrai si le navigateur préfère réduire les animations (coupe les secousses). */
  reducedMotion: boolean;
}

export interface Stage3DBenchmarkPlayerHud {
  playerId: string;
  name: string;
  avatarId: string;
  podiumColor: string;
  score: number;
  previousScore: number;
  rank: number;
  hasAnswered: boolean;
  choiceIndex: number | null;
  isCorrect: boolean;
  pointsDelta: number;
  lives: number;
  maxLives: number;
  eliminated: boolean;
}

export interface Stage3DBenchmarkHudState {
  elapsedSec: number;
  durationSec: number;
  segmentId: string;
  segmentLabel: string;
  mode: 'none' | 'question' | 'reveal' | 'pie';
  questionText: string;
  questionCategory: string;
  choices: readonly [string, string, string, string];
  correctIndex: number;
  timerRatio: number;
  players: Stage3DBenchmarkPlayerHud[];
  pieBanner: {
    actorName: string;
    targetName: string;
    statusText: string;
    impacted: boolean;
  } | null;
  done: boolean;
}
