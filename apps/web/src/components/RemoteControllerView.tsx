import { formatFrenchTypography, type MenuNavDirection } from '@buzz/shared';

interface RemoteControllerViewProps {
  onNavigate: (direction: MenuNavDirection) => void;
  qrModalOpen: boolean;
  canCloseQrModal: boolean;
}

export function RemoteControllerView({
  onNavigate,
  qrModalOpen,
  canCloseQrModal,
}: RemoteControllerViewProps) {
  const press = (direction: MenuNavDirection): void => {
    navigator.vibrate?.(15);
    onNavigate(direction);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-3 py-2">
      <div className="text-center text-xs font-bold text-white/70">
        {formatFrenchTypography(
          qrModalOpen
            ? 'Appuyez sur OK pour accéder au menu TV'
            : 'Utilisez la croix pour piloter l’écran TV',
        )}
      </div>

      {/* Croix directionnelle (D-Pad) */}
      <div className="grid grid-cols-3 grid-rows-3 gap-2.5">
        <div />
        <button
          type="button"
          onClick={() => press('up')}
          aria-label="Haut"
          className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy"
        >
          ▲
        </button>
        <div />

        <button
          type="button"
          onClick={() => press('left')}
          aria-label="Gauche"
          className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy"
        >
          ◀
        </button>
        <button
          type="button"
          onClick={() => press('ok')}
          disabled={qrModalOpen && !canCloseQrModal}
          className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-green text-xl font-black text-buzz-navy shadow-cartoon active:translate-y-0.5 disabled:opacity-40"
        >
          OK
        </button>
        <button
          type="button"
          onClick={() => press('right')}
          aria-label="Droite"
          className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy"
        >
          ▶
        </button>

        <div />
        <button
          type="button"
          onClick={() => press('down')}
          aria-label="Bas"
          className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy"
        >
          ▼
        </button>
        <div />
      </div>

      {/* Gros boutons OK / Retour */}
      <div className="grid w-full grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => press('back')}
          className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-4 text-base font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
        >
          ← Retour
        </button>
        <button
          type="button"
          onClick={() => press('ok')}
          disabled={qrModalOpen && !canCloseQrModal}
          className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-4 text-base font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5 disabled:opacity-40"
        >
          OK ✓
        </button>
      </div>
    </div>
  );
}
