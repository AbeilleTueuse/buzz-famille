import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const MONOREPO_ROOT = path.resolve(currentDir, '../../..');

const envPath = path.join(MONOREPO_ROOT, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

export interface ServerConfig {
  port: number;
  host: string;
  webPort: number;
  publicWebUrl: string | null;
  databasePath: string;
  ttsStorageDir: string;
  seedQuestionsPath: string;
  logLevel: string;
}

function resolveProjectPath(rawPath: string, fallbackRelative: string): string {
  const value = rawPath.trim() || fallbackRelative;
  if (value === ':memory:') {
    return ':memory:';
  }
  return path.isAbsolute(value) ? value : path.resolve(MONOREPO_ROOT, value);
}

function parsePort(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) {
    return fallback;
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (Number.isNaN(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }
  return parsed;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const envPublicWebUrl = process.env['PUBLIC_WEB_URL']?.trim();

  return {
    port: overrides.port ?? parsePort(process.env['PORT'], 3001),
    host: overrides.host ?? (process.env['HOST']?.trim() || '0.0.0.0'),
    webPort: overrides.webPort ?? parsePort(process.env['WEB_PORT'], 5173),
    publicWebUrl:
      overrides.publicWebUrl !== undefined ? overrides.publicWebUrl : envPublicWebUrl || null,
    databasePath:
      overrides.databasePath ??
      resolveProjectPath(process.env['DATABASE_PATH'] ?? '', 'storage/buzz-famille.db'),
    ttsStorageDir:
      overrides.ttsStorageDir ??
      resolveProjectPath(process.env['TTS_STORAGE_DIR'] ?? '', 'storage/tts'),
    seedQuestionsPath:
      overrides.seedQuestionsPath ?? path.resolve(MONOREPO_ROOT, 'data/seed_questions.json'),
    logLevel: overrides.logLevel ?? (process.env['LOG_LEVEL']?.trim() || 'info'),
  };
}
