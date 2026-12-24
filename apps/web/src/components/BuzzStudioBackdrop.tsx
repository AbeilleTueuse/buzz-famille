import { memo } from 'react';

export type StudioMood = 'default' | 'rapid' | 'gold' | 'clash' | 'correct' | 'sprint';

interface BuzzStudioBackdropProps {
  mood?: StudioMood;
}

const MOOD_OVERLAY: Record<StudioMood, string> = {
  default: 'opacity-0',
  rapid: 'opacity-100 bg-[radial-gradient(circle_at_50%_40%,rgba(0,229,255,0.22),transparent_68%)]',
  gold: 'opacity-100 bg-[radial-gradient(circle_at_50%_35%,rgba(255,209,102,0.28),transparent_68%)]',
  clash: 'opacity-100 bg-[radial-gradient(circle_at_50%_45%,rgba(255,59,78,0.26),transparent_68%)]',
  correct: 'opacity-100 bg-[radial-gradient(circle_at_50%_40%,rgba(6,214,160,0.22),transparent_68%)]',
  sprint:
    'opacity-100 bg-[radial-gradient(circle_at_50%_20%,rgba(255,159,28,0.24),rgba(255,59,78,0.18)_48%,transparent_76%)]',
};

/**
 * Décor plateau TV Buzz! 2.5D :
 * - Sol en perspective GPU (rotateX statique)
 * - 2 faisceaux projecteurs coniques sans `filter: blur()` (clip-path + linear-gradient)
 * - Voile d'ambiance animé uniquement en `opacity`
 */
function BuzzStudioBackdropInner({ mood = 'default' }: BuzzStudioBackdropProps) {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
      {/* Mur studio */}
      <div className="buzz-studio-wall absolute inset-0" />

      {/* Horizon & sol 2.5D */}
      <div className="buzz-stage-floor-wrap absolute inset-x-0 bottom-0 h-[34vh] overflow-hidden">
        <div className="buzz-stage-floor h-[58vh] w-full" />
      </div>

      {/* Rampe de projecteurs supérieure */}
      <div className="absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-buzz-cyan/45 to-transparent" />

      {/* 2 faisceaux lumineux sans blur (compositor GPU pur) */}
      <div className="buzz-beam-left absolute left-[4%] -top-8 h-[88vh] w-[26vw] max-w-[380px]" />
      <div className="buzz-beam-right absolute right-[4%] -top-8 h-[88vh] w-[26vw] max-w-[380px]" />

      {/* Colonnes LED latérales façon grand plateau TV */}
      <div className="buzz-led-column absolute inset-y-0 left-3 hidden w-3 rounded-full opacity-60 lg:block" />
      <div className="buzz-led-column absolute inset-y-0 right-3 hidden w-3 rounded-full opacity-60 lg:block" />

      {/* Voile d'ambiance selon la phase / réaction de Rick (transition opacity uniquement) */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${MOOD_OVERLAY[mood]}`}
      />
    </div>
  );
}

export const BuzzStudioBackdrop = memo(BuzzStudioBackdropInner);
