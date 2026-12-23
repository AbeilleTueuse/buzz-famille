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
  { id: 'play', label: 'JOUER', desc: 'Créer une partie & choisir les manches', icon: '🎮', color: 'bg-buzz-green text-buzz-navy' },
  { id: 'family', label: 'LA FAMILLE', desc: 'Profils, avatars cartoon & stats', icon: '👨‍👩‍👧‍👦', color: 'bg-buzz-cyan text-buzz-navy' },
  { id: 'trophies', label: 'SALLE DES TROPHÉES', desc: 'Hall of Fame & records à vie', icon: '🏆', color: 'bg-buzz-yellow text-buzz-navy' },
  { id: 'pair', label: 'APPAIRER DES APPAREILS', desc: 'Ouvrir le QR Code Wi-Fi', icon: '📱', color: 'bg-buzz-violet text-white' },
  { id: 'settings', label: 'PARAMÈTRES', desc: 'QR au lancement & volumes audio', icon: '⚙️', color: 'bg-buzz-coral text-white' },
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
      <div className="tv-phase-card grid w-full max-w-6xl items-center gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        {/* Menu principal 5 entrées */}
        <div className="space-y-3">
          {HOME_ITEMS_META.map((item, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.id)}
                onMouseEnter={() => onSelectView('HOME', idx)}
                className={`relative flex w-full items-center gap-4 rounded-2xl border-4 border-buzz-navy px-5 py-3.5 text-left shadow-cartoon transition-all ${
                  focused
                    ? `${item.color} scale-[1.03] ring-4 ring-white`
                    : 'bg-buzz-surface/95 text-white hover:bg-buzz-surface'
                }`}
              >
                <span className="text-3xl">{item.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xl font-black tracking-wide sm:text-2xl">{item.label}</div>
                  <div className={`text-xs font-bold ${focused ? 'opacity-85' : 'text-white/65'}`}>
                    {formatFrenchTypography(item.desc)}
                  </div>
                </div>
                {focused && menuState.lastActor && (
                  <span
                    className="shrink-0 rounded-full border-2 border-buzz-navy px-2.5 py-0.5 text-[11px] font-black text-buzz-navy shadow"
                    style={{ backgroundColor: menuState.lastActor.color }}
                  >
                    {menuState.lastActor.label}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Mise en avant du Champion en titre */}
        <div className="flex flex-col items-center rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 text-center shadow-cartoon">
          <span className="rounded-full bg-buzz-yellow px-4 py-1 text-xs font-black uppercase tracking-wider text-buzz-navy">
            {reigningChampion ? '👑 Champion en titre' : '✨ Nouveau plateau'}
          </span>

          {reigningChampion ? (
            <>
              <div className="mt-4">
                <CharacterAvatar
                  avatarId={reigningChampion.avatarId}
                  pose="happy"
                  effects={['crown']}
                  size={136}
                />
              </div>
              <h2 className="cartoon-outline mt-2 text-4xl font-black text-buzz-yellow">
                {reigningChampion.name}
              </h2>
              <p className="mt-1 text-sm font-bold text-buzz-cyan">
                {formatFrenchTypography(
                  `Dernier score : ${reigningChampion.score} pts · ${reigningChampion.wins} victoire(s)`,
                )}
              </p>
            </>
          ) : (
            <>
              <div className="my-5 flex flex-wrap justify-center gap-2">
                {DEFAULT_CHARACTERS.slice(0, 4).map((c) => (
                  <CharacterAvatar key={c.id} avatarId={c.id} size={64} animated={false} />
                ))}
              </div>
              <h2 className="cartoon-outline text-3xl font-black text-white">
                Qui sera le premier <span className="text-buzz-yellow">champion</span>
                {'\u00A0'}?
              </h2>
              <p className="mt-2 text-sm text-white/70">
                {formatFrenchTypography('Sélectionnez JOUER pour lancer votre première partie !')}
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  if (menuState.activeView === 'SETTINGS') {
    const rows = [
      {
        label: 'Ouvrir le QR Code automatiquement au lancement',
        desc: 'Si désactivé, le jeu démarre directement sur le menu principal.',
      },
      { label: 'Volume Animateur (voix TTS)', desc: 'Ajuste le volume des questions lues.' },
      { label: 'Volume Musique', desc: 'Volume d’ambiance du plateau TV.' },
      { label: 'Volume Bruitages (SFX)', desc: 'Clics, bonnes/mauvaises réponses, fanfare.' },
      { label: 'Couper tout le son (Mute)', desc: 'Met en sourdine la TV immédiatement.' },
    ];

    return (
      <div className="tv-phase-card w-full max-w-3xl rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="cartoon-outline text-3xl font-black text-buzz-yellow">⚙️ Paramètres</h2>
          <div className="flex items-center gap-2">
            {showSavedToast && (
              <span className="rounded-xl bg-buzz-green px-3 py-1 text-xs font-black text-buzz-navy">
                ✓ Enregistré
              </span>
            )}
            <button
              type="button"
              onClick={() => onSelectView('HOME', 4)}
              className="rounded-xl border-2 border-white/20 bg-white/10 px-3 py-1.5 text-xs font-black hover:bg-white/20"
            >
              ← Retour
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {rows.map((row, idx) => {
            const focused = menuState.focusIndex === idx;
            return (
              <div
                key={row.label}
                onMouseEnter={() => onSelectView('SETTINGS', idx)}
                className={`flex items-center justify-between gap-4 rounded-2xl border-2 px-4 py-3 transition ${
                  focused
                    ? 'border-buzz-yellow bg-buzz-yellow/15 ring-2 ring-buzz-yellow/50'
                    : 'border-white/10 bg-black/25'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-black">{formatFrenchTypography(row.label)}</div>
                  <div className="text-xs text-white/65">{formatFrenchTypography(row.desc)}</div>
                </div>

                {idx === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ autoOpenQrOnLaunch: !settings.autoOpenQrOnLaunch })
                    }
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-4 py-1.5 text-xs font-black ${
                      settings.autoOpenQrOnLaunch
                        ? 'bg-buzz-green text-buzz-navy'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    {settings.autoOpenQrOnLaunch ? 'ACTIVÉ' : 'DÉSACTIVÉ'}
                  </button>
                )}

                {idx === 1 && (
                  <div className="flex shrink-0 items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.hostVolume}
                      onChange={(e) => onUpdateSettings({ hostVolume: Number(e.target.value) })}
                      className="w-28 accent-buzz-cyan"
                    />
                    <span className="w-10 text-right font-mono text-xs font-bold">
                      {Math.round(settings.hostVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 2 && (
                  <div className="flex shrink-0 items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.musicVolume}
                      onChange={(e) => onUpdateSettings({ musicVolume: Number(e.target.value) })}
                      className="w-28 accent-buzz-yellow"
                    />
                    <span className="w-10 text-right font-mono text-xs font-bold">
                      {Math.round(settings.musicVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 3 && (
                  <div className="flex shrink-0 items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={settings.sfxVolume}
                      onChange={(e) => onUpdateSettings({ sfxVolume: Number(e.target.value) })}
                      className="w-28 accent-buzz-green"
                    />
                    <span className="w-10 text-right font-mono text-xs font-bold">
                      {Math.round(settings.sfxVolume * 100)}%
                    </span>
                  </div>
                )}

                {idx === 4 && (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ muted: !settings.muted })}
                    className={`shrink-0 rounded-xl border-2 border-buzz-navy px-4 py-1.5 text-xs font-black ${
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
            <div className="rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-xs">
              <div className="font-black uppercase text-buzz-cyan">
                URL locale (à ajouter en favori / écran d’accueil)
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-buzz-yellow">
                {networkInfo.joinUrl}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => onSelectView('HOME', 4)}
            className={`w-full rounded-2xl border-2 px-4 py-2.5 text-sm font-black ${
              menuState.focusIndex === 5
                ? 'border-white bg-buzz-cyan text-buzz-navy'
                : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            ← Retour au menu principal
          </button>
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
      <div className="tv-phase-card flex max-h-[76vh] w-full max-w-4xl flex-col gap-4 rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
        <div className="flex items-center justify-between">
          <h2 className="cartoon-outline text-3xl font-black text-buzz-cyan">👨‍👩‍👧‍👦 La Famille</h2>
          <button
            type="button"
            onClick={() => onSelectView('HOME', 1)}
            className={`rounded-xl border-2 px-3 py-1.5 text-xs font-black ${
              menuState.focusIndex === profiles.length
                ? 'border-white bg-buzz-cyan text-buzz-navy'
                : 'border-white/20 bg-white/10 hover:bg-white/20'
            }`}
          >
            ← Retour
          </button>
        </div>

        <div className="rounded-2xl border border-buzz-cyan/30 bg-buzz-cyan/10 px-4 py-2.5 text-xs font-bold text-buzz-cyan">
          {formatFrenchTypography(
            'Pour créer ou modifier ton personnage, appuie sur ton icône Profil en haut à gauche de ta manette.',
          )}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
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
                className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 ${
                  focused ? 'border-buzz-yellow bg-buzz-yellow/15' : 'border-white/10 bg-black/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => cycleAvatar(profile)}
                  title="Cliquer pour changer d'avatar"
                  className="shrink-0 rounded-xl p-0.5 hover:bg-white/10"
                >
                  <CharacterAvatar avatarId={profile.avatarId} size={52} animated={false} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-black">{profile.name}</span>
                    {isConnected && (
                      <span className="rounded-full bg-buzz-green px-2 py-0.5 text-[10px] font-black text-buzz-navy">
                        En ligne
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-white/65">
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
                  className="rounded-lg bg-buzz-coral/20 px-2 py-1 text-xs font-bold text-buzz-coral hover:bg-buzz-coral/40 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  Suppr.
                </button>
              </div>
            );
          })}
          {profiles.length === 0 && (
            <p className="col-span-full py-6 text-center text-sm text-white/60">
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
    <div className="tv-phase-card flex max-h-[78vh] w-full max-w-5xl flex-col gap-4 overflow-y-auto rounded-3xl border-4 border-buzz-navy bg-buzz-surface/95 p-6 shadow-cartoon">
      <div className="flex items-center justify-between">
        <h2 className="cartoon-outline text-3xl font-black text-buzz-yellow">
          🏆 Salle des Trophées
        </h2>
        <button
          type="button"
          onClick={() => onSelectView('HOME', 2)}
          className="rounded-xl border-2 border-white/20 bg-white/10 px-3 py-1.5 text-xs font-black hover:bg-white/20"
        >
          ← Retour
        </button>
      </div>

      {reigningChampion && (
        <div className="flex items-center gap-4 rounded-2xl border-2 border-buzz-yellow/50 bg-buzz-yellow/10 px-4 py-3">
          <CharacterAvatar
            avatarId={reigningChampion.avatarId}
            pose="happy"
            effects={['crown']}
            size={64}
            animated={false}
          />
          <div>
            <div className="text-xs font-black uppercase text-buzz-yellow">Champion en titre</div>
            <div className="text-2xl font-black">{reigningChampion.name}</div>
            <div className="text-xs font-bold text-buzz-cyan">
              {formatFrenchTypography(
                `${reigningChampion.score} pts lors de la dernière partie · ${reigningChampion.wins} victoire(s)`,
              )}
            </div>
          </div>
        </div>
      )}

      <FamilyStatsPanel compact />
    </div>
  );
}
