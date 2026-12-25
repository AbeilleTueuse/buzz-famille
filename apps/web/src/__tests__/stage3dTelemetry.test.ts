import { describe, expect, it } from 'vitest';
import {
  computeOnePercentLowFps,
  computePercentile,
  Stage3DTelemetryTracker,
} from '../stage3d/telemetry';

describe('stage3d telemetry metrics', () => {
  it('computes percentiles and 1% lows accurately on sorted frame times', () => {
    const frames = Array.from({ length: 100 }, (_, idx) => (idx === 99 ? 50 : 16));
    expect(computePercentile(frames, 50)).toBeCloseTo(16, 2);
    expect(computePercentile(frames, 95)).toBeCloseTo(16, 2);
    // Interpolation linéaire (R-7) : rang = 0.99 * 99 = 98.01 -> 16 + 0.01 * (50 - 16) = 16.34
    expect(computePercentile(frames, 99)).toBeCloseTo(16.34, 2);
    expect(computeOnePercentLowFps(frames)).toBeCloseTo(20, 2);

    const twoSlow = Array.from({ length: 100 }, (_, idx) => (idx >= 98 ? 50 : 16));
    expect(computePercentile(twoSlow, 99)).toBeCloseTo(50, 2);
  });

  it('handles empty arrays safely', () => {
    expect(computePercentile([], 95)).toBe(0);
    expect(computeOnePercentLowFps([])).toBe(0);
  });

  it('tracks rolling stats and handles ring buffer wraparound', () => {
    const tracker = new Stage3DTelemetryTracker('medium');
    tracker.setResolution(1920, 1080, 1);
    tracker.setRendererInfo({
      webglVersion: 'WebGL2',
      glRenderer: 'Mock GPU',
      glVendor: 'Mock Vendor',
    });

    // Push 350 frames so the 300-frame rolling window wraps around
    for (let i = 0; i < 350; i += 1) {
      const frameMs = i < 10 ? 40 : 16;
      tracker.recordFrame(frameMs, 24, 18000);
    }

    const snap = tracker.getSnapshot();
    expect(snap.sampleCount).toBe(300);
    // The 10 slow frames (40ms) were evicted during wraparound
    expect(snap.framesOver33Ms).toBe(0);
    expect(snap.avgFps).toBeCloseTo(62.5, 1);
    expect(snap.drawCalls).toBe(24);
    expect(snap.peakTriangles).toBe(18000);
    expect(snap.internalWidth).toBe(1920);
    expect(snap.webglVersion).toBe('WebGL2');
  });

  it('builds deterministic 60s benchmark reports grouped by segment', () => {
    const tracker = new Stage3DTelemetryTracker('low');
    tracker.setResolution(1920, 1080, 1);

    for (let i = 0; i < 60; i += 1) {
      tracker.recordFrame(16.6, 20, 12000, { id: 'opening', label: 'Ouverture' });
    }
    for (let i = 0; i < 40; i += 1) {
      tracker.recordFrame(25.0, 28, 16500, { id: 'pie-fight', label: 'Entartage' });
    }

    const report = tracker.buildBenchmarkReport(60);
    expect(report.quality).toBe('low');
    expect(report.totalFrames).toBe(100);
    expect(report.peakDrawCalls).toBe(28);
    expect(report.peakTriangles).toBe(16500);
    expect(report.segments).toHaveLength(2);
    expect(report.segments[0]?.id).toBe('opening');
    expect(report.segments[0]?.frames).toBe(60);
    expect(report.segments[1]?.id).toBe('pie-fight');
    expect(report.segments[1]?.avgFps).toBeCloseTo(40, 1);
    expect(report.framesOver16Ms).toBe(40);
  });
});
