import { describe, expect, it } from 'vitest';
import {
  FREEZE_THRESHOLD_MS,
  JANK_THRESHOLD_MS,
  STRESS_LEVELS,
  STRESS_PRESETS,
  classifyRenderer,
  createFrameMetricsState,
  getNextStressLevel,
  recordFrameSample,
  summarizeFrameMetrics,
} from '../lib/tvStressTest';

describe('tvStressTest presets', () => {
  it('increases particle load monotonically from off to extreme', () => {
    const counts = STRESS_LEVELS.map((level) => STRESS_PRESETS[level].particleCount);
    expect(counts[0]).toBe(0);
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]).toBeGreaterThan(counts[i - 1] ?? 0);
    }
  });

  it('cycles through stress levels in order', () => {
    expect(getNextStressLevel('off')).toBe('light');
    expect(getNextStressLevel('light')).toBe('heavy');
    expect(getNextStressLevel('heavy')).toBe('extreme');
    expect(getNextStressLevel('extreme')).toBe('off');
  });
});

describe('frame metrics tracking', () => {
  it('computes fps, max frame, jank and freeze counts accurately', () => {
    const state = createFrameMetricsState();
    recordFrameSample(state, 16.6);
    recordFrameSample(state, 16.7);
    recordFrameSample(state, JANK_THRESHOLD_MS + 10);
    recordFrameSample(state, FREEZE_THRESHOLD_MS + 50);

    const summary = summarizeFrameMetrics(state);
    expect(summary.totalFrames).toBe(4);
    expect(summary.jankCount).toBe(2);
    expect(summary.freezeCount).toBe(1);
    expect(summary.maxFrameMs).toBe(150);
    expect(summary.fps).toBeGreaterThan(0);
    expect(summary.avgFrameMs).toBeGreaterThan(40);
  });

  it('ignores non-positive or non-finite frame deltas', () => {
    const state = createFrameMetricsState();
    recordFrameSample(state, 0);
    recordFrameSample(state, -10);
    recordFrameSample(state, Number.NaN);
    recordFrameSample(state, Number.POSITIVE_INFINITY);

    expect(summarizeFrameMetrics(state)).toEqual({
      fps: 0,
      avgFrameMs: 0,
      maxFrameMs: 0,
      jankCount: 0,
      freezeCount: 0,
      totalFrames: 0,
    });
  });

  it('keeps only the latest 60 frames in the rolling average window', () => {
    const state = createFrameMetricsState();
    for (let i = 0; i < 60; i += 1) {
      recordFrameSample(state, 50);
    }
    for (let i = 0; i < 60; i += 1) {
      recordFrameSample(state, 16.67);
    }

    const summary = summarizeFrameMetrics(state);
    expect(summary.totalFrames).toBe(120);
    expect(summary.fps).toBe(60);
    expect(summary.maxFrameMs).toBe(50);
  });
});

describe('classifyRenderer', () => {
  it('flags software renderers', () => {
    expect(classifyRenderer('llvmpipe (LLVM 15.0.7, 256 bits)').isSoftware).toBe(true);
    expect(classifyRenderer('Google SwiftShader').isSoftware).toBe(true);
  });

  it('recognizes hardware GPU renderers and truncates long names', () => {
    const amd = classifyRenderer('AMD Radeon HD 7850 (radeonsi, pitcairn, ACO)');
    expect(amd.isSoftware).toBe(false);
    expect(amd.label.length).toBeLessThanOrEqual(42);
    expect(amd.label.endsWith('...')).toBe(true);
  });

  it('handles empty renderer strings gracefully', () => {
    expect(classifyRenderer('   ')).toEqual({
      label: 'Inconnu',
      isSoftware: false,
    });
  });
});
