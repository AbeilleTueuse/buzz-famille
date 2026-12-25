import { describe, expect, it } from 'vitest';
import {
  getQualityPreset,
  parseStage3DQuality,
  parseStage3DUrlOptions,
  resolveEffectiveStage3DOptions,
} from '../stage3d/config';

describe('stage3d URL options & quality presets', () => {
  it('keeps 3D and benchmark disabled by default', () => {
    const opts = parseStage3DUrlOptions('');
    expect(opts).toEqual({
      enabled: false,
      quality: 'medium',
      benchmark: false,
      showFps: false,
    });
  });

  it('refuses bench=1 unless stage3d=1 is explicitly set', () => {
    const opts = parseStage3DUrlOptions('?bench=1&quality=high');
    expect(opts.enabled).toBe(false);
    expect(opts.benchmark).toBe(false);
    expect(opts.quality).toBe('high');
  });

  it('parses stage3d=1, quality presets, bench=1 and forces showFps in benchmark mode', () => {
    const benchLow = parseStage3DUrlOptions('?stage3d=1&bench=1&quality=low');
    expect(benchLow).toEqual({
      enabled: true,
      quality: 'low',
      benchmark: true,
      showFps: true,
    });

    const liveFps = parseStage3DUrlOptions('?stage3d=1&fps=1&quality=high');
    expect(liveFps).toEqual({
      enabled: true,
      quality: 'high',
      benchmark: false,
      showFps: true,
    });
  });

  it('falls back to medium on invalid quality values', () => {
    expect(parseStage3DQuality('ultra')).toBe('medium');
    expect(parseStage3DQuality(null)).toBe('medium');
    expect(parseStage3DQuality('low')).toBe('low');
    expect(parseStage3DQuality('high')).toBe('high');
  });

  it('differentiates low / medium / high presets for PS4 testing', () => {
    const low = getQualityPreset('low');
    const med = getQualityPreset('medium');
    const high = getQualityPreset('high');

    expect(low.maxPixelRatio).toBe(1);
    expect(low.enableShadows).toBe(false);
    expect(low.usePbrMaterials).toBe(false);
    expect(low.antialias).toBe(false);

    expect(med.maxPixelRatio).toBe(1);
    expect(med.enableShadows).toBe(false);
    expect(med.usePbrMaterials).toBe(true);
    expect(med.audienceCount).toBeGreaterThan(low.audienceCount);

    expect(high.enableShadows).toBe(true);
    expect(high.shadowMapSize).toBeGreaterThanOrEqual(1024);
    expect(high.audienceCount).toBeGreaterThan(med.audienceCount);
    expect(high.floorSegments).toBeGreaterThan(med.floorSegments);
  });

  it('follows remote /admin state when URL has no explicit overrides, and respects explicit URL overrides', () => {
    const remote = {
      stage3dEnabled: true,
      quality: 'low' as const,
      benchmark: true,
      benchmarkRunId: 3,
      showFps: false,
    };

    expect(resolveEffectiveStage3DOptions('', remote)).toEqual({
      enabled: true,
      quality: 'low',
      benchmark: true,
      benchmarkRunId: 3,
      showFps: true,
    });

    expect(resolveEffectiveStage3DOptions('?quality=high&bench=0', remote)).toEqual({
      enabled: true,
      quality: 'high',
      benchmark: false,
      benchmarkRunId: 3,
      showFps: false,
    });

    expect(resolveEffectiveStage3DOptions('?stage3d=0', remote)).toEqual({
      enabled: false,
      quality: 'low',
      benchmark: false,
      benchmarkRunId: 3,
      showFps: false,
    });

    expect(resolveEffectiveStage3DOptions('', null)).toEqual({
      enabled: true,
      quality: 'high',
      benchmark: false,
      benchmarkRunId: 0,
      showFps: false,
    });
  });
});
