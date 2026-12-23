import {
  DEFAULT_CHARACTERS,
  formatFrenchTypography,
  type ControllerDevice,
  type PlayerProfile,
} from '@buzz/shared';
import { useEffect, useMemo, useState } from 'react';
import { CharacterAvatar } from './CharacterAvatar';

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
  const [nameInput, setNameInput] = useState(
    startInEditor && rememberedProfile ? rememberedProfile.name : '',
  );
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(
    startInEditor && rememberedProfile ? rememberedProfile.id : null,
  );
  const [selectedAvatarId, setSelectedAvatarId] = useState<string>(
    rememberedProfile?.avatarId ?? DEFAULT_CHARACTERS[0]?.id ?? 'char-1',
  );

  useEffect(() => {
    if (startInEditor) {
      setEditing(true);
      if (rememberedProfile) {
        setSelectedProfileId(rememberedProfile.id);
        setNameInput(rememberedProfile.name);
        setSelectedAvatarId(rememberedProfile.avatarId);
      }
    } else if (rememberedProfile) {
      setEditing(false);
    }
  }, [startInEditor, rememberedProfile]);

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
              setSelectedProfileId(rememberedProfile.id);
              setNameInput(rememberedProfile.name);
              setSelectedAvatarId(rememberedProfile.avatarId);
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

  // Cas A — Nouveau téléphone ou édition de profil / avatar
  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    navigator.vibrate?.(25);
    if (selectedProfileId) {
      onIdentify({ playerId: selectedProfileId, avatarId: selectedAvatarId });
      return;
    }
    const trimmed = nameInput.trim();
    if (!trimmed) {
      return;
    }
    onIdentify({ name: trimmed, avatarId: selectedAvatarId });
  };

  const canValidate =
    connected &&
    (selectedProfileId !== null
      ? !activePlayerIdsByOthers.has(selectedProfileId)
      : nameInput.trim().length > 0);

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
        <div>
          <label className="block text-[11px] font-bold uppercase text-white/70">
            Nouveau prénom (ou modifie la sélection)
          </label>
          <input
            type="text"
            maxLength={24}
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              setSelectedProfileId(null);
            }}
            placeholder="Ex. Léa, Lucas, Papa…"
            className="mt-1 w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-buzz-yellow sm:text-base"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-white/70">
              Choisis ton avatar cartoon
            </span>
            <span className="text-[10px] font-semibold text-white/50">Doublons autorisés</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {DEFAULT_CHARACTERS.map((char) => {
              const isSelected = selectedAvatarId === char.id;
              const isUsedByOther = usedAvatarsByOthers.has(char.id);
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => setSelectedAvatarId(char.id)}
                  className={`relative flex flex-col items-center rounded-2xl border-2 p-1 transition ${
                    isSelected
                      ? 'scale-[1.03] border-buzz-yellow bg-buzz-yellow/20'
                      : 'border-white/10 bg-black/20 hover:bg-white/10'
                  }`}
                >
                  {isUsedByOther && (
                    <span className="absolute right-0.5 top-0.5 rounded-full bg-buzz-violet px-1 text-[8px] font-black text-white">
                      Pris
                    </span>
                  )}
                  <CharacterAvatar avatarId={char.id} size={36} animated={false} />
                  <span className="mt-0.5 w-full truncate text-center text-[10px] font-bold">
                    {char.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {profiles.length > 0 && (
          <div>
            <h2 className="mb-1.5 text-[11px] font-black uppercase text-buzz-cyan">
              Ou sélectionne un profil famille
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {profiles.map((profile) => {
                const isTaken = activePlayerIdsByOthers.has(profile.id);
                const isPicked = selectedProfileId === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    disabled={isTaken}
                    onClick={() => {
                      setSelectedProfileId(profile.id);
                      setNameInput(profile.name);
                      setSelectedAvatarId(profile.avatarId);
                    }}
                    className={`flex items-center gap-2 rounded-2xl border-2 p-1.5 text-left transition ${
                      isTaken
                        ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-40 grayscale'
                        : isPicked
                          ? 'border-buzz-yellow bg-buzz-yellow/20'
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
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={!canValidate}
        className="w-full shrink-0 rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
      >
        Valider
      </button>
    </form>
  );
}
