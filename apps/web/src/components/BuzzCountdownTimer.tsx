import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audio';

interface BuzzCountdownTimerProps {
  phaseEndsAt: number | null;
  serverTimestamp?: number;
  phaseStartedAt: number;
  paused: boolean;
  remainingMsWhenPaused: number | null;
  playTicks?: boolean;
  size?: number;
  studio?: boolean;
}

const CANVAS_SIZE = 128;
const CENTER = CANVAS_SIZE / 2;

/**
 * Chrono camembert façon Buzz! PS3 piloté par requestAnimationFrame sur un mini-canvas
 * (0 re-render React pendant toute la durée de la question).
 */
export function BuzzCountdownTimer({
  phaseEndsAt,
  serverTimestamp,
  phaseStartedAt,
  paused,
  remainingMsWhenPaused,
  playTicks = false,
  size = 112,
  studio = false,
}: BuzzCountdownTimerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastTickSecRef = useRef<number | null>(null);
  const lastLabelRef = useRef<string>('');

  useEffect(() => {
    lastTickSecRef.current = null;
  }, [phaseStartedAt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }

    const totalMs = phaseEndsAt ? Math.max(1000, phaseEndsAt - phaseStartedAt) : 15000;
    let rafId: number | null = null;

    const draw = (remainingMs: number): void => {
      const clampedMs = Math.max(0, remainingMs);
      const ratio = Math.max(0, Math.min(1, clampedMs / totalMs));
      const remainingSec = Math.ceil(clampedMs / 1000);
      const urgent = !paused && remainingSec <= 3 && remainingSec > 0;
      const warning = !paused && !urgent && ratio <= 0.45;

      const sectorColor = studio
        ? '#fff'
        : paused
          ? '#FFD166'
          : urgent
            ? '#FF3B4E'
            : warning
              ? '#FF9F1C'
              : '#06D6A0';

      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      // Fond disque sombre
      ctx.fillStyle = '#0F1A3A';
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 56, 0, Math.PI * 2);
      ctx.fill();

      // Piste interne
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 50, 0, Math.PI * 2);
      ctx.fill();

      // Secteur camembert dynamique
      if (ratio > 0) {
        const startAngle = -Math.PI / 2;
        const endAngle = startAngle + ratio * Math.PI * 2;
        ctx.fillStyle = sectorColor;
        ctx.beginPath();
        ctx.moveTo(CENTER, CENTER);
        ctx.arc(CENTER, CENTER, 50, startAngle, endAngle);
        ctx.closePath();
        ctx.fill();
      }

      if (!studio) {
        ctx.fillStyle = '#0B132B';
        ctx.beginPath();
        ctx.arc(CENTER, CENTER, 33, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(CENTER, CENTER, 33, 0, Math.PI * 2);
        ctx.stroke();
      } // Bordure externe
      ctx.strokeStyle = studio ? '#fff' : urgent ? '#FFD166' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 56, 0, Math.PI * 2);
      ctx.stroke();

      // Mise à jour DOM directe du chiffre uniquement si la seconde change
      const nextText = paused ? 'II' : String(remainingSec);
      if (labelRef.current && lastLabelRef.current !== nextText) {
        lastLabelRef.current = nextText;
        labelRef.current.textContent = nextText;
        labelRef.current.style.color = paused ? '#FFD166' : urgent ? '#FF5A5F' : '#FFFFFF';
      }

      if (rootRef.current) {
        if (urgent && !studio) {
          const pulse = 1 + Math.sin(performance.now() * 0.018) * 0.06;
          rootRef.current.style.transform = `translate3d(0,0,0) scale(${pulse.toFixed(3)})`;
        } else {
          rootRef.current.style.transform = 'translate3d(0,0,0) scale(1)';
        }
      }

      if (playTicks && !paused && remainingSec > 0 && remainingSec <= 5) {
        if (lastTickSecRef.current !== remainingSec) {
          lastTickSecRef.current = remainingSec;
          audioEngine.playTick();
        }
      }
    };

    const received = performance.now(),
      anchor = serverTimestamp ?? Date.now();
    if (paused || !phaseEndsAt) {
      draw(paused ? (remainingMsWhenPaused ?? 0) : 0);
      return;
    }

    const tick = (): void => {
      const remaining = phaseEndsAt - (anchor + (performance.now() - received));
      draw(remaining);
      if (remaining > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    phaseEndsAt,
    serverTimestamp,
    phaseStartedAt,
    paused,
    remainingMsWhenPaused,
    playTicks,
    studio,
  ]);

  return (
    <div
      ref={rootRef}
      className={
        studio
          ? 'quiz-clock'
          : 'relative flex shrink-0 items-center justify-center rounded-full border-4 border-buzz-navy bg-buzz-navy shadow-cartoon'
      }
      style={studio ? undefined : { width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        className="h-full w-full"
        aria-hidden="true"
      />
      <span
        ref={labelRef}
        className="pointer-events-none absolute text-4xl font-black tabular-nums leading-none text-white"
      >
        {paused ? 'II' : ''}
      </span>
    </div>
  );
}
