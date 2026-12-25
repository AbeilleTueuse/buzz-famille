import type { ControllerDevice, NetworkInfo } from '@buzz/shared';
import { CharacterAvatar } from './CharacterAvatar';

interface QrPairingModalProps {
  networkInfo: NetworkInfo | null;
  controllers: readonly ControllerDevice[];
  onClose?: () => void;
}

export function QrPairingModal({ networkInfo, controllers, onClose }: QrPairingModalProps) {
  const readyControllers = controllers.filter((c) => c.status === 'ready');
  const identifyingCount = controllers.length - readyControllers.length;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#050A18]/92 p-6"
      onClick={onClose}
    >
      <div
        className="tv-phase-card buzz-panel-surface relative flex w-full max-w-4xl flex-col items-center gap-6 rounded-3xl border-4 border-buzz-yellow p-8 text-center shadow-cartoon sm:p-10"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="cartoon-outline text-4xl font-black text-white sm:text-5xl lg:text-6xl">
          Connectez vos <span className="text-buzz-yellow">téléphones</span>
        </h2>

        {networkInfo ? (
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-3xl border-4 border-buzz-navy bg-white p-4 shadow-xl">
              <img
                src={networkInfo.qrCodeDataUrl}
                alt="QR Code Buzz Family"
                className="h-64 w-64 sm:h-72 sm:w-72 lg:h-80 lg:w-80"
              />
            </div>
            <p className="rounded-2xl border-2 border-white/15 bg-black/35 px-6 py-2 font-mono text-lg font-bold text-buzz-yellow sm:text-2xl">
              {networkInfo.joinUrl}
            </p>
          </div>
        ) : (
          <div className="h-72 w-72 animate-pulse rounded-3xl bg-white/10" />
        )}

        <div className="flex min-h-[4rem] w-full flex-wrap items-center justify-center gap-3 rounded-2xl border-2 border-white/10 bg-black/25 px-4 py-3">
          {readyControllers.map((ctrl) => (
            <span
              key={ctrl.deviceId}
              className="flex items-center gap-2 rounded-full border-2 border-buzz-navy py-1 pl-1.5 pr-4 text-base font-black text-buzz-navy shadow sm:text-lg"
              style={{ backgroundColor: ctrl.color }}
            >
              <CharacterAvatar
                avatarId={ctrl.avatarId ?? 'char-1'}
                size={34}
                animated={false}
              />
              <span>{ctrl.playerName ?? ctrl.label}</span>
              {ctrl.isHost && (
                <span className="rounded-full bg-buzz-navy px-2 py-0.5 text-xs font-black uppercase text-buzz-yellow">
                  Hôte
                </span>
              )}
            </span>
          ))}
          {identifyingCount > 0 && (
            <span className="animate-pulse rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-base font-bold text-white/85">
              {identifyingCount === 1
                ? 'Un joueur choisit son profil…'
                : `${identifyingCount} joueurs choisissent leur profil…`}
            </span>
          )}
          {readyControllers.length === 0 && identifyingCount === 0 && (
            <span className="text-base font-semibold text-white/60 sm:text-lg">
              En attente de joueurs…
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
