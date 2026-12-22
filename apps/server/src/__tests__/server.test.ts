import { HealthResponseSchema, NetworkInfoSchema } from '@buzz/shared';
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
});
