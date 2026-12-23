import { formatFrenchTypography, type GamePhase } from '@buzz/shared';
import { CharacterAvatar } from './CharacterAvatar';

interface WaitingHostViewProps {
  hostPlayerName: string | null;
  phase: GamePhase;
  statusLabel: string;
  avatarId: string;
  isSeated: boolean;
  onToggleSeat: (seated: boolean) => void;
}

export function WaitingHostView({
  hostPlayerName,
  phase,
  statusLabel,
  avatarId,
  isSeated,
  onToggleSeat,
}: WaitingHostViewProps) {
  const waitingHeadline = hostPlayerName
    ? `En attente de l’hôte ${hostPlayerName}`
    : 'En attente de l’hôte…';

  if (phase === 'LOBBY') {
    if (!isSeated) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-3 text-center">
          <div className="space-y-1">
            <span className="inline-block rounded-full bg-buzz-cyan/20 px-3 py-1 text-[11px] font-black uppercase text-buzz-cyan">
              Salon de partie
            </span>
            <p className="text-sm font-bold text-white/80">
              {formatFrenchTypography(waitingHeadline)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              navigator.vibrate?.(25);
              onToggleSeat(true);
            }}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-3xl border-4 border-buzz-navy bg-buzz-green px-6 py-8 text-buzz-navy shadow-cartoon transition active:translate-y-1"
          >
            <CharacterAvatar avatarId={avatarId} pose="happy" size={88} />
            <span className="text-xl font-black uppercase leading-tight">
              {formatFrenchTypography('Monter sur le plateau')}
            </span>
            <span className="rounded-full bg-buzz-navy px-4 py-1 text-xs font-black uppercase text-buzz-yellow">
              Rejoindre
            </span>
          </button>

          <p className="text-[11px] font-semibold text-white/55">
            {formatFrenchTypography('L’hôte règle les options et lance la partie depuis la TV.')}
          </p>
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 py-3 text-center">
        <span className="inline-block rounded-full bg-buzz-green/20 px-3 py-1 text-[11px] font-black uppercase text-buzz-green">
          Place réservée
        </span>

        <div className="flex flex-col items-center gap-3">
          <CharacterAvatar avatarId={avatarId} pose="happy" size={100} />
          <h2 className="text-[clamp(1.25rem,5.5vw,1.6rem)] font-black text-buzz-yellow">
            {formatFrenchTypography('Tu es sur le plateau !')}
          </h2>
          <p className="max-w-[18rem] text-sm font-semibold text-white/80">
            {formatFrenchTypography(
              hostPlayerName
                ? `En attente de l’hôte ${hostPlayerName} pour lancer la partie.`
                : 'En attente de l’hôte… pour lancer la partie.',
            )}
          </p>
          <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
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
          className="w-full rounded-2xl border-2 border-white/15 bg-white/10 py-2.5 text-xs font-black uppercase text-white/80 transition hover:bg-white/20"
        >
          Descendre du pupitre
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-4 text-center">
      <CharacterAvatar avatarId={avatarId} pose="idle" size={96} />

      <div className="space-y-2">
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

      <span className="rounded-full border border-white/15 bg-black/30 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-buzz-cyan">
        {formatFrenchTypography(statusLabel)}
      </span>

      <p className="max-w-[17rem] text-[11px] font-semibold text-white/60">
        {formatFrenchTypography('Regarde la TV : tes buzzers s’activeront automatiquement au début du jeu.')}
      </p>
    </div>
  );
}
