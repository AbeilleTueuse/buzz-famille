import {
  DEFAULT_CHARACTERS,
  HOME_MENU_ITEMS,
  formatFrenchTypography,
  type AppSettingsPatch,
  type GameStateSnapshot,
  type MenuView,
  type NetworkInfo,
  type PlayerProfile,
} from '@buzz/shared';
import { useEffect, useState } from 'react';
import { CharacterAvatar } from './CharacterAvatar';
import { FamilyStatsPanel } from './FamilyStatsPanel';
import { TvStressTestLayer } from './TvStressTestLayer';

interface ConsoleHomeViewProps {
  snapshot: GameStateSnapshot;
  networkInfo: NetworkInfo | null;
  onSelectView: (view: MenuView, focusIndex?: number) => void;
  onEnterLobby: () => void;
  onOpenQr: () => void;
  onUpdateSettings: (patch: AppSettingsPatch) => void;
  onDeleteProfile: (playerId: string) => void;
  onUpdateAvatar: (playerId: string, avatarId: string) => void;
}

const HOME_ITEMS_META = [
  { id: 'play', label: 'JOUER', desc: 'Choisir une partie et lancer', color: 'bg-buzz-green text-buzz-navy' },
  { id: 'family', label: 'LA FAMILLE', desc: 'Profils et statistiques', color: 'bg-buzz-cyan text-buzz-navy' },
  { id: 'trophies', label: 'STATISTIQUES', desc: 'Classement et records', color: 'bg-buzz-yellow text-buzz-navy' },
  { id: 'pair', label: 'APPAIRER', desc: 'Ouvrir le QR Code', color: 'bg-buzz-violet text-white' },
  { id: 'settings', label: 'PARAMÈTRES', desc: 'QR Code et audio', color: 'bg-buzz-coral text-white' },
] as const;

export function ConsoleHomeView({
  snapshot,
  networkInfo,
  onSelectView,
  onEnterLobby,
  onOpenQr,
  onUpdateSettings,
  onDeleteProfile,
  onUpdateAvatar,
}: ConsoleHomeViewProps) {
  const { menuState, settings, reigningChampion } = snapshot;
  const [profiles, setProfiles] = useState<PlayerProfile[]>([]);
  const [showSavedToast, setShowSavedToast] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const res = await fetch('/api/players');
        if (!res.ok) return;
        const data = (await res.json()) as { players: PlayerProfile[] };
        if (active) setProfiles(data.players);
      } catch {
        // silent
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [menuState.activeView, menuState.familyRevision]);

  useEffect(() => {
    if (!menuState.settingsSavedAt) return;
    setShowSavedToast(true);
    const id = window.setTimeout(() => setShowSavedToast(false), 1800);
    return () => window.clearTimeout(id);
  }, [menuState.settingsSavedAt]);

  const handleItemClick = (id: (typeof HOME_MENU_ITEMS)[number]): void => {
    if (id === 'play') onEnterLobby();
    else if (id === 'family') onSelectView('FAMILY', 0);
    else if (id === 'trophies') onSelectView('TROPHIES', 0);
    else if (id === 'pair') onOpenQr();
    else if (id === 'settings') onSelectView('SETTINGS', 0);
  };

  if (menuState.activeView === 'HOME') {
    return (
      <>
        <TvStressTestLayer />
        <div className="tv-phase-card relative z-10 grid w-full max-w-[92rem] items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        {/* Menu principal 5 entrées */}
        <div className="space-y-4">
          {HOME_ITEMS_META.map((item, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.id)}
                onMouseEnter={() => onSelectView('HOME', idx)}
                className={`relative flex w-full items-center gap-4 rounded-2xl border-4 border-buzz-navy px-7 py-5 text-left shadow-cartoon transition-all ${
                  focused
                    ? `${item.color} scale-[1.03] ring-4 ring-white`
                    : 'bg-buzz-surface/95 text-white hover:bg-buzz-surface'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-3xl font-black tracking-wide lg:text-4xl">{item.label}</div>
                  <div className={`text-base font-bold lg:text-lg ${focused ? 'opacity-85' : 'text-white/70'}`}>
                    {formatFrenchTypography(item.desc)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mise en avant du Champion en titre */}
        <div className="flex flex-col items-center rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-8 text-center shadow-cartoon">
          <span className="rounded-full bg-buzz-yellow px-5 py-1.5 text-base font-black uppercase tracking-wider text-buzz-navy">
            {reigningChampion ? 'Champion en titre' : 'Nouveau plateau'}
          </span>

          {reigningChampion ? (
            <>
              <div className="mt-5">
                <CharacterAvatar
                  avatarId={reigningChampion.avatarId}
                  pose="happy"
                  effects={['crown']}
                  size={180}
                />
              </div>
              <h2 className="cartoon-outline mt-3 text-5xl font-black text-buzz-yellow lg:text-6xl">
                {reigningChampion.name}
              </h2>
              <p className="mt-2 text-xl font-bold text-buzz-cyan lg:text-2xl">
                {formatFrenchTypography(
                  `${reigningChampion.score} pts · ${reigningChampion.wins} ${reigningChampion.wins > 1 ? 'victoires' : 'victoire'}`,
                )}
              </p>
            </>
          ) : (
            <>
              <div className="my-6 flex flex-wrap justify-center gap-3">
                {DEFAULT_CHARACTERS.slice(0, 4).map((c) => (
                  <CharacterAvatar key={c.id} avatarId={c.id} size={88} animated={false} />
                ))}
              </div>
              <h2 className="cartoon-outline text-4xl font-black text-white lg:text-5xl">
                Qui sera le premier <span className="text-buzz-yellow">champion</span>
                {'\u00A0'}?
              </h2>
              <p className="mt-3 text-lg font-semibold text-white/75 lg:text-xl">
                {formatFrenchTypography('Sélectionnez JOUER pour lancer votre première partie !')}
              </p>
            </>
          )}
        </div>
        </div>
      </>
    );
  }

  if (menuState.activeView === 'SETTINGS') {
    const rows = [
      {
        label: 'Ouvrir le QR Code au lancement',
        desc: 'Si désactivé, le jeu ouvre directement le menu.',
      },
      { label: 'Voix de l’animateur', desc: 'Volume des questions lues.' },
      { label: 'Musique', desc: 'Volume d’ambiance du plateau.' },
      { label: 'Bruitages', desc: 'Clics, réponses et fanfare.' },
      { label: 'Sourdine', desc: 'Coupe tout le son.' },
    ];

    return (
      <div className="tv-phase-card w-full max-w-5xl rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-8 shadow-cartoon">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="cartoon-outline text-4xl font-black text-buzz-yellow lg:text-5xl">
            Paramètres
          </h2>
          {showSavedToast && (
            <span className="rounded-xl bg-buzz-green px-4 py-1.5 text-base font-black text-buzz-navy">
              Enregistré
            </span>
          )}
        </div>

        <div className="space-y-3.5">
          {rows.map((row, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <div
                key={row.label}
                onMouseEnter={() => onSelectView('SETTINGS', idx)}
                className={`flex items-center justify-between gap-6 rounded-2xl border-2 px-6 py-4 transition ${
                  focused
                    ? 'border-buzz-yellow bg-buzz-yellow/15 ring-2 ring-buzz-yellow/50'
                    : 'border-white/10 bg-black/25'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xl font-black lg:text-2xl">
                    {formatFrenchTypography(row.label)}
                  </div>
                  <div className="text-sm text-white/70 lg:text-base">
                    {formatFrenchTypography(row.desc)}
                  </div>
                </div>

                {idx === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ autoOpenQrOnLaunch: !settings.autoOpenQrOnLaunch })
                    }
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-6 py-2.5 text-base font-black lg:text-lg ${
                      settings.autoOpenQrOnLaunch
                        ? 'bg-buzz-green text-buzz-navy'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    {settings.autoOpenQrOnLaunch ? 'ACTIVÉ' : 'DÉSACTIVÉ'}
                  </button>
                )}

                {idx === 1 && (
                  <div className="flex shrink-0 items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.hostVolume}
                      onChange={(e) => onUpdateSettings({ hostVolume: Number(e.target.value) })}
                      className="h-3 w-44 accent-buzz-cyan"
                    />
                    <span className="w-14 text-right font-mono text-lg font-bold lg:text-xl">
                      {Math.round(settings.hostVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 2 && (
                  <div className="flex shrink-0 items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.musicVolume}
                      onChange={(e) => onUpdateSettings({ musicVolume: Number(e.target.value) })}
                      className="h-3 w-44 accent-buzz-yellow"
                    />
                    <span className="w-14 text-right font-mono text-lg font-bold lg:text-xl">
                      {Math.round(settings.musicVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 3 && (
                  <div className="flex shrink-0 items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.sfxVolume}
                      onChange={(e) => onUpdateSettings({ sfxVolume: Number(e.target.value) })}
                      className="h-3 w-44 accent-buzz-green"
                    />
                    <span className="w-14 text-right font-mono text-lg font-bold lg:text-xl">
                      {Math.round(settings.sfxVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 4 && (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ muted: !settings.muted })}
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-6 py-2.5 text-base font-black lg:text-lg ${
                      settings.muted
                        ? 'bg-buzz-coral text-white'
                        : 'bg-buzz-green text-buzz-navy'
                    }`}
                  >
                    {settings.muted ? 'MUET' : 'ACTIF'}
                  </button>
                )}
              </div>
            );
          })}

          {networkInfo && (
            <div className="rounded-2xl border border-white/10 bg-black/30 px-6 py-4">
              <div className="text-sm font-black uppercase text-buzz-cyan">Adresse locale</div>
              <div className="mt-1 font-mono text-xl font-bold text-buzz-yellow">
                {networkInfo.joinUrl}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (menuState.activeView === 'FAMILY') {
    const activePlayerIds = new Set(
      snapshot.connectedControllers
        .filter((c) => c.status === 'ready' && c.playerId)
        .map((c) => c.playerId as string),
    );

    const cycleAvatar = (profile: PlayerProfile): void => {
      const idx = DEFAULT_CHARACTERS.findIndex((c) => c.id === profile.avatarId);
      const next = DEFAULT_CHARACTERS[(idx + 1) % DEFAULT_CHARACTERS.length];
      if (next) onUpdateAvatar(profile.id, next.id);
    };

    return (
      <div className="tv-phase-card flex max-h-[82vh] w-full max-w-6xl flex-col gap-5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-8 shadow-cartoon">
        <div>
          <h2 className="cartoon-outline text-4xl font-black text-buzz-cyan lg:text-5xl">
            La Famille
          </h2>
        </div>

        <div className="rounded-2xl border border-buzz-cyan/30 bg-buzz-cyan/10 px-5 py-3 text-base font-bold text-buzz-cyan">
          {formatFrenchTypography('Modifie ton profil depuis ton téléphone.')}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {profiles.map((profile, idx) => {
            const focused = menuState.focusIndex === idx;
            const isConnected = activePlayerIds.has(profile.id);
            const acc =
              profile.stats.totalAnswers > 0
                ? Math.round((profile.stats.correctAnswers / profile.stats.totalAnswers) * 100)
                : 0;
            return (
              <div
                key={profile.id}
                onMouseEnter={() => onSelectView('FAMILY', idx)}
                className={`flex items-center gap-4 rounded-2xl border-2 px-4 py-3.5 ${
                  focused ? 'border-buzz-yellow bg-buzz-yellow/15' : 'border-white/10 bg-black/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => cycleAvatar(profile)}
                  title="Cliquer pour changer d'avatar"
                  className="shrink-0 rounded-xl p-0.5 hover:bg-white/10"
                >
                  <CharacterAvatar avatarId={profile.avatarId} size={68} animated={false} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-2xl font-black">{profile.name}</span>
                    {isConnected && (
                      <span className="rounded-full bg-buzz-green px-2.5 py-0.5 text-xs font-black text-buzz-navy">
                        En ligne
                      </span>
                    )}
                  </div>
                  <div className="text-base text-white/70">
                    {formatFrenchTypography(
                      `${profile.stats.wins} vict. · ${profile.stats.gamesPlayed} part. · ${acc} %`,
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isConnected}
                  title={isConnected ? 'Profil actuellement connecté' : 'Supprimer le profil'}
                  onClick={() => onDeleteProfile(profile.id)}
                  className="rounded-lg bg-buzz-coral/20 px-3 py-1.5 text-sm font-bold text-buzz-coral hover:bg-buzz-coral/40 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  Suppr.
                </button>
              </div>
            );
          })}
          {profiles.length === 0 && (
            <p className="col-span-full py-8 text-center text-lg text-white/65">
              {formatFrenchTypography(
                'Aucun profil familial pour le moment. Connectez un téléphone pour créer le premier !',
              )}
            </p>
          )}
        </div>
      </div>
    );
  }

  // TROPHIES
  return (
    <div className="tv-phase-card flex max-h-[82vh] w-full max-w-6xl flex-col gap-5 overflow-y-auto rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-8 shadow-cartoon">
      <div>
        <h2 className="cartoon-outline text-4xl font-black text-buzz-yellow lg:text-5xl">
          Statistiques
        </h2>
      </div>

      {reigningChampion && (
        <div className="flex items-center gap-5 rounded-2xl border-2 border-buzz-yellow/50 bg-buzz-yellow/10 px-6 py-4">
          <CharacterAvatar
            avatarId={reigningChampion.avatarId}
            pose="happy"
            effects={['crown']}
            size={84}
            animated={false}
          />
          <div>
            <div className="text-sm font-black uppercase text-buzz-yellow">Champion en titre</div>
            <div className="text-3xl font-black lg:text-4xl">{reigningChampion.name}</div>
            <div className="text-base font-bold text-buzz-cyan lg:text-lg">
              {formatFrenchTypography(
                `${reigningChampion.score} pts · ${reigningChampion.wins} ${reigningChampion.wins > 1 ? 'victoires' : 'victoire'}`,
              )}
            </div>
          </div>
        </div>
      )}

      <FamilyStatsPanel compact />
    </div>
  );
}
