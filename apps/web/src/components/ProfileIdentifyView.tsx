import {
  BUZZER_SOUNDS,
  BuzzerSoundIdSchema,
  DEFAULT_CHARACTERS,
  formatFrenchTypography,
  type BuzzerSoundId,
  type ControllerDevice,
  type PlayerProfile,
} from '@buzz/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { audioEngine } from '../lib/audio';
import { CharacterAvatar } from './CharacterAvatar';

const SOUND_NAMES: Record<BuzzerSoundId, string> = {
  klaxon: 'Klaxon',
  cow: 'Meuh',
  train: 'Train',
  boing: 'Boïng',
  laser: 'Laser',
  bell: 'Cloche',
  duck: 'Pouet',
  siren: 'Sirène',
};

type EditorView = 'choose' | 'pick' | 'confirm' | 'create';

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

interface CharacterPickerGridProps {
  selectedAvatarId: string | null;
  usedAvatarsByOthers: ReadonlySet<string>;
  accent: 'yellow' | 'cyan';
  onSelect: (avatarId: string) => void;
}

function CharacterPickerGrid({
  selectedAvatarId,
  usedAvatarsByOthers,
  accent,
  onSelect,
}: CharacterPickerGridProps) {
  const activeClass =
    accent === 'yellow'
      ? 'scale-[1.03] border-buzz-yellow bg-buzz-yellow/25'
      : 'scale-[1.03] border-buzz-cyan bg-buzz-cyan/25';

  return (
    <div>
      <div className="mb-1.5 text-[11px] font-black uppercase tracking-wide text-white/70">
        Personnage
      </div>
      <div className="grid grid-cols-4 gap-2">
        {DEFAULT_CHARACTERS.map((char) => {
          const isSelected = selectedAvatarId === char.id;
          const isUsedByOther = usedAvatarsByOthers.has(char.id);
          return (
            <button
              key={char.id}
              type="button"
              onClick={() => onSelect(char.id)}
              className={`relative flex flex-col items-center rounded-2xl border-2 p-1.5 transition ${
                isSelected
                  ? activeClass
                  : 'border-white/10 bg-black/25 hover:border-white/25 hover:bg-white/10'
              }`}
            >
              {isUsedByOther && (
                <span className="absolute right-1 top-1 rounded-full bg-buzz-violet px-1.5 text-[8px] font-black text-white">
                  Pris
                </span>
              )}
              <CharacterAvatar avatarId={char.id} size={40} animated={false} />
              <span className="mt-1 w-full truncate text-center text-[10px] font-bold">
                {char.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface BuzzerSoundPickerProps {
  sound: BuzzerSoundId | null;
  onChange: (sound: BuzzerSoundId | null) => void;
}

function BuzzerSoundPicker({ sound, onChange }: BuzzerSoundPickerProps) {
  return (
    <div>
      <label
        htmlFor="buzzer"
        className="mb-1.5 block text-[11px] font-black uppercase tracking-wide text-white/70"
      >
        Son du buzzer
      </label>
      <div className="flex items-center gap-2 font-bold">
        <select
          id="buzzer"
          value={sound ?? ''}
          className="min-w-0 flex-1 rounded-2xl border-2 border-buzz-navy bg-white px-3 py-2.5 text-sm font-bold text-buzz-navy"
          onChange={(event) => {
            const id = BuzzerSoundIdSchema.safeParse(event.target.value).data ?? null;
            onChange(id);
            if (id) audioEngine.playBuzzerLock(id);
          }}
        >
          <option value="">Auto · selon le siège</option>
          {BUZZER_SOUNDS.map((id) => (
            <option key={id} value={id}>
              {SOUND_NAMES[id]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded-2xl border-2 border-buzz-navy bg-buzz-yellow px-3.5 py-2.5 text-sm font-black text-buzz-navy disabled:opacity-40"
          disabled={!sound}
          onClick={() => {
            if (sound) audioEngine.playBuzzerLock(sound);
          }}
        >
          Écouter
        </button>
      </div>
    </div>
  );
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
  const [editorView, setEditorView] = useState<EditorView>(() => {
    if (startInEditor && rememberedProfile) return 'confirm';
    return 'choose';
  });
  const [openedConfirmDirectly, setOpenedConfirmDirectly] = useState(
    Boolean(startInEditor && rememberedProfile),
  );
  const [pickReturnProfile, setPickReturnProfile] = useState<PlayerProfile | null>(null);
  const [pickReturnDirect, setPickReturnDirect] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [createAvatarId, setCreateAvatarId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(
    startInEditor && rememberedProfile ? rememberedProfile.id : null,
  );
  const [existingAvatarId, setExistingAvatarId] = useState<string | null>(
    startInEditor && rememberedProfile ? rememberedProfile.avatarId : null,
  );

  const openChooseView = useCallback((): void => {
    setOpenedConfirmDirectly(false);
    setPickReturnProfile(null);
    setPickReturnDirect(false);
    setEditorView('choose');
    setSelectedProfileId(null);
    setExistingAvatarId(null);
    setNameInput('');
    setCreateAvatarId(null);
    setSound(null);
  }, []);

  const openPickView = useCallback(
    (returnTo?: { profile: PlayerProfile; direct: boolean }): void => {
      setOpenedConfirmDirectly(false);
      setPickReturnProfile(returnTo?.profile ?? null);
      setPickReturnDirect(returnTo?.direct ?? false);
      setEditorView(profiles.length > 0 ? 'pick' : 'choose');
      setSelectedProfileId(null);
      setExistingAvatarId(null);
      setNameInput('');
      setCreateAvatarId(null);
      setSound(null);
    },
    [profiles.length],
  );

  const openCreateView = useCallback((): void => {
    setOpenedConfirmDirectly(false);
    setPickReturnProfile(null);
    setPickReturnDirect(false);
    setEditorView('create');
    setSelectedProfileId(null);
    setExistingAvatarId(null);
    setNameInput('');
    setCreateAvatarId(null);
    setSound(null);
  }, []);

  const openConfirmView = useCallback((profile: PlayerProfile, direct = false): void => {
    setOpenedConfirmDirectly(direct);
    setPickReturnProfile(null);
    setPickReturnDirect(false);
    setEditorView('confirm');
    setSelectedProfileId(profile.id);
    setExistingAvatarId(profile.avatarId);
    setSound(profile.buzzerSoundId ?? null);
    setNameInput('');
    setCreateAvatarId(null);
  }, []);

  useEffect(() => {
    if (startInEditor) {
      setEditing(true);
      if (rememberedProfile) {
        openConfirmView(rememberedProfile, true);
      } else {
        openChooseView();
      }
    } else if (rememberedProfile) {
      setEditing(false);
    }
  }, [startInEditor, rememberedProfile, openConfirmView, openChooseView]);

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

  const selectedProfile = useMemo(
    () =>
      selectedProfileId
        ? (profiles.find((p) => p.id === selectedProfileId) ??
          (rememberedProfile?.id === selectedProfileId ? rememberedProfile : null))
        : null,
    [profiles, rememberedProfile, selectedProfileId],
  );

  const rememberedTakenByOther =
    rememberedProfile !== null && activePlayerIdsByOthers.has(rememberedProfile.id);

  // Cas B — Téléphone déjà reconnu : accueil rapide en 1 tap
  if (!editing && rememberedProfile) {
    return (
      <section className="flex min-h-0 flex-1 flex-col items-center justify-between gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 text-center shadow-cartoon">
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

        <div className="mb-2 flex w-full shrink-0 flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              openChooseView();
              setEditing(true);
            }}
            className="w-full rounded-2xl border-4 border-buzz-navy bg-[#31447A] py-3 text-base font-black uppercase text-white shadow-cartoon transition hover:bg-[#3B5291] active:translate-y-0.5"
          >
            Changer de profil
          </button>
          <div className={`grid gap-2.5 ${allowCancel && onCancel ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {allowCancel && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
              >
                Retour
              </button>
            )}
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
              className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
            >
              Valider
            </button>
          </div>
        </div>
      </section>
    );
  }

  const canExitEditor = Boolean((allowCancel && onCancel) || rememberedProfile);
  const handleExitEditor = (): void => {
    if (allowCancel && onCancel) {
      onCancel();
    } else if (rememberedProfile) {
      setEditing(false);
    }
  };

  const resolvedView: EditorView =
    editorView === 'pick' && profiles.length === 0
      ? 'choose'
      : editorView === 'confirm' && !selectedProfile
        ? profiles.length > 0
          ? 'pick'
          : 'choose'
        : editorView;

  // Vue 0 — Choix initial : 2 gros boutons
  if (resolvedView === 'choose') {
    const hasProfiles = profiles.length > 0;
    return (
      <section className="flex min-h-0 flex-1 flex-col justify-between gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 shadow-cartoon">
        <div className="flex flex-1 flex-col justify-center gap-4">
          <button
            type="button"
            disabled={!hasProfiles}
            onClick={() => {
              navigator.vibrate?.(15);
              openPickView();
            }}
            className="w-full rounded-3xl border-4 border-buzz-navy bg-buzz-cyan py-7 text-lg font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Charger un profil
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.vibrate?.(15);
              openCreateView();
            }}
            className="w-full rounded-3xl border-4 border-buzz-navy bg-buzz-yellow py-7 text-lg font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5"
          >
            Nouveau profil
          </button>
        </div>

        {canExitEditor && (
          <div className="mb-2 shrink-0">
            <button
              type="button"
              onClick={handleExitEditor}
              className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
            >
              Retour
            </button>
          </div>
        )}
      </section>
    );
  }

  // Vue 1 — Sélection d'un profil existant
  if (resolvedView === 'pick') {
    return (
      <section className="flex min-h-0 flex-1 flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 shadow-cartoon">
        <div className="shrink-0">
          <h1 className="text-xl font-black text-buzz-yellow">
            {allowCancel ? 'Choisir un profil' : 'Qui joue ?'}
          </h1>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
          <div className="grid grid-cols-2 gap-2">
            {profiles.map((profile) => {
              const isTaken = activePlayerIdsByOthers.has(profile.id);
              const isCurrent = rememberedProfile?.id === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  disabled={isTaken}
                  onClick={() => {
                    navigator.vibrate?.(15);
                    openConfirmView(profile, false);
                  }}
                  className={`flex items-center gap-2.5 rounded-2xl border-2 p-2.5 text-left transition active:scale-[0.98] ${
                    isTaken
                      ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-40 grayscale'
                      : isCurrent
                        ? 'border-buzz-cyan/70 bg-buzz-cyan/15 hover:border-buzz-cyan'
                        : 'border-white/15 bg-black/25 hover:border-buzz-cyan hover:bg-buzz-cyan/10'
                  }`}
                >
                  <CharacterAvatar avatarId={profile.avatarId} size={38} animated={false} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-white">{profile.name}</div>
                    <div className="text-[11px] font-semibold text-white/60">
                      {isTaken ? 'En ligne' : `${profile.stats.wins} vict.`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mb-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (pickReturnProfile) {
                openConfirmView(pickReturnProfile, pickReturnDirect);
              } else {
                openChooseView();
              }
            }}
            className="w-full rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
          >
            Retour
          </button>
        </div>
      </section>
    );
  }

  // Vue 2 — Confirmation / personnalisation d'un profil existant
  if (resolvedView === 'confirm' && selectedProfile) {
    const isSelectedTaken = activePlayerIdsByOthers.has(selectedProfile.id);
    const handleConfirmSubmit = (e: React.FormEvent): void => {
      e.preventDefault();
      if (!connected || isSelectedTaken) return;
      navigator.vibrate?.(25);
      onIdentify({
        playerId: selectedProfile.id,
        avatarId: existingAvatarId ?? selectedProfile.avatarId,
        buzzerSoundId: sound,
      });
    };

    const handleConfirmBack = (): void => {
      if (openedConfirmDirectly && canExitEditor) {
        handleExitEditor();
      } else if (profiles.length > 0) {
        openPickView();
      } else if (canExitEditor) {
        handleExitEditor();
      }
    };

    return (
      <form
        onSubmit={handleConfirmSubmit}
        className="flex min-h-0 flex-1 flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 shadow-cartoon"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-buzz-cyan/40 bg-buzz-cyan/10 p-3">
          <div className="flex min-w-0 items-center gap-3">
            <CharacterAvatar
              avatarId={existingAvatarId ?? selectedProfile.avatarId}
              pose="happy"
              size={48}
            />
            <div className="min-w-0">
              <h1 className="truncate text-lg font-black text-white">{selectedProfile.name}</h1>
              <p className="text-xs font-semibold text-buzz-cyan">
                {selectedProfile.stats.wins > 1
                  ? `${selectedProfile.stats.wins} victoires`
                  : `${selectedProfile.stats.wins} victoire`}
              </p>
            </div>
          </div>
          {profiles.length > 1 && (
            <button
              type="button"
              onClick={() =>
                openPickView({ profile: selectedProfile, direct: openedConfirmDirectly })
              }
              className="shrink-0 rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-black uppercase text-white/90 hover:bg-white/20"
            >
              Changer
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-0.5">
          <CharacterPickerGrid
            selectedAvatarId={existingAvatarId ?? selectedProfile.avatarId}
            usedAvatarsByOthers={usedAvatarsByOthers}
            accent="cyan"
            onSelect={setExistingAvatarId}
          />
          <BuzzerSoundPicker sound={sound} onChange={setSound} />
        </div>

        <div className="mb-2 grid shrink-0 grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleConfirmBack}
            className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
          >
            Retour
          </button>
          <button
            type="submit"
            disabled={!connected || isSelectedTaken}
            className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
          >
            Valider
          </button>
        </div>
      </form>
    );
  }

  // Vue 3 — Création d'un nouveau profil
  const canCreate = connected && nameInput.trim().length > 0 && createAvatarId !== null;
  const handleCreateBack = (): void => {
    openChooseView();
  };

  const handleCreateSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!connected || !trimmed || !createAvatarId) return;
    navigator.vibrate?.(25);
    onIdentify({ name: trimmed, avatarId: createAvatarId, buzzerSoundId: sound });
  };

  return (
    <form
      onSubmit={handleCreateSubmit}
      className="flex min-h-0 flex-1 flex-col gap-3 rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-4 shadow-cartoon"
    >
      <div className="shrink-0">
        <h1 className="text-xl font-black text-buzz-yellow">Nouveau profil</h1>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-0.5">
        <div>
          <label
            htmlFor="player-name"
            className="mb-1.5 block text-[11px] font-black uppercase tracking-wide text-white/70"
          >
            Prénom
          </label>
          <input
            id="player-name"
            type="text"
            maxLength={24}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Ex. Marie, Lucas…"
            className="w-full rounded-2xl border-2 border-buzz-navy bg-black/35 px-3.5 py-2.5 text-base font-bold text-white outline-none focus:border-buzz-yellow"
          />
        </div>

        <CharacterPickerGrid
          selectedAvatarId={createAvatarId}
          usedAvatarsByOthers={usedAvatarsByOthers}
          accent="yellow"
          onSelect={setCreateAvatarId}
        />

        <BuzzerSoundPicker sound={sound} onChange={setSound} />
      </div>

      <div className="mb-2 grid shrink-0 grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleCreateBack}
          className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral py-3 text-base font-black uppercase text-white shadow-cartoon transition active:translate-y-0.5"
        >
          Retour
        </button>
        <button
          type="submit"
          disabled={!canCreate}
          className="rounded-2xl border-4 border-buzz-navy bg-buzz-green py-3 text-base font-black uppercase text-buzz-navy shadow-cartoon transition active:translate-y-0.5 disabled:opacity-45"
        >
          Créer
        </button>
      </div>
    </form>
  );
}
