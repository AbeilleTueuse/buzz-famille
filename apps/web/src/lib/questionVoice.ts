import type { GameStateSnapshot } from '@buzz/shared';

export function questionVoiceKey(
  s: Pick<
    GameStateSnapshot,
    'phase' | 'currentQuestion' | 'roundState' | 'roundIndex' | 'questionIndex'
  >,
) {
  const bomb = s.roundState?.kind === 'pass-the-bomb' ? s.roundState : null;
  if (
    !s.currentQuestion ||
    (s.phase !== 'QUESTION_READING' && !(s.phase === 'ANSWERING' && bomb && !bomb.exploded))
  )
    return null;
  const suffix = bomb?.previousHolderId ? ':' + bomb.turnId : '';
  return `question:${s.roundIndex}:${s.questionIndex}:${s.currentQuestion.id}${suffix}`;
}
