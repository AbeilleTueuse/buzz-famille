import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SeedQuestionsFileSchema, type SeedQuestion } from '@buzz/shared';
import { loadConfig } from '../config.js';
import { createDatabase, runMigrations, type AppDatabase } from './index.js';
import { questions } from './schema.js';

export interface SeedResult {
  inserted: number;
  skipped: number;
  total: number;
}

export function loadSeedQuestionsFromFile(filePath: string): SeedQuestion[] {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  return SeedQuestionsFileSchema.parse(parsed);
}

export function seedQuestions(db: AppDatabase, items: SeedQuestion[]): SeedResult {
  const now = new Date().toISOString();
  let inserted = 0;

  for (const item of items) {
    const result = db
      .insert(questions)
      .values({
        id: item.id,
        category: item.category,
        difficulty: item.difficulty,
        textScreen: item.text_screen,
        textTts: item.text_tts,
        choicesJson: JSON.stringify(item.choices),
        correctIndex: item.correct_index,
        ttsFilename: item.tts_filename,
        tagsJson: JSON.stringify(item.tags),
        createdAt: now,
      })
      .onConflictDoNothing({ target: questions.id })
      .run();

    if (result.changes > 0) {
      inserted += 1;
    }
  }

  return {
    inserted,
    skipped: items.length - inserted,
    total: items.length,
  };
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(entry);
}

if (isExecutedDirectly()) {
  const config = loadConfig();
  const connection = createDatabase(config.databasePath);
  try {
    runMigrations(connection.db);
    const items = loadSeedQuestionsFromFile(config.seedQuestionsPath);
    const result = seedQuestions(connection.db, items);
    console.log(
      `[db:seed] ${result.inserted} question(s) ajoutée(s), ${result.skipped} ignorée(s) (${result.total} au total) dans ${config.databasePath}`,
    );
  } finally {
    connection.close();
  }
}
