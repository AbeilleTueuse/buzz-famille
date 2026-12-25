import { describe, expect, it } from 'vitest';
import { BENCHMARK_DURATION_SEC, evaluateBenchmarkFrame } from '../stage3d/benchmarkScenario';

describe('stage3d deterministic 60s benchmark scenario', () => {
  it('is strictly deterministic for identical timestamps', () => {
    const a = evaluateBenchmarkFrame(40.25);
    const b = evaluateBenchmarkFrame(40.25);
    expect(a).toEqual(b);
  });

  it('covers all camera angles, question/reveal reactions, and pie trajectories', () => {
    const opening = evaluateBenchmarkFrame(3.0);
    expect(opening.segmentId).toBe('opening');
    expect(opening.scene.cameraPreset).toBe('wide_establish');
    expect(opening.scene.seats).toHaveLength(4);

    const closeupPlayer = evaluateBenchmarkFrame(9.0);
    expect(closeupPlayer.segmentId).toBe('closeups');
    expect(closeupPlayer.scene.cameraPreset).toBe('player_closeup');

    const closeupHost = evaluateBenchmarkFrame(12.0);
    expect(closeupHost.scene.cameraPreset).toBe('host_closeup');

    const question = evaluateBenchmarkFrame(22.0);
    expect(question.segmentId).toBe('question');
    expect(question.scene.cameraPreset).toBe('question_wide');
    expect(question.hud.mode).toBe('question');
    // Only Lea (19s) and Tom (21s) have buzzed by 22s
    expect(question.scene.seats[0]?.hasAnswered).toBe(true);
    expect(question.scene.seats[1]?.hasAnswered).toBe(true);
    expect(question.scene.seats[2]?.hasAnswered).toBe(false);

    const reveal = evaluateBenchmarkFrame(30.0);
    expect(reveal.segmentId).toBe('reveal');
    expect(reveal.hud.mode).toBe('reveal');
    expect(reveal.scene.seats[0]?.animState).toBe('joy');
    expect(reveal.scene.seats[1]?.animState).toBe('disappointment');

    // Pie #1 aiming -> flying -> impacted
    const pieAim = evaluateBenchmarkFrame(39.0);
    expect(pieAim.scene.cameraPreset).toBe('pie_track');
    expect(pieAim.scene.activePie?.isAiming).toBe(true);

    const pieFly = evaluateBenchmarkFrame(40.4);
    expect(pieFly.scene.activePie?.isAiming).toBe(false);
    expect(pieFly.scene.activePie?.impacted).toBe(false);
    expect(pieFly.scene.activePie?.progress).toBeGreaterThan(0);
    expect(pieFly.scene.activePie?.progress).toBeLessThan(1);

    const pieHit = evaluateBenchmarkFrame(41.2);
    expect(pieHit.scene.activePie?.impacted).toBe(true);
    expect(pieHit.scene.seats[2]?.animState).toBe('impact');
    expect(pieHit.scene.seats[2]?.hasPieSplat).toBe(true);
    expect(pieHit.scene.seats[2]?.lives).toBe(1);

    // Pie #2 eliminates Hugo
    const pieElim = evaluateBenchmarkFrame(50.0);
    expect(pieElim.scene.seats[3]?.eliminated).toBe(true);
    expect(pieElim.scene.seats[3]?.lives).toBe(0);

    const finale = evaluateBenchmarkFrame(55.0);
    expect(finale.segmentId).toBe('finale');
    expect(finale.scene.cameraPreset).toBe('podium_sweep');
    expect(finale.done).toBe(false);

    const finished = evaluateBenchmarkFrame(BENCHMARK_DURATION_SEC);
    expect(finished.done).toBe(true);
  });
});
