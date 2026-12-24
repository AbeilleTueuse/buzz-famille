import { memo, type CSSProperties } from 'react';

export type CurtainState = 'framing' | 'closed' | 'hidden';

interface TvCurtainsProps {
  state: CurtainState;
  durationMs: number;
}

type CurtainCssVars = CSSProperties & {
  '--tv-curtain-duration': string;
};

/**
 * Rideaux de théâtre en velours cramoisi (parallaxe 2 couches + galon doré + lambrequin).
 * 100 % GPU compositor (`translate3d` / `scaleX` / `opacity`), zéro `blur`, zéro `backdrop-filter`,
 * zéro `drop-shadow`, zéro `box-shadow` animé.
 */
function TvCurtainsInner({ state, durationMs }: TvCurtainsProps) {
  const rootStyle: CurtainCssVars = {
    '--tv-curtain-duration': `${durationMs}ms`,
  };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      aria-hidden="true"
      style={rootStyle}
    >
      {/* Sous-drapés arrière bordeaux profond (parallaxe décalée = profondeur 3D pure GPU) */}
      <div
        className="tv-curtain-layer tv-curtain-under tv-curtain-under-left"
        data-state={state}
      />
      <div
        className="tv-curtain-layer tv-curtain-under tv-curtain-under-right"
        data-state={state}
      />

      {/* Rideaux principaux en velours cramoisi plissé + galon brocart or + reflet projecteur */}
      <div className="tv-curtain-layer tv-curtain-main tv-curtain-left" data-state={state}>
        <div className="tv-curtain-sheen tv-curtain-sheen-left" data-state={state} />
        <div className="tv-curtain-trim tv-curtain-trim-left" />
      </div>
      <div className="tv-curtain-layer tv-curtain-main tv-curtain-right" data-state={state}>
        <div className="tv-curtain-sheen tv-curtain-sheen-right" data-state={state} />
        <div className="tv-curtain-trim tv-curtain-trim-right" />
      </div>

      {/* Lambrequin supérieur de théâtre (présent sur menus/lobby, escamoté en partie) */}
      <div className="tv-curtain-valance" data-state={state} />
    </div>
  );
}

export const TvCurtains = memo(TvCurtainsInner);
