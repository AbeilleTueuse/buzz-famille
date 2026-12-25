import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  HOST_NAME_TONES,
  HostLinesCatalogSchema,
  type HostLinesCatalog,
  type HostNameTone,
} from '@buzz/shared';
import { z } from 'zod';
import {
  buildBatchJsonlLine,
  calculateBatchEstimatedCostUsd,
  DEFAULT_FFMPEG_CONCURRENCY,
  downloadBatchResponsesFile,
  extractAudioFromBatchLine,
  getGeminiBatchStatus,
  submitGeminiTtsBatch,
  uploadBatchJsonlFile,
} from './batch-generator.js';
import {
  calculateEstimatedCostUsd,
  callGeminiTtsApi,
  convertWavToMp3,
  DEFAULT_TTS_MODEL,
  DEFAULT_TTS_VOICE,
  defaultSleep,
  MIN_DELAY_BETWEEN_CALLS_MS,
  probeAudioDurationMs,
  type SynthesisResult,
} from './generator.js';

const AudioManifestEntrySchema = z.object({
  filename: z.string().min(1),
  durationMs: z.number().int().positive(),
});

const AudioManifestSchema = z.record(z.string(), AudioManifestEntrySchema);
export type AudioManifest = Record<string, { filename: string; durationMs: number }>;

export interface ResolvedAudioClip {
  url: string;
  durationMs: number;
}

export interface HostAudioLibraryOptions {
  ttsStorageDir: string;
  catalogPath: string;
  apiKey?: string;
  model?: string;
  voice?: string;
  delayBetweenNameCallsMs?: number;
  synthesizeFn?: (textTts: string, style: string) => Promise<SynthesisResult>;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  sleepFn?: (ms: number) => Promise<void>;
  onLog?: (message: string) => void;
}

export interface GenerateHostLinesTtsOptions {
  catalogPath: string;
  ttsStorageDir: string;
  apiKey: string;
  model?: string;
  voice?: string;
  force?: boolean;
  limit?: number;
  delayBetweenCallsMs?: number;
  synthesizeFn?: (textTts: string, style: string, lineId: string) => Promise<SynthesisResult>;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  sleepFn?: (ms: number) => Promise<void>;
  onLog?: (message: string) => void;
}

export interface GenerateHostLinesTtsSummary {
  totalLines: number;
  generated: number;
  skipped: number;
  failed: number;
  totalDurationMs: number;
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  errors: Array<{ lineId: string; message: string }>;
}

export function normalizeNameSlug(rawName: string): string {
  const normalized = rawName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.length > 0 ? normalized.slice(0, 48) : 'player';
}

export function loadHostLinesCatalog(catalogPath: string): HostLinesCatalog {
  const raw = fs.readFileSync(catalogPath, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  return HostLinesCatalogSchema.parse(parsed);
}

function readAudioManifest(manifestPath: string): AudioManifest {
  if (!fs.existsSync(manifestPath)) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const result = AudioManifestSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

function writeAudioManifest(manifestPath: string, manifest: AudioManifest): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tmpPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tmpPath, manifestPath);
}

export class HostAudioLibrary {
  private readonly hostDir: string;
  private readonly namesDir: string;
  private readonly hostManifestPath: string;
  private readonly namesManifestPath: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly voice: string;
  private readonly delayBetweenNameCallsMs: number;
  private readonly synthesizeFn?: (textTts: string, style: string) => Promise<SynthesisResult>;
  private readonly convertWavToMp3Fn: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  private readonly probeDurationMsFn: (mp3Path: string) => Promise<number>;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly onLog: (message: string) => void;

  private readonly catalog: HostLinesCatalog;
  private hostManifest: AudioManifest;
  private namesManifest: AudioManifest;
  private readonly inFlightNames = new Map<string, Promise<void>>();
  private lastHostManifestMtimeMs = 0;

  constructor(options: HostAudioLibraryOptions) {
    this.hostDir = path.join(options.ttsStorageDir, 'host');
    this.namesDir = path.join(options.ttsStorageDir, 'names');
    this.hostManifestPath = path.join(this.hostDir, 'manifest.json');
    this.namesManifestPath = path.join(this.namesDir, 'manifest.json');
    this.catalog = loadHostLinesCatalog(options.catalogPath);
    this.apiKey = options.apiKey?.trim() ?? '';
    this.model = options.model?.trim() || this.catalog.model || DEFAULT_TTS_MODEL;
    this.voice = options.voice?.trim() || this.catalog.voice || DEFAULT_TTS_VOICE;
    this.delayBetweenNameCallsMs = options.delayBetweenNameCallsMs ?? 1200;
    this.synthesizeFn = options.synthesizeFn;
    this.convertWavToMp3Fn = options.convertWavToMp3Fn ?? convertWavToMp3;
    this.probeDurationMsFn = options.probeDurationMsFn ?? probeAudioDurationMs;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.onLog = options.onLog ?? (() => {});

    this.hostManifest = readAudioManifest(this.hostManifestPath);
    this.namesManifest = readAudioManifest(this.namesManifestPath);
    this.refreshHostManifestMtime();
  }

  getCatalog(): HostLinesCatalog {
    return this.catalog;
  }

  private refreshHostManifestMtime(): void {
    try {
      if (fs.existsSync(this.hostManifestPath)) {
        this.lastHostManifestMtimeMs = fs.statSync(this.hostManifestPath).mtimeMs;
      }
    } catch {
      // ignore stat errors
    }
  }

  private maybeReloadHostManifest(): void {
    try {
      if (!fs.existsSync(this.hostManifestPath)) {
        return;
      }
      const mtimeMs = fs.statSync(this.hostManifestPath).mtimeMs;
      if (mtimeMs > this.lastHostManifestMtimeMs) {
        this.hostManifest = readAudioManifest(this.hostManifestPath);
        this.lastHostManifestMtimeMs = mtimeMs;
      }
    } catch {
      // ignore stat errors
    }
  }

  getLineClip(lineId: string): ResolvedAudioClip | null {
    this.maybeReloadHostManifest();
    const entry = this.hostManifest[lineId];
    if (entry) {
      const fullPath = path.join(this.hostDir, entry.filename);
      if (fs.existsSync(fullPath)) {
        return {
          url: `/audio/tts/host/${encodeURIComponent(entry.filename)}`,
          durationMs: entry.durationMs,
        };
      }
    }

    const fallbackFilename = `${lineId}.mp3`;
    const fallbackPath = path.join(this.hostDir, fallbackFilename);
    if (fs.existsSync(fallbackPath)) {
      return {
        url: `/audio/tts/host/${encodeURIComponent(fallbackFilename)}`,
        durationMs: 3800,
      };
    }

    return null;
  }

  getNameClip(playerName: string, tone: HostNameTone): ResolvedAudioClip | null {
    const slug = normalizeNameSlug(playerName);
    const key = `${slug}_${tone}`;
    const entry = this.namesManifest[key];
    if (entry) {
      const fullPath = path.join(this.namesDir, entry.filename);
      if (fs.existsSync(fullPath)) {
        return {
          url: `/audio/tts/names/${encodeURIComponent(entry.filename)}`,
          durationMs: entry.durationMs,
        };
      }
    }

    const fallbackFilename = `${key}.mp3`;
    const fallbackPath = path.join(this.namesDir, fallbackFilename);
    if (fs.existsSync(fallbackPath)) {
      return {
        url: `/audio/tts/names/${encodeURIComponent(fallbackFilename)}`,
        durationMs: 950,
      };
    }

    return null;
  }

  hasAllNameClips(playerName: string): boolean {
    return HOST_NAME_TONES.every((tone) => this.getNameClip(playerName, tone) !== null);
  }

  /**
   * Génère en tâche de fond (et met en cache disque) les 3 tons du prénom d'un joueur.
   * Sans effet si GEMINI_API_KEY est absente ou si les clips existent déjà.
   */
  ensurePlayerNameTts(playerName: string): Promise<void> {
    const trimmed = playerName.trim();
    if (!trimmed) {
      return Promise.resolve();
    }
    if (this.hasAllNameClips(trimmed)) {
      return Promise.resolve();
    }
    if (!this.apiKey && !this.synthesizeFn) {
      return Promise.resolve();
    }

    const slug = normalizeNameSlug(trimmed);
    const existing = this.inFlightNames.get(slug);
    if (existing) {
      return existing;
    }

    const task = this.generateMissingNameTones(trimmed, slug)
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.onLog(`[host-tts] Échec synthèse prénom "${trimmed}": ${msg}`);
      })
      .finally(() => {
        this.inFlightNames.delete(slug);
      });

    this.inFlightNames.set(slug, task);
    return task;
  }

  private async generateMissingNameTones(playerName: string, slug: string): Promise<void> {
    fs.mkdirSync(this.namesDir, { recursive: true });
    let generatedAny = false;

    for (const tone of HOST_NAME_TONES) {
      if (this.getNameClip(playerName, tone) !== null) {
        continue;
      }

      const toneCfg = this.catalog.nameTones[tone];
      if (!toneCfg) {
        continue;
      }

      const textTts = toneCfg.template.replace('{name}', playerName);
      const filename = `${slug}_${tone}.mp3`;
      const outputPath = path.join(this.namesDir, filename);

      if (generatedAny && this.delayBetweenNameCallsMs > 0) {
        await this.sleepFn(this.delayBetweenNameCallsMs);
      }

      const synthesis = this.synthesizeFn
        ? await this.synthesizeFn(textTts, toneCfg.ttsStyle)
        : await callGeminiTtsApi({
            apiKey: this.apiKey,
            model: this.model,
            voice: this.voice,
            style: toneCfg.ttsStyle,
            textTts,
            onLog: this.onLog,
          });

      await this.convertWavToMp3Fn(synthesis.wavBuffer, outputPath);
      const durationMs = Math.max(250, await this.probeDurationMsFn(outputPath));

      this.namesManifest[`${slug}_${tone}`] = { filename, durationMs };
      writeAudioManifest(this.namesManifestPath, this.namesManifest);
      generatedAny = true;
      this.onLog(`[host-tts] Prénom généré: ${filename} (${durationMs} ms)`);
    }
  }
}

export async function generateHostLinesTts(
  options: GenerateHostLinesTtsOptions,
): Promise<GenerateHostLinesTtsSummary> {
  const catalog = loadHostLinesCatalog(options.catalogPath);
  const hostDir = path.join(options.ttsStorageDir, 'host');
  const manifestPath = path.join(hostDir, 'manifest.json');
  fs.mkdirSync(hostDir, { recursive: true });

  const manifest = readAudioManifest(manifestPath);
  const model = options.model?.trim() || catalog.model || DEFAULT_TTS_MODEL;
  const voice = options.voice?.trim() || catalog.voice || DEFAULT_TTS_VOICE;
  const force = options.force ?? false;
  const delayMs = options.delayBetweenCallsMs ?? MIN_DELAY_BETWEEN_CALLS_MS;
  const convertFn = options.convertWavToMp3Fn ?? convertWavToMp3;
  const probeFn = options.probeDurationMsFn ?? probeAudioDurationMs;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const log = options.onLog ?? console.log;

  const linesToProcess = options.limit ? catalog.lines.slice(0, options.limit) : catalog.lines;

  const summary: GenerateHostLinesTtsSummary = {
    totalLines: catalog.lines.length,
    generated: 0,
    skipped: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    errors: [],
  };

  let lastCallStartedAt = 0;

  for (let i = 0; i < linesToProcess.length; i += 1) {
    const line = linesToProcess[i];
    if (!line) {
      continue;
    }

    const filename = `${line.id}.mp3`;
    const outputPath = path.join(hostDir, filename);

    if (!force && fs.existsSync(outputPath)) {
      let existingDuration = manifest[line.id]?.durationMs;
      if (!existingDuration) {
        try {
          existingDuration = await probeFn(outputPath);
          manifest[line.id] = { filename, durationMs: existingDuration };
          writeAudioManifest(manifestPath, manifest);
        } catch {
          existingDuration = 3500;
        }
      }
      summary.skipped += 1;
      summary.totalDurationMs += existingDuration;
      continue;
    }

    if (lastCallStartedAt > 0 && delayMs > 0) {
      const elapsed = Date.now() - lastCallStartedAt;
      if (elapsed < delayMs) {
        await sleepFn(delayMs - elapsed);
      }
    }
    lastCallStartedAt = Date.now();

    try {
      const synthesis = options.synthesizeFn
        ? await options.synthesizeFn(line.textTts, line.ttsStyle, line.id)
        : await callGeminiTtsApi({
            apiKey: options.apiKey,
            model,
            voice,
            style: line.ttsStyle,
            textTts: line.textTts,
            onLog: log,
          });

      await convertFn(synthesis.wavBuffer, outputPath);
      const durationMs = Math.max(300, await probeFn(outputPath));

      manifest[line.id] = { filename, durationMs };
      writeAudioManifest(manifestPath, manifest);

      summary.generated += 1;
      summary.totalDurationMs += durationMs;
      summary.promptTokens += synthesis.promptTokens;
      summary.outputTokens += synthesis.outputTokens;
      summary.estimatedCostUsd = calculateEstimatedCostUsd(
        summary.promptTokens,
        summary.outputTokens,
      );

      log(
        `[tts:host] (${summary.generated + summary.skipped}/${linesToProcess.length}) ${line.id} -> ${durationMs} ms`,
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      summary.failed += 1;
      summary.errors.push({ lineId: line.id, message });
      log(`[tts:host] ÉCHEC ${line.id}: ${message}`);
    }
  }

  return summary;
}

export interface GenerateHostLinesTtsBatchOptions {
  catalogPath: string;
  ttsStorageDir: string;
  apiKey: string;
  model?: string;
  voice?: string;
  force?: boolean;
  limit?: number;
  resumeBatchName?: string;
  pollIntervalMs?: number;
  concurrency?: number;
  fetchImpl?: typeof fetch;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  sleepFn?: (ms: number) => Promise<void>;
  onLog?: (message: string) => void;
}

export async function generateHostLinesTtsBatch(
  options: GenerateHostLinesTtsBatchOptions,
): Promise<GenerateHostLinesTtsSummary> {
  const catalog = loadHostLinesCatalog(options.catalogPath);
  const hostDir = path.join(options.ttsStorageDir, 'host');
  const manifestPath = path.join(hostDir, 'manifest.json');
  fs.mkdirSync(hostDir, { recursive: true });

  const manifest = readAudioManifest(manifestPath);
  const model = options.model?.trim() || catalog.model || DEFAULT_TTS_MODEL;
  const voice = options.voice?.trim() || catalog.voice || DEFAULT_TTS_VOICE;
  const force = options.force ?? false;
  const pollIntervalMs = options.pollIntervalMs ?? 10_000;
  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_FFMPEG_CONCURRENCY);
  const fetchImpl = options.fetchImpl ?? fetch;
  const convertFn = options.convertWavToMp3Fn ?? convertWavToMp3;
  const probeFn = options.probeDurationMsFn ?? probeAudioDurationMs;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const log = options.onLog ?? console.log;

  const linesToScan = options.limit ? catalog.lines.slice(0, options.limit) : catalog.lines;

  const summary: GenerateHostLinesTtsSummary = {
    totalLines: catalog.lines.length,
    generated: 0,
    skipped: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    errors: [],
  };

  const pendingLines = [];
  for (const line of linesToScan) {
    const filename = `${line.id}.mp3`;
    const outputPath = path.join(hostDir, filename);
    if (!force && fs.existsSync(outputPath)) {
      let existingDuration = manifest[line.id]?.durationMs;
      if (!existingDuration) {
        try {
          existingDuration = await probeFn(outputPath);
          manifest[line.id] = { filename, durationMs: existingDuration };
          writeAudioManifest(manifestPath, manifest);
        } catch {
          existingDuration = 3500;
        }
      }
      summary.skipped += 1;
      summary.totalDurationMs += existingDuration;
    } else {
      pendingLines.push(line);
    }
  }

  if (pendingLines.length === 0) {
    log('[tts:host:batch] Toutes les répliques sont déjà en cache !');
    return summary;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let batchName = options.resumeBatchName?.trim() || '';

  if (batchName) {
    log(`[tts:host:batch] Reprise du lot existant : ${batchName}...`);
  } else {
    log(
      `[tts:host:batch] Soumission d'un lot Gemini Batch de ${pendingLines.length} répliques (${summary.skipped} déjà en cache)...`,
    );

    const jsonlLines = pendingLines.map((line) =>
      buildBatchJsonlLine(line.id, line.textTts, line.ttsStyle, voice),
    );
    const jsonlBuffer = Buffer.from(jsonlLines.join('\n') + '\n', 'utf8');
    const displayName = `buzz-host-lines-${stamp}`;

    const uploadedFileName = await uploadBatchJsonlFile(
      options.apiKey,
      jsonlBuffer,
      displayName,
      fetchImpl,
    );
    batchName = await submitGeminiTtsBatch(
      options.apiKey,
      model,
      uploadedFileName,
      displayName,
      fetchImpl,
    );
    log(`[tts:host:batch] Lot soumis : ${batchName}. Attente de la fin du traitement...`);
  }

  const pollStatusWithRetry = async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        return await getGeminiBatchStatus(options.apiKey, batchName, fetchImpl);
      } catch (err: unknown) {
        if (attempt === 5) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        log(`[tts:host:batch] Erreur réseau temporaire (${msg}), nouvel essai dans 5s...`);
        await sleepFn(5000);
      }
    }
    throw new Error('Impossible de lire le statut du lot Gemini Batch.');
  };

  let status = await pollStatusWithRetry();
  while (!status.done) {
    log(`[tts:host:batch] État : ${status.state} — nouvelle vérification dans ${Math.round(pollIntervalMs / 1000)}s...`);
    await sleepFn(pollIntervalMs);
    status = await pollStatusWithRetry();
  }

  if (!status.responsesFile) {
    throw new Error(
      `Batch ${batchName} terminé (${status.state}) sans fichier de réponses: ${status.errorMessage ?? 'inconnu'}`,
    );
  }

  const responsesPath = path.join(hostDir, `.batch-responses-${stamp}.jsonl`);
  log(`[tts:host:batch] Téléchargement des réponses (${status.responsesFile})...`);
  await downloadBatchResponsesFile(options.apiKey, status.responsesFile, responsesPath, fetchImpl);

  try {
    const rawLines: Array<{ key: string; raw: unknown }> = [];
    const rl = readline.createInterface({
      input: fs.createReadStream(responsesPath, { encoding: 'utf8' }),
      crlfDelay: Infinity,
    });
    for await (const rawLine of rl) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as { key?: string };
        if (parsed.key) {
          rawLines.push({ key: parsed.key, raw: parsed });
        }
      } catch {
        // ignore malformed line
      }
    }

    log(
      `[tts:host:batch] Conversion MP3 (-16 LUFS) de ${rawLines.length} répliques (concurrence=${concurrency})...`,
    );

    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < rawLines.length) {
        const idx = cursor;
        cursor += 1;
        const item = rawLines[idx];
        if (!item) continue;

        const extracted = extractAudioFromBatchLine(
          item.raw as Parameters<typeof extractAudioFromBatchLine>[0],
        );
        if ('error' in extracted) {
          summary.failed += 1;
          summary.errors.push({ lineId: item.key, message: extracted.error });
          continue;
        }

        const filename = `${item.key}.mp3`;
        const outputPath = path.join(hostDir, filename);
        try {
          await convertFn(extracted.wavBuffer, outputPath);
          const durationMs = Math.max(300, await probeFn(outputPath));
          manifest[item.key] = { filename, durationMs };
          summary.generated += 1;
          summary.totalDurationMs += durationMs;
          summary.promptTokens += extracted.promptTokens;
          summary.outputTokens += extracted.outputTokens;
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          summary.failed += 1;
          summary.errors.push({ lineId: item.key, message });
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    writeAudioManifest(manifestPath, manifest);
    summary.estimatedCostUsd = calculateBatchEstimatedCostUsd(
      summary.promptTokens,
      summary.outputTokens,
    );
  } finally {
    if (fs.existsSync(responsesPath)) {
      fs.rmSync(responsesPath, { force: true });
    }
  }

  return summary;
}
