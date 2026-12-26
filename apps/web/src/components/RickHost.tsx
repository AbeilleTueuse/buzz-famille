import type { HostMood, HostStinger } from '@buzz/shared';
import { memo, useEffect, useState } from 'react';
import {
  hasAsset,
  isManifestLoaded,
  loadAssetsManifest,
  subscribeAssetsManifest,
} from '../lib/assetsManifest';

interface RickHostProps {
  mood?: HostMood;
  speaking?: boolean;
  line?: string | null;
  stinger?: HostStinger;
  size?: number;
  showPortal?: boolean;
  showDesk?: boolean;
  className?: string;
}

function renderRickEyes(mood: HostMood) {
  if (mood === 'clash' || mood === 'sarcastic') {
    return (
      <g>
        <ellipse
          cx="40"
          cy="52"
          rx="6.2"
          ry="4.8"
          fill="#FFFFFF"
          stroke="#1E1B2E"
          strokeWidth="2.4"
        />
        <ellipse
          cx="60"
          cy="52"
          rx="6.2"
          ry="4.8"
          fill="#FFFFFF"
          stroke="#1E1B2E"
          strokeWidth="2.4"
        />
        <circle cx="41.5" cy="52.5" r="2.2" fill="#1E1B2E" />
        <circle cx="61.5" cy="52.5" r="2.2" fill="#1E1B2E" />
        {/* Monosourcil froncé */}
        <path
          d="M29 43 Q50 48 71 42"
          fill="none"
          stroke="#85C7E8"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        <path
          d="M29 43 Q50 48 71 42"
          fill="none"
          stroke="#1E1B2E"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (mood === 'shocked') {
    return (
      <g>
        <circle cx="40" cy="51" r="7.2" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.5" />
        <circle cx="60" cy="51" r="7.2" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.5" />
        <circle cx="40" cy="51" r="1.9" fill="#1E1B2E" />
        <circle cx="60" cy="51" r="1.9" fill="#1E1B2E" />
        <path
          d="M30 39 Q50 34 70 39"
          fill="none"
          stroke="#85C7E8"
          strokeWidth="4.4"
          strokeLinecap="round"
        />
      </g>
    );
  }
  return (
    <g>
      <circle cx="40" cy="52" r="6.4" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.4" />
      <circle cx="60" cy="52" r="6.4" fill="#FFFFFF" stroke="#1E1B2E" strokeWidth="2.4" />
      <circle cx="41" cy="52" r="2.2" fill="#1E1B2E" />
      <circle cx="61" cy="52" r="2.2" fill="#1E1B2E" />
      {/* Monosourcil iconique */}
      <path
        d="M30 43 Q50 40 70 43"
        fill="none"
        stroke="#85C7E8"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
      <path
        d="M30 43 Q50 40 70 43"
        fill="none"
        stroke="#1E1B2E"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </g>
  );
}

function renderRickMouth(mood: HostMood, speaking: boolean) {
  const isTalking = (speaking || mood === 'speaking') && (mood === 'speaking' || mood === 'idle');

  if (mood === 'celebrate' || mood === 'impressed') {
    return (
      <g>
        <path
          d="M36 67 Q50 82 64 67 Z"
          fill="#7A1628"
          stroke="#1E1B2E"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path d="M39 68.5 H61" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
      </g>
    );
  }

  if (mood === 'clash') {
    return (
      <g>
        <path
          d="M35 72 Q50 58 65 72 Q50 81 35 72 Z"
          fill="#7A1628"
          stroke="#1E1B2E"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path d="M40 67 H60" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    );
  }

  if (mood === 'shocked') {
    return (
      <ellipse cx="50" cy="71" rx="7" ry="8.5" fill="#590D22" stroke="#1E1B2E" strokeWidth="2.6" />
    );
  }

  if (mood === 'sarcastic') {
    return (
      <path
        d="M39 69 Q49 65 62 71"
        fill="none"
        stroke="#1E1B2E"
        strokeWidth="3"
        strokeLinecap="round"
      />
    );
  }

  if (isTalking) {
    return (
      <g>
        <g className="rick-jaw-talk">
          <ellipse
            cx="50"
            cy="70.5"
            rx="7.8"
            ry="4.6"
            fill="#7A1628"
            stroke="#1E1B2E"
            strokeWidth="2.4"
          />
          <path d="M44 68.5 H56" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </g>
        {/* Petite goutte verte comique sur le menton (fixe, hors groupe animé) */}
        <circle cx="57" cy="75.5" r="2.1" fill="#8CEB3D" stroke="#1E1B2E" strokeWidth="1.2" />
      </g>
    );
  }

  return (
    <g>
      <path
        d="M39 68 Q44 74 50 68 Q56 74 61 68"
        fill="none"
        stroke="#1E1B2E"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Petite goutte verte comique sur le menton */}
      <circle cx="57" cy="74.5" r="2.2" fill="#8CEB3D" stroke="#1E1B2E" strokeWidth="1.2" />
    </g>
  );
}

function renderRickSvg(mood: HostMood, speaking: boolean) {
  return (
    <svg viewBox="0 0 120 125" className="h-full w-full" aria-hidden="true">
      {/* Ombre de contact interne (0 filter: drop-shadow) */}
      <ellipse cx="60" cy="118" rx="34" ry="5" fill="#070C1E" fillOpacity="0.45" />

      {/* Cheveux bleus hérissés en étoile */}
      <path
        d="M22 60 L6 48 L24 41 L14 20 L36 30 L42 6 L56 26 L70 4 L77 27 L99 16 L90 38 L113 44 L94 58 L108 73 L86 73 L84 82 L34 82 L28 73 L10 71 Z"
        fill="#A8DDF5"
        stroke="#1E1B2E"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />

      {/* Blouse blanche de labo + t-shirt cyan */}
      <path d="M26 116 C28 88 92 88 94 116 Z" fill="#F8FAFC" stroke="#1E1B2E" strokeWidth="3.4" />
      <path d="M46 92 L60 116 L74 92 Z" fill="#82E9E0" stroke="#1E1B2E" strokeWidth="2.6" />
      <path d="M45 91 L39 116 M75 91 L81 116" stroke="#1E1B2E" strokeWidth="2.8" />

      {/* Oreilles */}
      <circle cx="32" cy="59" r="5.5" fill="#E8D8C8" stroke="#1E1B2E" strokeWidth="2.6" />
      <circle cx="88" cy="59" r="5.5" fill="#E8D8C8" stroke="#1E1B2E" strokeWidth="2.6" />

      {/* Tête ovale */}
      <g transform="translate(10, 8)">
        <ellipse
          cx="50"
          cy="54"
          rx="23"
          ry="27"
          fill="#E8D8C8"
          stroke="#1E1B2E"
          strokeWidth="3.2"
        />
        {/* Cernes sous les yeux */}
        <path
          d="M35 58 Q40 60 45 58"
          fill="none"
          stroke="#9E8B7A"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M55 58 Q60 60 65 58"
          fill="none"
          stroke="#9E8B7A"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {renderRickEyes(mood)}
        {/* Nez */}
        <path
          d="M49 56 Q46 61 52 62"
          fill="none"
          stroke="#1E1B2E"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {renderRickMouth(mood, speaking)}
      </g>

      {/* Micro de plateau télé façon Buzz! */}
      <g transform="translate(88, 72) rotate(-18)">
        <rect
          x="-3"
          y="8"
          width="6"
          height="24"
          rx="2"
          fill="#334155"
          stroke="#1E1B2E"
          strokeWidth="2.2"
        />
        <circle cx="0" cy="5" r="7.5" fill="#FFD166" stroke="#1E1B2E" strokeWidth="2.4" />
        <line x1="-5" y1="5" x2="5" y2="5" stroke="#1E1B2E" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

function RickHostInner({
  mood = 'idle',
  speaking = false,
  line = null,
  stinger = 'none',
  size = 156,
  showPortal = false,
  showDesk = false,
  className = '',
}: RickHostProps) {
  const [manifestVersion, setManifestVersion] = useState(() => (isManifestLoaded() ? 1 : 0));
  const [imgFailed, setImgFailed] = useState(false);

  const effectiveMood: HostMood = speaking && mood === 'idle' ? 'speaking' : mood;
  const relativeAsset = `rick/${effectiveMood}.png`;
  const customSrc = `/assets/host/rick/${encodeURIComponent(effectiveMood)}.png`;

  useEffect(() => {
    if (isManifestLoaded()) {
      return;
    }
    const unsub = subscribeAssetsManifest(() => {
      setManifestVersion((v) => v + 1);
    });
    void loadAssetsManifest();
    return unsub;
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [relativeAsset]);

  const useCustomImg = manifestVersion >= 0 && hasAsset('host', relativeAsset) && !imgFailed;
  const animClass =
    effectiveMood === 'clash' || effectiveMood === 'shocked'
      ? 'avatar-anim-shocked'
      : effectiveMood === 'celebrate'
        ? 'avatar-anim-happy'
        : 'rick-float';

  const portalVisible = showPortal || stinger === 'fahh' || stinger === 'new_leader';

  return (
    <div className={`relative flex flex-col items-center ${className}`}>
      {/* Bulle réplique animateur */}
      {line && (
        <div
          className={`relative z-20 mb-2 max-w-[300px] rounded-2xl border-4 border-buzz-navy px-4 py-2 text-center shadow-cartoon ${
            effectiveMood === 'clash'
              ? 'bg-buzz-coral text-white'
              : stinger === 'new_leader'
                ? 'bg-buzz-yellow text-buzz-navy'
                : 'bg-white text-buzz-navy'
          }`}
        >
          <div className="text-sm font-black leading-tight lg:text-base">{line}</div>
        </div>
      )}

      {/* Tampon "FAAAAHHHHH !" lors d'un clash */}
      {stinger === 'fahh' && (
        <div className="buzz-fahh-pop pointer-events-none relative z-30 -mb-4 rounded-xl border-4 border-buzz-navy bg-red-500 px-3 py-1 text-lg font-black uppercase tracking-wider text-yellow-300 shadow-cartoon">
          FAAAAHHHHH !
        </div>
      )}

      {/* Zone personnage + portail dimensionnel GPU */}
      <div
        className="relative flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        {portalVisible && (
          <div
            aria-hidden="true"
            className="buzz-portal-spin pointer-events-none absolute inset-1 rounded-full border-4 border-lime-300/80"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, #D9F99D 0%, #84CC16 32%, #15803D 68%, rgba(21,128,61,0) 100%)',
            }}
          />
        )}

        <div className={`relative z-10 h-full w-full ${animClass}`}>
          {useCustomImg ? (
            <img
              src={customSrc}
              alt="Animateur"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-contain"
            />
          ) : (
            renderRickSvg(effectiveMood, speaking)
          )}
        </div>
      </div>

      {/* Pupitre animateur 2.5D */}
      {showDesk && (
        <div className="buzz-bevel-card relative z-20 -mt-3 flex w-44 flex-col items-center rounded-t-2xl border-4 border-b-0 border-buzz-navy bg-buzz-violet px-3 py-2 text-center shadow-cartoon">
          <div className="cartoon-outline text-sm font-black uppercase tracking-widest text-buzz-yellow">
            EN DIRECT
          </div>
          <div className="mt-1 h-2 w-24 rounded-full bg-buzz-cyan" />
        </div>
      )}
    </div>
  );
}

export const RickHost = memo(RickHostInner);
