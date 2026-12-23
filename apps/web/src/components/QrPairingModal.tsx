import { formatFrenchTypography, type ControllerDevice, type NetworkInfo } from '@buzz/shared';
import { CharacterAvatar } from './CharacterAvatar';

interface QrPairingModalProps {
  networkInfo: NetworkInfo | null;
  controllers: readonly ControllerDevice[];
  onClose: () => void;
}

export function QrPairingModal({ networkInfo, controllers, onClose }: QrPairingModalProps) {
  const readyControllers = controllers.filter((c) => c.status === 'ready');
  const identifyingCount = controllers.length - readyControllers.length;
  const hasReady = readyControllers.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="relative flex w-full max-w-2xl flex-col items-center gap-5 rounded-3xl border-4 border-buzz-yellow bg-buzz-surface/95 p-6 text-center shadow-cartoon sm:p-8">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl border-2 border-white/20 bg-white/10 px-3 py-1 text-xs font-black text-white/80 hover:bg-white/20"
        >
          Fermer (Échap)
        </button>

        <div className="space-y-1">
          <span className="inline-block rounded-full bg-buzz-cyan/20 px-3 py-1 text-xs font-black uppercase tracking-wider text-buzz-cyan">
            Appairage Wi-Fi local
          </span>
          <h2 className="cartoon-outline text-3xl font-black text-white sm:text-4xl">
            Connectez vos <span className="text-buzz-yellow">téléphones</span>
          </h2>
          <p className="text-sm text-white/75">
            {formatFrenchTypography(
              'Scannez le QR Code avec votre appareil photo — vous pouvez connecter toute la famille avant d’entrer.',
            )}
          </p>
        </div>

        {networkInfo ? (
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-2xl border-4 border-buzz-navy bg-white p-3.5 shadow-xl">
              <img
                src={networkInfo.qrCodeDataUrl}
                alt="QR Code pour connecter un téléphone"
                className="h-52 w-52 sm:h-60 sm:w-60"
              />
            </div>
            <p className="rounded-xl border border-white/15 bg-black/35 px-4 py-1.5 font-mono text-sm font-bold text-buzz-yellow">
              {networkInfo.joinUrl}
            </p>
          </div>
        ) : (
          <div className="h-56 w-56 animate-pulse rounded-2xl bg-white/10" />
        )}

        {/* Badges Switch des manettes connectées */}
        <div className="w-full space-y-2">
          <div className="flex min-h-[3rem] flex-wrap items-center justify-center gap-2 rounded-2xl border-2 border-white/10 bg-black/25 px-3 py-2">
            {readyControllers.map((ctrl) => (
              <span
                key={ctrl.deviceId}
                className="flex items-center gap-1.5 rounded-full border-2 border-buzz-navy py-0.5 pl-1 pr-3 text-xs font-black text-buzz-navy shadow"
                style={{ backgroundColor: ctrl.color }}
              >
                <CharacterAvatar
                  avatarId={ctrl.avatarId ?? 'char-1'}
                  size={24}
                  animated={false}
                />
                <span>{ctrl.playerName ?? ctrl.label}</span>
                {ctrl.isHost && (
                  <span className="rounded-full bg-buzz-navy px-1.5 py-0.5 text-[9px] font-black uppercase text-buzz-yellow">
                    👑 Hôte
                  </span>
                )}
              </span>
            ))}
            {identifyingCount > 0 && (
              <span className="animate-pulse rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-bold text-white/80">
                {identifyingCount === 1
                  ? 'Un joueur choisit son profil…'
                  : `${identifyingCount} joueurs choisissent leur profil…`}
              </span>
            )}
            {readyControllers.length === 0 && identifyingCount === 0 && (
              <span className="text-xs font-semibold text-white/55">
                Aucun téléphone connecté pour le moment…
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={!hasReady}
            className={`w-full rounded-2xl border-4 border-buzz-navy px-6 py-3.5 text-lg font-black uppercase tracking-wide shadow-cartoon transition ${
              hasReady
                ? 'bg-buzz-green text-buzz-navy hover:brightness-110'
                : 'cursor-not-allowed bg-white/15 text-white/60'
            }`}
          >
            {hasReady
              ? 'Accéder au menu (OK)'
              : 'Scannez et validez au moins un profil'}
          </button>
        </div>
      </div>
    </div>
  );
}
