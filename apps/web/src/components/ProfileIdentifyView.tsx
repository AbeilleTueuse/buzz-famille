import {
  DEFAULT_CHARACTERS,
  formatFrenchTypography,
  type ControllerDevice,
  type PlayerProfile,
} from '@buzz/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CharacterAvatar } from './CharacterAvatar';

type ActiveCategory = 'none' | 'create' | 'existing';

interface ProfileIdentifyViewProps {
  deviceId: string | null;
  profiles: readonly PlayerProfile[];
  connectedControllers: readonly ControllerDevice[];
  rememberedProfile: PlayerProfile | null;
  connected: boolean;
  startInEditor?: boolean;
  allowCancel?: boolean;
  onCancel?: () => void;
  onIdentify: (payload: { playerId?: string; name?: string; avatarId?: string }) => void;
}

export function ProfileIdentifyView({
  deviceId,
  profiles,
  connectedControllers,
  rememberedProfile,
  connected,
  startInEditor = false,
  allowCancel = false,
  onCancel,
  onIdentify,
}: ProfileIdentifyViewProps) {
  const [editing, setEditing] = useState(startInEditor || !rememberedProfile);
  const [activeCategory, setActiveCategory] = useState<ActiveCategory>('none');
  const [nameInput, setNameInput] = useState('');
  const [createAvatarId, setCreateAvatarId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [existingAvatarId, setExistingAvatarId] = useState<string | null>(null);

  const resetSelection = useCallback((): void => {
    setActiveCategory('none');
    setNameInput('');
    setCreateAvatarId(null);
    setSelectedProfileId(null);
    setExistingAvatarId(null);
  }, []);

  const activateCreate = useCallback((): void => {
    setActiveCategory('create');
    setSelectedProfileId(null);
    setExistingAvatarId(null);
  }, []);

  useEffect(() => {
    if (startInEditor) {
      setEditing(true);
      resetSelection();
    } else if (rememberedProfile) {
      setEditing(false);
    }
  }, [startInEditor, rememberedProfile, resetSelection]);

  const activePlayerIdsByOthers = useMemo(() => {
    const ids = new Set<string>();
    for (const ctrl of connectedControllers) {
      if (ctrl.deviceId !== deviceId && ctrl.status === 'ready' && ctrl.playerId) {
        ids.add(ctrl.playerId);
      }
    }
    return ids;
  }, [connectedControllers, deviceId]);

  const usedAvatarsByOthers = useMemo(() => {
    const ids = new Set<string>();
    for (const ctrl of connectedControllers) {
      if (ctrl.deviceId !== deviceId && ctrl.status === 'ready' && ctrl.avatarId) {
        ids.add(ctrl.avatarId);
      }
    }
    return ids;
  }, [connectedControllers, deviceId]);

  const rememberedTakenByOther =
    rememberedProfile !== null && activePlayerIdsByOthers.has(rememberedProfile.id);

  // Cas B — Téléphone déjà reconnu : accueil rapide en 1 tap
  if (!editing && rememberedProfile) {
    return (
      <section className="flex min-h-0 flex-1 flex-col items-center justify-between gap-4 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 text-center shadow-cartoon">
        <div className="flex w-full items-center justify-between">
          <span className="rounded-full bg-buzz-cyan/20 px-3 py-1 text-[11px] font-black uppercase text-buzz-cyan">
            Connexion rapide
          </span>
          {allowCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/80"
            >
              Annuler
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          <CharacterAvatar avatarId={rememberedProfile.avatarId} pose="happy" size={112} />
          <h1 className="text-[clamp(1.4rem,6vw,1.9rem)] font-black text-buzz-yellow">
            {formatFrenchTypography(`Rebonjour ${rememberedProfile.name} !`)}
          </h1>
          <p className="text-xs font-semibold text-white/70">
            {rememberedTakenByOther
              ? formatFrenchTypography(
                  'Ce profil est déjà actif sur un autre téléphone. Choisissez-en un autre.',
                )
              : formatFrenchTypography('Ton téléphone est prêt à devenir ta manette.')}
          </p>
        </div>

        <div className="flex w-full shrink-0 flex-col gap-2.5">
          <button
            type="button"
            disabled={!connected || rememberedTakenByOther}
            onClick={() => {
              navigator.vibrate?.(25);
              onIdentify({
                playerId: rememberedProfile.id,
                avatarId: rememberedProfile.avatarId,
              });
            }}
            className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3.5 text-base font-black text-buzz-navy shadow-cartoon active:translate-y-0.5 disabled:opacity-45"
          >
            Valider (Passer en manette)
          </button>
          <button
            type="button"
            onClick={() => {
              resetSelection();
              setEditing(true);
            }}
            className="w-full rounded-2xl border-2 border-white/15 bg-white/10 py-2.5 text-xs font-black text-white/90 hover:bg-white/20"
          >
            Changer de profil / Modifier mon avatar
          </button>
        </div>
      </section>
    );
  }

  // Cas A — Nouveau téléphone ou édition : deux catégories indépendantes, rien sélectionné par défaut
  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    navigator.vibrate?.(25);
    if (activeCategory === 'existing' && selectedProfileId) {
      onIdentify({
        playerId: selectedProfileId,
        avatarId: existingAvatarId ?? undefined,
      });
      return;
    }
    if (activeCategory === 'create') {
      const trimmed = nameInput.trim();
      if (!trimmed || !createAvatarId) {
        return;
      }
      onIdentify({ name: trimmed, avatarId: createAvatarId });
    }
  };

  const canValidate =
    connected &&
    (activeCategory === 'create'
      ? nameInput.trim().length > 0 && createAvatarId !== null
      : activeCategory === 'existing'
        ? selectedProfileId !== null && !activePlayerIdsByOthers.has(selectedProfileId)
        : false);

  const submitLabel =
    activeCategory === 'create'
      ? 'Créer et valider'
      : activeCategory === 'existing'
        ? 'Valider ce profil'
        : 'Sélectionne ou crée un profil';

  const createCardClass =
    activeCategory === 'create'
      ? 'border-buzz-yellow bg-buzz-yellow/10'
      : activeCategory === 'existing'
        ? 'border-white/10 bg-black/20 opacity-65'
        : 'border-white/15 bg-black/20';

  const existingCardClass =
    activeCategory === 'existing'
      ? 'border-buzz-cyan bg-buzz-cyan/10'
      : activeCategory === 'create'
        ? 'border-white/10 bg-black/20 opacity-65'
        : 'border-white/15 bg-black/20';

  return (
    <form
      onSubmit={handleSubmit}
      className="flex min-h-0 flex-1 flex-col gap-2.5 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-3.5 shadow-cartoon"
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h1 className="text-lg font-black text-buzz-yellow">
          {allowCancel ? 'Mon profil' : 'Qui joue ?'}
        </h1>
        {allowCancel && onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/80"
          >
            Annuler
          </button>
        ) : (
          rememberedProfile && (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/80"
            >
              ← Retour
            </button>
          )
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
        {/* Catégorie 1 — Créer un nouveau profil */}
        <div className={`space-y-2.5 rounded-2xl border-2 p-3 transition ${createCardClass}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-black uppercase text-buzz-yellow">
              Créer un nouveau profil
            </h2>
            <span className="text-[10px] font-semibold text-white/50">Doublons autorisés</span>
          </div>

          <input
            type="text"
            maxLength={24}
            value={nameInput}
            onFocus={activateCreate}
            onChange={(e) => {
              const nextName = e.target.value;
              setNameInput(nextName);
              if (nextName.length > 0 || createAvatarId !== null) {
                activateCreate();
              } else {
                setActiveCategory('none');
              }
            }}
            placeholder="Ton prénom (ex. Léa, Lucas…)"
            className="w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2 text-sm font-bold text-white outline-none focus:border-buzz-yellow sm:text-base"
          />

          <div>
            <div className="mb-1 text-[10px] font-bold uppercase text-white/65">
              Choisis ton avatar cartoon
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DEFAULT_CHARACTERS.map((char) => {
                const isSelected = activeCategory === 'create' && createAvatarId === char.id;
                const isUsedByOther = usedAvatarsByOthers.has(char.id);
                return (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => {
                      activateCreate();
                      setCreateAvatarId(char.id);
                    }}
                    className={`relative flex flex-col items-center rounded-2xl border-2 p-1 transition ${
                      isSelected
                        ? 'scale-[1.03] border-buzz-yellow bg-buzz-yellow/25'
                        : 'border-white/10 bg-black/20 hover:bg-white/10'
                    }`}
                  >
                    {isUsedByOther && (
                      <span className="absolute right-0.5 top-0.5 rounded-full bg-buzz-violet px-1 text-[8px] font-black text-white">
                        Pris
                      </span>
                    )}
                    <CharacterAvatar avatarId={char.id} size={34} animated={false} />
                    <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                      {char.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Catégorie 2 — Choisir un profil existant */}
        {profiles.length > 0 && (
          <div className={`space-y-2.5 rounded-2xl border-2 p-3 transition ${existingCardClass}`}>
            <h2 className="text-[11px] font-black uppercase text-buzz-cyan">
              Choisir un profil existant
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {profiles.map((profile) => {
                const isTaken = activePlayerIdsByOthers.has(profile.id);
                const isPicked = activeCategory === 'existing' && selectedProfileId === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    disabled={isTaken}
                    onClick={() => {
                      if (isPicked) {
                        resetSelection();
                        return;
                      }
                      setActiveCategory('existing');
                      setSelectedProfileId(profile.id);
                      setExistingAvatarId(profile.avatarId);
                      setNameInput('');
                      setCreateAvatarId(null);
                    }}
                    className={`flex items-center gap-2 rounded-2xl border-2 p-1.5 text-left transition ${
                      isTaken
                        ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-40 grayscale'
                        : isPicked
                          ? 'border-buzz-cyan bg-buzz-cyan/20'
                          : 'border-white/10 bg-black/25 hover:border-buzz-cyan'
                    }`}
                  >
                    <CharacterAvatar avatarId={profile.avatarId} size={30} animated={false} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-black">{profile.name}</div>
                      <div className="text-[10px] text-white/60">
                        {isTaken ? 'Déjà connecté' : `${profile.stats.wins} vict.`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeCategory === 'existing' && selectedProfileId !== null && (
              <div className="border-t border-white/10 pt-2">
                <div className="mb-1 text-[10px] font-bold uppercase text-white/65">
                  Modifier son avatar (optionnel)
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {DEFAULT_CHARACTERS.map((char) => {
                    const isSelected = existingAvatarId === char.id;
                    const isUsedByOther = usedAvatarsByOthers.has(char.id);
                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => setExistingAvatarId(char.id)}
                        className={`relative flex flex-col items-center rounded-2xl border-2 p-1 transition ${
                          isSelected
                            ? 'scale-[1.03] border-buzz-cyan bg-buzz-cyan/25'
                            : 'border-white/10 bg-black/20 hover:bg-white/10'
                        }`}
                      >
                        {isUsedByOther && (
                          <span className="absolute right-0.5 top-0.5 rounded-full bg-buzz-violet px-1 text-[8px] font-black text-white">
                            Pris
                          </span>
                        )}
                        <CharacterAvatar avatarId={char.id} size={32} animated={false} />
                        <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                          {char.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={!canValidate}
        className="w-full shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
      >
        {submitLabel}
      </button>
    </form>
  );
}
