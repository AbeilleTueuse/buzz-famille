import type { MenuNavDirection } from '@buzz/shared';
import type { ReactNode } from 'react';

interface RemoteControllerFrameProps {
  children: ReactNode;
  backDisabled: boolean;
  onBack: () => void;
}

export function RemoteControllerFrame({
  children,
  backDisabled,
  onBack,
}: RemoteControllerFrameProps) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center py-2">
      <div className="flex flex-col items-center gap-5 rounded-[2rem] border-2 border-white/15 bg-buzz-navy/65 p-4 shadow-inner">
        <div className="h-[calc(3*clamp(4.1rem,19vw,5.4rem)+1.5rem)] w-[calc(3*clamp(4.1rem,19vw,5.4rem)+1.5rem)]">
          {children}
        </div>

        <div className="my-1.5 h-px w-full bg-white/15" aria-hidden="true" />

        <button
          type="button"
          disabled={backDisabled}
          onClick={onBack}
          className={`w-full rounded-2xl border-4 border-buzz-navy py-3 text-base font-black uppercase transition ${
            backDisabled
              ? 'cursor-not-allowed bg-white/10 text-white/35 shadow-none'
              : 'bg-buzz-coral text-white ring-2 ring-inset ring-white/25 shadow-cartoon active:translate-y-0.5'
          }`}
        >
          Retour
        </button>
      </div>
    </div>
  );
}

interface RemoteControllerViewProps {
  onNavigate: (direction: MenuNavDirection) => void;
  qrModalOpen: boolean;
  canCloseQrModal: boolean;
  canGoBack: boolean;
}

const ARROW_BUTTON_CLASS =
  'flex h-[clamp(4.1rem,19vw,5.4rem)] w-[clamp(4.1rem,19vw,5.4rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-[#31447A] text-2xl font-black text-white ring-2 ring-inset ring-white/20 shadow-cartoon transition hover:bg-[#3B5291] active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy disabled:opacity-40';

const ARROW_ROTATION: Record<'up' | 'right' | 'down' | 'left', string> = {
  up: 'rotate(0 12 12)',
  right: 'rotate(90 12 12)',
  down: 'rotate(180 12 12)',
  left: 'rotate(270 12 12)',
};

function DirectionTriangle({ direction }: { direction: 'up' | 'right' | 'down' | 'left' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6 shrink-0"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        d="M12 4.5L20.5 19.5H3.5L12 4.5Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
        transform={ARROW_ROTATION[direction]}
      />
    </svg>
  );
}

export function RemoteControllerView({
  onNavigate,
  qrModalOpen,
  canCloseQrModal,
  canGoBack,
}: RemoteControllerViewProps) {
  const press = (direction: MenuNavDirection): void => {
    navigator.vibrate?.(15);
    onNavigate(direction);
  };

  const backDisabled = !canGoBack || (qrModalOpen && !canCloseQrModal);

  return (
    <RemoteControllerFrame backDisabled={backDisabled} onBack={() => press('back')}>
      <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-3">
        <div />
        <button
          type="button"
          disabled={qrModalOpen}
          onClick={() => press('up')}
          aria-label="Haut"
          className={ARROW_BUTTON_CLASS}
        >
          <DirectionTriangle direction="up" />
        </button>
        <div />

        <button
          type="button"
          disabled={qrModalOpen}
          onClick={() => press('left')}
          aria-label="Gauche"
          className={ARROW_BUTTON_CLASS}
        >
          <DirectionTriangle direction="left" />
        </button>
        <button
          type="button"
          onClick={() => press('ok')}
          disabled={qrModalOpen}
          className="flex h-[clamp(4.1rem,19vw,5.4rem)] w-[clamp(4.1rem,19vw,5.4rem)] items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-green text-xl font-black text-buzz-navy ring-2 ring-inset ring-white/35 shadow-cartoon transition active:translate-y-0.5 disabled:opacity-40"
        >
          OK
        </button>
        <button
          type="button"
          disabled={qrModalOpen}
          onClick={() => press('right')}
          aria-label="Droite"
          className={ARROW_BUTTON_CLASS}
        >
          <DirectionTriangle direction="right" />
        </button>

        <div />
        <button
          type="button"
          disabled={qrModalOpen}
          onClick={() => press('down')}
          aria-label="Bas"
          className={ARROW_BUTTON_CLASS}
        >
          <DirectionTriangle direction="down" />
        </button>
        <div />
      </div>
    </RemoteControllerFrame>
  );
}
