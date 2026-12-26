import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { asc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { questions } from '../db/schema.js';
import { normalizeFrenchTtsPronunciation } from './pronunciation.js';

const execFileAsync = promisify(execFile);

export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const DEFAULT_TTS_VOICE = 'fr-fr-podcaster-2';
export const HOST_TTS_STYLE =
  'Animateur de jeu télévisé français, ton dynamique, chaleureux et bien articulé, rythme fluide avec une légère montée de suspense à la fin des questions.';

export const MIN_DELAY_BETWEEN_CALLS_MS = 5500;
export const MAX_RETRY_ATTEMPTS = 4;

/** Estimation indicative Gemini TTS ($1 / 1M tokens entrée, $12 / 1M tokens audio sortie). */
export const INPUT_TOKEN_PRICE_PER_MILLION_USD = 1.0;
export const AUDIO_OUTPUT_TOKEN_PRICE_PER_MILLION_USD = 12.0;

export interface SynthesisResult {
  wavBuffer: Buffer;
  promptTokens: number;
  outputTokens: number;
}

export interface GeminiSynthesizeOptions {
  apiKey: string;
  model: string;
  voice: string;
  style: string;
  textTts: string;
  fetchImpl?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  maxRetries?: number;
  onLog?: (message: string) => void;
}

export interface GenerateTtsBatchOptions {
  db: AppDatabase;
  ttsStorageDir: string;
  apiKey: string;
  model?: string;
  voice?: string;
  style?: string;
  force?: boolean;
  limit?: number;
  delayBetweenCallsMs?: number;
  synthesizeFn?: (textTts: string, questionId: string) => Promise<SynthesisResult>;
  convertWavToMp3Fn?: (wavBuffer: Buffer, outputMp3Path: string) => Promise<void>;
  probeDurationMsFn?: (mp3Path: string) => Promise<number>;
  sleepFn?: (ms: number) => Promise<void>;
  onLog?: (message: string) => void;
}

export interface TtsGenerationSummary {
  totalQuestions: number;
  generated: number;
  skipped: number;
  failed: number;
  totalDurationMs: number;
  promptTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  errors: Array<{ questionId: string; message: string }>;
}

export function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function calculateEstimatedCostUsd(promptTokens: number, outputTokens: number): number {
  const inputCost = (promptTokens / 1_000_000) * INPUT_TOKEN_PRICE_PER_MILLION_USD;
  const outputCost = (outputTokens / 1_000_000) * AUDIO_OUTPUT_TOKEN_PRICE_PER_MILLION_USD;
  return inputCost + outputCost;
}

export function wrapPcmAsWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  channels = 1,
  bitDepth = 16,
): Buffer {
  const byteRate = sampleRate * channels * (bitDepth / 8);
  const blockAlign = channels * (bitDepth / 8);
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRateFromMime(mimeType: string): number {
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match || !match[1]) {
    return 24000;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24000;
}

interface GeminiInlineData {
  mimeType?: string;
  mime_type?: string;
  data?: string;
}

interface GeminiResponseJson {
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
    totalTokenCount?: number;
  };
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const seconds = Number.parseFloat(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds * 1000);
  }
  return null;
}

export async function callGeminiTtsApi(
  options: GeminiSynthesizeOptions,
): Promise<SynthesisResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const maxRetries = options.maxRetries ?? MAX_RETRY_ATTEMPTS;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    options.model,
  )}:generateContent`;

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: normalizeFrenchTtsPronunciation(options.textTts),
            speech_metadata: {
              style: options.style,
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
            voiceName: options.voice,
          },
        },
      },
    },
  };

  const backoffScheduleMs = [10_000, 20_000, 40_000, 60_000];

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': options.apiKey,
      },
      body: JSON.stringify(requestBody),
    });

    if (response.status === 429 || response.status === 503) {
      if (attempt === maxRetries) {
        const errBody = await response.text().catch(() => '');
        throw new Error(
          `Quota/rate-limit Gemini persistant (HTTP ${response.status}) après ${maxRetries} tentatives: ${errBody.slice(0, 300)}`,
        );
      }
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
      const waitMs = retryAfterMs ?? backoffScheduleMs[attempt - 1] ?? 60_000;
      options.onLog?.(
        `[tts] HTTP ${response.status} détecté (tentative ${attempt}/${maxRetries}), nouvelle tentative dans ${Math.round(waitMs / 1000)}s...`,
      );
      await sleepFn(waitMs);
      continue;
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Erreur API Gemini TTS (HTTP ${response.status}): ${errBody.slice(0, 500)}`);
    }

    const json = (await response.json()) as GeminiResponseJson;
    if (json.error?.status === 'RESOURCE_EXHAUSTED' && attempt < maxRetries) {
      const waitMs = backoffScheduleMs[attempt - 1] ?? 60_000;
      options.onLog?.(
        `[tts] RESOURCE_EXHAUSTED (tentative ${attempt}/${maxRetries}), pause ${Math.round(waitMs / 1000)}s...`,
      );
      await sleepFn(waitMs);
      continue;
    }

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
    const inline = audioPart?.inlineData ?? audioPart?.inline_data;
    const base64Data = inline?.data;
    if (!base64Data) {
      throw new Error('Réponse Gemini TTS invalide : aucune donnée audio retournée.');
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
      promptTokens: json.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: json.usageMetadata?.candidatesTokenCount ?? 0,
    };
  }

  throw new Error('Échec inattendu de la synthèse Gemini TTS.');
}

export async function convertWavToMp3(wavBuffer: Buffer, outputMp3Path: string): Promise<void> {
  const dir = path.dirname(outputMp3Path);
  fs.mkdirSync(dir, { recursive: true });
  const token = crypto.randomUUID();
  const tmpWavPath = path.join(dir, `.tmp-${token}.wav`);
  const tmpMp3Path = path.join(dir, `.tmp-${token}.mp3`);

  try {
    fs.writeFileSync(tmpWavPath, wavBuffer);
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      tmpWavPath,
      '-ac',
      '1',
      '-b:a',
      '64k',
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      tmpMp3Path,
    ]);
    fs.renameSync(tmpMp3Path, outputMp3Path);
  } finally {
    if (fs.existsSync(tmpWavPath)) {
      fs.rmSync(tmpWavPath, { force: true });
    }
    if (fs.existsSync(tmpMp3Path)) {
      fs.rmSync(tmpMp3Path, { force: true });
    }
  }
}

export async function probeAudioDurationMs(mp3Path: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    mp3Path,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`Impossible de déterminer la durée audio de ${mp3Path}`);
  }
  return Math.round(seconds * 1000);
}

export async function generateTtsForQuestions(
  options: GenerateTtsBatchOptions,
): Promise<TtsGenerationSummary> {
  const {
    db,
    ttsStorageDir,
    apiKey,
    model = DEFAULT_TTS_MODEL,
    voice = DEFAULT_TTS_VOICE,
    style = HOST_TTS_STYLE,
    force = false,
    limit,
    delayBetweenCallsMs = MIN_DELAY_BETWEEN_CALLS_MS,
    convertWavToMp3Fn = convertWavToMp3,
    probeDurationMsFn = probeAudioDurationMs,
    sleepFn = defaultSleep,
    onLog = (msg: string) => console.log(msg),
  } = options;

  fs.mkdirSync(ttsStorageDir, { recursive: true });

  const synthesizeFn =
    options.synthesizeFn ??
    ((textTts: string) =>
      callGeminiTtsApi({
        apiKey,
        model,
        voice,
        style,
        textTts,
        sleepFn,
        onLog,
      }));

  const rows = db.select().from(questions).orderBy(asc(questions.id)).all();
  const summary: TtsGenerationSummary = {
    totalQuestions: rows.length,
    generated: 0,
    skipped: 0,
    failed: 0,
    totalDurationMs: 0,
    promptTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    errors: [],
  };

  let apiCallsMade = 0;

  for (const row of rows) {
    const filename = row.ttsFilename ?? `${row.id}.mp3`;
    const outputMp3Path = path.join(ttsStorageDir, filename);

    const fileExistsAndNonEmpty =
      fs.existsSync(outputMp3Path) && fs.statSync(outputMp3Path).size > 0;

    if (!force && fileExistsAndNonEmpty) {
      summary.skipped += 1;
      if (row.ttsFilename !== filename || row.ttsDurationMs === null) {
        try {
          const durationMs = await probeDurationMsFn(outputMp3Path);
          db.update(questions)
            .set({ ttsFilename: filename, ttsDurationMs: durationMs })
            .where(eq(questions.id, row.id))
            .run();
          summary.totalDurationMs += durationMs;
        } catch {
          // Keep skipping even if probing fails on an old file
        }
      } else {
        summary.totalDurationMs += row.ttsDurationMs;
      }
      continue;
    }

    if (limit !== undefined && summary.generated >= limit) {
      break;
    }

    if (apiCallsMade > 0 && delayBetweenCallsMs > 0) {
      onLog(`[tts] Pause anti-429 de ${(delayBetweenCallsMs / 1000).toFixed(1)}s...`);
      await sleepFn(delayBetweenCallsMs);
    }

    apiCallsMade += 1;
    try {
      onLog(`[tts] Génération ${row.id} -> ${filename}`);
      const synthesis = await synthesizeFn(row.textTts, row.id);
      await convertWavToMp3Fn(synthesis.wavBuffer, outputMp3Path);
      const durationMs = await probeDurationMsFn(outputMp3Path);

      db.update(questions)
        .set({
          ttsFilename: filename,
          ttsDurationMs: durationMs,
        })
        .where(eq(questions.id, row.id))
        .run();

      summary.generated += 1;
      summary.totalDurationMs += durationMs;
      summary.promptTokens += synthesis.promptTokens;
      summary.outputTokens += synthesis.outputTokens;
      onLog(
        `[tts] OK ${filename} (${(durationMs / 1000).toFixed(2)}s, tokens in=${synthesis.promptTokens}/out=${synthesis.outputTokens})`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.failed += 1;
      summary.errors.push({ questionId: row.id, message });
      onLog(`[tts] ÉCHEC ${row.id}: ${message}`);
    }
  }

  summary.estimatedCostUsd = calculateEstimatedCostUsd(summary.promptTokens, summary.outputTokens);
  return summary;
}
