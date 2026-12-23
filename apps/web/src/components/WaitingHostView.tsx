import { formatFrenchTypography, type GamePhase } from '@buzz/shared';
import { CharacterAvatar } from './CharacterAvatar';

interface JoinPodiumViewProps {
  avatarId: string;
  onJoin: () => void;
  onBack?: () => void;
}

export function JoinPodiumView({ avatarId, onJoin, onBack }: JoinPodiumViewProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-3 text-center">
      <div className="flex flex-1 flex-col items-center justify-center w-full">
        <button
          type="button"
          onClick={() => {
            navigator.vibrate?.(25);
            onJoin();
          }}
          className="flex w-full flex-col items-center justify-center gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-green px-6 py-10 text-buzz-navy ring-2 ring-inset ring-white/35 shadow-cartoon transition active:translate-y-1"
        >
          <CharacterAvatar avatarId={avatarId} pose="happy" size={96} />
          <span className="text-2xl font-black uppercase leading-tight">
            {formatFrenchTypography('Monter sur le plateau')}
          </span>
        </button>
      </div>

      {onBack && (
        <button
          type="button"
          onClick={() => {
            navigator.vibrate?.(15);
            onBack();
          }}
          className="mb-5 w-3/4 max-w-[14.5rem] shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
        >
          Retour
        </button>
      )}
    </div>
  );
}

interface WaitingHostViewProps {
  hostPlayerName: string | null;
  phase: GamePhase;
  avatarId: string;
  isSeated: boolean;
  onToggleSeat: (seated: boolean) => void;
}

export function WaitingHostView({
  hostPlayerName,
  phase,
  avatarId,
  isSeated,
  onToggleSeat,
}: WaitingHostViewProps) {
  const waitingHeadline = hostPlayerName
    ? `En attente de ${hostPlayerName}`
    : 'En attente de l’hôte';

  if (phase === 'LOBBY' && isSeated) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-3 text-center">
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <CharacterAvatar avatarId={avatarId} pose="happy" size={96} />
          <h2 className="text-[clamp(1.25rem,5.5vw,1.6rem)] font-black leading-snug text-buzz-yellow">
            {formatFrenchTypography(waitingHeadline)}
          </h2>
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-cyan" />
            <span
              className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-yellow"
              style={{ animationDelay: '0.15s' }}
            />
            <span
              className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-green"
              style={{ animationDelay: '0.3s' }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            navigator.vibrate?.(15);
            onToggleSeat(false);
          }}
          className="mb-5 w-3/4 max-w-[14.5rem] shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
        >
          Retour
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-4 text-center">
      <CharacterAvatar avatarId={avatarId} pose="idle" size={92} />
      <h2 className="text-[clamp(1.2rem,5vw,1.55rem)] font-black leading-snug text-buzz-yellow">
        {formatFrenchTypography(waitingHeadline)}
      </h2>
      <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
        <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-cyan" />
        <span
          className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-yellow"
          style={{ animationDelay: '0.15s' }}
        />
        <span
          className="h-2.5 w-2.5 animate-bounce rounded-full bg-buzz-green"
          style={{ animationDelay: '0.3s' }}
        />
      </div>
    </div>
  );
}
