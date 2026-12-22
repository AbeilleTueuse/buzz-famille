import { DEFAULT_CHARACTERS, type CharacterPose, type EffectOverlay } from '@buzz/shared';
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';

interface CharacterAvatarProps {
  avatarId: string;
  pose?: CharacterPose;
  effects?: readonly EffectOverlay[];
  size?: number;
  className?: string;
  animated?: boolean;
}

function renderEyes(pose: CharacterPose) {
  if (pose === 'happy') {
    return (
      <g stroke="#1E1B2E" strokeWidth="3.2" strokeLinecap="round" fill="none">
        <path d="M35 49 Q40 42 45 49" />
        <path d="M55 49 Q60 42 65 49" />
      </g>
    );
  }
  if (pose === 'shocked') {
    return (
      <g>
        <circle cx="40" cy="48" r="6.5" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.5" />
        <circle cx="60" cy="48" r="6.5" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.5" />
        <circle cx="40" cy="48" r="2.2" fill="#1E1B2E" />
        <circle cx="60" cy="48" r="2.2" fill="#1E1B2E" />
      </g>
    );
  }
  if (pose === 'thinking') {
    return (
      <g>
        <ellipse cx="40" cy="48" rx="4.5" ry="5" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.2" />
        <ellipse cx="60" cy="48" rx="4.5" ry="5" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.2" />
        <circle cx="41.5" cy="46.2" r="2.4" fill="#1E1B2E" />
        <circle cx="61.5" cy="46.2" r="2.4" fill="#1E1B2E" />
        <path d="M33 39 L45 41" stroke="#1E1B2E" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M54 38 Q60 33 67 37" stroke="#1E1B2E" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </g>
    );
  }
  return (
    <g>
      <circle cx="40" cy="48" r="4.8" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.2" />
      <circle cx="60" cy="48" r="4.8" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.2" />
      <circle cx="40.5" cy="48" r="2.5" fill="#1E1B2E" />
      <circle cx="60.5" cy="48" r="2.5" fill="#1E1B2E" />
    </g>
  );
}

function renderMouth(pose: CharacterPose) {
  if (pose === 'happy') {
    return (
      <g>
        <path
          d="M37 60 Q50 76 63 60 Z"
          fill="#C9184A"
          stroke="#1E1B2E"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path d="M41 62 Q50 67 59 62" stroke="#FFFFFF" strokeWidth="2.8" fill="none" strokeLinecap="round" />
      </g>
    );
  }
  if (pose === 'shocked') {
    return (
      <ellipse cx="50" cy="66" rx="7.5" ry="9.5" fill="#590D22" stroke="#1E1B2E" strokeWidth="2.6" />
    );
  }
  if (pose === 'thinking') {
    return (
      <path d="M43 65 Q51 62 59 66" stroke="#1E1B2E" strokeWidth="2.8" fill="none" strokeLinecap="round" />
    );
  }
  return (
    <path d="M40 62 Q50 70 60 62" stroke="#1E1B2E" strokeWidth="2.8" fill="none" strokeLinecap="round" />
  );
}

function renderCartoonSvg(avatarId: string, pose: CharacterPose) {
  const skinColors: Record<string, string> = {
    'char-1': '#FAD2C2',
    'char-2': '#F6C6A8',
    'char-3': '#FBE0C8',
    'char-4': '#E9B48C',
    'char-5': '#F8D6BF',
    'char-6': '#E0A37E',
    'char-7': '#F5CBA7',
    'char-8': '#F9D3B4',
  };
  const bodyColors: Record<string, string> = {
    'char-1': '#F15BB5',
    'char-2': '#FF5A5F',
    'char-3': '#E2E8F0',
    'char-4': '#FF9F1C',
    'char-5': '#06D6A0',
    'char-6': '#9B5DE5',
    'char-7': '#D4A373',
    'char-8': '#FFFFFF',
  };

  const skin = skinColors[avatarId] ?? '#F8D6BF';
  const body = bodyColors[avatarId] ?? '#00C2FF';

  return (
    <svg viewBox="0 0 100 100" className="h-full w-full drop-shadow-md" aria-hidden="true">
      {/* Shoulders / outfit */}
      <path
        d="M18 96 C20 75 80 75 82 96 Z"
        fill={body}
        stroke="#1E1B2E"
        strokeWidth="3.2"
      />

      {/* Character-specific back accessories */}
      {avatarId === 'char-3' && (
        <circle
          cx="50"
          cy="50"
          r="33"
          fill="#00C2FF"
          fillOpacity="0.25"
          stroke="#00C2FF"
          strokeWidth="3"
        />
      )}
      {avatarId === 'char-5' && (
        <path
          d="M19 46 L10 34 L24 38 L18 22 L32 32 L34 15 L44 28 L56 16 L60 28 L75 18 L73 33 L88 28 L80 42 L91 49"
          fill="#F8FAFC"
          stroke="#1E1B2E"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
      )}

      {/* Ears */}
      <circle cx="24" cy="52" r="6" fill={skin} stroke="#1E1B2E" strokeWidth="2.8" />
      <circle cx="76" cy="52" r="6" fill={skin} stroke="#1E1B2E" strokeWidth="2.8" />

      {/* Face */}
      <circle cx="50" cy="51" r="26" fill={skin} stroke="#1E1B2E" strokeWidth="3.2" />

      {/* Rosy cheeks */}
      <ellipse cx="32" cy="57" rx="4.5" ry="2.8" fill="#FF7AA2" opacity="0.55" />
      <ellipse cx="68" cy="57" rx="4.5" ry="2.8" fill="#FF7AA2" opacity="0.55" />

      {/* Eyes & mouth */}
      {renderEyes(pose)}
      {renderMouth(pose)}

      {/* Character-specific hair/hats/props */}
      {avatarId === 'char-1' && (
        /* Mamie Punk */
        <g>
          <path
            d="M36 28 L42 6 L50 22 L58 5 L64 28 Z"
            fill="#F15BB5"
            stroke="#1E1B2E"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <rect x="29" y="42" width="19" height="12" rx="4" fill="none" stroke="#FFD166" strokeWidth="2.8" />
          <rect x="52" y="42" width="19" height="12" rx="4" fill="none" stroke="#FFD166" strokeWidth="2.8" />
          <line x1="48" y1="48" x2="52" y2="48" stroke="#FFD166" strokeWidth="2.8" />
        </g>
      )}

      {avatarId === 'char-2' && (
        /* Rockeur */
        <g>
          <path
            d="M22 45 C22 18 78 18 78 45 L72 34 L62 29 L50 26 L38 29 L28 34 Z"
            fill="#1E1B2E"
            stroke="#1E1B2E"
            strokeWidth="2.5"
          />
          <path d="M26 36 Q50 28 74 36" fill="none" stroke="#FF5A5F" strokeWidth="5" strokeLinecap="round" />
          <path d="M50 86 L43 96 L57 96 Z" fill="#FFD166" stroke="#1E1B2E" strokeWidth="2" />
        </g>
      )}

      {avatarId === 'char-3' && (
        /* Astronaute */
        <g>
          <path d="M23 50 C23 18 77 18 77 50" fill="none" stroke="#E2E8F0" strokeWidth="6" />
          <line x1="50" y1="20" x2="50" y2="9" stroke="#E2E8F0" strokeWidth="3" />
          <circle cx="50" cy="8" r="4" fill="#FF5A5F" stroke="#1E1B2E" strokeWidth="2" />
          <rect x="38" y="81" width="24" height="11" rx="4" fill="#00C2FF" stroke="#1E1B2E" strokeWidth="2.2" />
        </g>
      )}

      {avatarId === 'char-4' && (
        /* Pirate */
        <g>
          <path
            d="M16 36 Q50 8 84 36 L76 42 Q50 26 24 42 Z"
            fill="#1E1B2E"
            stroke="#1E1B2E"
            strokeWidth="2.5"
          />
          <circle cx="50" cy="24" r="5" fill="#FFFFFF" />
          <path d="M26 42 L74 52" stroke="#1E1B2E" strokeWidth="2.5" />
          <ellipse cx="60" cy="48" rx="7.5" ry="6" fill="#1E1B2E" />
          <circle cx="23" cy="59" r="3" fill="none" stroke="#FFD166" strokeWidth="2.2" />
        </g>
      )}

      {avatarId === 'char-5' && (
        /* Savant Fou */
        <g>
          <circle cx="40" cy="48" r="9" fill="#06D6A0" fillOpacity="0.25" stroke="#1E1B2E" strokeWidth="2.8" />
          <circle cx="60" cy="48" r="9" fill="#06D6A0" fillOpacity="0.25" stroke="#1E1B2E" strokeWidth="2.8" />
          <line x1="49" y1="48" x2="51" y2="48" stroke="#1E1B2E" strokeWidth="3" />
          <path d="M40 81 L50 93 L60 81" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.4" />
        </g>
      )}

      {avatarId === 'char-6' && (
        /* Catcheur */
        <g>
          <path
            d="M24 51 C24 20 76 20 76 51 C76 40 66 36 58 40 L50 31 L42 40 C34 36 24 40 24 51 Z"
            fill="#9B5DE5"
            stroke="#1E1B2E"
            strokeWidth="2.8"
          />
          <path d="M50 24 L45 34 L55 34 Z" fill="#FFD166" stroke="#1E1B2E" strokeWidth="1.8" />
          <rect x="28" y="84" width="44" height="10" rx="5" fill="#FFD166" stroke="#1E1B2E" strokeWidth="2.4" />
        </g>
      )}

      {avatarId === 'char-7' && (
        /* Détective */
        <g>
          <ellipse cx="50" cy="31" rx="34" ry="7" fill="#5C4033" stroke="#1E1B2E" strokeWidth="2.6" />
          <path d="M27 31 L33 13 Q50 18 67 13 L73 31 Z" fill="#6F4E37" stroke="#1E1B2E" strokeWidth="2.6" />
          <path d="M28 29 Q50 24 72 29" fill="none" stroke="#FFD166" strokeWidth="3.5" />
          <circle cx="77" cy="70" r="8" fill="#00C2FF" fillOpacity="0.35" stroke="#1E1B2E" strokeWidth="2.6" />
          <line x1="83" y1="76" x2="91" y2="85" stroke="#5C4033" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}

      {avatarId === 'char-8' && (
        /* Chef Cuisto */
        <g>
          <path
            d="M27 33 C17 27 21 12 34 15 C38 4 62 4 66 15 C79 12 83 27 73 33 Z"
            fill="#FFFFFF"
            stroke="#1E1B2E"
            strokeWidth="2.8"
          />
          <rect x="28" y="30" width="44" height="9" rx="3" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.6" />
          <path
            d="M39 60 Q45 55 50 59 Q55 55 61 60"
            fill="none"
            stroke="#5C4033"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path d="M40 80 L50 88 L60 80 Z" fill="#FF5A5F" stroke="#1E1B2E" strokeWidth="2" />
        </g>
      )}

      {/* Thinking bubble */}
      {pose === 'thinking' && (
        <g>
          <circle cx="84" cy="24" r="3" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="1.8" />
          <circle cx="90" cy="14" r="7" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2" />
          <text x="90" y="18" textAnchor="middle" fontSize="10" fontWeight="900" fill="#1E1B2E">
            ?
          </text>
        </g>
      )}
    </svg>
  );
}

export function CharacterAvatar({
  avatarId,
  pose = 'idle',
  effects = [],
  size = 96,
  className = '',
  animated = true,
}: CharacterAvatarProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [customImgLoaded, setCustomImgLoaded] = useState(false);
  const [customImgFailed, setCustomImgFailed] = useState(false);

  const descriptor = DEFAULT_CHARACTERS.find((c) => c.id === avatarId) ?? DEFAULT_CHARACTERS[0];
  const customSrc = `/assets/characters/${encodeURIComponent(avatarId)}/${encodeURIComponent(pose)}.png`;

  useEffect(() => {
    setCustomImgLoaded(false);
    setCustomImgFailed(false);
  }, [customSrc]);

  useEffect(() => {
    if (!animated || !wrapperRef.current) {
      return;
    }

    const ctx = gsap.context(() => {
      if (pose === 'idle') {
        gsap.to(wrapperRef.current, {
          y: -3,
          scaleY: 1.02,
          duration: 1.5,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      } else if (pose === 'thinking') {
        gsap.to(wrapperRef.current, {
          rotation: 4,
          y: -2,
          duration: 0.9,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      } else if (pose === 'happy') {
        gsap.to(wrapperRef.current, {
          y: -12,
          scale: 1.08,
          duration: 0.28,
          repeat: -1,
          yoyo: true,
          ease: 'power2.out',
        });
      } else if (pose === 'shocked') {
        gsap.fromTo(
          wrapperRef.current,
          { x: -5, rotation: -3 },
          {
            x: 5,
            rotation: 3,
            duration: 0.08,
            repeat: 10,
            yoyo: true,
            ease: 'power1.inOut',
            onComplete: () => {
              if (wrapperRef.current) {
                gsap.set(wrapperRef.current, { x: 0, rotation: 0 });
              }
            },
          },
        );
      }
    }, wrapperRef);

    return () => ctx.revert();
  }, [pose, animated]);

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      title={descriptor?.name}
    >
      <div ref={wrapperRef} className="relative h-full w-full">
        {/* SVG par défaut (masqué seulement si un PNG custom existe et charge) */}
        <div className={customImgLoaded ? 'hidden' : 'h-full w-full'}>
          {renderCartoonSvg(avatarId, pose)}
        </div>

        {/* PNG personnalisé prioritaire depuis /assets/characters/<id>/<pose>.png */}
        {!customImgFailed && (
          <img
            src={customSrc}
            alt={descriptor?.name ?? avatarId}
            onLoad={() => setCustomImgLoaded(true)}
            onError={() => setCustomImgFailed(true)}
            className={`h-full w-full object-contain ${customImgLoaded ? 'block' : 'hidden'}`}
          />
        )}

        {/* Calques d'effets universels */}
        {effects.includes('crown') && (
          <span
            className="absolute -top-4 left-1/2 -translate-x-1/2 text-2xl drop-shadow"
            aria-label="Leader"
          >
            👑
          </span>
        )}
        {effects.includes('pie_splat') && (
          <span
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-4xl drop-shadow"
            aria-label="Tarte"
          >
            🥧
          </span>
        )}
        {effects.includes('smoke') && (
          <span
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-4xl opacity-80"
            aria-label="Fumée"
          >
            💨
          </span>
        )}
      </div>
    </div>
  );
}
