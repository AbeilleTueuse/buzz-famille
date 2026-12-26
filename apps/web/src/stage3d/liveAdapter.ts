import { closingTime, director, ease, progressAt, revealAt } from './sequence';
import { rouletteTarget } from '@buzz/shared';
import { compareStandings, SnapshotClock, remainingAltitude, transferFacts } from './roundFacts';
import { DEFAULT_CHARACTERS, type GameStateSnapshot } from '@buzz/shared';
import type { StudioMood } from '../components/BuzzStudioBackdrop';
import type {
  Stage3DCameraPreset,
  Stage3DCharacterAnimState,
  Stage3DPieEvent,
  Stage3DSceneState,
  Stage3DSeatViewModel,
} from './types';

const DEFAULT_DEMO_SEATS: readonly {
  id: string;
  name: string;
  avatarId: string;
  color: string;
}[] = [
  { id: 'demo-seat-0', name: 'Joueur 1', avatarId: 'char-1', color: '#FF5A5F' },
  { id: 'demo-seat-1', name: 'Joueur 2', avatarId: 'char-2', color: '#00C2FF' },
  { id: 'demo-seat-2', name: 'Joueur 3', avatarId: 'char-3', color: '#FFD166' },
  { id: 'demo-seat-3', name: 'Joueur 4', avatarId: 'char-4', color: '#06D6A0' },
];

const PIE_FLIGHT_START_SEC = 0.25;
const PIE_FLIGHT_DURATION_SEC = 0.72;
const PIE_LATE_JOIN_SUPPRESS_MS = 300;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export interface LiveStage3DInput {
  snapshot: GameStateSnapshot | null;
  studioMood: StudioMood;
  isHostSpeaking: boolean;
  nowMs: number;
  elapsedSec: number;
  reducedMotion: boolean;
}

/**
 * Adaptateur stateful entre les snapshots Socket.IO autoritaires et la scène 3D.
 * Stocke uniquement l'horodatage local de détection des lancers pour animer la parabole
 * sans jamais modifier les points ni rejouer un ancien entartage après reconnexion.
 */
export class LiveStage3DTracker {
  private readonly clock = new SnapshotClock();
  private previousAvatars: string[] = [];
  private fallTimes = new Map<string, number>();
  private lastFrame: number | null = null;
  private wasPaused = false;
  private lastPieKey: string | null = null;
  private pieResolvedLocalMs = 0;
  private pieSuppressedLate = false;
  private lastBuzzTimestamps = new Map<string, number>();
  private lastQuestionId: string | null = null;
  private revealDetectedLocalMs = 0;
  private lastRevealKey: string | null = null;

  derive(input: LiveStage3DInput): Stage3DSceneState {
    const { snapshot, studioMood, isHostSpeaking, nowMs, elapsedSec, reducedMotion } = input;
    const serverNow = this.clock.now(snapshot, nowMs);
    const paused = snapshot?.hostControls.paused ?? false;
    const age = snapshot ? Math.max(0, serverNow - snapshot.phaseStartedAt) : 0;
    const phaseAgeSec = age / 1000;
    const phase = snapshot?.phase ?? 'HOME_MENU';
    const round = snapshot?.currentRound ?? null;
    const action = snapshot?.actionPhase ?? null;
    const pieRound = snapshot?.roundState?.kind === 'pie-fight' ? snapshot.roundState : null;
    const isReveal = phase === 'REVEAL' && snapshot?.reveal !== null;

    // Réinitialise les instants de buzz au changement de question
    const qId = snapshot?.currentQuestion?.id ?? null;
    if (qId !== this.lastQuestionId) {
      this.lastQuestionId = qId;
      this.lastBuzzTimestamps.clear();
    }

    // Suivi du moment local d'entrée en REVEAL
    const revealKey =
      isReveal && snapshot?.reveal
        ? `${snapshot.reveal.questionId}-${snapshot.phaseStartedAt}`
        : null;
    if (revealKey !== this.lastRevealKey) {
      this.lastRevealKey = revealKey;
      this.revealDetectedLocalMs = nowMs;
    }

    // Construit les sièges (minimum 4 pupitres pour la démo visuelle immédiate)
    const rawPlayers = snapshot?.players ?? [];
    const orderedPlayers = [...rawPlayers].sort((a, b) => a.seatIndex - b.seatIndex);
    // Keep only model IDs in the empty studio. Rebuilding the entire seat
    // batch and loading four new FBX files stalls the podium → menu frame.
    if (
      (orderedPlayers.length &&
        orderedPlayers.some((p, i) => this.previousAvatars[i] !== p.avatarId)) ||
      (orderedPlayers.length > 0 && orderedPlayers.length !== this.previousAvatars.length)
    ) {
      this.previousAvatars = orderedPlayers.map((p) => p.avatarId);
    }
    const seatCount = rawPlayers.length || this.previousAvatars.length || 4;
    const playerIdToSeat = new Map<string, number>();
    for (let i = 0; i < orderedPlayers.length; i += 1) {
      const p = orderedPlayers[i];
      if (p) {
        playerIdToSeat.set(p.playerId, i);
      }
    }

    // Suivi local de la phase d'entartage
    let activePie: Stage3DPieEvent | null = null;
    if (phase === 'ACTION_PHASE' && action && action.kind === 'pie-throw') {
      const actorSeatIndex = playerIdToSeat.get(action.actorPlayerId) ?? 0;
      const targetSeatIndex = action.resolvedTargetId
        ? (playerIdToSeat.get(action.resolvedTargetId) ?? 1)
        : (playerIdToSeat.get(rouletteTarget(action, serverNow) ?? '') ?? actorSeatIndex);

      if (action.resolvedTargetId) {
        const key = `${snapshot?.gameId}-${snapshot?.phaseStartedAt}-${snapshot?.roundIndex ?? 0}-${snapshot?.questionIndex ?? 0}-${action.actorPlayerId}-${action.resolvedTargetId}`;
        if (this.lastPieKey !== key) {
          this.lastPieKey = key;
          this.pieResolvedLocalMs = nowMs - age;
          const serverAgeMs = age;
          this.pieSuppressedLate = serverAgeMs > PIE_LATE_JOIN_SUPPRESS_MS;
        }
        const localElapsedSec = Math.max(0, (nowMs - this.pieResolvedLocalMs) / 1000);
        if (this.pieSuppressedLate || reducedMotion || paused) {
          this.pieSuppressedLate = true;
          activePie = {
            id: key,
            actorSeatIndex,
            targetSeatIndex,
            progress: 1,
            isAiming: false,
            impacted: true,
            timeSinceImpactSec: 3.0,
          };
        } else {
          const flightEnd = PIE_FLIGHT_START_SEC + PIE_FLIGHT_DURATION_SEC;
          const impacted = localElapsedSec >= flightEnd;
          const progress = impacted
            ? 1
            : localElapsedSec <= PIE_FLIGHT_START_SEC
              ? 0
              : clamp01((localElapsedSec - PIE_FLIGHT_START_SEC) / PIE_FLIGHT_DURATION_SEC);
          activePie = {
            id: key,
            actorSeatIndex,
            targetSeatIndex,
            progress,
            isAiming: localElapsedSec < PIE_FLIGHT_START_SEC,
            impacted,
            timeSinceImpactSec: impacted ? localElapsedSec - flightEnd : 0,
          };
        }
      } else {
        this.lastPieKey = null;
        this.pieSuppressedLate = false;
        activePie = {
          id: `aim-${snapshot?.roundIndex ?? 0}-${snapshot?.questionIndex ?? 0}`,
          actorSeatIndex,
          targetSeatIndex,
          progress: 0,
          isAiming: true,
          impacted: false,
          timeSinceImpactSec: 0,
        };
      }
    } else {
      this.lastPieKey = null;
      this.pieSuppressedLate = false;
    }

    const facts = snapshot ? transferFacts(snapshot) : null;
    const actor = action ? playerIdToSeat.get(action.actorPlayerId) : undefined;
    const victim = action?.resolvedTargetId
      ? playerIdToSeat.get(action.resolvedTargetId)
      : undefined;
    const transfer =
      facts && actor !== undefined && victim !== undefined
        ? {
            ...facts,
            actor,
            victim,
            progress: paused || reducedMotion ? 1 : clamp01(phaseAgeSec / 1.6),
          }
        : undefined;
    const sprint =
      snapshot?.roundState?.kind === 'final-countdown' &&
      (phase === 'ANSWERING' || phase === 'QUESTION_READING' || phase === 'REVEAL')
        ? snapshot.roundState
        : null;
    if (!sprint) this.fallTimes.clear();
    const frameMs =
      this.lastFrame === null || this.wasPaused || paused ? 0 : Math.max(0, nowMs - this.lastFrame);
    this.lastFrame = nowMs;
    this.wasPaused = paused;
    const podium = phase === 'PODIUM_FINAL';
    const standings = podium ? [...orderedPlayers].sort(compareStandings) : null;

    // Construction des 2..8 sièges ViewModel (ZÉRO fuite de correctIndex avant REVEAL)
    const revealResultsById = new Map<string, { isCorrect: boolean }>();
    if (isReveal && snapshot?.reveal) {
      for (const r of snapshot.reveal.playerResults) {
        revealResultsById.set(r.playerId, { isCorrect: r.isCorrect });
      }
    }

    const show =
      snapshot && phase === 'SCOREBOARD'
        ? director(
            orderedPlayers,
            reducedMotion ? 1 : progressAt(snapshot, serverNow),
            snapshot.stageSequence?.variant === 'turnaround',
          )
        : undefined;
    const closingMs = snapshot && !reducedMotion ? closingTime(snapshot, serverNow) : null;
    const introProgress =
      snapshot && phase === 'ROUND_INTRO' ? progressAt(snapshot, serverNow) : undefined;
    if (show && snapshot?.hostAudioCue && !reducedMotion) {
      const elapsed =
        show.t * (snapshot.stageSequence?.durationMs ?? 0) -
        (snapshot.stageSequence?.cueOffsetMs ?? 0);
      const target = playerIdToSeat.get(snapshot.hostAudioCue.targetPlayerId ?? '');
      if (
        target !== undefined &&
        elapsed >= -200 &&
        elapsed < snapshot.hostAudioCue.totalDurationMs + 300
      ) {
        show.focus = target;
        show.hero = orderedPlayers[target]?.rank === 1 && !show.tied;
        show.reaction = !show.hero;
        show.comment = true;
      }
    }
    const seats: Stage3DSeatViewModel[] = [];
    for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) {
      const real = orderedPlayers[seatIndex];
      if (!real) {
        const fallback = DEFAULT_DEMO_SEATS[seatIndex] ?? {
          id: `demo-seat-${seatIndex}`,
          name: `Joueur ${seatIndex + 1}`,
          avatarId: DEFAULT_CHARACTERS[seatIndex % DEFAULT_CHARACTERS.length]?.id ?? 'char-1',
          color: '#00C2FF',
        };
        seats.push({
          seatIndex,
          playerId: fallback.id,
          name: fallback.name,
          avatarId: this.previousAvatars[seatIndex] ?? fallback.avatarId,
          podiumColor: fallback.color,
          score: 0,
          rank: seatIndex + 1,
          hasAnswered: false,
          buzzPressed: false,
          animState: 'idle',
          animProgress: 0,
          hasPieSplat: false,
          lives: null,
          maxLives: null,
          eliminated: false,
          lookAtSeatIndex: null,
          highlighted: false,
          revealVerdict: 'none',
        });
        continue;
      }

      if (
        phase === 'ANSWERING' &&
        real.hasAnswered &&
        !this.lastBuzzTimestamps.has(real.playerId)
      ) {
        this.lastBuzzTimestamps.set(real.playerId, nowMs);
      }

      const piePlayer = pieRound?.players.find((p) => p.playerId === real.playerId) ?? null;
      const tower = sprint?.towers.find((t) => t.playerId === real.playerId);
      let altitude: number | undefined;
      let towerVisualState:
        'draining' | 'frozen' | 'correct' | 'wrong' | 'stabilized' | 'eliminated' | undefined;
      let fallProgress: number | undefined;

      if (tower && sprint) {
        const isCorrectOutcome = tower.lastOutcome === 'boost' || tower.lastOutcome === 'saved';
        const isWrongOutcome = tower.lastOutcome === 'drop' || tower.lastOutcome === 'eliminated';

        if (isReveal && !reducedMotion) {
          // Chorégraphie chronologique fidèle aux captures Buzz! PS3 :
          // 0.00-0.55s Verdict -> 0.55-1.25s Montée VERTS -> 1.25-1.50s pause -> 1.50-2.20s Descente ROUGES -> 2.30s+ Stabilisation BLEU + Trappe
          const startAlt = Math.max(
            0,
            Math.min(tower.maxAltitudeMs, tower.altitudeMs - tower.lastDeltaMs),
          );
          const endAlt = tower.altitudeMs;
          if (isCorrectOutcome) {
            if (phaseAgeSec < 0.55) {
              altitude = startAlt;
              towerVisualState = 'correct';
            } else if (phaseAgeSec < 1.25) {
              const u = clamp01((phaseAgeSec - 0.55) / 0.7);
              const easeOut = 1 - (1 - u) * (1 - u);
              altitude = startAlt + (endAlt - startAlt) * easeOut;
              towerVisualState = 'correct';
            } else if (phaseAgeSec < 2.3) {
              altitude = endAlt;
              towerVisualState = 'correct';
            } else {
              altitude = endAlt;
              towerVisualState = 'stabilized';
            }
          } else if (isWrongOutcome) {
            if (phaseAgeSec < 1.5) {
              altitude = startAlt;
              towerVisualState = 'wrong';
            } else if (phaseAgeSec < 2.2) {
              const u = clamp01((phaseAgeSec - 1.5) / 0.7);
              const easeIn = u * u;
              altitude = startAlt + (endAlt - startAlt) * easeIn;
              towerVisualState = 'wrong';
            } else {
              altitude = endAlt;
              towerVisualState = tower.status === 'eliminated' ? 'eliminated' : 'stabilized';
            }
          } else {
            altitude = remainingAltitude(tower, sprint, serverNow, paused);
            towerVisualState = tower.status === 'eliminated' ? 'eliminated' : 'stabilized';
          }
        } else {
          altitude = remainingAltitude(tower, sprint, serverNow, paused);
          if (tower.status === 'eliminated') {
            towerVisualState = 'eliminated';
          } else if (phase === 'ANSWERING') {
            towerVisualState = tower.status === 'frozen' ? 'frozen' : 'draining';
          } else {
            towerVisualState = 'stabilized';
          }
        }

        if (tower.status === 'eliminated') {
          const waitForRevealDrop =
            isReveal && !reducedMotion && tower.lastOutcome === 'eliminated' && phaseAgeSec < 2.2;
          if (waitForRevealDrop) {
            this.fallTimes.delete(real.playerId);
            fallProgress = 0;
          } else {
            const previous = this.fallTimes.get(real.playerId);
            const elapsed = reducedMotion
              ? 1100
              : previous === undefined
                ? 0
                : Math.min(1100, previous + frameMs);
            this.fallTimes.set(real.playerId, elapsed);
            fallProgress = elapsed / 1100;
          }
        } else {
          this.fallTimes.delete(real.playerId);
        }
      } else {
        this.fallTimes.delete(real.playerId);
      }

      const towerVisuallyEliminated =
        tower?.status === 'eliminated' &&
        (!isReveal || reducedMotion || tower.lastOutcome !== 'eliminated' || phaseAgeSec >= 2.2);
      const eliminated = piePlayer?.status === 'eliminated' || Boolean(towerVisuallyEliminated);
      const hasPieSplat =
        real.activeEffects.includes('pie_splat') ||
        (piePlayer !== null && piePlayer.lives < piePlayer.maxLives);

      let animState: Stage3DCharacterAnimState = 'idle';
      let animProgress = 0;
      let lookAtSeatIndex: number | null = null;
      let highlighted = false;
      let revealVerdict: 'none' | 'correct' | 'wrong' = 'none';

      if (activePie) {
        if (
          seatIndex === activePie.actorSeatIndex &&
          !(activePie.impacted && seatIndex === activePie.targetSeatIndex)
        ) {
          animState = activePie.impacted ? 'joy' : 'aiming';
          animProgress = activePie.isAiming ? 0.6 : 1;
          lookAtSeatIndex = action?.resolvedTargetId ? activePie.targetSeatIndex : null;
          highlighted = !!action?.resolvedTargetId || seatIndex === activePie.targetSeatIndex;
        } else if (seatIndex === activePie.targetSeatIndex) {
          if (activePie.impacted) {
            animState = eliminated && activePie.timeSinceImpactSec > 1.3 ? 'eliminated' : 'impact';
            animProgress = clamp01(activePie.timeSinceImpactSec / 1.5);
          } else {
            animState = 'thinking';
            lookAtSeatIndex = activePie.actorSeatIndex;
          }
          highlighted = true;
        } else if (activePie.impacted && activePie.timeSinceImpactSec < 1.1) {
          animState = 'neighbor_flinch';
          animProgress = clamp01(activePie.timeSinceImpactSec / 1.1);
          lookAtSeatIndex = activePie.targetSeatIndex;
        } else if (eliminated) {
          animState = 'eliminated';
        }
      } else if (transfer && (seatIndex === transfer.actor || seatIndex === transfer.victim)) {
        highlighted = true;
        const winner = seatIndex === transfer.actor;
        lookAtSeatIndex = winner ? transfer.victim : transfer.actor;
        animState = winner ? 'joy' : 'disappointment';
      } else if (eliminated) {
        animState =
          fallProgress !== undefined && fallProgress > 0 && fallProgress < 0.95
            ? 'impact'
            : 'eliminated';
      } else if (phase === 'ANSWERING') {
        if (real.hasAnswered) {
          const buzzAt = this.lastBuzzTimestamps.get(real.playerId) ?? nowMs;
          const since = (nowMs - buzzAt) / 1000;
          animState = since < 0.7 ? 'buzz_lock' : 'idle';
          animProgress = clamp01(since / 0.7);
        } else {
          animState = 'thinking';
        }
      } else if (phase === 'QUESTION_READING') {
        animState = 'thinking';
      } else if (isReveal) {
        const verdict = revealResultsById.get(real.playerId);
        if (verdict) {
          const delay = reducedMotion ? 0 : (seatIndex % 4) * 85;
          animState =
            nowMs - this.revealDetectedLocalMs < delay
              ? 'thinking'
              : verdict.isCorrect
                ? 'joy'
                : 'disappointment';
          revealVerdict = verdict.isCorrect ? 'correct' : 'wrong';
        }
      } else if (show) {
        const local = show.t - revealAt(real.rank, orderedPlayers.length);
        highlighted = show.focus === seatIndex || (show.t >= 0.61 && real.rank === 1);
        animState =
          local < 0
            ? 'thinking'
            : real.rank === 1 || real.rank < real.previousRank
              ? 'joy'
              : real.rank > real.previousRank
                ? 'disappointment'
                : 'idle';
        if (show.reaction && !show.comment && highlighted) animState = 'disappointment';
        animProgress = clamp01(local * 6);
        if (!highlighted && show.focus >= 0) lookAtSeatIndex = show.focus;
      } else if (phase === 'PODIUM_FINAL') {
        animState = real.rank === 1 ? 'joy' : real.rank === 2 ? 'idle' : 'disappointment';
        highlighted = real.rank === 1;
      } else if (
        phase === 'THEME_SELECT' &&
        snapshot?.themeSelection?.chooserPlayerId === real.playerId
      ) {
        animState = snapshot.themeSelection.selectedCategory ? 'joy' : 'thinking';
        highlighted = true;
      }

      seats.push({
        seatIndex,
        playerId: real.playerId,
        tower:
          tower && altitude !== undefined
            ? {
                altitude,
                fallProgress,
                frozen: tower.status === 'frozen',
                outcome: tower.lastOutcome,
                visualState: towerVisualState,
              }
            : undefined,
        lift: show
          ? (0.07 +
              (0.31 * (orderedPlayers.length - real.rank)) /
                Math.max(1, orderedPlayers.length - 1)) *
            ease(
              show.t,
              revealAt(real.rank, orderedPlayers.length),
              revealAt(real.rank, orderedPlayers.length) + 0.085,
            ) *
            (1 - ease(show.t, 0.91, 1))
          : undefined,
        name: real.name,
        avatarId: real.avatarId,
        podiumColor: real.podiumColor,
        score: real.score,
        rank: show && show.t < 0.465 ? real.previousRank : real.rank,
        ...(standings ? { podiumSlot: standings.indexOf(real) + 1 } : {}),
        hasAnswered: phase === 'ANSWERING' && real.hasAnswered,
        buzzPressed: phase === 'ANSWERING' && real.hasAnswered,
        animState,
        animProgress,
        hasPieSplat:
          activePie?.targetSeatIndex === seatIndex &&
          !activePie.impacted &&
          action?.resolvedTargetId
            ? Boolean(piePlayer && piePlayer.lives + 1 < piePlayer.maxLives)
            : hasPieSplat,
        lives: piePlayer ? piePlayer.lives : null,
        maxLives: piePlayer ? piePlayer.maxLives : null,
        eliminated: show ? false : eliminated,
        lookAtHost:
          phase === 'ROUND_INTRO' ||
          phase === 'PLAYER_INTRO' ||
          (isHostSpeaking && phase === 'QUESTION_READING'),
        lookAtSeatIndex:
          lookAtSeatIndex ??
          (isReveal && real.previousRank < real.rank
            ? (playerIdToSeat.get(
                orderedPlayers.find((p) => p.rank === real.previousRank)?.playerId ?? '',
              ) ?? null)
            : null),
        highlighted,
        revealVerdict,
      });
    }

    // Choix de la caméra selon la vraie phase du serveur
    let cameraPreset: Stage3DCameraPreset = 'wide_establish';
    let cameraFocusSeatIndex = 0;
    let cameraLerpSpeed = 3.2;
    let crowdExcitement = 0.25;
    let screenTitle = 'BUZZ FAMILY';
    let screenSubtitle = 'EN DIRECT';
    let accentHex = '#00C2FF';

    if (phase === 'HOME_MENU' || phase === 'LOBBY') {
      cameraPreset = 'wide_establish';
      screenTitle = 'BUZZ FAMILY';
      screenSubtitle = phase === 'LOBBY' ? 'SALON DE PARTIE' : 'PRÊTS À JOUER ?';
      accentHex = '#FFD166';
      crowdExcitement = 0.35;
    } else if (phase === 'PLAYER_INTRO') {
      const intro = snapshot?.playerIntro;
      if (intro?.currentPlayerId) {
        cameraPreset = 'player_closeup';
        cameraFocusSeatIndex = playerIdToSeat.get(intro.currentPlayerId) ?? 0;
        screenTitle = (intro.currentPlayerName ?? 'CANDIDAT').toUpperCase();
        screenSubtitle = (intro.archetypeLabel ?? 'PRÉSENTATION').toUpperCase();
        accentHex = '#FFD166';
        crowdExcitement = 0.65;
      } else {
        cameraPreset = 'host_closeup';
        screenTitle = 'BUZZ FAMILY';
        screenSubtitle = 'PRÉSENTATION DES CANDIDATS';
        accentHex = '#00C2FF';
        crowdExcitement = 0.72;
      }
    } else if (phase === 'ROUND_INTRO' && round) {
      cameraPreset = !reducedMotion && snapshot && age < 2400 ? 'host_closeup' : 'wide_establish';
      // Le bandeau d'entrée porte déjà le titre, laisser respirer le mur LED.
      screenTitle = '';
      screenSubtitle = '';
      accentHex =
        studioMood === 'clash' ? '#FF5A5F' : studioMood === 'gold' ? '#FFD166' : '#00C2FF';
      crowdExcitement = 0.78;
    } else if (phase === 'THEME_SELECT' && snapshot?.themeSelection) {
      cameraPreset = 'player_closeup';
      cameraFocusSeatIndex = playerIdToSeat.get(snapshot.themeSelection.chooserPlayerId) ?? 0;
      const selected = snapshot.themeSelection.selectedCategory;
      if (selected) {
        const remaining = paused
          ? snapshot.remainingMsWhenPaused
          : (snapshot.phaseEndsAt ?? serverNow) - serverNow;
        if ((remaining ?? 0) < 850) cameraPreset = 'question_wide';
        else if (phaseAgeSec > 1.15) cameraPreset = 'host_closeup';
        cameraLerpSpeed = 3.4;
      }
      screenTitle = selected ? selected.toUpperCase() : 'CHOIX DU THÈME';
      screenSubtitle = selected ? '' : snapshot.themeSelection.chooserName.toUpperCase();
      accentHex = '#FFD166';
      crowdExcitement = 0.4;
    } else if (phase === 'QUESTION_READING' || phase === 'ANSWERING') {
      cameraPreset = 'question_wide';
      cameraLerpSpeed = 2.8;
      screenTitle = round ? round.name.toUpperCase() : 'QUESTION';
      screenSubtitle = snapshot?.currentQuestion?.category.toUpperCase() ?? 'EN DIRECT';
      accentHex =
        studioMood === 'clash' ? '#FF5A5F' : studioMood === 'gold' ? '#FFD166' : '#00C2FF';
      crowdExcitement = 0.22;
    } else if (isReveal && snapshot?.reveal) {
      const revealAgeSec = Math.max(0, (nowMs - this.revealDetectedLocalMs) / 1000);
      const heroId =
        (round?.id === 'speed-buzzer' ? snapshot.reveal.fastestCorrectPlayerId : null) ??
        (snapshot.reveal.isNewLeader ? snapshot.reveal.newLeaderId : null) ??
        snapshot.reveal.questionWinnerId ??
        snapshot.reveal.fastestCorrectPlayerId;
      if (heroId && revealAgeSec < 2.6) {
        cameraPreset = 'player_closeup';
        cameraFocusSeatIndex = playerIdToSeat.get(heroId) ?? 0;
      } else {
        cameraPreset = 'question_wide';
      }
      screenTitle = snapshot.reveal.isNewLeader ? 'NOUVEAU LEADER !' : 'RÉVÉLATION';
      const leader = orderedPlayers.find((p) => p.playerId === snapshot.reveal?.newLeaderId);
      screenSubtitle =
        leader && snapshot.reveal.isNewLeader
          ? leader.name.toUpperCase()
          : round
            ? round.name.toUpperCase()
            : 'SCORE';
      accentHex = snapshot.reveal.playerResults.some((r) => r.isCorrect) ? '#06D6A0' : '#FF5A5F';
      crowdExcitement = 0.85;
    } else if (phase === 'ACTION_PHASE' && action) {
      if (action.kind === 'pie-throw' && activePie) {
        cameraPreset = action.resolvedTargetId ? 'pie_track' : 'wide_establish';
        cameraLerpSpeed = 4.6;
        screenTitle =
          action.actorPlayerId === action.resolvedTargetId ? 'AUTO-ENTARTAGE !' : 'ENTARTAGE !';
        screenSubtitle = activePie.impacted
          ? 'SPLAAATCH !'
          : `${action.actorName.toUpperCase()} VISE !`;
        accentHex = '#FF5A5F';
        crowdExcitement = activePie.impacted ? 1.0 : 0.65;
      } else {
        cameraPreset = 'player_closeup';
        cameraFocusSeatIndex =
          action.resolvedTargetId !== null
            ? (playerIdToSeat.get(action.resolvedTargetId) ?? 0)
            : (playerIdToSeat.get(action.actorPlayerId) ?? 0);
        screenTitle = 'VOLEUR DE POINTS';
        screenSubtitle = action.resolvedTargetName
          ? `CIBLE : ${action.resolvedTargetName.toUpperCase()}`
          : action.actorName.toUpperCase();
        accentHex = '#FFD166';
        crowdExcitement = 0.7;
      }
    } else if (phase === 'SCOREBOARD' || phase === 'PODIUM_FINAL') {
      cameraPreset = 'podium_sweep';
      cameraLerpSpeed = 2.4;
      // Keep the backdrop clear behind the winner and crown.
      screenTitle = podium ? '' : 'CLASSEMENT';
      screenSubtitle = '';
      accentHex = '#FFD166';
      crowdExcitement = phase === 'PODIUM_FINAL' ? 1.0 : 0.65;
    }

    if (
      ['ROUND_INTRO', 'QUESTION_READING', 'ANSWERING', 'REVEAL', 'ACTION_PHASE'].includes(phase) &&
      round
    )
      accentHex =
        (
          {
            'point-builder': '#00C2FF',
            'pie-fight': '#FFD166',
            'speed-buzzer': '#D946EF',
            'stop-the-clock': '#06D6A0',
            'pass-the-bomb': '#FF5A1F',
            'high-stakes': '#10B981',
            'point-stealer': '#F59E0B',
            'final-countdown': phase === 'ROUND_INTRO' ? '#FF1E38' : '#1ea7ff',
            classic: '#FFD166',
          } as Record<string, string>
        )[round.id] ?? accentHex;
    if (!podium && round?.id === 'speed-buzzer') {
      accentHex = '#00C2FF';
      if (isReveal && snapshot?.reveal) {
        const winner = snapshot.reveal.playerResults.find((r) => r.speedRank === 1);
        if (winner) screenSubtitle = '#1 · +' + winner.pointsEarned + ' PTS';
      }
    }
    let bomb: Stage3DSceneState['bomb'];
    if (
      snapshot?.roundState?.kind === 'pass-the-bomb' &&
      (phase === 'ANSWERING' || phase === 'QUESTION_READING' || phase === 'REVEAL')
    ) {
      const { previousHolderId, holderId, exploded, changedAt } = snapshot.roundState;
      const elapsed = phaseAgeSec;
      const progress =
        phase === 'ANSWERING' && !paused && !reducedMotion
          ? clamp01((serverNow - changedAt) / 360)
          : 1;
      const holder = playerIdToSeat.get(holderId) ?? 0;
      const remaining = paused
        ? (snapshot.remainingMsWhenPaused ?? 0)
        : (snapshot.phaseEndsAt ?? serverNow) - serverNow;
      bomb = {
        from: progress < 1 ? (playerIdToSeat.get(previousHolderId ?? holderId) ?? holder) : holder,
        to: holder,
        progress,
        burst: exploded ? clamp01(elapsed / 0.68) : null,
        fuse:
          phase === 'ANSWERING'
            ? clamp01(
                remaining /
                  Math.max(
                    1,
                    (snapshot.config.rounds[snapshot.roundIndex]?.timeLimitSec ?? 8) * 1000,
                  ),
              )
            : 1,
      };
      cameraPreset = 'question_wide';
      accentHex = '#FF5A5F';
      if (exploded) {
        screenTitle = 'BOUM !';
        screenSubtitle = orderedPlayers[holder]?.name ?? '';
        const struck = seats[holder];
        if (struck && elapsed < 1) {
          struck.animState = 'impact';
          struck.animProgress = clamp01(elapsed);
        }
      }
    }
    if (show) {
      const focus = orderedPlayers[show.focus];
      screenTitle = focus
        ? show.reaction && !show.comment
          ? 'DÉPASSÉ !'
          : show.hero
            ? 'N° 1'
            : 'N° ' + focus.rank
        : show.tied && show.t > 0.6
          ? 'EX ÆQUO'
          : 'CLASSEMENT';
      screenSubtitle =
        focus?.name.toUpperCase() ?? (show.tied && show.t > 0.6 ? 'EN TÊTE' : 'FIN DE MANCHE');
      accentHex = show.t >= 0.6 ? '#FFD166' : (focus?.podiumColor ?? '#41dfff');
      cameraLerpSpeed = 5;
    }
    if (transfer) cameraPreset = 'wide_establish';
    if (sprint) {
      cameraPreset = 'sprint';
      screenTitle = 'SPRINT FINAL !';
      accentHex = '#1ea7ff';
    }
    if (podium) cameraPreset = 'podium';
    if (reducedMotion && !podium && !sprint) cameraPreset = 'question_wide';
    const showBackdropOnly =
      phase === 'QUESTION_READING' ||
      phase === 'ANSWERING' ||
      phase === 'REVEAL' ||
      (phase === 'ACTION_PHASE' && !activePie?.impacted);
    const rickMood =
      snapshot?.hostAudioCue?.mood ??
      (isReveal && snapshot?.reveal
        ? snapshot.reveal.hostReaction.mood
        : phase === 'ACTION_PHASE'
          ? activePie?.impacted
            ? 'clash'
            : 'sarcastic'
          : phase === 'PODIUM_FINAL' || phase === 'ROUND_INTRO'
            ? 'celebrate'
            : isHostSpeaking
              ? 'speaking'
              : 'idle');

    return {
      show,
      introProgress,
      closingProgress: closingMs === null ? undefined : ease(1800 - closingMs, 0, 1800),
      cameraPreset,
      cameraFocusSeatIndex,
      cameraTimeSec: reducedMotion ? 0 : elapsedSec,
      cameraLerpSpeed,
      studioMood,
      screenTitle: showBackdropOnly ? '' : screenTitle,
      screenSubtitle: showBackdropOnly ? '' : screenSubtitle,
      accentHex,
      roundThemeId: round?.id,
      crowdExcitement,
      rick: {
        mood: rickMood,
        speaking: isHostSpeaking,
        highlight: cameraPreset === 'host_closeup',
        wave: phase === 'HOME_MENU' || phase === 'ROUND_INTRO' || phase === 'PODIUM_FINAL',
      },
      seats,
      activePie,
      bomb,
      transfer,
      podium,
      phaseAgeSec,
      paused,
      aliveCount: sprint?.aliveCount,
      reducedMotion,
    };
  }
}
