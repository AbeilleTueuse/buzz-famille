import './quiz.css';
import type { PlayerAnswerSummary, PlayerInGame } from '@buzz/shared';

export const CHOICE_STYLES = [
  { key: 'A', shape: '●', bg: 'quiz-0', hex: '#3b82ff' },
  { key: 'B', shape: '■', bg: 'quiz-1', hex: '#ff9524' },
  { key: 'C', shape: '▲', bg: 'quiz-2', hex: '#32e832' },
  { key: 'D', shape: '◆', bg: 'quiz-3', hex: '#ffe629' },
] as const;

export function voteLabel(
  result: Pick<PlayerAnswerSummary, 'choiceIndex' | 'isCorrect'>,
  verdict: boolean,
) {
  const choice = result.choiceIndex === null ? null : CHOICE_STYLES[result.choiceIndex];
  if (!choice) return verdict ? '— Silence' : '—';
  return choice.shape + (verdict ? (result.isCorrect ? ' ✓' : ' ✕') : '');
}

export function rankRows(
  players: readonly PlayerInGame[],
  previous: boolean,
  results?: ReadonlyMap<string, PlayerAnswerSummary>,
) {
  const rank = (player: PlayerInGame) =>
    previous ? (results?.get(player.playerId)?.previousRank ?? player.previousRank) : player.rank;
  return [...players].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (!previous ? b.score - a.score || b.correctCount - a.correctCount : 0) ||
      a.seatIndex - b.seatIndex,
  );
}
