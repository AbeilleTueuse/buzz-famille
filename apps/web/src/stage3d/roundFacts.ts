import type {
  GameStateSnapshot,
  FinalCountdownRoundState,
  FinalCountdownTowerState,
} from '@buzz/shared';

export function transferFacts(snapshot: GameStateSnapshot) {
  const action = snapshot.actionPhase;
  if (
    snapshot.phase !== 'ACTION_PHASE' ||
    action?.kind !== 'point-steal' ||
    !action.resolvedTargetId
  )
    return null;
  const victim = snapshot.players.find((p) => p.playerId === action.resolvedTargetId);
  if (!victim) return null;
  const total = action.actualPointsDelta;
  const debit = Math.min(total, Math.max(0, -victim.lastPointsDelta));
  return { debit, bank: total - debit, total };
}

export function remainingAltitude(
  tower: FinalCountdownTowerState,
  round: FinalCountdownRoundState,
  serverNow: number,
  paused: boolean,
) {
  if (paused || tower.status !== 'alive' || !round.isDraining || round.drainStartedAtMs === null)
    return tower.altitudeMs;
  return Math.max(
    0,
    tower.altitudeMs - Math.max(0, serverNow - round.drainStartedAtMs) * round.drainRate,
  );
}

// Conserver l'ancre de l'instantané entre deux rendus et ignorer les doublons.
export class SnapshotClock {
  private stamp = -1;
  private received = 0;
  now(snapshot: GameStateSnapshot | null, localMs: number) {
    if (!snapshot || snapshot.serverTimestamp < snapshot.phaseStartedAt) return localMs;
    if (this.stamp !== snapshot.serverTimestamp) {
      this.stamp = snapshot.serverTimestamp;
      this.received = localMs;
    }
    return this.stamp + Math.max(0, localMs - this.received);
  }
}

type Contestant = GameStateSnapshot['players'][number];

// Les ex aequo conservent leur rang mais occupent des marches distinctes.
export function compareStandings(a: Contestant, b: Contestant) {
  return (
    a.rank - b.rank ||
    b.score - a.score ||
    b.correctCount - a.correctCount ||
    a.seatIndex - b.seatIndex
  );
}
