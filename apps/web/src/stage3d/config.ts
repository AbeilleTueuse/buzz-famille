import type { TvDisplayState } from '@buzz/shared';

export type Stage3DQuality = 'low' | 'medium' | 'high';

export interface Stage3DUrlOptions {
  enabled: boolean;
  quality: Stage3DQuality;
  benchmark: boolean;
  showFps: boolean;
}

export interface EffectiveStage3DOptions extends Stage3DUrlOptions {
  benchmarkRunId: number;
}

export interface QualityPresetConfig {
  id: Stage3DQuality;
  label: string;
  maxPixelRatio: number;
  antialias: boolean;
  enableShadows: boolean;
  shadowMapSize: number;
  usePbrMaterials: boolean;
  floorSegments: number;
  sphereSegments: number;
  cylinderSegments: number;
  audienceCount: number;
  spotlightCount: number;
  enablePointLights: boolean;
  enableSpotLights: boolean;
  volumetricConeCount: number;
  floorTextureSize: number;
  screenTextureWidth: number;
  creamBurstParticles: number;
}

export const STAGE3D_QUALITY_PRESETS: Record<Stage3DQuality, QualityPresetConfig> = {
  low: {
    id: 'low',
    label: 'LOW',
    maxPixelRatio: 1,
    antialias: false,
    enableShadows: false,
    shadowMapSize: 0,
    usePbrMaterials: false,
    floorSegments: 34,
    sphereSegments: 10,
    cylinderSegments: 10,
    audienceCount: 48,
    spotlightCount: 4,
    enablePointLights: false,
    enableSpotLights: false,
    volumetricConeCount: 2,
    floorTextureSize: 512,
    screenTextureWidth: 512,
    creamBurstParticles: 14,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    maxPixelRatio: 1,
    antialias: true,
    enableShadows: false,
    shadowMapSize: 0,
    usePbrMaterials: true,
    floorSegments: 52,
    sphereSegments: 14,
    cylinderSegments: 14,
    audienceCount: 64,
    spotlightCount: 6,
    enablePointLights: true,
    enableSpotLights: false,
    volumetricConeCount: 4,
    floorTextureSize: 1024,
    screenTextureWidth: 768,
    creamBurstParticles: 18,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    maxPixelRatio: 1,
    antialias: true,
    enableShadows: true,
    shadowMapSize: 1024,
    usePbrMaterials: true,
    floorSegments: 96,
    sphereSegments: 24,
    cylinderSegments: 28,
    audienceCount: 168,
    spotlightCount: 8,
    enablePointLights: true,
    enableSpotLights: true,
    volumetricConeCount: 6,
    floorTextureSize: 1024,
    screenTextureWidth: 1024,
    creamBurstParticles: 40,
  },
};

export function parseStage3DQuality(raw: string | null): Stage3DQuality {
  if (raw === 'low' || raw === 'medium' || raw === 'high') {
    return raw;
  }
  return 'medium';
}

export function parseStage3DUrlOptions(search: string): Stage3DUrlOptions {
  const params = new URLSearchParams(search);
  const enabled = params.get('stage3d') === '1';
  const benchmark = enabled && params.get('bench') === '1';
  const quality = parseStage3DQuality(params.get('quality'));
  const showFps = params.get('fps') === '1' || benchmark;
  return {
    enabled,
    quality,
    benchmark,
    showFps,
  };
}

/**
 * Fusionne les éventuelles surcharges explicites de l'URL (?stage3d=, ?quality=, ?bench=, ?fps=)
 * avec l'état autoritaire diffusé par le serveur depuis /admin.
 * Sans paramètre dans l'URL (ex. PS4 kiosque sur /tv), l'écran suit /admin en direct.
 */
export function resolveEffectiveStage3DOptions(
  search: string,
  remote: TvDisplayState | null,
): EffectiveStage3DOptions {
  const params = new URLSearchParams(search);
  const hasStage3d = params.has('stage3d');
  const hasQuality = params.has('quality');
  const hasBench = params.has('bench');
  const hasFps = params.has('fps');

  const enabled = hasStage3d
    ? params.get('stage3d') === '1'
    : (remote?.stage3dEnabled ?? true);
  const quality = hasQuality
    ? parseStage3DQuality(params.get('quality'))
    : (remote?.quality ?? 'high');
  const rawBenchmark = hasBench ? params.get('bench') === '1' : (remote?.benchmark ?? false);
  const benchmark = enabled && rawBenchmark;
  const rawShowFps = hasFps ? params.get('fps') === '1' : (remote?.showFps ?? false);
  const showFps = rawShowFps || benchmark;

  return {
    enabled,
    quality,
    benchmark,
    benchmarkRunId: remote?.benchmarkRunId ?? 0,
    showFps,
  };
}

export function getQualityPreset(quality: Stage3DQuality): QualityPresetConfig {
  return STAGE3D_QUALITY_PRESETS[quality];
}
