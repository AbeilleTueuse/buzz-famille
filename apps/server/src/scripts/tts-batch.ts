import { loadConfig } from '../config.js';
import { createDatabase, runMigrations } from '../db/index.js';
import {
  collectTtsBatches,
  DEFAULT_BATCH_CHUNK_SIZE,
  DEFAULT_FFMPEG_CONCURRENCY,
  getTtsCoverageStats,
  loadBatchState,
  submitTtsBatches,
  waitAndCollectTtsBatches,
} from '../tts/batch-generator.js';
import { DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE, HOST_TTS_STYLE } from '../tts/generator.js';

interface ParsedCliArgs {
  limit?: number;
  chunkSize: number;
  pollIntervalSec: number;
  concurrency: number;
  submitOnly: boolean;
  collect: boolean;
  watch: boolean;
  status: boolean;
  force: boolean;
  model: string;
  voice: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let limit: number | undefined;
  let chunkSize = DEFAULT_BATCH_CHUNK_SIZE;
  let pollIntervalSec = 15;
  let concurrency = DEFAULT_FFMPEG_CONCURRENCY;
  let submitOnly = false;
  let collect = false;
  let watch = false;
  let status = false;
  let force = false;
  let model = process.env['GEMINI_TTS_MODEL']?.trim() || DEFAULT_TTS_MODEL;
  let voice = process.env['GEMINI_TTS_VOICE']?.trim() || DEFAULT_TTS_VOICE;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--submit-only') {
      submitOnly = true;
    } else if (arg === '--collect') {
      collect = true;
    } else if (arg === '--watch') {
      watch = true;
    } else if (arg === '--status') {
      status = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--limit' && argv[i + 1]) {
      limit = parsePositiveInt(argv[i + 1], 0) || undefined;
      i += 1;
    } else if (arg?.startsWith('--limit=')) {
      limit = parsePositiveInt(arg.slice('--limit='.length), 0) || undefined;
    } else if (arg === '--chunk-size' && argv[i + 1]) {
      chunkSize = parsePositiveInt(argv[i + 1], DEFAULT_BATCH_CHUNK_SIZE);
      i += 1;
    } else if (arg?.startsWith('--chunk-size=')) {
      chunkSize = parsePositiveInt(arg.slice('--chunk-size='.length), DEFAULT_BATCH_CHUNK_SIZE);
    } else if (arg === '--poll-interval' && argv[i + 1]) {
      pollIntervalSec = parsePositiveInt(argv[i + 1], 15);
      i += 1;
    } else if (arg?.startsWith('--poll-interval=')) {
      pollIntervalSec = parsePositiveInt(arg.slice('--poll-interval='.length), 15);
    } else if (arg === '--concurrency' && argv[i + 1]) {
      concurrency = parsePositiveInt(argv[i + 1], DEFAULT_FFMPEG_CONCURRENCY);
      i += 1;
    } else if (arg?.startsWith('--concurrency=')) {
      concurrency = parsePositiveInt(
        arg.slice('--concurrency='.length),
        DEFAULT_FFMPEG_CONCURRENCY,
      );
    } else if (arg === '--model' && argv[i + 1]) {
      model = argv[i + 1] as string;
      i += 1;
    } else if (arg?.startsWith('--model=')) {
      model = arg.slice('--model='.length);
    } else if (arg === '--voice' && argv[i + 1]) {
      voice = argv[i + 1] as string;
      i += 1;
    } else if (arg?.startsWith('--voice=')) {
      voice = arg.slice('--voice='.length);
    }
  }

  return {
    limit,
    chunkSize,
    pollIntervalSec,
    concurrency,
    submitOnly,
    collect,
    watch,
    status,
    force,
    model,
    voice,
  };
}

function printStatus(
  coverage: ReturnType<typeof getTtsCoverageStats>,
  ttsStorageDir: string,
): void {
  const jobs = loadBatchState(ttsStorageDir);
  console.log('');
  console.log('=== Couverture Audio TTS ===');
  console.log(`Questions en base     : ${coverage.totalQuestions}`);
  console.log(`Questions sonorisées  : ${coverage.voicedQuestions}`);
  console.log(`Questions sans audio  : ${coverage.unvoicedQuestions}`);
  console.log(`En attente (batches)  : ${coverage.pendingInBatches}`);
  console.log(`Thèmes 100 % audio    : ${coverage.completeVoicedThemes} / ${coverage.totalThemes}`);
  console.log(`Lots suivis           : ${jobs.length}`);

  if (jobs.length > 0) {
    console.log('');
    for (const job of jobs) {
      const extra =
        job.localStatus === 'COLLECTED'
          ? ` | ${job.generatedCount} ok / ${job.failedCount} err | ~$${job.estimatedCostUsd.toFixed(4)}`
          : job.errorMessage
            ? ` | ${job.errorMessage}`
            : '';
      console.log(
        ` - ${job.batchName} [${job.localStatus} / ${job.state}] (${job.questionIds.length} q)${extra}`,
      );
    }
  }
  console.log('============================');
}

async function main(): Promise<void> {
  const config = loadConfig();
  const cli = parseCliArgs(process.argv.slice(2));
  const connection = createDatabase(config.databasePath);

  try {
    runMigrations(connection.db);

    if (cli.status) {
      const coverage = getTtsCoverageStats(connection.db, config.ttsStorageDir);
      printStatus(coverage, config.ttsStorageDir);
      return;
    }

    const apiKey = process.env['GEMINI_API_KEY']?.trim();
    if (!apiKey) {
      console.error('[tts:batch] GEMINI_API_KEY manquante dans .env. Abandon.');
      process.exit(1);
    }

    if (cli.collect) {
      const summary = await collectTtsBatches({
        db: connection.db,
        ttsStorageDir: config.ttsStorageDir,
        apiKey,
        concurrency: cli.concurrency,
      });
      console.log(
        `[tts:batch] Collecte terminée : ${summary.collectedJobs} lot(s) collecté(s), ${summary.stillRunning} en cours, ${summary.generated} MP3 ok, ${summary.failed} échec(s), ~$${summary.estimatedCostUsd.toFixed(4)}.`,
      );
      printStatus(getTtsCoverageStats(connection.db, config.ttsStorageDir), config.ttsStorageDir);
      return;
    }

    if (cli.watch) {
      const summary = await waitAndCollectTtsBatches({
        db: connection.db,
        ttsStorageDir: config.ttsStorageDir,
        apiKey,
        concurrency: cli.concurrency,
        pollIntervalMs: cli.pollIntervalSec * 1000,
      });
      console.log(
        `[tts:batch] Watch terminé : ${summary.collectedJobs} lot(s) collecté(s), ${summary.generated} MP3 ok, ${summary.failed} échec(s), ~$${summary.estimatedCostUsd.toFixed(4)}.`,
      );
      printStatus(getTtsCoverageStats(connection.db, config.ttsStorageDir), config.ttsStorageDir);
      return;
    }

    console.log(
      `[tts:batch] Modèle=${cli.model} | Voix=${cli.voice} | Limit=${cli.limit ?? 'aucune'} | ChunkSize=${cli.chunkSize} | SubmitOnly=${cli.submitOnly}`,
    );

    const submitted = await submitTtsBatches({
      db: connection.db,
      ttsStorageDir: config.ttsStorageDir,
      apiKey,
      model: cli.model,
      voice: cli.voice,
      style: HOST_TTS_STYLE,
      limit: cli.limit,
      chunkSize: cli.chunkSize,
      force: cli.force,
    });

    if (cli.submitOnly || submitted.length === 0) {
      printStatus(getTtsCoverageStats(connection.db, config.ttsStorageDir), config.ttsStorageDir);
      return;
    }

    const summary = await waitAndCollectTtsBatches({
      db: connection.db,
      ttsStorageDir: config.ttsStorageDir,
      apiKey,
      concurrency: cli.concurrency,
      pollIntervalMs: cli.pollIntervalSec * 1000,
    });
    console.log(
      `[tts:batch] Terminé : ${summary.generated} MP3 ok, ${summary.failed} échec(s), ~$${summary.estimatedCostUsd.toFixed(4)}.`,
    );
    printStatus(getTtsCoverageStats(connection.db, config.ttsStorageDir), config.ttsStorageDir);
  } finally {
    connection.close();
  }
}

void main();
