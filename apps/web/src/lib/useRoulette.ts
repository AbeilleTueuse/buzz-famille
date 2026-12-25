import { rouletteTarget, type GameStateSnapshot } from '@buzz/shared';
import { useLayoutEffect, useState } from 'react';

// Un réveil à la frontière de chaque créneau, aucune boucle par image.
export function useRoulette(snapshot: GameStateSnapshot | null | undefined) {
  const [id, setId] = useState<string>();
  const action = snapshot?.actionPhase;
  const stamp = snapshot?.serverTimestamp;
  useLayoutEffect(() => {
    if (
      !action?.rouletteStepMs ||
      action.rouletteStartedAtMs === undefined ||
      action.resolvedTargetId ||
      stamp === undefined
    ) {
      setId(undefined);
      return;
    }
    const step = action.rouletteStepMs,
      start = action.rouletteStartedAtMs,
      received = performance.now();
    let timer: number | undefined;
    const update = () => {
      const now = stamp + (performance.now() - received);
      setId(rouletteTarget(action, now));
      if (action.roulettePausedAtMs === undefined)
        timer = window.setTimeout(update, Math.ceil(step - ((now - start) % step)));
    };
    update();
    return () => window.clearTimeout(timer);
  }, [action, stamp]);
  return action?.resolvedTargetId ? undefined : id;
}
