import { formatFrenchTypography, type MenuNavDirection } from '@buzz/shared';

interface RemoteControllerViewProps {
  onNavigate: (direction: MenuNavDirection) => void;
  qrModalOpen: boolean;
  canCloseQrModal: boolean;
  modeHint?: string;
  seatPromptOnly?: boolean;
}

export function RemoteControllerView({
  onNavigate,
  qrModalOpen,
  canCloseQrModal,
  modeHint,
  seatPromptOnly = false,
}: RemoteControllerViewProps) {
  const press = (direction: MenuNavDirection): void => {
    navigator.vibrate?.(15);
    onNavigate(direction);
  };

  const arrowsDisabled = seatPromptOnly;

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-3 py-2">
      <div className="text-center text-xs font-bold text-white/80">
        {formatFrenchTypography(
          modeHint ??
            (qrModalOpen
              ? 'Appuyez sur OK pour accéder au menu TV'
              : 'Utilisez la croix pour piloter l’écran TV'),
        )}
      </div>

      {seatPromptOnly ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => press('ok')}
            className="flex h-40 w-40 animate-pulse flex-col items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-green text-buzz-navy shadow-cartoon active:translate-y-1"
          >
            <span className="text-4xl font-black">OK</span>
            <span className="mt-1 px-3 text-center text-xs font-black uppercase leading-tight">
              Monter sur le plateau
            </span>
          </button>
          <p className="max-w-[16rem] text-center text-[11px] font-semibold text-white/60">
            {formatFrenchTypography('Les flèches s’activent dès que tu es sur un pupitre.')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 grid-rows-3 gap-2.5">
          <div />
          <button
            type="button"
            disabled={arrowsDisabled}
            onClick={() => press('up')}
            aria-label="Haut"
            className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy disabled:opacity-35"
          >
            ▲
          </button>
          <div />

          <button
            type="button"
            disabled={arrowsDisabled}
            onClick={() => press('left')}
            aria-label="Gauche"
            className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy disabled:opacity-35"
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
            disabled={arrowsDisabled}
            onClick={() => press('right')}
            aria-label="Droite"
            className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy disabled:opacity-35"
          >
            ▶
          </button>

          <div />
          <button
            type="button"
            disabled={arrowsDisabled}
            onClick={() => press('down')}
            aria-label="Bas"
            className="flex h-[clamp(3.75rem,17vw,5rem)] w-[clamp(3.75rem,17vw,5rem)] items-center justify-center rounded-2xl border-4 border-buzz-navy bg-buzz-surface text-2xl font-black text-white shadow-cartoon active:translate-y-0.5 active:bg-buzz-cyan active:text-buzz-navy disabled:opacity-35"
          >
            ▼
          </button>
          <div />
        </div>
      )}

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
          {seatPromptOnly ? 'Rejoindre ✓' : 'OK ✓'}
        </button>
      </div>
    </div>
  );
}
