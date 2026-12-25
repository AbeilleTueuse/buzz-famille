import path from 'node:path';
import { loadConfig, MONOREPO_ROOT } from '../config.js';
import { DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE } from '../tts/generator.js';
import { generateHostLinesTts, generateHostLinesTtsBatch } from '../tts/host-tts.js';

interface ParsedHostTtsArgs {
  force: boolean;
  standard: boolean;
  resumeBatchName?: string;
  limit?: number;
  model: string;
  voice: string;
  delayMs?: number;
  pollIntervalSec?: number;
  concurrency?: number;
}

function parseCliArgs(argv: readonly string[]): ParsedHostTtsArgs {
  let force = false;
  let standard = false;
  let resumeBatchName: string | undefined;
  let limit: number | undefined;
  let delayMs: number | undefined;
  let pollIntervalSec: number | undefined;
  let concurrency: number | undefined;
  let model = process.env['GEMINI_TTS_MODEL']?.trim() || DEFAULT_TTS_MODEL;
  let voice = process.env['GEMINI_TTS_VOICE']?.trim() || DEFAULT_TTS_VOICE;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--standard') {
      standard = true;
    } else if (arg === '--batch') {
      standard = false;
    } else if (arg === '--resume' && argv[i + 1]) {
      resumeBatchName = argv[i + 1] as string;
      i += 1;
    } else if (arg === '--limit' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] as string, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
      i += 1;
    } else if (arg?.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
    } else if (arg === '--delay' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] as string, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        delayMs = parsed;
      }
      i += 1;
    } else if (arg === '--poll-interval' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] as string, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        pollIntervalSec = parsed;
      }
      i += 1;
    } else if (arg === '--concurrency' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] as string, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        concurrency = parsed;
      }
      i += 1;
    } else if (arg === '--model' && argv[i + 1]) {
      model = argv[i + 1] as string;
      i += 1;
    } else if (arg === '--voice' && argv[i + 1]) {
      voice = argv[i + 1] as string;
      i += 1;
    }
  }

  return {
    force,
    standard,
    resumeBatchName,
    limit,
    model,
    voice,
    delayMs,
    pollIntervalSec,
    concurrency,
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    console.error('[tts:host] GEMINI_API_KEY manquante dans .env. Abandon.');
    process.exit(1);
  }

  const cli = parseCliArgs(process.argv.slice(2));
  const catalogPath = path.resolve(MONOREPO_ROOT, 'data', 'host_lines.json');

  console.log(
    `[tts:host] Mode=${cli.standard ? 'standard' : 'batch'} | Modèle=${cli.model} | Voix=${cli.voice} | Force=${cli.force} | Limit=${cli.limit ?? 'aucune'}`,
  );

  const summary = cli.standard
    ? await generateHostLinesTts({
        catalogPath,
        ttsStorageDir: config.ttsStorageDir,
        apiKey,
        model: cli.model,
        voice: cli.voice,
        force: cli.force,
        limit: cli.limit,
        delayBetweenCallsMs: cli.delayMs,
      })
    : await generateHostLinesTtsBatch({
        catalogPath,
        ttsStorageDir: config.ttsStorageDir,
        apiKey,
        model: cli.model,
        voice: cli.voice,
        force: cli.force,
        limit: cli.limit,
        resumeBatchName: cli.resumeBatchName,
        pollIntervalMs: (cli.pollIntervalSec ?? 10) * 1000,
        concurrency: cli.concurrency,
      });

  console.log('');
  console.log('=== Récapitulatif TTS Animateur ===');
  console.log(`Répliques catalogue : ${summary.totalLines}`);
  console.log(`Générés             : ${summary.generated}`);
  console.log(`Ignorés (cache)     : ${summary.skipped}`);
  console.log(`Échecs              : ${summary.failed}`);
  console.log(`Durée audio total   : ${(summary.totalDurationMs / 1000).toFixed(2)} s`);
  console.log(`Tokens entrée       : ${summary.promptTokens}`);
  console.log(`Tokens sortie       : ${summary.outputTokens}`);
  console.log(`Coût estimé (USD)   : $${summary.estimatedCostUsd.toFixed(6)}`);
  console.log('===================================');

  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

void main();
