import type { GameStateSnapshot } from '@buzz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BuzzStudioBackdrop, type StudioMood } from '../components/BuzzStudioBackdrop';
import type { Stage3DQuality } from './config';
import { Stage3DBenchmarkOverlay } from './Stage3DBenchmarkOverlay';
import { createStage3DEngine, type LiveInputRef, type Stage3DEngineHandle } from './Stage3DEngine';
import { Stage3DTelemetryHud, type Stage3DTelemetryHudHandle } from './Stage3DTelemetryHud';
import type { Stage3DBenchmarkReport } from './telemetry';
import type { Stage3DBenchmarkHudState } from './types';

export interface Stage3DExperienceProps {
  onFailure?: (failed: boolean) => void;
  quality: Stage3DQuality;
  benchmark: boolean;
  benchmarkRunId?: number;
  showFps: boolean;
  snapshot: GameStateSnapshot | null;
  studioMood: StudioMood;
  isHostSpeaking: boolean;
}

declare global {
  interface Window {
    __BUZZ_STAGE3D_BENCH__?: Stage3DBenchmarkReport;
  }
}

export default function Stage3DExperience({
  quality,
  onFailure,
  benchmark,
  benchmarkRunId = 0,
  showFps,
  snapshot,
  studioMood,
  isHostSpeaking,
}: Stage3DExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudRef = useRef<Stage3DTelemetryHudHandle | null>(null);
  const engineRef = useRef<Stage3DEngineHandle | null>(null);
  const liveInputRef = useRef<LiveInputRef>({
    snapshot,
    studioMood,
    isHostSpeaking,
  });
  liveInputRef.current = {
    snapshot,
    studioMood,
    isHostSpeaking,
  };

  const [fallback25d, setFallback25d] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [benchHud, setBenchHud] = useState<Stage3DBenchmarkHudState | null>(null);
  const [benchReport, setBenchReport] = useState<Stage3DBenchmarkReport | null>(null);

  const handleRestartBenchmark = useCallback(() => {
    setBenchReport(null);
    setBenchHud(null);
    engineRef.current?.restartBenchmark();
  }, []);

  const lastBenchmarkRunIdRef = useRef<number>(benchmarkRunId);
  useEffect(() => {
    if (benchmarkRunId === lastBenchmarkRunIdRef.current) {
      return;
    }
    lastBenchmarkRunIdRef.current = benchmarkRunId;
    if (benchmark) {
      handleRestartBenchmark();
    }
  }, [benchmark, benchmarkRunId, handleRestartBenchmark]);

  useEffect(() => {
    if (!benchmark) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        handleRestartBenchmark();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [benchmark, handleRestartBenchmark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let handle: Stage3DEngineHandle | null = null;
    try {
      handle = createStage3DEngine({
        canvas,
        quality,
        benchmark,
        liveInputRef,
        onTelemetrySample: (sample) => {
          hudRef.current?.update(sample);
        },
        onBenchmarkHudUpdate: benchmark
          ? (hud) => {
              setBenchHud(hud);
            }
          : undefined,
        onBenchmarkComplete: benchmark
          ? (report) => {
              window.__BUZZ_STAGE3D_BENCH__ = report;
              setBenchReport(report);
            }
          : undefined,
        onContextLost: () => {
          setFallbackReason('Contexte WebGL perdu — repli 2.5D actif.');
          setFallback25d(true);
          onFailure?.(true);
        },
        onContextRestored: () => {
          setFallback25d(false);
          setFallbackReason(null);
        },
      });
      engineRef.current = handle;
      setFallback25d(false);
      setFallbackReason(null);
    } catch (error) {
      setFallbackReason(
        error instanceof Error
          ? `WebGL indisponible (${error.message}) — repli 2.5D actif.`
          : 'WebGL indisponible — repli 2.5D actif.',
      );
      setFallback25d(true);
      onFailure?.(true);
    }

    return () => {
      handle?.dispose();
      engineRef.current = null;
    };
  }, [quality, benchmark, onFailure]);

  return (
    <>
      {/* Canevas WebGL plein écran derrière l'habillage 2D */}
      <canvas
        ref={canvasRef}
        className={`fixed inset-0 z-0 h-full w-full ${fallback25d ? 'hidden' : 'block'}`}
        aria-hidden="true"
      />

      {/* Repli 2.5D propre en cas d'échec d'init ou webglcontextlost */}
      {fallback25d && (
        <>
          <BuzzStudioBackdrop mood={studioMood} />
          {fallbackReason && (
            <div className="pointer-events-none fixed left-4 top-16 z-50 rounded-xl border-2 border-buzz-coral bg-[#050A18]/90 px-4 py-2 text-xs font-bold text-buzz-coral">
              {fallbackReason}
            </div>
          )}
        </>
      )}

      {/* Habillage 2D indépendant de la caméra pour le benchmark 60 s */}
      {benchmark && (
        <Stage3DBenchmarkOverlay
          quality={quality}
          hud={benchHud}
          report={benchReport}
          onRestart={handleRestartBenchmark}
        />
      )}

      {/* HUD diagnostic télémétrie WebGL (masqué pendant le bilan final pour zéro chevauchement) */}
      <Stage3DTelemetryHud
        ref={hudRef}
        quality={quality}
        visible={showFps && benchReport === null}
      />
    </>
  );
}
