import type { GameConfig, RoundDefinition } from '@buzz/shared';

interface LobbyConfiguratorProps {
  config: GameConfig;
  availableRounds: readonly RoundDefinition[];
  playerCount: number;
  onUpdateConfig: (config: GameConfig) => void;
  onStartGame: () => void;
  compact?: boolean;
}

export function LobbyConfigurator({
  config,
  availableRounds,
  playerCount,
  onUpdateConfig,
  onStartGame,
  compact = false,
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

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {config.rounds.map((roundCfg, idx) => {
          const def = availableRounds.find((r) => r.id === roundCfg.roundTypeId);
          return (
            <div
              key={`${roundCfg.roundTypeId}-${idx}`}
              className="rounded-2xl border-2 border-white/15 bg-black/25 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-black text-buzz-yellow">
                    Manche {idx + 1} : {def?.name ?? roundCfg.roundTypeId}
                  </span>
                </div>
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

              <div className={`mt-3 grid gap-3 ${compact ? 'grid-cols-2' : 'sm:grid-cols-2'}`}>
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
      <div className="flex flex-wrap gap-2">
        {availableRounds.map((round) => (
          <button
            key={round.id}
            type="button"
            onClick={() => addRound(round)}
            className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold hover:bg-white/20"
          >
            + {round.name}
          </button>
        ))}
      </div>

      <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/15 bg-black/20 px-3 py-2.5 text-xs font-bold">
        <input
          type="checkbox"
          checked={config.soloTestMode}
          onChange={(e) => onUpdateConfig({ ...config, soloTestMode: e.target.checked })}
          className="h-4 w-4 accent-buzz-green"
        />
        <span>Mode solo / test 1 joueur</span>
      </label>

      <button
        type="button"
        onClick={onStartGame}
        disabled={!canStart}
        className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-green px-6 py-3.5 text-lg font-black uppercase tracking-wide text-buzz-navy shadow-cartoon transition hover:brightness-110 active:translate-y-1 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {canStart
          ? 'Lancer la partie !'
          : `En attente de joueurs (${playerCount}/${minPlayers})`}
      </button>
    </div>
  );
}
