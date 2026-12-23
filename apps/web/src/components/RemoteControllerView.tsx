import type { MenuNavDirection } from '@buzz/shared';

interface RemoteControllerViewProps {
  onNavigate: (direction: MenuNavDirection) => void;
  qrModalOpen: boolean;
  canCloseQrModal: boolean;
  canGoBack: boolean;
}

const ARROW_BUTTON_CLASS =
  'flex h-[clamp(4.1rem,19vw,5.4rem)] w-[clamp(4.1rem,19vw,5.4rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-[#31447A] text-2xl font-black text-white ring-2 ring-inset ring-white/20 shadow-cartoon transition hover:bg-[#3B5291] active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy';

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

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-2">
      <div className="flex flex-1 items-center justify-center">
        <div className="rounded-[2rem] border-2 border-white/15 bg-buzz-navy/65 p-3.5 shadow-inner">
          <div className="grid grid-cols-3 grid-rows-3 gap-3">
            <div />
            <button
              type="button"
              onClick={() => press('up')}
              aria-label="Haut"
              className={ARROW_BUTTON_CLASS}
            >
              ▲
            </button>
            <div />

            <button
              type="button"
              onClick={() => press('left')}
              aria-label="Gauche"
              className={ARROW_BUTTON_CLASS}
            >
              ◀
            </button>
            <button
              type="button"
              onClick={() => press('ok')}
              disabled={qrModalOpen && !canCloseQrModal}
              className="flex h-[clamp(4.1rem,19vw,5.4rem)] w-[clamp(4.1rem,19vw,5.4rem)] items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-green text-xl font-black text-buzz-navy ring-2 ring-inset ring-white/35 shadow-cartoon transition active:translate-y-0.5 disabled:opacity-40"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => press('right')}
              aria-label="Droite"
              className={ARROW_BUTTON_CLASS}
            >
              ▶
            </button>

            <div />
            <button
              type="button"
              onClick={() => press('down')}
              aria-label="Bas"
              className={ARROW_BUTTON_CLASS}
            >
              ▼
            </button>
            <div />
          </div>
        </div>
      </div>

      {canGoBack && (
        <button
          type="button"
          onClick={() => press('back')}
          className="mb-5 w-3/4 max-w-[14.5rem] shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
        >
          Retour
        </button>
      )}
    </div>
  );
}
