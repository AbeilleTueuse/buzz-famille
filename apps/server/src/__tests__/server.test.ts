import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HealthResponseSchema, NetworkInfoSchema, PlayerStatsDetailSchema } from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerApp, type ServerAppContext } from '../app.js';
import { loadConfig } from '../config.js';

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

describe('Production static web serving (serveWebDist)', () => {
  let tempDir: string;
  let ctx: ServerAppContext | null = null;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-web-dist-'));
    fs.mkdirSync(path.join(tempDir, 'static'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, 'index.html'),
      '<!doctype html><html><body><div id="root">buzz-prod</div></body></html>',
    );
    fs.writeFileSync(path.join(tempDir, 'static', 'bundle.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(tempDir, 'favicon.svg'), '<svg></svg>');
  });

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('serves built frontend files, SPA routes, and uses server port in network info', async () => {
    ctx = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
      port: 3456,
      serveWebDist: true,
      webDistDir: tempDir,
    });

    const netRes = await ctx.app.inject({ method: 'GET', url: '/api/network-info' });
    expect(netRes.statusCode).toBe(200);
    const net = NetworkInfoSchema.parse(netRes.json());
    expect(net.webPort).toBe(3456);
    expect(net.tvUrl).toMatch(/:3456\/tv$/);
    expect(net.joinUrl).toMatch(/:3456\/play$/);

    const jsRes = await ctx.app.inject({ method: 'GET', url: '/static/bundle.js' });
    expect(jsRes.statusCode).toBe(200);
    expect(jsRes.body).toContain('console.log("ok")');
    expect(jsRes.headers['cache-control']).toContain('immutable');

    const manifestRes = await ctx.app.inject({ method: 'GET', url: '/api/assets-manifest' });
    expect(manifestRes.statusCode).toBe(200);
    const manifestBody = manifestRes.json() as {
      characters: string[];
      host: string[];
      sfx: string[];
    };
    expect(Array.isArray(manifestBody.characters)).toBe(true);
    expect(Array.isArray(manifestBody.host)).toBe(true);
    expect(Array.isArray(manifestBody.sfx)).toBe(true);

    for (const route of ['/', '/tv', '/play', '/admin']) {
      const pageRes = await ctx.app.inject({ method: 'GET', url: route });
      expect(pageRes.statusCode).toBe(200);
      expect(pageRes.headers['content-type']).toContain('text/html');
      expect(pageRes.body).toContain('buzz-prod');
    }

    for (const missingRoute of [
      '/api/does-not-exist',
      '/static/missing.js',
      '/audio/tts/missing.mp3',
      '/assets/characters/missing.png',
    ]) {
      const res = await ctx.app.inject({ method: 'GET', url: missingRoute });
      expect(res.statusCode).toBe(404);
    }

    const headRes = await ctx.app.inject({ method: 'HEAD', url: '/tv' });
    expect(headRes.statusCode).toBe(200);
    expect(headRes.headers['content-type']).toContain('text/html');
  });

  it('throws a clear error when serveWebDist is enabled but index.html is missing', async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-web-empty-'));
    try {
      await expect(
        createServerApp({
          databasePath: ':memory:',
          logLevel: 'silent',
          serveWebDist: true,
          webDistDir: emptyDir,
        }),
      ).rejects.toThrow(/Build frontend introuvable/);
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('keeps dev webPort at 5173 when serveWebDist is false', () => {
    const devConfig = loadConfig({ serveWebDist: false, port: 3456 });
    expect(devConfig.webPort).toBe(5173);

    const prodConfig = loadConfig({ serveWebDist: true, port: 3456 });
    expect(prodConfig.webPort).toBe(3456);
  });
});
