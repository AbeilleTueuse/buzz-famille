import { CharacterAvatar } from './CharacterAvatar';

// Pre-rendered from the four FBX models in assets/models/characters,
// columns follow the same Mixamo states as the live rigs.
const columns = { idle: 0, joy: 1, defeat: 2, impact: 3 } as const;
export function StagePortrait({
  avatarId,
  mood,
}: {
  avatarId: string;
  mood: keyof typeof columns;
}) {
  if (!/^char-[1-4]$/.test(avatarId))
    return (
      <div className="portrait-fallback">
        <CharacterAvatar
          avatarId={avatarId}
          size={72}
          animated={false}
          pose={mood === 'joy' ? 'happy' : 'idle'}
        />
      </div>
    );
  const row = Number(avatarId.slice(-1)) - 1;
  return (
    <div
      key={mood}
      aria-hidden="true"
      className="stage-portrait"
      style={{ backgroundPosition: (columns[mood] * 100) / 3 + '% ' + (row * 100) / 3 + '%' }}
    />
  );
}
