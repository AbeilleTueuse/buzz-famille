import { DEFAULT_APP_SETTINGS } from '@buzz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerApp, type ServerAppContext } from '../app.js';
import { getAppSettings, updateAppSettings } from '../db/settings.js';

describe('app_settings persistence and REST /api/settings', () => {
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

  it('defaults autoOpenQrOnLaunch to true and persists updates to false', () => {
    const initial = getAppSettings(ctx.db);
    expect(initial).toEqual(DEFAULT_APP_SETTINGS);
    expect(initial.autoOpenQrOnLaunch).toBe(true);

    const updated = updateAppSettings(ctx.db, {
      autoOpenQrOnLaunch: false,
      hostVolume: 0.7,
      muted: true,
    });
    expect(updated.autoOpenQrOnLaunch).toBe(false);
    expect(updated.hostVolume).toBe(0.7);
    expect(updated.muted).toBe(true);

    // Re-read from SQLite
    const reloaded = getAppSettings(ctx.db);
    expect(reloaded.autoOpenQrOnLaunch).toBe(false);
    expect(reloaded.hostVolume).toBe(0.7);
    expect(reloaded.muted).toBe(true);
    expect(reloaded.sfxVolume).toBe(DEFAULT_APP_SETTINGS.sfxVolume);
  });

  it('GET and PATCH /api/settings read and persist settings', async () => {
    const getRes = await ctx.app.inject({ method: 'GET', url: '/api/settings' });
    expect(getRes.statusCode).toBe(200);
    expect((getRes.json() as { settings: { autoOpenQrOnLaunch: boolean } }).settings.autoOpenQrOnLaunch).toBe(
      true,
    );

    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { autoOpenQrOnLaunch: false, musicVolume: 0.2 },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = (patchRes.json() as { settings: { autoOpenQrOnLaunch: boolean; musicVolume: number } }).settings;
    expect(patched.autoOpenQrOnLaunch).toBe(false);
    expect(patched.musicVolume).toBe(0.2);

    const badRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      payload: { hostVolume: 99 },
    });
    expect(badRes.statusCode).toBe(400);
  });
});
