import type { GameConfig, RoundDefinition } from '@buzz/shared';

interface LobbyConfiguratorProps {
  config: GameConfig;
  availableRounds: readonly RoundDefinition[];
  playerCount: number;
  onUpdateConfig: (config: GameConfig) => void;
  onStartGame: () => void;
  compact?: boolean;
  lockedFooter?: boolean;
}

export function LobbyConfigurator({
  config,
  availableRounds,
  playerCount,
  onUpdateConfig,
  onStartGame,
  compact = false,
  lockedFooter = false,
}: LobbyConfiguratorProps) {
  const minPlayers = config.soloTestMode ? 1 : 2;
  const canStart = playerCount >= minPlayers && availableRounds.length > 0;

  const updateRound = (
    index: number,
    patch: Partial<{ questionCount: number; timeLimitSec: number }>,
  ): void => {
    const nextRounds = config.rounds.map((round, idx) =>
      idx === index ? { ...round, ...patch } : round,
    );
    onUpdateConfig({ ...config, rounds: nextRounds });
  };

  const addRound = (round: RoundDefinition): void => {
    if (config.rounds.length >= 10) {
      return;
    }
    onUpdateConfig({
      ...config,
      rounds: [
        ...config.rounds,
        {
          roundTypeId: round.id,
          questionCount: round.defaultQuestionCount,
          timeLimitSec: round.defaultTimeLimitSec,
        },
      ],
    });
  };

  const removeRound = (index: number): void => {
    if (config.rounds.length <= 1) {
      return;
    }
    onUpdateConfig({
      ...config,
      rounds: config.rounds.filter((_, idx) => idx !== index),
    });
  };

  const body = (
    <div className={compact ? 'space-y-2.5' : 'space-y-4'}>
      <div className="space-y-2">
        {config.rounds.map((roundCfg, idx) => {
          const def = availableRounds.find((r) => r.id === roundCfg.roundTypeId);
          return (
            <div
              key={`${roundCfg.roundTypeId}-${idx}`}
              className={`rounded-2xl border-2 border-white/15 bg-black/25 ${compact ? 'p-2.5' : 'p-3'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`font-black text-buzz-yellow ${compact ? 'text-xs' : 'text-sm'}`}>
                  Manche {idx + 1} : {def?.name ?? roundCfg.roundTypeId}
                </span>
                {config.rounds.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRound(idx)}
                    className="rounded-lg bg-buzz-coral/20 px-2 py-0.5 text-xs font-bold text-buzz-coral hover:bg-buzz-coral/35"
                  >
                    Retirer
                  </button>
                )}
              </div>

              <div className={`grid gap-2.5 ${compact ? 'mt-2 grid-cols-2' : 'mt-3 sm:grid-cols-2'}`}>
                <label className="block text-xs font-bold text-white/80">
                  Questions : <span className="text-buzz-cyan">{roundCfg.questionCount}</span>
                  <input
                    type="range"
                    min={1}
                    max={15}
                    value={roundCfg.questionCount}
                    onChange={(e) =>
                      updateRound(idx, { questionCount: Number.parseInt(e.target.value, 10) })
                    }
                    className="mt-1 w-full accent-buzz-cyan"
                  />
                </label>

                <label className="block text-xs font-bold text-white/80">
                  Chrono : <span className="text-buzz-yellow">{roundCfg.timeLimitSec}s</span>
                  <input
                    type="range"
                    min={5}
                    max={30}
                    step={1}
                    value={roundCfg.timeLimitSec}
                    onChange={(e) =>
                      updateRound(idx, { timeLimitSec: Number.parseInt(e.target.value, 10) })
                    }
                    className="mt-1 w-full accent-buzz-yellow"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Ajout dynamique de manches depuis le RoundRegistry */}
      <div className="flex flex-wrap gap-1.5">
        {availableRounds.map((round) => (
          <button
            key={round.id}
            type="button"
            onClick={() => addRound(round)}
            className="rounded-xl border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20"
          >
            + {round.name}
          </button>
        ))}
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-white/15 bg-black/20 px-3 py-2 text-xs font-bold">
        <input
          type="checkbox"
          checked={config.soloTestMode}
          onChange={(e) => onUpdateConfig({ ...config, soloTestMode: e.target.checked })}
          className="h-4 w-4 accent-buzz-green"
        />
        <span>Mode solo / test 1 joueur</span>
      </label>
    </div>
  );

  const startButton = (
    <button
      type="button"
      onClick={onStartGame}
      disabled={!canStart}
      className={`w-full shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-green px-4 font-black uppercase tracking-wide text-buzz-navy shadow-cartoon transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45 ${
        compact ? 'py-2.5 text-base' : 'py-3.5 text-lg'
      }`}
    >
      {canStart ? 'Lancer la partie !' : `En attente de joueurs (${playerCount}/${minPlayers})`}
    </button>
  );

  if (lockedFooter) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2.5">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">{body}</div>
        {startButton}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {body}
      {startButton}
    </div>
  );
}
