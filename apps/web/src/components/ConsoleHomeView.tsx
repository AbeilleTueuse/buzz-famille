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
import { RickHost } from './RickHost';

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
  {
    id: 'play',
    label: 'JOUER',
    desc: 'Choisir une partie et lancer',
    color: 'bg-buzz-green text-buzz-navy',
    accentBorder: 'border-l-buzz-green',
  },
  {
    id: 'family',
    label: 'LA FAMILLE',
    desc: 'Profils et statistiques',
    color: 'bg-buzz-cyan text-buzz-navy',
    accentBorder: 'border-l-buzz-cyan',
  },
  {
    id: 'trophies',
    label: 'STATISTIQUES',
    desc: 'Classement et records',
    color: 'bg-buzz-yellow text-buzz-navy',
    accentBorder: 'border-l-buzz-yellow',
  },
  {
    id: 'pair',
    label: 'APPAIRER',
    desc: 'Ouvrir le QR Code',
    color: 'bg-buzz-violet text-white',
    accentBorder: 'border-l-buzz-violet',
  },
  {
    id: 'settings',
    label: 'PARAMÈTRES',
    desc: 'QR Code et audio',
    color: 'bg-buzz-coral text-white',
    accentBorder: 'border-l-buzz-coral',
  },
] as const;

const FAMILY_PAGE_SIZE = 6;
const PROFILE_ACCENTS = [
  'border-l-buzz-cyan',
  'border-l-buzz-yellow',
  'border-l-buzz-green',
  'border-l-buzz-coral',
  'border-l-buzz-violet',
  'border-l-pink-400',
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
      <div className="tv-phase-card grid w-full max-w-[96rem] items-center gap-8 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
        {/* Menu principal paginé 5 entrées à alternance de couleurs (0 scroll, GPU-only) */}
        <div className="space-y-3.5" style={{ contain: 'layout paint' }}>
          {HOME_ITEMS_META.map((item, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.id)}
                onMouseEnter={() => {
                  if (!focused) {
                    onSelectView('HOME', idx);
                  }
                }}
                className={`buzz-bevel-card relative flex w-full items-center gap-4 rounded-2xl border-4 border-buzz-navy px-7 py-4.5 text-left shadow-cartoon transition-[transform,opacity] duration-150 ${
                  focused
                    ? `${item.color} scale-[1.03] border-white`
                    : `buzz-panel-surface border-l-[12px] ${item.accentBorder} text-white opacity-95 hover:opacity-100`
                }`}
              >
                <div className="min-w-0 flex-1 py-0.5">
                  <div className="text-3xl font-black tracking-wide lg:text-4xl">{item.label}</div>
                  <div className={`text-base font-bold lg:text-lg ${focused ? 'opacity-85' : 'text-white/75'}`}>
                    {formatFrenchTypography(item.desc)}
                  </div>
                </div>
                {focused && (
                  <span className="text-2xl font-black" aria-hidden="true">
                    ▶
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scène d'accueil : Rick Animateur + Champion en titre */}
        <div className="buzz-panel-surface buzz-bevel-card flex flex-col items-center rounded-3xl border-4 border-buzz-navy px-8 pb-6 pt-7 text-center shadow-cartoon">
          <span className="rounded-full border-2 border-buzz-navy bg-buzz-yellow px-5 py-1 text-sm font-black uppercase tracking-wider text-buzz-navy">
            {reigningChampion ? 'Champion en titre' : 'Nouveau plateau'}
          </span>

          <div className="mt-4 flex items-end justify-center gap-5">
            <RickHost mood="celebrate" size={142} showPortal showDesk={false} />

            {reigningChampion ? (
              <div className="flex flex-col items-center">
                <CharacterAvatar
                  avatarId={reigningChampion.avatarId}
                  pose="happy"
                  effects={['crown']}
                  size={132}
                />
                <div className="cartoon-outline mt-1 text-3xl font-black text-buzz-yellow">
                  {reigningChampion.name}
                </div>
                <div className="text-sm font-bold text-buzz-cyan tabular-nums">
                  {formatFrenchTypography(
                    `${reigningChampion.score} pts · ${reigningChampion.wins} ${reigningChampion.wins > 1 ? 'victoires' : 'victoire'}`,
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 pb-2">
                {DEFAULT_CHARACTERS.slice(0, 4).map((c) => (
                  <CharacterAvatar key={c.id} avatarId={c.id} size={58} animated={false} />
                ))}
              </div>
            )}
          </div>

          <h2 className="cartoon-outline mt-4 text-3xl font-black text-white lg:text-4xl">
            {reigningChampion ? (
              <>
                Qui va détrôner <span className="text-buzz-yellow">{reigningChampion.name}</span>
                {'\u00A0'}?
              </>
            ) : (
              <>
                Qui sera le premier <span className="text-buzz-yellow">champion</span>
                {'\u00A0'}?
              </>
            )}
          </h2>
          <p className="mt-2 text-base font-semibold text-white/80 lg:text-lg">
            {formatFrenchTypography(
              'Accumul’ points · Rapid-O-Buzzer · Classique — avec Rick aux commandes !',
            )}
          </p>
        </div>
      </div>
    );
  }

  if (menuState.activeView === 'SETTINGS') {
    const rows = [
      {
        label: 'Ouvrir le QR Code au lancement',
        desc: 'Si désactivé, le jeu ouvre directement le menu.',
        accent: 'border-l-buzz-cyan',
      },
      {
        label: 'Voix de l’animateur',
        desc: 'Volume des questions lues.',
        accent: 'border-l-buzz-yellow',
      },
      {
        label: 'Musique',
        desc: 'Volume d’ambiance du plateau.',
        accent: 'border-l-buzz-green',
      },
      {
        label: 'Bruitages',
        desc: 'Buzz, réponses, fanfare et FAAAAHHHHH.',
        accent: 'border-l-buzz-violet',
      },
      {
        label: 'Sourdine',
        desc: 'Coupe tout le son.',
        accent: 'border-l-buzz-coral',
      },
    ];

    return (
      <div className="tv-phase-card buzz-panel-surface w-full max-w-5xl rounded-3xl border-4 border-buzz-navy p-8 shadow-cartoon">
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

        <div className="space-y-3">
          {rows.map((row, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <div
                key={row.label}
                onMouseEnter={() => {
                  if (!focused) {
                    onSelectView('SETTINGS', idx);
                  }
                }}
                className={`flex items-center justify-between gap-6 rounded-2xl border-2 border-l-8 px-6 py-3.5 transition-transform duration-150 ${row.accent} ${
                  focused
                    ? 'scale-[1.01] border-buzz-yellow bg-buzz-yellow/15'
                    : 'border-white/10 bg-black/30'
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
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-6 py-2 text-base font-black lg:text-lg ${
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
                    <span className="w-14 text-right font-mono text-lg font-bold tabular-nums lg:text-xl">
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
                    <span className="w-14 text-right font-mono text-lg font-bold tabular-nums lg:text-xl">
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
                    <span className="w-14 text-right font-mono text-lg font-bold tabular-nums lg:text-xl">
                      {Math.round(settings.sfxVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 4 && (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ muted: !settings.muted })}
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-6 py-2 text-base font-black lg:text-lg ${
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
            <div className="rounded-2xl border border-white/10 bg-black/30 px-6 py-3.5">
              <div className="text-sm font-black uppercase text-buzz-cyan">Adresse locale</div>
              <div className="mt-0.5 font-mono text-xl font-bold text-buzz-yellow">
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

    const totalPages = Math.max(1, Math.ceil(profiles.length / FAMILY_PAGE_SIZE));
    const currentPage = Math.min(totalPages - 1, Math.floor(menuState.focusIndex / FAMILY_PAGE_SIZE));
    const startIdx = currentPage * FAMILY_PAGE_SIZE;
    const visibleProfiles = profiles.slice(startIdx, startIdx + FAMILY_PAGE_SIZE);

    return (
      <div
        className="tv-phase-card buzz-panel-surface flex w-full max-w-6xl flex-col gap-5 rounded-3xl border-4 border-buzz-navy p-8 shadow-cartoon"
        style={{ contain: 'layout paint' }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="cartoon-outline text-4xl font-black text-buzz-cyan lg:text-5xl">
            La Famille
          </h2>
          {totalPages > 1 && (
            <div className="flex items-center gap-2 text-sm font-black">
              <button
                type="button"
                disabled={currentPage === 0}
                onClick={() => onSelectView('FAMILY', Math.max(0, startIdx - FAMILY_PAGE_SIZE))}
                className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 hover:bg-white/20 disabled:opacity-35"
              >
                ◀ Préc.
              </button>
              <span className="tabular-nums text-buzz-yellow">
                Page {currentPage + 1}/{totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages - 1}
                onClick={() =>
                  onSelectView(
                    'FAMILY',
                    Math.min(profiles.length - 1, startIdx + FAMILY_PAGE_SIZE),
                  )
                }
                className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 hover:bg-white/20 disabled:opacity-35"
              >
                Suiv. ▶
              </button>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-buzz-cyan/30 bg-buzz-cyan/10 px-5 py-2.5 text-base font-bold text-buzz-cyan">
          {formatFrenchTypography('Modifie ton profil depuis ton téléphone.')}
        </div>

        {/* Grille paginée sans scroll lourd avec alternance de couleurs */}
        <div key={currentPage} className="buzz-page-enter grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {visibleProfiles.map((profile, localIdx) => {
            const globalIdx = startIdx + localIdx;
            const focused = menuState.focusIndex === globalIdx;
            const isConnected = activePlayerIds.has(profile.id);
            const acc =
              profile.stats.totalAnswers > 0
                ? Math.round((profile.stats.correctAnswers / profile.stats.totalAnswers) * 100)
                : 0;
            const accentClass = PROFILE_ACCENTS[globalIdx % PROFILE_ACCENTS.length] ?? PROFILE_ACCENTS[0];
            return (
              <div
                key={profile.id}
                onMouseEnter={() => {
                  if (!focused) {
                    onSelectView('FAMILY', globalIdx);
                  }
                }}
                className={`flex items-center gap-4 rounded-2xl border-2 border-l-8 px-4 py-3 transition-transform duration-150 ${accentClass} ${
                  focused
                    ? 'scale-[1.01] border-buzz-yellow bg-buzz-yellow/15'
                    : 'border-white/10 bg-black/30'
                }`}
              >
                <button
                  type="button"
                  onClick={() => cycleAvatar(profile)}
                  title="Cliquer pour changer d'avatar"
                  className="shrink-0 rounded-xl p-0.5 hover:bg-white/10"
                >
                  <CharacterAvatar avatarId={profile.avatarId} size={64} animated={false} />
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

  // TROPHIES (layout fixe 1080p sans overflow-y-auto)
  return (
    <div
      className="tv-phase-card buzz-panel-surface flex w-full max-w-6xl flex-col gap-4 rounded-3xl border-4 border-buzz-navy p-7 shadow-cartoon"
      style={{ contain: 'layout paint' }}
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="cartoon-outline text-4xl font-black text-buzz-yellow lg:text-5xl">
          Statistiques
        </h2>
        {reigningChampion && (
          <div className="flex items-center gap-4 rounded-2xl border-2 border-buzz-yellow/50 bg-buzz-yellow/10 px-5 py-2">
            <CharacterAvatar
              avatarId={reigningChampion.avatarId}
              pose="happy"
              effects={['crown']}
              size={56}
              animated={false}
            />
            <div>
              <div className="text-xs font-black uppercase text-buzz-yellow">Champion en titre</div>
              <div className="text-2xl font-black">{reigningChampion.name}</div>
              <div className="text-xs font-bold text-buzz-cyan tabular-nums">
                {formatFrenchTypography(
                  `${reigningChampion.score} pts · ${reigningChampion.wins} ${reigningChampion.wins > 1 ? 'victoires' : 'victoire'}`,
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <FamilyStatsPanel compact />
    </div>
  );
}
