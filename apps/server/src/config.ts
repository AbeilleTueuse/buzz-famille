import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stage3DQualitySchema, type Stage3DQuality } from '@buzz/shared';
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
  serveWebDist: boolean;
  webDistDir: string;
  databasePath: string;
  ttsStorageDir: string;
  seedQuestionsPath: string;
  ps4PowerUrl: string | null;
  ps4PowerPort: number;
  tvStage3dEnabled: boolean;
  tvStage3dQuality: Stage3DQuality;
  tvStage3dFps: boolean;
  logLevel: string;
}

function parseStage3DQualityEnv(rawValue: string | undefined): Stage3DQuality {
  const parsed = Stage3DQualitySchema.safeParse(rawValue?.trim().toLowerCase());
  return parsed.success ? parsed.data : 'high';
}

function parseBoolean(rawValue: string | undefined): boolean | undefined {
  if (rawValue === undefined) {
    return undefined;
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false;
  }
  return undefined;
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
  const envServeWeb = parseBoolean(process.env['SERVE_WEB']);
  const serveWebDist =
    overrides.serveWebDist ??
    envServeWeb ??
    (process.argv.includes('--serve-web') || process.env['NODE_ENV'] === 'production');
  const port = overrides.port ?? parsePort(process.env['PORT'], 3001);

  return {
    port,
    host: overrides.host ?? (process.env['HOST']?.trim() || '0.0.0.0'),
    webPort: overrides.webPort ?? (serveWebDist ? port : parsePort(process.env['WEB_PORT'], 5173)),
    publicWebUrl:
      overrides.publicWebUrl !== undefined ? overrides.publicWebUrl : envPublicWebUrl || null,
    serveWebDist,
    webDistDir:
      overrides.webDistDir ??
      resolveProjectPath(process.env['WEB_DIST_DIR'] ?? '', 'apps/web/dist'),
    databasePath:
      overrides.databasePath ??
      resolveProjectPath(process.env['DATABASE_PATH'] ?? '', 'storage/buzz-famille.db'),
    ttsStorageDir:
      overrides.ttsStorageDir ??
      resolveProjectPath(process.env['TTS_STORAGE_DIR'] ?? '', 'storage/tts'),
    seedQuestionsPath:
      overrides.seedQuestionsPath ?? path.resolve(MONOREPO_ROOT, 'data/seed_questions.json'),
    ps4PowerUrl:
      overrides.ps4PowerUrl !== undefined
        ? overrides.ps4PowerUrl
        : process.env['PS4_POWER_URL']?.trim() || null,
    ps4PowerPort: overrides.ps4PowerPort ?? parsePort(process.env['PS4_POWER_PORT'], 9999),
    tvStage3dEnabled:
      overrides.tvStage3dEnabled ?? parseBoolean(process.env['TV_STAGE3D_ENABLED']) ?? true,
    tvStage3dQuality:
      overrides.tvStage3dQuality ?? parseStage3DQualityEnv(process.env['TV_STAGE3D_QUALITY']),
    tvStage3dFps: overrides.tvStage3dFps ?? parseBoolean(process.env['TV_STAGE3D_FPS']) ?? false,
    logLevel: overrides.logLevel ?? (process.env['LOG_LEVEL']?.trim() || 'info'),
  };
}
