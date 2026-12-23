import { HealthResponseSchema, NetworkInfoSchema, PlayerStatsDetailSchema } from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerApp, type ServerAppContext } from '../app.js';

describe('HTTP server endpoints', () => {
  let ctx: ServerAppContext;

  beforeEach(async () => {
    ctx = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
    });
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('GET /api/health returns healthy status and registered rounds', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(response.json());
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
    expect(body.registeredRounds).toContain('point-builder');
    expect(body.registeredRounds).toContain('classic');
  });

  it('GET /api/network-info returns LAN URL and QR code formats', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/network-info',
    });

    expect(response.statusCode).toBe(200);
    const body = NetworkInfoSchema.parse(response.json());
    expect(body.joinUrl).toMatch(/\/play$/);
    expect(body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(body.qrCodeSvg).toContain('<svg');
  });

  it('POST /api/players, GET /api/players/:id/stats, and GET /api/stats/leaderboard work end-to-end', async () => {
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/players',
      payload: { name: 'Lucas', avatarId: 'char-3' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as { player: { id: string; name: string } };
    expect(created.player.name).toBe('Lucas');

    const statsRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/players/${created.player.id}/stats`,
    });
    expect(statsRes.statusCode).toBe(200);
    const stats = PlayerStatsDetailSchema.parse(statsRes.json());
    expect(stats.player.id).toBe(created.player.id);
    expect(stats.recentGames).toEqual([]);

    const missingRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/players/unknown-id/stats',
    });
    expect(missingRes.statusCode).toBe(404);

    const lbRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/stats/leaderboard',
    });
    expect(lbRes.statusCode).toBe(200);
    expect((lbRes.json() as { players: unknown[] }).players).toHaveLength(1);
  });
});
