import { audioEngine } from '../lib/audio';
import { BUZZER_SOUNDS, BuzzerSoundIdSchema, type BuzzerSoundId } from '@buzz/shared';
const soundNames: Record<BuzzerSoundId, string> = {
  klaxon: 'Klaxon',
  cow: 'Meuh',
  train: 'Train',
  boing: 'Boïng',
  laser: 'Laser',
  bell: 'Cloche',
  duck: 'Pouet',
  siren: 'Sirène',
};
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
  onIdentify: (payload: {
    playerId?: string;
    name?: string;
    avatarId?: string;
    buzzerSoundId?: BuzzerSoundId | null;
  }) => void;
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
  const [sound, setSound] = useState<BuzzerSoundId | null>(
    rememberedProfile?.buzzerSoundId ?? null,
  );
  const [editing, setEditing] = useState(startInEditor || !rememberedProfile);
  const [activeCategory, setActiveCategory] = useState<ActiveCategory>(
    startInEditor && rememberedProfile ? 'existing' : 'none',
  );
  const [nameInput, setNameInput] = useState('');
  const [createAvatarId, setCreateAvatarId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(
    startInEditor && rememberedProfile ? rememberedProfile.id : null,
  );
  const [existingAvatarId, setExistingAvatarId] = useState<string | null>(
    startInEditor && rememberedProfile ? rememberedProfile.avatarId : null,
  );

  const resetSelection = useCallback((): void => {
    setSound(null);
    setActiveCategory('none');
    setNameInput('');
    setCreateAvatarId(null);
    setSelectedProfileId(null);
    setExistingAvatarId(null);
  }, []);

  const selectExistingProfile = useCallback((profile: PlayerProfile): void => {
    setActiveCategory('existing');
    setSound(profile.buzzerSoundId ?? null);
    setSelectedProfileId(profile.id);
    setExistingAvatarId(profile.avatarId);
    setNameInput('');
    setCreateAvatarId(null);
  }, []);

  const activateCreate = useCallback((): void => {
    if (activeCategory === 'existing') setSound(null);
    setActiveCategory('create');
    setSelectedProfileId(null);
    setExistingAvatarId(null);
  }, [activeCategory]);

  useEffect(() => {
    if (startInEditor) {
      setEditing(true);
      if (rememberedProfile) {
        selectExistingProfile(rememberedProfile);
      } else {
        resetSelection();
      }
    } else if (rememberedProfile) {
      setEditing(false);
    }
  }, [startInEditor, rememberedProfile, resetSelection, selectExistingProfile]);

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
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <CharacterAvatar avatarId={rememberedProfile.avatarId} pose="happy" size={112} />
          <h1 className="text-[clamp(1.4rem,6vw,1.9rem)] font-black text-buzz-yellow">
            {formatFrenchTypography(`Rebonjour ${rememberedProfile.name} !`)}
          </h1>
          {rememberedTakenByOther && (
            <p className="text-xs font-semibold text-buzz-coral">
              {formatFrenchTypography('Ce profil est déjà utilisé sur un autre téléphone.')}
            </p>
          )}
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
            className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3.5 text-base font-black uppercase text-buzz-navy shadow-cartoon active:translate-y-0.5 disabled:opacity-45"
          >
            Valider
          </button>
          <button
            type="button"
            onClick={() => {
              selectExistingProfile(rememberedProfile);
              setEditing(true);
            }}
            className="w-full rounded-2xl border-2 border-white/15 bg-white/10 py-2.5 text-xs font-black uppercase text-white/90 hover:bg-white/20"
          >
            Changer de profil
          </button>
          {allowCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mx-auto mb-3 w-3/4 max-w-[14.5rem] rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-sm font-black uppercase text-white shadow-cartoon active:translate-y-0.5"
            >
              Retour
            </button>
          )}
        </div>
      </section>
    );
  }

  // Cas A — Création ou sélection d'un profil (deux catégories indépendantes)
  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    navigator.vibrate?.(25);
    if (activeCategory === 'existing' && selectedProfileId) {
      onIdentify({
        playerId: selectedProfileId,
        avatarId: existingAvatarId ?? undefined,
        buzzerSoundId: sound,
      });
      return;
    }
    if (activeCategory === 'create') {
      const trimmed = nameInput.trim();
      if (!trimmed || !createAvatarId) {
        return;
      }
      onIdentify({ name: trimmed, avatarId: createAvatarId, buzzerSoundId: sound });
    }
  };

  const canValidate =
    connected &&
    (activeCategory === 'create'
      ? nameInput.trim().length > 0 && createAvatarId !== null
      : activeCategory === 'existing'
        ? selectedProfileId !== null && !activePlayerIdsByOthers.has(selectedProfileId)
        : false);

  const canGoBack = Boolean((allowCancel && onCancel) || rememberedProfile);
  const handleBack = (): void => {
    if (allowCancel && onCancel) {
      onCancel();
    } else if (rememberedProfile) {
      setEditing(false);
    }
  };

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
      <div className="shrink-0">
        <h1 className="text-lg font-black text-buzz-yellow">
          {allowCancel ? 'Mon profil' : 'Qui joue ?'}
        </h1>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
        {/* Catégorie 1 — Créer un nouveau profil */}
        <div className={`space-y-2.5 rounded-2xl border-2 p-3 transition ${createCardClass}`}>
          <h2 className="text-[11px] font-black uppercase text-buzz-yellow">
            Créer un nouveau profil
          </h2>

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
            placeholder="Prénom"
            className="w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2 text-sm font-bold text-white outline-none focus:border-buzz-yellow sm:text-base"
          />

          <div>
            <div className="mb-1 text-[10px] font-bold uppercase text-white/65">Avatar</div>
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
                      selectExistingProfile(profile);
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
                        {isTaken ? 'En ligne' : `${profile.stats.wins} vict.`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeCategory === 'existing' && selectedProfileId !== null && (
              <div className="border-t border-white/10 pt-2">
                <div className="mb-1 text-[10px] font-bold uppercase text-white/65">Avatar</div>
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

      <div className="flex shrink-0 items-center gap-2 py-2 font-bold">
        <label htmlFor="buzzer">Buzzer</label>
        <select
          id="buzzer"
          value={sound ?? ''}
          className="min-w-0 flex-1 rounded-xl bg-white px-2 py-3 text-buzz-navy"
          onChange={(event) => {
            const id = BuzzerSoundIdSchema.safeParse(event.target.value).data ?? null;
            setSound(id);
            if (id) audioEngine.playBuzzerLock(id);
          }}
        >
          <option value="">Auto · siège</option>
          {BUZZER_SOUNDS.map((id) => (
            <option key={id} value={id}>
              {soundNames[id]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded-xl bg-buzz-yellow px-3 py-3 text-buzz-navy disabled:opacity-40"
          disabled={!sound}
          onClick={() => {
            if (sound) audioEngine.playBuzzerLock(sound);
          }}
        >
          Écouter
        </button>
      </div>
      <div className={`mb-3 grid shrink-0 gap-2.5 ${canGoBack ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {canGoBack && (
          <button
            type="button"
            onClick={handleBack}
            className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
          >
            Retour
          </button>
        )}
        <button
          type="submit"
          disabled={!canValidate}
          className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
        >
          Valider
        </button>
      </div>
    </form>
  );
}
