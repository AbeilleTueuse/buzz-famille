import type { GameStateSnapshot, PlayerInGame } from '@buzz/shared';
// Dernière révélation sans action intermédiaire : amorcer le mouvement avant le bilan.
export function closingTime(snapshot: GameStateSnapshot, now: number) {
  const q = snapshot.currentQuestion;
  if (
    snapshot.phase !== 'REVEAL' ||
    !q ||
    q.questionNumber !== q.totalQuestionsInRound ||
    snapshot.currentRound?.hasActionPhase ||
    snapshot.currentRound?.id === 'final-countdown'
  )
    return null;
  return snapshot.hostControls.paused
    ? snapshot.remainingMsWhenPaused
    : snapshot.phaseEndsAt === null
      ? null
      : snapshot.phaseEndsAt - now;
}
export function progressAt(snapshot: GameStateSnapshot, now: number) {
  const duration =
    snapshot.stageSequence?.durationMs ??
    (snapshot.phaseEndsAt ?? snapshot.phaseStartedAt + 7200) - snapshot.phaseStartedAt;
  const remaining = snapshot.hostControls.paused
    ? snapshot.remainingMsWhenPaused
    : (snapshot.phaseEndsAt ?? snapshot.phaseStartedAt + duration) - now;
  return Math.min(1, Math.max(0, 1 - (remaining ?? 0) / Math.max(1, duration)));
}
export function ease(t: number, from: number, to: number) {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}
export function revealAt(rank: number, count: number) {
  return 0.22 + (0.39 * (count - rank)) / Math.max(1, count - 1);
}
export function countedScore(p: PlayerInGame, t: number) {
  return Math.round(p.previousScore + (p.score - p.previousScore) * ease(t, 0.13, 0.43));
}
export function director(players: readonly PlayerInGame[], t: number, dramatic: boolean) {
  let leader = -1,
    previous = -1,
    leaders = 0,
    focus = -1,
    best = Infinity;
  for (let i = 0; i < players.length; i++) {
    const p = players[i]!;
    if (p.rank === 1) {
      leaders++;
      leader = i;
    }
    if (p.previousRank === 1 && p.rank !== 1) previous = i;
    if (t >= revealAt(p.rank, players.length) && p.rank < best) {
      focus = i;
      best = p.rank;
    }
  }
  const reaction = dramatic && previous >= 0 && t >= 0.46 && t < 0.6;
  const hero = leaders === 1 && t >= 0.61;
  return {
    t,
    comment: false,
    focus: reaction ? previous : hero ? leader : leaders > 1 && t >= 0.61 ? -1 : focus,
    hero,
    reaction,
    tied: leaders > 1,
  };
}
