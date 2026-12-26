import { formatFrenchTypography, type GameStateSnapshot } from '@buzz/shared';
import { CHOICE_STYLES } from './choiceLabels';
import { BuzzCountdownTimer } from './BuzzCountdownTimer';
import { useLayoutEffect, useRef } from 'react';
// La mesure est locale à la zone de texte. Aucune mesure dans la boucle WebGL.
export function FitText({ text, className }: { text: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = '';
      const max = parseFloat(getComputedStyle(el).fontSize);
      let lo = 9,
        hi = Math.ceil(max);
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        el.style.fontSize = mid + 'px';
        if (
          el.scrollHeight > el.clientHeight ||
          el.scrollWidth > el.clientWidth ||
          (el.firstElementChild?.getBoundingClientRect().height ?? 0) > el.clientHeight
        )
          hi = mid - 1;
        else lo = mid;
      }
      el.style.fontSize = lo + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [text]);
  return (
    <span ref={ref} className={'flex min-w-0 items-center [overflow-wrap:anywhere] ' + className}>
      <span className="min-w-0">{text}</span>
    </span>
  );
}

export function QuizPanels({
  snapshot,
  verdict,
}: {
  snapshot: GameStateSnapshot;
  verdict: boolean;
}) {
  const q = snapshot.currentQuestion;
  if (!q) return null;
  const reading = snapshot.phase === 'QUESTION_READING';
  const answering = snapshot.phase === 'ANSWERING';
  return (
    <>
      <section className="quiz-banner">
        <FitText
          text={formatFrenchTypography(q.textScreen)}
          className="h-full flex-1 text-[4vh] font-bold leading-tight"
        />
        {snapshot.currentRound?.id !== 'final-countdown' &&
          snapshot.roundState?.kind !== 'pass-the-bomb' && (
            <BuzzCountdownTimer
              studio
              phaseStartedAt={snapshot.phaseStartedAt}
              phaseEndsAt={answering ? snapshot.phaseEndsAt : null}
              serverTimestamp={snapshot.serverTimestamp}
              paused={reading || snapshot.hostControls.paused}
              remainingMsWhenPaused={reading ? 15000 : snapshot.remainingMsWhenPaused}
              playTicks={answering}
            />
          )}
      </section>
      <section className="quiz-answers">
        {q.choices.map((choice, i) => {
          const style = CHOICE_STYLES[i]!;
          const state =
            verdict && snapshot.reveal
              ? snapshot.reveal.correctIndex === i
                ? ' lit'
                : ' off'
              : '';
          return (
            <div key={style.key} className="buzz-choice-bar min-h-0">
              <div className={'quiz-answer ' + style.bg + state}>
                <FitText
                  text={reading ? '•••' : formatFrenchTypography(choice)}
                  className="h-full flex-1 justify-center text-center text-[3.55vh] font-bold leading-[1.08]"
                />
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}
