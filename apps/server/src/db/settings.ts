import {
  AppSettingsPatchSchema,
  AppSettingsSchema,
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type AppSettingsPatch,
} from '@buzz/shared';
import type { AppDatabase } from './index.js';
import { appSettings } from './schema.js';

const APP_SETTINGS_KEY = 'global';

export function getAppSettings(db: AppDatabase): AppSettings {
  const rows = db.select().from(appSettings).all();
  const globalRow = rows.find((row) => row.key === APP_SETTINGS_KEY);

  if (globalRow) {
    try {
      const parsed: unknown = JSON.parse(globalRow.valueJson);
      const result = AppSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        ...(typeof parsed === 'object' && parsed !== null ? parsed : {}),
      });
      if (result.success) {
        return result.data;
      }
    } catch {
      // Fallback sur les valeurs par défaut si le JSON stocké est corrompu
    }
  }

  // Fallback lecture clé par clé si d'autres clés unitaires existent
  const candidate: Record<string, unknown> = { ...DEFAULT_APP_SETTINGS };
  for (const row of rows) {
    if (row.key === APP_SETTINGS_KEY) {
      continue;
    }
    try {
      candidate[row.key] = JSON.parse(row.valueJson);
    } catch {
      // Ignore malformed entry
    }
  }

  const parsed = AppSettingsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : { ...DEFAULT_APP_SETTINGS };
}

export function updateAppSettings(db: AppDatabase, rawPatch: AppSettingsPatch): AppSettings {
  const patch = AppSettingsPatchSchema.parse(rawPatch);
  const current = getAppSettings(db);
  const next = AppSettingsSchema.parse({
    ...current,
    ...patch,
  });

  const now = new Date().toISOString();
  const valueJson = JSON.stringify(next);

  db.insert(appSettings)
    .values({
      key: APP_SETTINGS_KEY,
      valueJson,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson,
        updatedAt: now,
      },
    })
    .run();

  return next;
}
