import { memo } from 'react';

export type CurtainState = 'framing' | 'closed' | 'hidden';

interface TvCurtainsProps {
  state: CurtainState;
  durationMs: number;
}

/**
 * Rideaux rouges de plateau TV animés exclusivement en `transform: translate3d` (GPU pur).
 * Zéro `blur`, zéro `backdrop-filter`, zéro `drop-shadow`, zéro `box-shadow`.
 */
function TvCurtainsInner({ state, durationMs }: TvCurtainsProps) {
  const durationStyle = { transitionDuration: `${durationMs}ms` };

  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden="true">
      <div
        className="tv-curtain-panel tv-curtain-left"
        data-state={state}
        style={durationStyle}
      />
      <div
        className="tv-curtain-panel tv-curtain-right"
        data-state={state}
        style={durationStyle}
      />
    </div>
  );
}

export const TvCurtains = memo(TvCurtainsInner);
