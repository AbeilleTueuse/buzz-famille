import { useEffect, useRef } from 'react';
import { tvFx } from '../lib/fxCanvas';

/** Unique canvas GPU plein écran (DPR=1, pool fixe 160 particules, 0 % CPU au repos). */
export function TvFxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) {
      return;
    }
    return tvFx.attach(el);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 h-screen w-screen"
    />
  );
}
