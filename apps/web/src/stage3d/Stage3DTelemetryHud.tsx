import { useImperativeHandle, useRef, type Ref } from 'react';
import type { Stage3DQuality } from './config';
import type { Stage3DTelemetrySnapshot } from './telemetry';

export interface Stage3DTelemetryHudHandle {
  update: (sample: Stage3DTelemetrySnapshot) => void;
}

interface Stage3DTelemetryHudProps {
  quality: Stage3DQuality;
  visible: boolean;
  ref?: Ref<Stage3DTelemetryHudHandle>;
}

function getFpsColor(fps: number): string {
  if (fps >= 55) return '#06D6A0';
  if (fps >= 40) return '#FFD166';
  return '#FF5A5F';
}

/**
 * HUD télémétrie WebGL temps réel sans backdrop-filter ni re-render React par frame.
 * Mis à jour par appel impératif à 4 Hz depuis Stage3DEngine.
 */
export function Stage3DTelemetryHud({ quality, visible, ref }: Stage3DTelemetryHudProps) {
  const avgFpsRef = useRef<HTMLSpanElement | null>(null);
  const lowFpsRef = useRef<HTMLSpanElement | null>(null);
  const msRef = useRef<HTMLDivElement | null>(null);
  const dropsRef = useRef<HTMLDivElement | null>(null);
  const geoRef = useRef<HTMLDivElement | null>(null);
  const resRef = useRef<HTMLDivElement | null>(null);
  const glRef = useRef<HTMLDivElement | null>(null);

  useImperativeHandle(ref, () => ({
    update(sample: Stage3DTelemetrySnapshot): void {
      if (avgFpsRef.current) {
        const fpsText = sample.sampleCount > 0 ? sample.avgFps.toFixed(1) : '--';
        avgFpsRef.current.textContent = `${fpsText} FPS`;
        avgFpsRef.current.style.color = getFpsColor(sample.avgFps);
      }
      if (lowFpsRef.current) {
        const lowText = sample.sampleCount > 0 ? sample.onePercentLowFps.toFixed(1) : '--';
        lowFpsRef.current.textContent = `1% low: ${lowText}`;
        lowFpsRef.current.style.color = getFpsColor(sample.onePercentLowFps);
      }
      if (msRef.current) {
        msRef.current.textContent = `moy ${sample.avgFrameMs.toFixed(1)} | p95 ${sample.p95FrameMs.toFixed(1)} | p99 ${sample.p99FrameMs.toFixed(1)} ms`;
      }
      if (dropsRef.current) {
        dropsRef.current.textContent = `>16,7ms: ${sample.framesOver16Ms} | >33,3ms: ${sample.framesOver33Ms} (${sample.sampleCount} im.)`;
      }
      if (geoRef.current) {
        geoRef.current.textContent = `draws: ${sample.drawCalls} (pic ${sample.peakDrawCalls}) | tris: ${sample.triangles.toLocaleString('fr-FR')} (pic ${sample.peakTriangles.toLocaleString('fr-FR')})`;
      }
      if (resRef.current) {
        resRef.current.textContent = `${sample.internalWidth}×${sample.internalHeight} · dpr ${sample.pixelRatio.toFixed(2)} · ${sample.quality.toUpperCase()}`;
      }
      if (glRef.current) {
        glRef.current.textContent = `${sample.webglVersion} · ${sample.glRenderer}`;
      }
    },
  }));

  if (!visible) {
    return null;
  }

  return (
    <aside
      aria-label="Diagnostic 3D WebGL"
      className="pointer-events-none fixed bottom-2 left-1/2 z-[60] flex max-w-[96vw] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl border border-white/25 bg-[#050A18]/86 px-3 py-1.5 font-mono text-[10px] leading-tight text-white shadow-cartoon"
    >
      <span ref={avgFpsRef} className="text-xs font-black tabular-nums text-buzz-green">
        -- FPS
      </span>
      <span ref={lowFpsRef} className="font-black tabular-nums text-buzz-yellow">
        1% low: --
      </span>
      <span className="rounded bg-buzz-violet px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
        3D {quality}
      </span>
      <div ref={msRef} className="whitespace-nowrap tabular-nums text-white/90">
        moy -- | p95 -- | p99 -- ms
      </div>
      <div ref={dropsRef} className="whitespace-nowrap tabular-nums text-white/70">
        &gt;16,7ms: 0 | &gt;33,3ms: 0
      </div>
      <div ref={geoRef} className="whitespace-nowrap tabular-nums text-buzz-cyan">
        draws: -- | tris: --
      </div>
      <div ref={resRef} className="whitespace-nowrap tabular-nums text-buzz-yellow">
        --×-- · dpr -- · {quality.toUpperCase()}
      </div>
      <div ref={glRef} className="max-w-[20rem] truncate text-[9px] text-white/65">
        WebGL…
      </div>
    </aside>
  );
}
