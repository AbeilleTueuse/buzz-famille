import { loadConfig } from '../config.js';
import { createDatabase, runMigrations } from '../db/index.js';
import { loadSeedQuestionsFromFile, seedQuestions } from '../db/seed.js';
import { questions } from '../db/schema.js';
import {
  DEFAULT_TTS_MODEL,
  DEFAULT_TTS_VOICE,
  generateTtsForQuestions,
  HOST_TTS_STYLE,
} from '../tts/generator.js';

interface ParsedCliArgs {
  force: boolean;
  limit?: number;
  model: string;
  voice: string;
}

function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let force = false;
  let limit: number | undefined;
  let model = process.env['GEMINI_TTS_MODEL']?.trim() || DEFAULT_TTS_MODEL;
  let voice = process.env['GEMINI_TTS_VOICE']?.trim() || DEFAULT_TTS_VOICE;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--limit') {
      const next = argv[i + 1];
      if (next) {
        const parsed = Number.parseInt(next, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          limit = parsed;
        }
        i += 1;
      }
    } else if (arg?.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
    } else if (arg === '--model' && argv[i + 1]) {
      model = argv[i + 1] as string;
      i += 1;
    } else if (arg === '--voice' && argv[i + 1]) {
      voice = argv[i + 1] as string;
      i += 1;
    }
  }

  return { force, limit, model, voice };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    console.error('[tts] GEMINI_API_KEY manquante dans .env. Abandon.');
    process.exit(1);
  }

  const cli = parseCliArgs(process.argv.slice(2));
  const connection = createDatabase(config.databasePath);

  try {
    runMigrations(connection.db);
    const existingCount = connection.db.select({ id: questions.id }).from(questions).all().length;
    if (existingCount === 0) {
      const seedItems = loadSeedQuestionsFromFile(config.seedQuestionsPath);
      const seeded = seedQuestions(connection.db, seedItems);
      console.log(`[tts] Base vide initialisée avec ${seeded.inserted} question(s) de démo.`);
    }

    console.log(
      `[tts] Modèle=${cli.model} | Voix=${cli.voice} | Force=${cli.force} | Limit=${cli.limit ?? 'aucune'}`,
    );

    const summary = await generateTtsForQuestions({
      db: connection.db,
      ttsStorageDir: config.ttsStorageDir,
      apiKey,
      model: cli.model,
      voice: cli.voice,
      style: HOST_TTS_STYLE,
      force: cli.force,
      limit: cli.limit,
    });

    console.log('');
    console.log('=== Récapitulatif TTS ===');
    console.log(`Questions en base : ${summary.totalQuestions}`);
    console.log(`Générés           : ${summary.generated}`);
    console.log(`Ignorés (cache)   : ${summary.skipped}`);
    console.log(`Échecs            : ${summary.failed}`);
    console.log(`Durée audio total : ${(summary.totalDurationMs / 1000).toFixed(2)} s`);
    console.log(`Tokens entrée     : ${summary.promptTokens}`);
    console.log(`Tokens sortie     : ${summary.outputTokens}`);
    console.log(`Coût estimé (USD) : $${summary.estimatedCostUsd.toFixed(6)}`);
    console.log('=========================');

    if (summary.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    connection.close();
  }
}

void main();
