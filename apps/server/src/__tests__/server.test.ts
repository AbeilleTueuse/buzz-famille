import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  HealthResponseSchema,
  NetworkInfoSchema,
  PlayerStatsDetailSchema,
  SystemPoweroffResponseSchema,
  SystemPowerStatusResponseSchema,
  TvDisplayStateSchema,
} from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerApp, type ServerAppContext } from '../app.js';
import { loadConfig } from '../config.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';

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

describe('PS4 poweroff endpoints (/api/system/power-status & /api/system/poweroff)', () => {
  let mockAgent: http.Server | null = null;
  let poweroffCalls = 0;
  let ctx: ServerAppContext | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
    if (mockAgent) {
      await new Promise<void>((resolve) => mockAgent?.close(() => resolve()));
      mockAgent = null;
    }
    poweroffCalls = 0;
  });

  const startMockAgent = async (): Promise<string> => {
    mockAgent = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'buzz-ps4-power' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/poweroff') {
        poweroffCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status: 'shutting_down' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => mockAgent?.listen(0, '127.0.0.1', () => resolve()));
    const address = mockAgent.address();
    if (!address || typeof address === 'string') {
      throw new Error('Mock agent address unavailable');
    }
    return `http://127.0.0.1:${address.port}/poweroff`;
  };

  it('reports unavailable and returns 503 when PS4 power agent is not configured or detected', async () => {
    ctx = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
      ps4PowerUrl: null,
    });

    const statusRes = await ctx.app.inject({ method: 'GET', url: '/api/system/power-status' });
    expect(statusRes.statusCode).toBe(200);
    expect(SystemPowerStatusResponseSchema.parse(statusRes.json())).toEqual({ available: false });

    ctx.gameEngine.registerController('sock-host', { deviceId: 'host-dev' });
    ctx.gameEngine.identifyController('sock-host', { deviceId: 'host-dev', name: 'Host' });

    const offRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/system/poweroff',
      payload: { deviceId: 'host-dev' },
    });
    expect(offRes.statusCode).toBe(503);
  });

  it('reports available when mock agent responds, rejects non-host with 403, and forwards host POST /poweroff', async () => {
    const agentUrl = await startMockAgent();
    ctx = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
      ps4PowerUrl: agentUrl,
    });

    const statusRes = await ctx.app.inject({ method: 'GET', url: '/api/system/power-status' });
    expect(statusRes.statusCode).toBe(200);
    expect(SystemPowerStatusResponseSchema.parse(statusRes.json())).toEqual({ available: true });

    ctx.gameEngine.registerController('sock-host', { deviceId: 'host-dev' });
    ctx.gameEngine.identifyController('sock-host', { deviceId: 'host-dev', name: 'Host' });
    ctx.gameEngine.registerController('sock-guest', { deviceId: 'guest-dev' });
    ctx.gameEngine.identifyController('sock-guest', { deviceId: 'guest-dev', name: 'Guest' });

    const forbiddenRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/system/poweroff',
      payload: { deviceId: 'guest-dev' },
    });
    expect(forbiddenRes.statusCode).toBe(403);
    expect(poweroffCalls).toBe(0);

    const okRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/system/poweroff',
      payload: { deviceId: 'host-dev' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(SystemPoweroffResponseSchema.parse(okRes.json()).ok).toBe(true);
    expect(poweroffCalls).toBe(1);
  });

  it('returns available=false and 502 when configured agent is unreachable', async () => {
    const agentUrl = await startMockAgent();
    await new Promise<void>((resolve) => mockAgent?.close(() => resolve()));
    mockAgent = null;

    ctx = await createServerApp({
      databasePath: ':memory:',
      logLevel: 'silent',
      ps4PowerUrl: agentUrl,
    });

    const statusRes = await ctx.app.inject({ method: 'GET', url: '/api/system/power-status' });
    expect(statusRes.statusCode).toBe(200);
    expect(SystemPowerStatusResponseSchema.parse(statusRes.json())).toEqual({ available: false });

    ctx.gameEngine.registerController('sock-host', { deviceId: 'host-dev' });
    ctx.gameEngine.identifyController('sock-host', { deviceId: 'host-dev', name: 'Host' });

    const errRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/system/poweroff',
      payload: { deviceId: 'host-dev' },
    });
    expect(errRes.statusCode).toBe(502);
  });
});

describe('Remote TV 3D display control (/api/tv-display)', () => {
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

  it('defaults to 3D High and updates/validates TV 3D quality and benchmark runs via REST', async () => {
    const initialRes = await ctx.app.inject({ method: 'GET', url: '/api/tv-display' });
    expect(initialRes.statusCode).toBe(200);
    const initial = TvDisplayStateSchema.parse(
      (initialRes.json() as { tvDisplay: unknown }).tvDisplay,
    );
    expect(initial).toEqual({
      stage3dEnabled: true,
      quality: 'high',
      benchmark: false,
      benchmarkRunId: 0,
      showFps: false,
    });

    const invalidRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/tv-display',
      payload: { quality: 'ultra' },
    });
    expect(invalidRes.statusCode).toBe(400);

    const benchStartRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/tv-display',
      payload: { stage3dEnabled: true, quality: 'low', benchmark: true },
    });
    expect(benchStartRes.statusCode).toBe(200);
    const started = TvDisplayStateSchema.parse(
      (benchStartRes.json() as { tvDisplay: unknown }).tvDisplay,
    );
    expect(started).toEqual({
      stage3dEnabled: true,
      quality: 'low',
      benchmark: true,
      benchmarkRunId: 1,
      showFps: true,
    });

    const benchRestartRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/tv-display',
      payload: { quality: 'high', restartBenchmark: true },
    });
    expect(benchRestartRes.statusCode).toBe(200);
    const restarted = TvDisplayStateSchema.parse(
      (benchRestartRes.json() as { tvDisplay: unknown }).tvDisplay,
    );
    expect(restarted.quality).toBe('high');
    expect(restarted.benchmark).toBe(true);
    expect(restarted.benchmarkRunId).toBe(2);

    const disableRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/tv-display',
      payload: { stage3dEnabled: false },
    });
    expect(disableRes.statusCode).toBe(200);
    const disabled = TvDisplayStateSchema.parse(
      (disableRes.json() as { tvDisplay: unknown }).tvDisplay,
    );
    expect(disabled.stage3dEnabled).toBe(false);
    expect(disabled.benchmark).toBe(false);
  });

  it('switches host via POST /api/admin/set-host and skips round cleanly via skip_round', async () => {
    ctx.gameEngine.registerController('sock-1', { deviceId: 'dev-1' });
    ctx.gameEngine.identifyController('sock-1', { deviceId: 'dev-1', name: 'Alice' });
    ctx.gameEngine.registerController('sock-2', { deviceId: 'dev-2' });
    ctx.gameEngine.identifyController('sock-2', { deviceId: 'dev-2', name: 'Bob' });

    const invalidRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/set-host',
      payload: {},
    });
    expect(invalidRes.statusCode).toBe(400);

    const missingRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/set-host',
      payload: { deviceId: 'unknown-device' },
    });
    expect(missingRes.statusCode).toBe(404);

    const switchRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/set-host',
      payload: { deviceId: 'dev-2' },
    });
    expect(switchRes.statusCode).toBe(200);
    const body = switchRes.json() as { hostControllerId: string; hostPlayerName: string };
    expect(body.hostControllerId).toBe('dev-2');
    expect(body.hostPlayerName).toBe('Bob');

    seedQuestions(ctx.db, loadSeedQuestionsFromFile(ctx.config.seedQuestionsPath));
    ctx.gameEngine.enterLobby({ isTv: true });
    ctx.gameEngine.updateConfig(
      {
        rounds: [
          { roundTypeId: 'point-builder', questionCount: 2, timeLimitSec: 15 },
          { roundTypeId: 'speed-buzzer', questionCount: 2, timeLimitSec: 12 },
        ],
        soloTestMode: false,
        selectedCategories: [],
      },
      true,
    );
    ctx.gameEngine.toggleLobbySeat('sock-1', { deviceId: 'dev-1', seated: true });
    ctx.gameEngine.toggleLobbySeat('sock-2', { deviceId: 'dev-2', seated: true });
    ctx.gameEngine.startGame(true);
    expect(ctx.gameEngine.getSnapshot({ tv: 1, player: 2, admin: 1 }).roundIndex).toBe(0);

    ctx.gameEngine.handleHostControl('skip_round', true);
    const afterFirstSkip = ctx.gameEngine.getSnapshot({ tv: 1, player: 2, admin: 1 });
    expect(afterFirstSkip.roundIndex).toBe(1);
    expect(afterFirstSkip.currentRound?.id).toBe('speed-buzzer');

    ctx.gameEngine.handleHostControl('skip_round', true);
    expect(ctx.gameEngine.getPhase()).toBe('PODIUM_FINAL');
  });
});
