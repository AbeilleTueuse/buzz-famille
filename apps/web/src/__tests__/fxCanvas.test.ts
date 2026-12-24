import { describe, expect, it } from 'vitest';
import {
  clearFxPool,
  createFxPool,
  MAX_FX_PARTICLES,
  spawnClashShock,
  spawnConfettiBurst,
  spawnSparksBurst,
  stepFxPool,
} from '../lib/fxCanvas';

describe('fxCanvas pre-allocated particle pool', () => {
  it('caps active particles at MAX_FX_PARTICLES with zero dynamic allocation', () => {
    const pool = createFxPool(MAX_FX_PARTICLES);
    expect(pool.particles).toHaveLength(MAX_FX_PARTICLES);
    expect(pool.activeCount).toBe(0);

    spawnConfettiBurst(pool, 960, 540, 120);
    expect(pool.activeCount).toBe(120);

    spawnConfettiBurst(pool, 960, 540, 120);
    expect(pool.particles).toHaveLength(MAX_FX_PARTICLES);
    expect(pool.activeCount).toBe(MAX_FX_PARTICLES);
  });

  it('expires particles cleanly back to 0 active and supports clash rings', () => {
    const pool = createFxPool(64, 4);
    spawnClashShock(pool, 500, 400);
    expect(pool.activeCount).toBeGreaterThan(0);
    expect(pool.activeRingCount).toBeGreaterThan(0);

    for (let i = 0; i < 40; i += 1) {
      stepFxPool(pool, 0.05);
    }

    expect(pool.activeCount).toBe(0);
    expect(pool.activeRingCount).toBe(0);
  });

  it('clears all particles and rings immediately', () => {
    const pool = createFxPool(32, 4);
    spawnSparksBurst(pool, 200, 200, 20);
    expect(pool.activeCount).toBe(20);
    expect(pool.activeRingCount).toBe(1);

    clearFxPool(pool);
    expect(pool.activeCount).toBe(0);
    expect(pool.activeRingCount).toBe(0);
  });
});
