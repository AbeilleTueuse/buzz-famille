import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Difficulty } from '@buzz/shared';
import type Database from 'better-sqlite3';
import { like } from 'drizzle-orm';
import type { AppDatabase } from './index.js';
import { questions } from './schema.js';

export interface CategoryMappingEntry {
  fileKey: string;
  broadCategory: string;
  subTheme: string;
}

export interface ImportedQuestionRecord {
  id: string;
  category: string;
  difficulty: Difficulty;
  textScreen: string;
  textTts: string;
  choices: [string, string, string, string];
  correctIndex: number;
  tags: string[];
}

export interface ImportOpenQuizzDbOptions {
  db: AppDatabase;
  sqlite: Database.Database;
  dataDir: string;
  lang?: string;
  cleanSeed?: boolean;
  onLog?: (message: string) => void;
}

export interface ImportOpenQuizzDbSummary {
  filesScanned: number;
  categoriesFound: number;
  rowsParsed: number;
  rowsSkippedLanguage: number;
  rowsSkippedInvalid: number;
  inserted: number;
  alreadyPresent: number;
  seedRemoved: number;
}

/**
 * Parse un fichier CSV délimité par `;` (supporte BOM UTF-8, guillemets RFC 4180 et CRLF/LF).
 */
export function parseSemicolonCsv(content: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const cleanContent = content.startsWith('\uFEFF') ? content.slice(1) : content;

  for (let i = 0; i < cleanContent.length; i += 1) {
    const ch = cleanContent[i];

    if (inQuotes) {
      if (ch === '"') {
        const next = cleanContent[i + 1];
        if (next === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === ';') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (cleanContent[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim().length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

export function mapOpenQuizzDifficulty(rawLevel: string): Difficulty {
  const normalized = rawLevel
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized.startsWith('debut') || normalized === 'easy' || normalized === 'facile') {
    return 'easy';
  }
  if (normalized.startsWith('expert') || normalized === 'hard' || normalized.startsWith('diffic')) {
    return 'hard';
  }
  return 'medium';
}

/**
 * Mélange déterministement les 4 propositions (la 1ʳᵉ est la bonne réponse dans OpenQuizzDB)
 * à partir d'un hash SHA-256 de l'ID de question, pour une répartition uniforme et stable.
 */
export function deterministicShuffleChoices(
  questionId: string,
  rawAnswers: readonly [string, string, string, string],
): { choices: [string, string, string, string]; correctIndex: number } {
  const indexed = rawAnswers.map((text, idx) => ({ text, isCorrect: idx === 0 }));
  const digest = crypto.createHash('sha256').update(questionId).digest();

  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const byte = digest[i] ?? 0;
    const j = byte % (i + 1);
    const current = indexed[i];
    const swap = indexed[j];
    if (current && swap) {
      indexed[i] = swap;
      indexed[j] = current;
    }
  }

  const c0 = indexed[0]?.text ?? rawAnswers[0];
  const c1 = indexed[1]?.text ?? rawAnswers[1];
  const c2 = indexed[2]?.text ?? rawAnswers[2];
  const c3 = indexed[3]?.text ?? rawAnswers[3];
  const correctIndex = Math.max(
    0,
    indexed.findIndex((item) => item.isCorrect),
  );

  return {
    choices: [c0, c1, c2, c3],
    correctIndex,
  };
}

export function loadOpenQuizzCategoryMap(categoryCsvPath: string): Map<string, CategoryMappingEntry> {
  const map = new Map<string, CategoryMappingEntry>();
  if (!fs.existsSync(categoryCsvPath)) {
    return map;
  }

  const raw = fs.readFileSync(categoryCsvPath, 'utf-8');
  const rows = parseSemicolonCsv(raw);

  for (const row of rows) {
    const fileKey = row[0]?.trim() ?? '';
    const broadCategory = row[1]?.trim() ?? '';
    const subTheme = row[2]?.trim() ?? '';
    if (!fileKey || !subTheme) {
      continue;
    }
    map.set(fileKey, {
      fileKey,
      broadCategory: broadCategory || subTheme,
      subTheme,
    });
  }

  return map;
}

export function importOpenQuizzDbDirectory(
  options: ImportOpenQuizzDbOptions,
): ImportOpenQuizzDbSummary {
  const {
    db,
    sqlite,
    dataDir,
    lang = 'fr',
    cleanSeed = false,
    onLog = (msg: string) => console.log(msg),
  } = options;

  const targetLang = lang.trim().toLowerCase();
  const categoryCsvPath = path.join(dataDir, 'category', 'category.csv');
  const questionDir = path.join(dataDir, 'question');

  if (!fs.existsSync(questionDir)) {
    throw new Error(`Dossier des questions introuvable : ${questionDir}`);
  }

  const categoryMap = loadOpenQuizzCategoryMap(categoryCsvPath);
  const csvFiles = fs
    .readdirSync(questionDir)
    .filter((name) => name.toLowerCase().endsWith('.csv'))
    .sort((a, b) => a.localeCompare(b));

  const records: ImportedQuestionRecord[] = [];
  const subThemesSeen = new Set<string>();

  let rowsParsed = 0;
  let rowsSkippedLanguage = 0;
  let rowsSkippedInvalid = 0;

  for (const filename of csvFiles) {
    const fileKey = filename.slice(0, -4);
    const meta = categoryMap.get(fileKey);
    if (!meta) {
      onLog(`[import-csv] Avertissement : "${fileKey}" absent de category.csv (fallback utilisé).`);
    }

    const subTheme = meta?.subTheme ?? fileKey;
    const broadCategory = meta?.broadCategory ?? 'Culture générale';
    const rawContent = fs.readFileSync(path.join(questionDir, filename), 'utf-8');
    const rows = parseSemicolonCsv(rawContent);

    for (const row of rows) {
      rowsParsed += 1;
      if (row.length < 8) {
        rowsSkippedInvalid += 1;
        continue;
      }

      const rowIndex = row[0]?.trim() ?? '';
      const rowLang = (row[1]?.trim() ?? '').toLowerCase();
      if (rowLang !== targetLang) {
        rowsSkippedLanguage += 1;
        continue;
      }

      const questionText = row[2]?.trim() ?? '';
      const a1 = row[3]?.trim() ?? '';
      const a2 = row[4]?.trim() ?? '';
      const a3 = row[5]?.trim() ?? '';
      const a4 = row[6]?.trim() ?? '';
      const rawLevel = row[7]?.trim() ?? '';

      if (!rowIndex || !questionText || !a1 || !a2 || !a3 || !a4) {
        rowsSkippedInvalid += 1;
        continue;
      }

      const id = `oqdb-${fileKey}-${rowIndex}`;
      const { choices, correctIndex } = deterministicShuffleChoices(id, [a1, a2, a3, a4]);
      const difficulty = mapOpenQuizzDifficulty(rawLevel);

      subThemesSeen.add(subTheme);
      records.push({
        id,
        category: subTheme,
        difficulty,
        textScreen: questionText,
        textTts: questionText,
        choices,
        correctIndex,
        tags: [broadCategory, fileKey],
      });
    }
  }

  const now = new Date().toISOString();
  let inserted = 0;
  let seedRemoved = 0;

  const transaction = sqlite.transaction(() => {
    if (cleanSeed) {
      const removed = db.delete(questions).where(like(questions.id, 'q-fr-%')).run();
      seedRemoved = removed.changes;
    }

    for (const item of records) {
      const result = db
        .insert(questions)
        .values({
          id: item.id,
          category: item.category,
          difficulty: item.difficulty,
          textScreen: item.textScreen,
          textTts: item.textTts,
          choicesJson: JSON.stringify(item.choices),
          correctIndex: item.correctIndex,
          ttsFilename: null,
          ttsDurationMs: null,
          tagsJson: JSON.stringify(item.tags),
          createdAt: now,
        })
        .onConflictDoNothing({ target: questions.id })
        .run();

      if (result.changes > 0) {
        inserted += 1;
      }
    }
  });

  transaction();

  return {
    filesScanned: csvFiles.length,
    categoriesFound: subThemesSeen.size,
    rowsParsed,
    rowsSkippedLanguage,
    rowsSkippedInvalid,
    inserted,
    alreadyPresent: records.length - inserted,
    seedRemoved,
  };
}
