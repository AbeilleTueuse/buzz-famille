export const STRESS_LEVELS = ['off', 'light', 'heavy', 'extreme'] as const;

export type StressLevel = (typeof STRESS_LEVELS)[number];

export interface StressPresetConfig {
  id: StressLevel;
  label: string;
  particleCount: number;
  linkDistance: number;
  useShadowBlur: boolean;
  linkShadowBlur: boolean;
  cssBlobCount: number;
  backdropPanelCount: number;
  ringCount: number;
  rayCount: number;
  trailAlpha: number;
}

export const STRESS_PRESETS: Record<StressLevel, StressPresetConfig> = {
  off: {
    id: 'off',
    label: 'Arrêt',
    particleCount: 0,
    linkDistance: 0,
    useShadowBlur: false,
    linkShadowBlur: false,
    cssBlobCount: 0,
    backdropPanelCount: 0,
    ringCount: 0,
    rayCount: 0,
    trailAlpha: 1,
  },
  light: {
    id: 'light',
    label: 'Léger',
    particleCount: 60,
    linkDistance: 105,
    useShadowBlur: false,
    linkShadowBlur: false,
    cssBlobCount: 2,
    backdropPanelCount: 0,
    ringCount: 2,
    rayCount: 8,
    trailAlpha: 0.32,
  },
  heavy: {
    id: 'heavy',
    label: 'Lourd',
    particleCount: 180,
    linkDistance: 145,
    useShadowBlur: true,
    linkShadowBlur: false,
    cssBlobCount: 5,
    backdropPanelCount: 6,
    ringCount: 4,
    rayCount: 16,
    trailAlpha: 0.2,
  },
  extreme: {
    id: 'extreme',
    label: 'Extrême',
    particleCount: 360,
    linkDistance: 170,
    useShadowBlur: true,
    linkShadowBlur: true,
    cssBlobCount: 8,
    backdropPanelCount: 10,
    ringCount: 6,
    rayCount: 28,
    trailAlpha: 0.14,
  },
};

export const JANK_THRESHOLD_MS = 33.4;
export const FREEZE_THRESHOLD_MS = 100;
const FRAME_WINDOW_SIZE = 60;

export interface FrameMetricsState {
  deltas: number[];
  maxFrameMs: number;
  jankCount: number;
  freezeCount: number;
  totalFrames: number;
}

export interface FrameMetricsSummary {
  fps: number;
  avgFrameMs: number;
  maxFrameMs: number;
  jankCount: number;
  freezeCount: number;
  totalFrames: number;
}

export interface RendererInfo {
  label: string;
  isSoftware: boolean;
}

export function createFrameMetricsState(): FrameMetricsState {
  return {
    deltas: [],
    maxFrameMs: 0,
    jankCount: 0,
    freezeCount: 0,
    totalFrames: 0,
  };
}

export function recordFrameSample(state: FrameMetricsState, deltaMs: number): void {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
    return;
  }

  state.deltas.push(deltaMs);
  if (state.deltas.length > FRAME_WINDOW_SIZE) {
    state.deltas.shift();
  }

  state.totalFrames += 1;
  if (deltaMs > state.maxFrameMs) {
    state.maxFrameMs = deltaMs;
  }
  if (deltaMs > JANK_THRESHOLD_MS) {
    state.jankCount += 1;
  }
  if (deltaMs > FREEZE_THRESHOLD_MS) {
    state.freezeCount += 1;
  }
}

export function summarizeFrameMetrics(state: FrameMetricsState): FrameMetricsSummary {
  if (state.deltas.length === 0) {
    return {
      fps: 0,
      avgFrameMs: 0,
      maxFrameMs: 0,
      jankCount: state.jankCount,
      freezeCount: state.freezeCount,
      totalFrames: state.totalFrames,
    };
  }

  let sum = 0;
  for (const delta of state.deltas) {
    sum += delta;
  }
  const avgFrameMs = sum / state.deltas.length;
  const fps = avgFrameMs > 0 ? Math.min(240, Math.round(1000 / avgFrameMs)) : 0;

  return {
    fps,
    avgFrameMs: Math.round(avgFrameMs * 10) / 10,
    maxFrameMs: Math.round(state.maxFrameMs),
    jankCount: state.jankCount,
    freezeCount: state.freezeCount,
    totalFrames: state.totalFrames,
  };
}

export function getNextStressLevel(current: StressLevel): StressLevel {
  const index = STRESS_LEVELS.indexOf(current);
  const nextIndex = (index + 1) % STRESS_LEVELS.length;
  return STRESS_LEVELS[nextIndex] ?? 'heavy';
}

export function classifyRenderer(rawRenderer: string): RendererInfo {
  const trimmed = rawRenderer.trim();
  if (!trimmed) {
    return { label: 'Inconnu', isSoftware: false };
  }

  const lower = trimmed.toLowerCase();
  const isSoftware =
    lower.includes('llvmpipe') ||
    lower.includes('softpipe') ||
    lower.includes('swiftshader') ||
    lower.includes('software') ||
    lower.includes('microsoft basic');

  const compact = trimmed.length > 42 ? `${trimmed.slice(0, 39)}...` : trimmed;
  return {
    label: compact,
    isSoftware,
  };
}
