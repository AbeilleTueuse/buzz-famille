import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { asc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { questions } from '../db/schema.js';
import {
  convertWavToMp3,
  DEFAULT_TTS_MODEL,
  DEFAULT_TTS_VOICE,
  defaultSleep,
  HOST_TTS_STYLE,
  probeAudioDurationMs,
  wrapPcmAsWav,
} from './generator.js';
import { normalizeFrenchTtsPronunciation } from './pronunciation.js';

/** Estimation indicative Gemini Batch TTS (-50 % vs Standard). */
export const BATCH_INPUT_TOKEN_PRICE_PER_MILLION_USD = 0.5;
export const BATCH_AUDIO_OUTPUT_TOKEN_PRICE_PER_MILLION_USD = 6.0;

export const DEFAULT_BATCH_CHUNK_SIZE = 250;
export const DEFAULT_FFMPEG_CONCURRENCY = 4;

export type BatchJobLocalStatus =
  | 'SUBMITTED'
  | 'SUCCEEDED'
  | 'COLLECTED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface BatchJobRecord {
  batchName: string;
  inputFileName: string;
  displayName: string;
  model: string;
  voice: string;
  questionIds: string[];
  state: string;
  localStatus: BatchJobLocalStatus;
  responsesFile: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  collectedAt: string | null;
  generatedCount: number;
  failedCount: number;
  totalDurationMs: number;
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface BatchJobStatusResult {
  name: string;
  done: boolean;
  state: string;
  responsesFile: string | null;
  errorMessage: string | null;
}

export interface ProcessBatchResponsesSummary {
  generated: number;
  failed: number;
  totalDurationMs: number;
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  errors: Array<{ questionId: string; message: string }>;
}

export interface TtsCoverageStats {
  totalQuestions: number;
  voicedQuestions: number;
  unvoicedQuestions: number;
  pendingInBatches: number;
  completeVoicedThemes: number;
  totalThemes: number;
}

export interface SubmitTtsBatchesOptions {
  db: AppDatabase;
  ttsStorageDir: string;
  apiKey: string;
  model?: string;
  voice?: string;
  style?: string;
  limit?: number;
  chunkSize?: number;
  force?: boolean;
  fetchImpl?: typeof fetch;
  onLog?: (message: string) => void;
}

export interface CollectTtsBatchesOptions {
  db: AppDatabase;
  ttsStorageDir: string;
  apiKey: string;
  concurrency?: number;
  fetchImpl?: typeof fetch;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  onLog?: (message: string) => void;
}

export interface CollectTtsBatchesSummary {
  checked: number;
  stillRunning: number;
  collectedJobs: number;
  failedJobs: number;
  generated: number;
  failed: number;
  totalDurationMs: number;
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

interface GeminiInlineData {
  mimeType?: string;
  mime_type?: string;
  data?: string;
}

interface GeminiBatchResponseLine {
  key?: string;
  metadata?: { key?: string };
  error?: { code?: number; message?: string };
  response?: {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: GeminiInlineData;
          inline_data?: GeminiInlineData;
        }>;
      };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
    };
    error?: { code?: number; message?: string };
  };
}

interface GeminiBatchStatusJson {
  name?: string;
  done?: boolean;
  state?: string;
  metadata?: {
    state?: string;
    output?: {
      responsesFile?: string;
      responses_file?: string;
    };
  };
  response?: {
    responsesFile?: string;
    responses_file?: string;
  };
  dest?: {
    fileName?: string;
    file_name?: string;
  };
  output?: {
    responsesFile?: string;
    responses_file?: string;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

export function calculateBatchEstimatedCostUsd(promptTokens: number, outputTokens: number): number {
  const inputCost = (promptTokens / 1_000_000) * BATCH_INPUT_TOKEN_PRICE_PER_MILLION_USD;
  const outputCost = (outputTokens / 1_000_000) * BATCH_AUDIO_OUTPUT_TOKEN_PRICE_PER_MILLION_USD;
  return inputCost + outputCost;
}

export function getBatchStatePath(ttsStorageDir: string): string {
  return path.join(ttsStorageDir, 'batches', 'state.json');
}

export function loadBatchState(ttsStorageDir: string): BatchJobRecord[] {
  const statePath = getBatchStatePath(ttsStorageDir);
  if (!fs.existsSync(statePath)) {
    return [];
  }
  const raw = fs.readFileSync(statePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed as BatchJobRecord[];
}

export function saveBatchState(ttsStorageDir: string, jobs: readonly BatchJobRecord[]): void {
  const statePath = getBatchStatePath(ttsStorageDir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tmpPath = `${statePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(jobs, null, 2), 'utf-8');
  fs.renameSync(tmpPath, statePath);
}

export function buildBatchJsonlLine(
  questionId: string,
  textTts: string,
  style: string,
  voice: string,
): string {
  const payload = {
    key: questionId,
    request: {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: normalizeFrenchTtsPronunciation(textTts),
              speech_metadata: {
                style,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice,
            },
          },
        },
      },
    },
  };
  return JSON.stringify(payload);
}

function parseSampleRateFromMime(mimeType: string): number {
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match || !match[1]) {
    return 24000;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24000;
}

export async function uploadBatchJsonlFile(
  apiKey: string,
  jsonlBuffer: Buffer,
  displayName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const startResponse = await fetchImpl(
    'https://generativelanguage.googleapis.com/upload/v1beta/files',
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(jsonlBuffer.byteLength),
        'X-Goog-Upload-Header-Content-Type': 'application/jsonl',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file: { display_name: displayName } }),
    },
  );

  if (!startResponse.ok) {
    const errText = await startResponse.text().catch(() => '');
    throw new Error(
      `Échec d'initialisation upload Gemini Files (HTTP ${startResponse.status}): ${errText.slice(0, 500)}`,
    );
  }

  const uploadUrl = startResponse.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error("En-tête 'x-goog-upload-url' manquant dans la réponse Gemini Files.");
  }

  const uploadResponse = await fetchImpl(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(jsonlBuffer.byteLength),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
      'Content-Type': 'application/jsonl',
    },
    body: new Uint8Array(jsonlBuffer),
  });

  if (!uploadResponse.ok) {
    const errText = await uploadResponse.text().catch(() => '');
    throw new Error(
      `Échec upload JSONL Gemini Files (HTTP ${uploadResponse.status}): ${errText.slice(0, 500)}`,
    );
  }

  const fileJson = (await uploadResponse.json()) as { file?: { name?: string }; name?: string };
  const fileName = fileJson.file?.name ?? fileJson.name;
  if (!fileName) {
    throw new Error('Réponse upload Gemini Files invalide : nom de fichier manquant.');
  }
  return fileName;
}

export async function submitGeminiTtsBatch(
  apiKey: string,
  model: string,
  inputFileName: string,
  displayName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:batchGenerateContent`;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      batch: {
        display_name: displayName,
        input_config: {
          file_name: inputFileName,
        },
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Échec soumission Batch Gemini (HTTP ${response.status}): ${errText.slice(0, 500)}`,
    );
  }

  const json = (await response.json()) as { name?: string };
  if (!json.name) {
    throw new Error('Réponse Batch Gemini invalide : nom du job (batches/...) manquant.');
  }
  return json.name;
}

export async function getGeminiBatchStatus(
  apiKey: string,
  batchName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<BatchJobStatusResult> {
  const normalizedName = batchName.startsWith('batches/') ? batchName : `batches/${batchName}`;
  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/${normalizedName}`,
    {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
    },
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Échec lecture statut Batch ${normalizedName} (HTTP ${response.status}): ${errText.slice(0, 400)}`,
    );
  }

  const json = (await response.json()) as GeminiBatchStatusJson;
  const rawState = json.metadata?.state ?? json.state ?? (json.done ? 'JOB_STATE_SUCCEEDED' : 'JOB_STATE_PENDING');
  const responsesFile =
    json.response?.responsesFile ??
    json.response?.responses_file ??
    json.metadata?.output?.responsesFile ??
    json.metadata?.output?.responses_file ??
    json.dest?.fileName ??
    json.dest?.file_name ??
    json.output?.responsesFile ??
    json.output?.responses_file ??
    null;

  const isTerminal =
    json.done === true ||
    rawState === 'JOB_STATE_SUCCEEDED' ||
    rawState === 'BATCH_STATE_SUCCEEDED' ||
    rawState === 'JOB_STATE_FAILED' ||
    rawState === 'BATCH_STATE_FAILED' ||
    rawState === 'JOB_STATE_CANCELLED' ||
    rawState === 'BATCH_STATE_CANCELLED' ||
    rawState === 'JOB_STATE_EXPIRED' ||
    rawState === 'BATCH_STATE_EXPIRED';

  return {
    name: json.name ?? normalizedName,
    done: isTerminal,
    state: rawState,
    responsesFile,
    errorMessage: json.error?.message ?? null,
  };
}

export async function downloadBatchResponsesFile(
  apiKey: string,
  responsesFile: string,
  outputPath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const normalizedFile = responsesFile.startsWith('files/') ? responsesFile : `files/${responsesFile}`;
  const url = `https://generativelanguage.googleapis.com/download/v1beta/${normalizedFile}:download?alt=media`;

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      'x-goog-api-key': apiKey,
    },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Échec téléchargement résultat Batch ${normalizedFile} (HTTP ${response.status}): ${errText.slice(0, 400)}`,
    );
  }

  if (response.body) {
    const nodeStream = Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>);
    await pipeline(nodeStream, fs.createWriteStream(outputPath));
  } else {
    const buf = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(outputPath, buf);
  }
}

export function extractAudioFromBatchLine(
  line: GeminiBatchResponseLine,
): { wavBuffer: Buffer; promptTokens: number; outputTokens: number } | { error: string } {
  const errMsg = line.error?.message ?? line.response?.error?.message;
  if (errMsg) {
    return { error: errMsg };
  }

  const parts = line.response?.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
  const inline = audioPart?.inlineData ?? audioPart?.inline_data;
  const base64Data = inline?.data;
  if (!base64Data) {
    return { error: 'Aucune donnée audio dans la réponse batch.' };
  }

  const mimeType = (inline?.mimeType ?? inline?.mime_type ?? 'audio/wav').toLowerCase();
  const rawBuffer = Buffer.from(base64Data, 'base64');
  const isAlreadyWav =
    mimeType.includes('wav') ||
    (rawBuffer.length >= 12 &&
      rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      rawBuffer.subarray(8, 12).toString('ascii') === 'WAVE');

  const wavBuffer = isAlreadyWav
    ? rawBuffer
    : wrapPcmAsWav(rawBuffer, parseSampleRateFromMime(mimeType), 1, 16);

  return {
    wavBuffer,
    promptTokens: line.response?.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: line.response?.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

export async function processBatchResponsesJsonl(options: {
  db: AppDatabase;
  ttsStorageDir: string;
  jsonlPath: string;
  concurrency?: number;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  onLog?: (message: string) => void;
}): Promise<ProcessBatchResponsesSummary> {
  const {
    db,
    ttsStorageDir,
    jsonlPath,
    concurrency = DEFAULT_FFMPEG_CONCURRENCY,
    convertWavToMp3Fn = convertWavToMp3,
    probeDurationMsFn = probeAudioDurationMs,
    onLog = (msg: string) => console.log(msg),
  } = options;

  fs.mkdirSync(ttsStorageDir, { recursive: true });

  const summary: ProcessBatchResponsesSummary = {
    generated: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    errors: [],
  };

  const maxWorkers = Math.max(1, concurrency);
  const inFlight = new Set<Promise<void>>();

  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlPath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  const handleLine = async (rawLine: string): Promise<void> => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return;
    }

    let parsed: GeminiBatchResponseLine;
    try {
      parsed = JSON.parse(trimmed) as GeminiBatchResponseLine;
    } catch {
      summary.failed += 1;
      summary.errors.push({ questionId: 'unknown', message: 'Ligne JSONL invalide.' });
      return;
    }

    const questionId = parsed.key ?? parsed.metadata?.key ?? '';
    if (!questionId) {
      summary.failed += 1;
      summary.errors.push({ questionId: 'unknown', message: 'Clé question manquante dans JSONL.' });
      return;
    }

    const extracted = extractAudioFromBatchLine(parsed);
    if ('error' in extracted) {
      summary.failed += 1;
      summary.errors.push({ questionId, message: extracted.error });
      onLog(`[tts:batch] ÉCHEC ${questionId}: ${extracted.error}`);
      return;
    }

    const filename = `${questionId}.mp3`;
    const outputMp3Path = path.join(ttsStorageDir, filename);

    try {
      await convertWavToMp3Fn(extracted.wavBuffer, outputMp3Path);
      const durationMs = await probeDurationMsFn(outputMp3Path);

      db.update(questions)
        .set({
          ttsFilename: filename,
          ttsDurationMs: durationMs,
        })
        .where(eq(questions.id, questionId))
        .run();

      summary.generated += 1;
      summary.totalDurationMs += durationMs;
      summary.promptTokens += extracted.promptTokens;
      summary.outputTokens += extracted.outputTokens;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.failed += 1;
      summary.errors.push({ questionId, message });
      onLog(`[tts:batch] ÉCHEC ffmpeg ${questionId}: ${message}`);
    }
  };

  try {
    for await (const rawLine of rl) {
      const task = handleLine(rawLine).finally(() => {
        inFlight.delete(task);
      });
      inFlight.add(task);

      if (inFlight.size >= maxWorkers) {
        await Promise.race(inFlight);
      }
    }
    await Promise.all(inFlight);
  } finally {
    rl.close();
  }

  summary.estimatedCostUsd = calculateBatchEstimatedCostUsd(
    summary.promptTokens,
    summary.outputTokens,
  );
  return summary;
}

export function getTtsCoverageStats(db: AppDatabase, ttsStorageDir: string): TtsCoverageStats {
  const allRows = db
    .select({
      id: questions.id,
      category: questions.category,
      ttsFilename: questions.ttsFilename,
      ttsDurationMs: questions.ttsDurationMs,
    })
    .from(questions)
    .all();

  const jobs = loadBatchState(ttsStorageDir);
  const pendingIds = new Set<string>();
  for (const job of jobs) {
    if (job.localStatus === 'SUBMITTED' || job.localStatus === 'SUCCEEDED') {
      for (const id of job.questionIds) {
        pendingIds.add(id);
      }
    }
  }

  const themeCounts = new Map<string, { total: number; voiced: number }>();
  let voicedQuestions = 0;
  for (const row of allRows) {
    const isVoiced = Boolean(row.ttsFilename && row.ttsDurationMs);
    if (isVoiced) {
      voicedQuestions += 1;
    }
    const prev = themeCounts.get(row.category) ?? { total: 0, voiced: 0 };
    prev.total += 1;
    if (isVoiced) {
      prev.voiced += 1;
    }
    themeCounts.set(row.category, prev);
  }

  let completeVoicedThemes = 0;
  for (const stats of themeCounts.values()) {
    if (stats.total > 0 && stats.voiced === stats.total) {
      completeVoicedThemes += 1;
    }
  }

  return {
    totalQuestions: allRows.length,
    voicedQuestions,
    unvoicedQuestions: allRows.length - voicedQuestions,
    pendingInBatches: pendingIds.size,
    completeVoicedThemes,
    totalThemes: themeCounts.size,
  };
}

export async function submitTtsBatches(options: SubmitTtsBatchesOptions): Promise<BatchJobRecord[]> {
  const {
    db,
    ttsStorageDir,
    apiKey,
    model = DEFAULT_TTS_MODEL,
    voice = DEFAULT_TTS_VOICE,
    style = HOST_TTS_STYLE,
    limit,
    chunkSize = DEFAULT_BATCH_CHUNK_SIZE,
    force = false,
    fetchImpl = fetch,
    onLog = (msg: string) => console.log(msg),
  } = options;

  const jobs = loadBatchState(ttsStorageDir);
  const pendingQuestionIds = new Set<string>();
  for (const job of jobs) {
    if (job.localStatus === 'SUBMITTED' || job.localStatus === 'SUCCEEDED') {
      for (const id of job.questionIds) {
        pendingQuestionIds.add(id);
      }
    }
  }

  // Tri par catégorie puis ID pour sonoriser des sous-thèmes complets en priorité
  const rows = db
    .select()
    .from(questions)
    .orderBy(asc(questions.category), asc(questions.id))
    .all();

  const eligible = rows.filter((row) => {
    if (pendingQuestionIds.has(row.id)) {
      return false;
    }
    if (force) {
      return true;
    }
    const filename = row.ttsFilename ?? `${row.id}.mp3`;
    const mp3Path = path.join(ttsStorageDir, filename);
    const hasFile = fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 0;
    return !hasFile;
  });

  const selected = limit !== undefined ? eligible.slice(0, limit) : eligible;
  if (selected.length === 0) {
    onLog('[tts:batch] Aucune nouvelle question éligible à soumettre.');
    return [];
  }

  const effectiveChunkSize = Math.max(1, chunkSize);
  const submitted: BatchJobRecord[] = [];
  const totalChunks = Math.ceil(selected.length / effectiveChunkSize);

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
    const start = chunkIdx * effectiveChunkSize;
    const slice = selected.slice(start, start + effectiveChunkSize);
    const displayName = `buzz-tts-${Date.now()}-${chunkIdx + 1}of${totalChunks}`;
    const jsonlContent = slice
      .map((row) => buildBatchJsonlLine(row.id, row.textTts, style, voice))
      .join('\n');
    const jsonlBuffer = Buffer.from(jsonlContent, 'utf-8');

    onLog(
      `[tts:batch] Upload lot ${chunkIdx + 1}/${totalChunks} (${slice.length} questions, ${(jsonlBuffer.byteLength / 1024).toFixed(1)} Ko)...`,
    );
    const inputFileName = await uploadBatchJsonlFile(apiKey, jsonlBuffer, `${displayName}.jsonl`, fetchImpl);

    onLog(`[tts:batch] Soumission batch ${displayName} (${inputFileName})...`);
    const batchName = await submitGeminiTtsBatch(apiKey, model, inputFileName, displayName, fetchImpl);

    const now = new Date().toISOString();
    const record: BatchJobRecord = {
      batchName,
      inputFileName,
      displayName,
      model,
      voice,
      questionIds: slice.map((r) => r.id),
      state: 'JOB_STATE_PENDING',
      localStatus: 'SUBMITTED',
      responsesFile: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      collectedAt: null,
      generatedCount: 0,
      failedCount: 0,
      totalDurationMs: 0,
      promptTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };

    jobs.push(record);
    submitted.push(record);
    saveBatchState(ttsStorageDir, jobs);
    onLog(`[tts:batch] OK créé : ${batchName} (${slice.length} questions).`);
  }

  return submitted;
}

export async function collectTtsBatches(
  options: CollectTtsBatchesOptions,
): Promise<CollectTtsBatchesSummary> {
  const {
    db,
    ttsStorageDir,
    apiKey,
    concurrency = DEFAULT_FFMPEG_CONCURRENCY,
    fetchImpl = fetch,
    convertWavToMp3Fn = convertWavToMp3,
    probeDurationMsFn = probeAudioDurationMs,
    onLog = (msg: string) => console.log(msg),
  } = options;

  const jobs = loadBatchState(ttsStorageDir);
  const summary: CollectTtsBatchesSummary = {
    checked: 0,
    stillRunning: 0,
    collectedJobs: 0,
    failedJobs: 0,
    generated: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
  };

  const batchesDir = path.join(ttsStorageDir, 'batches');
  fs.mkdirSync(batchesDir, { recursive: true });

  for (const job of jobs) {
    if (job.localStatus !== 'SUBMITTED' && job.localStatus !== 'SUCCEEDED') {
      continue;
    }

    summary.checked += 1;
    const status = await getGeminiBatchStatus(apiKey, job.batchName, fetchImpl);
    job.state = status.state;
    job.updatedAt = new Date().toISOString();

    if (!status.done) {
      summary.stillRunning += 1;
      onLog(`[tts:batch] ${job.batchName} : ${status.state} (en cours)`);
      saveBatchState(ttsStorageDir, jobs);
      continue;
    }

    const succeeded =
      status.state === 'JOB_STATE_SUCCEEDED' || status.state === 'BATCH_STATE_SUCCEEDED';

    if (!succeeded) {
      if (status.state.includes('CANCELLED')) {
        job.localStatus = 'CANCELLED';
      } else if (status.state.includes('EXPIRED')) {
        job.localStatus = 'EXPIRED';
      } else {
        job.localStatus = 'FAILED';
      }
      job.errorMessage = status.errorMessage ?? `Batch terminé avec état ${status.state}`;
      summary.failedJobs += 1;
      onLog(`[tts:batch] ${job.batchName} ÉCHEC : ${job.errorMessage}`);
      saveBatchState(ttsStorageDir, jobs);
      continue;
    }

    const responsesFile = status.responsesFile ?? job.responsesFile;
    if (!responsesFile) {
      job.localStatus = 'FAILED';
      job.errorMessage = 'Job succeeded mais aucun fichier responsesFile retourné.';
      summary.failedJobs += 1;
      onLog(`[tts:batch] ${job.batchName} ÉCHEC : ${job.errorMessage}`);
      saveBatchState(ttsStorageDir, jobs);
      continue;
    }

    job.localStatus = 'SUCCEEDED';
    job.responsesFile = responsesFile;
    saveBatchState(ttsStorageDir, jobs);

    const safeFileId = job.batchName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const localJsonlPath = path.join(batchesDir, `${safeFileId}.responses.jsonl`);

    onLog(`[tts:batch] Téléchargement de ${responsesFile} (${job.batchName})...`);
    await downloadBatchResponsesFile(apiKey, responsesFile, localJsonlPath, fetchImpl);

    onLog(
      `[tts:batch] Conversion MP3 en cours (concurrence=${concurrency}) pour ${job.questionIds.length} questions...`,
    );
    try {
      const processed = await processBatchResponsesJsonl({
        db,
        ttsStorageDir,
        jsonlPath: localJsonlPath,
        concurrency,
        convertWavToMp3Fn,
        probeDurationMsFn,
        onLog,
      });

      job.localStatus = 'COLLECTED';
      job.collectedAt = new Date().toISOString();
      job.generatedCount = processed.generated;
      job.failedCount = processed.failed;
      job.totalDurationMs = processed.totalDurationMs;
      job.promptTokens = processed.promptTokens;
      job.outputTokens = processed.outputTokens;
      job.estimatedCostUsd = processed.estimatedCostUsd;
      saveBatchState(ttsStorageDir, jobs);

      summary.collectedJobs += 1;
      summary.generated += processed.generated;
      summary.failed += processed.failed;
      summary.totalDurationMs += processed.totalDurationMs;
      summary.promptTokens += processed.promptTokens;
      summary.outputTokens += processed.outputTokens;
      summary.estimatedCostUsd += processed.estimatedCostUsd;

      onLog(
        `[tts:batch] COLLECTÉ ${job.batchName} : ${processed.generated} MP3 ok, ${processed.failed} échec(s), ${(processed.totalDurationMs / 1000).toFixed(1)}s, ~$${processed.estimatedCostUsd.toFixed(4)}`,
      );
    } finally {
      if (fs.existsSync(localJsonlPath)) {
        fs.rmSync(localJsonlPath, { force: true });
      }
    }
  }

  return summary;
}

export async function waitAndCollectTtsBatches(
  options: CollectTtsBatchesOptions & {
    pollIntervalMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<CollectTtsBatchesSummary> {
  const { pollIntervalMs = 15_000, sleepFn = defaultSleep } = options;
  const totals: CollectTtsBatchesSummary = {
    checked: 0,
    stillRunning: 0,
    collectedJobs: 0,
    failedJobs: 0,
    generated: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
  };

  while (true) {
    const pass = await collectTtsBatches(options);
    totals.checked += pass.checked;
    totals.stillRunning = pass.stillRunning;
    totals.collectedJobs += pass.collectedJobs;
    totals.failedJobs += pass.failedJobs;
    totals.generated += pass.generated;
    totals.failed += pass.failed;
    totals.totalDurationMs += pass.totalDurationMs;
    totals.promptTokens += pass.promptTokens;
    totals.outputTokens += pass.outputTokens;
    totals.estimatedCostUsd += pass.estimatedCostUsd;

    if (pass.stillRunning === 0) {
      return totals;
    }

    const onLog = options.onLog ?? ((msg: string) => console.log(msg));
    onLog(
      `[tts:batch] ${pass.stillRunning} lot(s) encore en attente. Nouveau contrôle dans ${Math.round(pollIntervalMs / 1000)}s...`,
    );
    await sleepFn(pollIntervalMs);
  }
}
