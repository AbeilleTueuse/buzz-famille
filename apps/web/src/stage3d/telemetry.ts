import type { Stage3DQuality } from './config';

export interface WebGLRendererInfo {
  webglVersion: string;
  glRenderer: string;
  glVendor: string;
}

export interface Stage3DTelemetrySnapshot {
  avgFps: number;
  onePercentLowFps: number;
  avgFrameMs: number;
  p50FrameMs: number;
  p95FrameMs: number;
  p99FrameMs: number;
  framesOver16Ms: number;
  framesOver33Ms: number;
  sampleCount: number;
  drawCalls: number;
  triangles: number;
  peakDrawCalls: number;
  peakTriangles: number;
  internalWidth: number;
  internalHeight: number;
  pixelRatio: number;
  quality: Stage3DQuality;
  webglVersion: string;
  glRenderer: string;
  glVendor: string;
}

export interface Stage3DSegmentReport {
  id: string;
  label: string;
  frames: number;
  avgFps: number;
  onePercentLowFps: number;
  p95FrameMs: number;
  p99FrameMs: number;
  avgDrawCalls: number;
  peakDrawCalls: number;
  avgTriangles: number;
  peakTriangles: number;
}

export interface Stage3DBenchmarkReport {
  quality: Stage3DQuality;
  durationSec: number;
  totalFrames: number;
  avgFps: number;
  onePercentLowFps: number;
  avgFrameMs: number;
  p50FrameMs: number;
  p95FrameMs: number;
  p99FrameMs: number;
  framesOver16Ms: number;
  framesOver33Ms: number;
  avgDrawCalls: number;
  peakDrawCalls: number;
  avgTriangles: number;
  peakTriangles: number;
  internalWidth: number;
  internalHeight: number;
  pixelRatio: number;
  webglVersion: string;
  glRenderer: string;
  glVendor: string;
  segments: Stage3DSegmentReport[];
  completedAtIso: string;
}

/**
 * Calcule le percentile p (0..100) sur un tableau de nombres déjà trié par ordre croissant.
 */
export function computePercentile(sortedAsc: ArrayLike<number>, p: number): number {
  const len = sortedAsc.length;
  if (len === 0) {
    return 0;
  }
  const clampedP = Math.max(0, Math.min(100, p));
  const rank = (clampedP / 100) * (len - 1);
  const low = Math.floor(rank);
  const high = Math.min(len - 1, Math.ceil(rank));
  const weight = rank - low;
  const lowVal = sortedAsc[low] ?? 0;
  const highVal = sortedAsc[high] ?? lowVal;
  return lowVal + (highVal - lowVal) * weight;
}

/**
 * Calcule les 1% lows en FPS à partir d'un tableau trié par ordre croissant de durées d'image (ms).
 * Prend la moyenne du 1 % le plus lent (au moins 1 image).
 */
export function computeOnePercentLowFps(sortedAscFrameMs: ArrayLike<number>): number {
  const len = sortedAscFrameMs.length;
  if (len === 0) {
    return 0;
  }
  const slowestCount = Math.max(1, Math.ceil(len * 0.01));
  const start = len - slowestCount;
  let sumMs = 0;
  for (let i = start; i < len; i += 1) {
    sumMs += sortedAscFrameMs[i] ?? 0;
  }
  const avgSlowMs = sumMs / slowestCount;
  if (avgSlowMs <= 0) {
    return 0;
  }
  return 1000 / avgSlowMs;
}

export function detectWebGLRendererInfo(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): WebGLRendererInfo {
  const isWebGL2 =
    typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  const webglVersion = isWebGL2 ? 'WebGL2' : 'WebGL1';

  let glRenderer = 'Inconnu';
  let glVendor = 'Inconnu';

  try {
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      const unmaskedRenderer = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
      const unmaskedVendor = gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL);
      if (typeof unmaskedRenderer === 'string' && unmaskedRenderer.trim().length > 0) {
        glRenderer = unmaskedRenderer.trim();
      }
      if (typeof unmaskedVendor === 'string' && unmaskedVendor.trim().length > 0) {
        glVendor = unmaskedVendor.trim();
      }
    }
  } catch {
    // Fallback below
  }

  if (glRenderer === 'Inconnu') {
    try {
      const fallback = gl.getParameter(gl.RENDERER);
      if (typeof fallback === 'string' && fallback.trim().length > 0) {
        glRenderer = fallback.trim();
      }
    } catch {
      // ignore
    }
  }

  if (glVendor === 'Inconnu') {
    try {
      const fallback = gl.getParameter(gl.VENDOR);
      if (typeof fallback === 'string' && fallback.trim().length > 0) {
        glVendor = fallback.trim();
      }
    } catch {
      // ignore
    }
  }

  return { webglVersion, glRenderer, glVendor };
}

interface SegmentAccumulator {
  id: string;
  label: string;
  frames: number;
  sumMs: number;
  sumDrawCalls: number;
  peakDrawCalls: number;
  sumTriangles: number;
  peakTriangles: number;
  startIndex: number;
  endIndex: number;
}

const ROLLING_WINDOW_SIZE = 300;
const MAX_BENCH_SAMPLES = 7200; // 120 FPS × 60 s max

export class Stage3DTelemetryTracker {
  private readonly rollingFrameMs = new Float64Array(ROLLING_WINDOW_SIZE);
  private readonly rollingScratch = new Float64Array(ROLLING_WINDOW_SIZE);
  private rollingHead = 0;
  private rollingCount = 0;
  private rollingOver16 = 0;
  private rollingOver33 = 0;

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private peakDrawCalls = 0;
  private peakTriangles = 0;
  private internalWidth = 0;
  private internalHeight = 0;
  private pixelRatio = 1;
  private quality: Stage3DQuality;
  private rendererInfo: WebGLRendererInfo = {
    webglVersion: 'WebGL?',
    glRenderer: 'Inconnu',
    glVendor: 'Inconnu',
  };

  // Enregistrement benchmark pré-alloué (zéro allocation par frame)
  private readonly benchFrameMs = new Float32Array(MAX_BENCH_SAMPLES);
  private benchCount = 0;
  private benchSumMs = 0;
  private benchSumDrawCalls = 0;
  private benchPeakDrawCalls = 0;
  private benchSumTriangles = 0;
  private benchPeakTriangles = 0;
  private benchOver16 = 0;
  private benchOver33 = 0;
  private readonly segments: SegmentAccumulator[] = [];
  private currentSegment: SegmentAccumulator | null = null;

  constructor(quality: Stage3DQuality) {
    this.quality = quality;
  }

  setRendererInfo(info: WebGLRendererInfo): void {
    this.rendererInfo = info;
  }

  setResolution(width: number, height: number, pixelRatio: number): void {
    this.internalWidth = Math.max(0, Math.round(width));
    this.internalHeight = Math.max(0, Math.round(height));
    this.pixelRatio = pixelRatio;
  }

  resetRolling(): void {
    this.rollingHead = 0;
    this.rollingCount = 0;
    this.rollingOver16 = 0;
    this.rollingOver33 = 0;
    this.peakDrawCalls = 0;
    this.peakTriangles = 0;
  }

  resetBenchmark(): void {
    this.benchCount = 0;
    this.benchSumMs = 0;
    this.benchSumDrawCalls = 0;
    this.benchPeakDrawCalls = 0;
    this.benchSumTriangles = 0;
    this.benchPeakTriangles = 0;
    this.benchOver16 = 0;
    this.benchOver33 = 0;
    this.segments.length = 0;
    this.currentSegment = null;
  }

  recordFrame(
    frameMs: number,
    drawCalls: number,
    triangles: number,
    benchSegment?: { id: string; label: string },
  ): void {
    const safeMs = Math.max(0.1, Math.min(2000, frameMs));
    this.lastDrawCalls = drawCalls;
    this.lastTriangles = triangles;
    if (drawCalls > this.peakDrawCalls) {
      this.peakDrawCalls = drawCalls;
    }
    if (triangles > this.peakTriangles) {
      this.peakTriangles = triangles;
    }

    // Ring buffer glissant (mise à jour incrémentale des seuils 16.7 / 33.3 ms)
    if (this.rollingCount === ROLLING_WINDOW_SIZE) {
      const evicted = this.rollingFrameMs[this.rollingHead] ?? 0;
      if (evicted > 16.67) this.rollingOver16 -= 1;
      if (evicted > 33.33) this.rollingOver33 -= 1;
    } else {
      this.rollingCount += 1;
    }
    this.rollingFrameMs[this.rollingHead] = safeMs;
    if (safeMs > 16.67) this.rollingOver16 += 1;
    if (safeMs > 33.33) this.rollingOver33 += 1;
    this.rollingHead = (this.rollingHead + 1) % ROLLING_WINDOW_SIZE;

    // Enregistrement benchmark 60 s si actif
    if (benchSegment) {
      const idx = this.benchCount;
      if (idx < MAX_BENCH_SAMPLES) {
        this.benchFrameMs[idx] = safeMs;
      }
      this.benchCount += 1;
      this.benchSumMs += safeMs;
      this.benchSumDrawCalls += drawCalls;
      if (drawCalls > this.benchPeakDrawCalls) this.benchPeakDrawCalls = drawCalls;
      this.benchSumTriangles += triangles;
      if (triangles > this.benchPeakTriangles) this.benchPeakTriangles = triangles;
      if (safeMs > 16.67) this.benchOver16 += 1;
      if (safeMs > 33.33) this.benchOver33 += 1;

      if (!this.currentSegment || this.currentSegment.id !== benchSegment.id) {
        const seg: SegmentAccumulator = {
          id: benchSegment.id,
          label: benchSegment.label,
          frames: 0,
          sumMs: 0,
          sumDrawCalls: 0,
          peakDrawCalls: 0,
          sumTriangles: 0,
          peakTriangles: 0,
          startIndex: Math.min(idx, MAX_BENCH_SAMPLES),
          endIndex: Math.min(idx, MAX_BENCH_SAMPLES),
        };
        this.segments.push(seg);
        this.currentSegment = seg;
      }
      const active = this.currentSegment;
      active.frames += 1;
      active.sumMs += safeMs;
      active.sumDrawCalls += drawCalls;
      if (drawCalls > active.peakDrawCalls) active.peakDrawCalls = drawCalls;
      active.sumTriangles += triangles;
      if (triangles > active.peakTriangles) active.peakTriangles = triangles;
      active.endIndex = Math.min(this.benchCount, MAX_BENCH_SAMPLES);
    }
  }

  getSnapshot(): Stage3DTelemetrySnapshot {
    const count = this.rollingCount;
    let avgFrameMs = 0;
    let avgFps = 0;
    let onePercentLowFps = 0;
    let p50FrameMs = 0;
    let p95FrameMs = 0;
    let p99FrameMs = 0;

    if (count > 0) {
      let sum = 0;
      for (let i = 0; i < count; i += 1) {
        const v = this.rollingFrameMs[i] ?? 0;
        this.rollingScratch[i] = v;
        sum += v;
      }
      const view = this.rollingScratch.subarray(0, count);
      view.sort();
      avgFrameMs = sum / count;
      avgFps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;
      onePercentLowFps = computeOnePercentLowFps(view);
      p50FrameMs = computePercentile(view, 50);
      p95FrameMs = computePercentile(view, 95);
      p99FrameMs = computePercentile(view, 99);
    }

    return {
      avgFps,
      onePercentLowFps,
      avgFrameMs,
      p50FrameMs,
      p95FrameMs,
      p99FrameMs,
      framesOver16Ms: this.rollingOver16,
      framesOver33Ms: this.rollingOver33,
      sampleCount: count,
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      peakDrawCalls: this.peakDrawCalls,
      peakTriangles: this.peakTriangles,
      internalWidth: this.internalWidth,
      internalHeight: this.internalHeight,
      pixelRatio: this.pixelRatio,
      quality: this.quality,
      webglVersion: this.rendererInfo.webglVersion,
      glRenderer: this.rendererInfo.glRenderer,
      glVendor: this.rendererInfo.glVendor,
    };
  }

  buildBenchmarkReport(durationSec: number): Stage3DBenchmarkReport {
    const storedCount = Math.min(this.benchCount, MAX_BENCH_SAMPLES);
    const allSorted = Array.from(this.benchFrameMs.subarray(0, storedCount)).sort((a, b) => a - b);
    const avgFrameMs = this.benchCount > 0 ? this.benchSumMs / this.benchCount : 0;
    const avgFps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;

    const segmentReports: Stage3DSegmentReport[] = this.segments.map((seg) => {
      const segSlice = Array.from(this.benchFrameMs.subarray(seg.startIndex, seg.endIndex)).sort(
        (a, b) => a - b,
      );
      const segAvgMs = seg.frames > 0 ? seg.sumMs / seg.frames : 0;
      return {
        id: seg.id,
        label: seg.label,
        frames: seg.frames,
        avgFps: segAvgMs > 0 ? 1000 / segAvgMs : 0,
        onePercentLowFps: computeOnePercentLowFps(segSlice),
        p95FrameMs: computePercentile(segSlice, 95),
        p99FrameMs: computePercentile(segSlice, 99),
        avgDrawCalls: seg.frames > 0 ? seg.sumDrawCalls / seg.frames : 0,
        peakDrawCalls: seg.peakDrawCalls,
        avgTriangles: seg.frames > 0 ? seg.sumTriangles / seg.frames : 0,
        peakTriangles: seg.peakTriangles,
      };
    });

    return {
      quality: this.quality,
      durationSec,
      totalFrames: this.benchCount,
      avgFps,
      onePercentLowFps: computeOnePercentLowFps(allSorted),
      avgFrameMs,
      p50FrameMs: computePercentile(allSorted, 50),
      p95FrameMs: computePercentile(allSorted, 95),
      p99FrameMs: computePercentile(allSorted, 99),
      framesOver16Ms: this.benchOver16,
      framesOver33Ms: this.benchOver33,
      avgDrawCalls: this.benchCount > 0 ? this.benchSumDrawCalls / this.benchCount : 0,
      peakDrawCalls: this.benchPeakDrawCalls,
      avgTriangles: this.benchCount > 0 ? this.benchSumTriangles / this.benchCount : 0,
      peakTriangles: this.benchPeakTriangles,
      internalWidth: this.internalWidth,
      internalHeight: this.internalHeight,
      pixelRatio: this.pixelRatio,
      webglVersion: this.rendererInfo.webglVersion,
      glRenderer: this.rendererInfo.glRenderer,
      glVendor: this.rendererInfo.glVendor,
      segments: segmentReports,
      completedAtIso: new Date().toISOString(),
    };
  }
}
