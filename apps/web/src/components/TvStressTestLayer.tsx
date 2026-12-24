import { useEffect, useMemo, useRef, useState } from 'react';
import {
  STRESS_LEVELS,
  STRESS_PRESETS,
  classifyRenderer,
  createFrameMetricsState,
  getNextStressLevel,
  recordFrameSample,
  summarizeFrameMetrics,
  type FrameMetricsSummary,
  type RendererInfo,
  type StressLevel,
} from '../lib/tvStressTest';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hue: number;
  orbitPhase: number;
}

const PARTICLE_HUES = [44, 195, 160, 275, 355, 215] as const;

const BLOB_STYLES = [
  { color: 'bg-buzz-cyan/45', size: 'h-[34rem] w-[34rem]', top: '-8%', left: '-6%', duration: '11s', delay: '0s' },
  { color: 'bg-buzz-yellow/40', size: 'h-[32rem] w-[32rem]', top: '-10%', right: '-8%', duration: '13s', delay: '-2s' },
  { color: 'bg-buzz-violet/50', size: 'h-[36rem] w-[36rem]', bottom: '-14%', left: '12%', duration: '12s', delay: '-4s' },
  { color: 'bg-buzz-coral/40', size: 'h-[30rem] w-[30rem]', bottom: '-12%', right: '8%', duration: '14s', delay: '-1s' },
  { color: 'bg-buzz-green/35', size: 'h-[28rem] w-[28rem]', top: '28%', left: '34%', duration: '9s', delay: '-3s' },
  { color: 'bg-fuchsia-500/35', size: 'h-[26rem] w-[26rem]', top: '18%', left: '14%', duration: '10s', delay: '-5s' },
  { color: 'bg-amber-400/35', size: 'h-[24rem] w-[24rem]', top: '42%', right: '18%', duration: '8.5s', delay: '-2.5s' },
  { color: 'bg-sky-400/40', size: 'h-[30rem] w-[30rem]', top: '10%', right: '32%', duration: '12.5s', delay: '-6s' },
] as const;

const GLASS_PANELS = [
  { top: '8%', left: '8%', size: 'h-32 w-32 rounded-3xl', duration: '9s' },
  { top: '14%', right: '10%', size: 'h-36 w-36 rounded-full', duration: '12s' },
  { top: '52%', left: '4%', size: 'h-28 w-28 rounded-2xl', duration: '10s' },
  { bottom: '12%', left: '26%', size: 'h-40 w-40 rounded-3xl', duration: '13s' },
  { bottom: '18%', right: '6%', size: 'h-32 w-32 rounded-2xl', duration: '11s' },
  { top: '34%', right: '28%', size: 'h-24 w-24 rounded-full', duration: '8s' },
  { top: '66%', right: '34%', size: 'h-36 w-36 rounded-3xl', duration: '14s' },
  { top: '22%', left: '42%', size: 'h-28 w-28 rounded-2xl', duration: '9.5s' },
  { bottom: '32%', left: '18%', size: 'h-24 w-24 rounded-full', duration: '7.5s' },
  { top: '6%', left: '62%', size: 'h-32 w-32 rounded-3xl', duration: '10.5s' },
] as const;

function detectWebGlRenderer(): RendererInfo {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') ?? canvas.getContext('experimental-webgl');
    if (!gl || !(gl instanceof WebGLRenderingContext)) {
      return { label: 'WebGL indisponible', isSoftware: true };
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      const raw = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '');
      return classifyRenderer(raw);
    }
    const raw = String(gl.getParameter(gl.RENDERER) ?? '');
    return classifyRenderer(raw);
  } catch {
    return { label: 'Erreur détection GPU', isSoftware: false };
  }
}

function createParticles(count: number, width: number, height: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / Math.max(1, count) + Math.random() * 0.6;
    const speed = 1.2 + Math.random() * 3.1;
    list.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 3 + Math.random() * 8,
      hue: PARTICLE_HUES[i % PARTICLE_HUES.length] ?? 44,
      orbitPhase: Math.random() * Math.PI * 2,
    });
  }
  return list;
}

export function TvStressTestLayer() {
  const [level, setLevel] = useState<StressLevel>('heavy');
  const [resetNonce, setResetNonce] = useState(0);
  const [summary, setSummary] = useState<FrameMetricsSummary>({
    fps: 0,
    avgFrameMs: 0,
    maxFrameMs: 0,
    jankCount: 0,
    freezeCount: 0,
    totalFrames: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererInfo = useMemo(() => detectWebGlRenderer(), []);
  const preset = STRESS_PRESETS[level];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isTyping) {
        return;
      }
      if (event.key === 't' || event.key === 'T') {
        event.preventDefault();
        setLevel((prev) => getNextStressLevel(prev));
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        setResetNonce((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas ? canvas.getContext('2d') : null;
    const activePreset = STRESS_PRESETS[level];

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = (): void => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas) {
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const particles =
      activePreset.particleCount > 0 ? createParticles(activePreset.particleCount, width, height) : [];

    if (ctx && activePreset.particleCount === 0) {
      ctx.clearRect(0, 0, width, height);
    }

    const metrics = createFrameMetricsState();
    setSummary(summarizeFrameMetrics(metrics));

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudUpdateTs = lastTs;
    let elapsedSec = 0;

    const tick = (nowTs: number): void => {
      const deltaMs = nowTs - lastTs;
      lastTs = nowTs;
      elapsedSec += Math.min(deltaMs, 250) / 1000;

      recordFrameSample(metrics, deltaMs);

      if (ctx && activePreset.particleCount > 0) {
        ctx.fillStyle = `rgba(7, 12, 30, ${activePreset.trailAlpha})`;
        ctx.fillRect(0, 0, width, height);

        const cx = width / 2;
        const cy = height / 2;
        const baseRadius = Math.min(width, height) * 0.44;

        // Rayons rotatifs façon projecteurs de plateau TV
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(elapsedSec * 0.35);
        for (let r = 0; r < activePreset.rayCount; r += 1) {
          const a = (Math.PI * 2 * r) / activePreset.rayCount;
          const hue = (r * 37 + elapsedSec * 45) % 360;
          const rayLen = baseRadius * (1.2 + 0.35 * Math.sin(elapsedSec * 2 + r));
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, rayLen, a, a + 0.09);
          ctx.closePath();
          ctx.fillStyle = `hsla(${hue}, 95%, 60%, 0.08)`;
          ctx.fill();
        }
        ctx.restore();

        // Anneaux néon concentriques
        for (let i = 0; i < activePreset.ringCount; i += 1) {
          const radius = baseRadius * (0.35 + i * 0.16) + Math.sin(elapsedSec * 2.2 + i) * 18;
          const start = elapsedSec * (i % 2 === 0 ? 0.9 : -0.75) + i * 1.1;
          const hue = (i * 62 + elapsedSec * 60) % 360;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, radius, start, start + Math.PI * 1.25);
          ctx.lineWidth = 4 + (i % 3) * 2;
          ctx.strokeStyle = `hsla(${hue}, 95%, 65%, 0.42)`;
          if (activePreset.useShadowBlur) {
            ctx.shadowBlur = 22;
            ctx.shadowColor = `hsl(${hue}, 95%, 60%)`;
          }
          ctx.stroke();
          ctx.restore();
        }

        // Lignes de constellation entre particules proches (test CPU + 2D stroke)
        const maxDist = activePreset.linkDistance;
        const maxDistSq = maxDist * maxDist;
        ctx.save();
        ctx.lineWidth = 1.4;
        if (activePreset.linkShadowBlur) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = '#00C2FF';
        }
        for (let i = 0; i < particles.length; i += 1) {
          const a = particles[i];
          if (!a) continue;
          for (let j = i + 1; j < particles.length; j += 1) {
            const b = particles[j];
            if (!b) continue;
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < maxDistSq) {
              const alpha = (1 - Math.sqrt(distSq) / maxDist) * 0.45;
              ctx.strokeStyle = `hsla(${a.hue}, 95%, 70%, ${alpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
        ctx.restore();

        // Mise à jour et rendu des particules lumineuses
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          if (!p) continue;
          p.x += p.vx + Math.sin(elapsedSec * 1.6 + p.orbitPhase) * 0.85;
          p.y += p.vy + Math.cos(elapsedSec * 1.4 + p.orbitPhase) * 0.85;

          if (p.x < -p.radius) p.x = width + p.radius;
          if (p.x > width + p.radius) p.x = -p.radius;
          if (p.y < -p.radius) p.y = height + p.radius;
          if (p.y > height + p.radius) p.y = -p.radius;

          const glowRadius = p.radius * (activePreset.useShadowBlur ? 3.2 : 2.1);
          const grad = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, glowRadius);
          grad.addColorStop(0, `hsla(${p.hue}, 100%, 82%, 0.95)`);
          grad.addColorStop(0.45, `hsla(${p.hue}, 95%, 60%, 0.55)`);
          grad.addColorStop(1, `hsla(${p.hue}, 95%, 50%, 0)`);

          ctx.save();
          if (activePreset.useShadowBlur) {
            ctx.shadowBlur = 16;
            ctx.shadowColor = `hsl(${p.hue}, 95%, 62%)`;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, glowRadius, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.restore();
        }
      }

      if (nowTs - lastHudUpdateTs >= 250) {
        lastHudUpdateTs = nowTs;
        setSummary(summarizeFrameMetrics(metrics));
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [level, resetNonce]);

  const fpsColorClass =
    summary.fps >= 50
      ? 'text-buzz-green'
      : summary.fps >= 25
        ? 'text-buzz-yellow'
        : 'text-buzz-coral';

  const statusDotClass =
    summary.fps >= 50
      ? 'bg-buzz-green'
      : summary.fps >= 25
        ? 'bg-buzz-yellow'
        : 'bg-buzz-coral';

  return (
    <>
      {/* Calque d'animation lourde plein écran en arrière-plan du menu principal */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        {preset.cssBlobCount > 0 && (
          <div className="absolute inset-0 overflow-hidden">
            {BLOB_STYLES.slice(0, preset.cssBlobCount).map((blob, index) => (
              <div
                key={index}
                className={`tv-stress-blob absolute rounded-full blur-[72px] ${blob.color} ${blob.size}`}
                style={{
                  top: 'top' in blob ? blob.top : undefined,
                  bottom: 'bottom' in blob ? blob.bottom : undefined,
                  left: 'left' in blob ? blob.left : undefined,
                  right: 'right' in blob ? blob.right : undefined,
                  animationDuration: blob.duration,
                  animationDelay: blob.delay,
                }}
              />
            ))}
          </div>
        )}

        <canvas
          ref={canvasRef}
          className={`absolute inset-0 h-full w-full ${level === 'off' ? 'opacity-0' : 'opacity-100'}`}
        />

        {preset.backdropPanelCount > 0 && (
          <div className="absolute inset-0 overflow-hidden">
            {GLASS_PANELS.slice(0, preset.backdropPanelCount).map((panel, index) => (
              <div
                key={index}
                className={`tv-stress-glass absolute border-2 border-white/25 bg-white/10 shadow-2xl backdrop-blur-md ${panel.size}`}
                style={{
                  top: 'top' in panel ? panel.top : undefined,
                  bottom: 'bottom' in panel ? panel.bottom : undefined,
                  left: 'left' in panel ? panel.left : undefined,
                  right: 'right' in panel ? panel.right : undefined,
                  animationDuration: panel.duration,
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* HUD de diagnostic FPS / freezes (touches T pour cycle, R pour reset) */}
      <div className="pointer-events-auto fixed bottom-4 left-4 z-40 flex max-w-[92vw] flex-wrap items-center gap-3 rounded-2xl border-2 border-white/20 bg-buzz-navy/85 px-4 py-2.5 text-xs font-bold text-white shadow-cartoon backdrop-blur-sm md:text-sm">
        <div className="flex items-center gap-2">
          <span className={`h-3 w-3 rounded-full ${statusDotClass}`} />
          <span className={`font-mono text-lg font-black leading-none ${fpsColorClass}`}>
            {summary.fps} FPS
          </span>
        </div>

        <div className="flex items-center gap-3 font-mono text-white/85">
          <span>moy {summary.avgFrameMs}ms</span>
          <span className={summary.maxFrameMs > 100 ? 'text-buzz-coral' : ''}>
            max {summary.maxFrameMs}ms
          </span>
          <span className={summary.jankCount > 0 ? 'text-buzz-yellow' : ''}>
            jank {summary.jankCount}
          </span>
          <span className={summary.freezeCount > 0 ? 'text-buzz-coral' : ''}>
            freezes {summary.freezeCount}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="max-w-[16rem] truncate text-white/65" title={rendererInfo.label}>
            GPU : {rendererInfo.label}
          </span>
          {rendererInfo.isSoftware && (
            <span className="rounded bg-buzz-coral px-1.5 py-0.5 text-[10px] font-black uppercase text-white">
              Logiciel
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {STRESS_LEVELS.map((lvl) => {
            const active = lvl === level;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevel(lvl)}
                className={`rounded-lg px-2.5 py-1 text-xs font-black transition ${
                  active
                    ? 'bg-buzz-yellow text-buzz-navy'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {STRESS_PRESETS[lvl].label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setResetNonce((n) => n + 1)}
            title="Réinitialiser les compteurs (touche R)"
            className="ml-1 rounded-lg bg-white/10 px-2 py-1 text-xs font-black text-white/80 hover:bg-white/20"
          >
            Reset
          </button>
        </div>

        <span className="hidden text-[11px] text-white/45 xl:inline">T : niveau · R : reset</span>
      </div>
    </>
  );
}
