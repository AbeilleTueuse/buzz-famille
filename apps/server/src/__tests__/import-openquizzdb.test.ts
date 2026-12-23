import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deterministicShuffleChoices,
  importOpenQuizzDbDirectory,
  mapOpenQuizzDifficulty,
  parseSemicolonCsv,
} from '../db/import-openquizzdb.js';
import { createDatabase, runMigrations } from '../db/index.js';
import { pickRandomThemeCategories, selectQuestionsForRoundTheme } from '../db/players.js';
import { questions } from '../db/schema.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-oqdb-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('OpenQuizzDB importer', () => {
  it('parses semicolon CSV with BOM, quotes, and CRLF', () => {
    const csv = '\uFEFF1;fr;"Question; avec ""guillemets"" ?";Bonne;Mauv1;Mauv2;Mauv3;Débutant\r\n\r\n';
    const rows = parseSemicolonCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[2]).toBe('Question; avec "guillemets" ?');
    expect(rows[0]?.[7]).toBe('Débutant');
  });

  it('maps French difficulties to schema levels', () => {
    expect(mapOpenQuizzDifficulty('Débutant')).toBe('easy');
    expect(mapOpenQuizzDifficulty('Confirmé')).toBe('medium');
    expect(mapOpenQuizzDifficulty('Expert')).toBe('hard');
  });

  it('deterministically shuffles choices while tracking the original first answer', () => {
    const raw: [string, string, string, string] = ['Bonne', 'Fausse 1', 'Fausse 2', 'Fausse 3'];
    const first = deterministicShuffleChoices('oqdb-test-1', raw);
    const second = deterministicShuffleChoices('oqdb-test-1', raw);

    expect(first).toEqual(second);
    expect(first.choices[first.correctIndex]).toBe('Bonne');
    expect(new Set(first.choices).size).toBe(4);
  });

  it('imports FR questions with sub-themes as categories, stays idempotent, and supports cleanSeed', () => {
    const dataDir = createTempDir();
    fs.mkdirSync(path.join(dataDir, 'category'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'question'), { recursive: true });

    fs.writeFileSync(
      path.join(dataDir, 'category', 'category.csv'),
      'openquizzdb_10;Animaux;Requin\n',
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dataDir, 'question', 'openquizzdb_10.csv'),
      [
        '1;fr;Quel animal est le requin-baleine ?;Poisson;Mammifère;Cétacé;Reptile;Débutant;Info;https://example.com',
        '2;en;What animal is a whale shark?;Fish;Mammal;Cetacean;Reptile;Beginner;Info;https://example.com',
        '3;fr;Ligne trop courte',
        '4;fr;Combien de dents ?;Beaucoup;Une;Deux;Zéro;Expert;Info;https://example.com',
      ].join('\n'),
      'utf-8',
    );

    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      conn.db
        .insert(questions)
        .values({
          id: 'q-fr-001',
          category: 'Demo',
          difficulty: 'easy',
          textScreen: 'Demo ?',
          textTts: 'Demo ?',
          choicesJson: JSON.stringify(['A', 'B', 'C', 'D']),
          correctIndex: 0,
          ttsFilename: 'q-fr-001.mp3',
          ttsDurationMs: 2000,
          tagsJson: '[]',
          createdAt: new Date().toISOString(),
        })
        .run();

      const first = importOpenQuizzDbDirectory({
        db: conn.db,
        sqlite: conn.sqlite,
        dataDir,
        cleanSeed: true,
        onLog: () => {},
      });

      expect(first.inserted).toBe(2);
      expect(first.rowsSkippedLanguage).toBe(1);
      expect(first.rowsSkippedInvalid).toBe(1);
      expect(first.seedRemoved).toBe(1);
      expect(first.categoriesFound).toBe(1);

      const allRows = conn.db.select().from(questions).all();
      expect(allRows).toHaveLength(2);
      expect(allRows[0]?.category).toBe('Requin');
      expect(JSON.parse(allRows[0]?.tagsJson ?? '[]')).toEqual(['Animaux', 'openquizzdb_10']);

      // Re-run: 100 % idempotent
      const second = importOpenQuizzDbDirectory({
        db: conn.db,
        sqlite: conn.sqlite,
        dataDir,
        onLog: () => {},
      });
      expect(second.inserted).toBe(0);
      expect(second.alreadyPresent).toBe(2);
    } finally {
      conn.close();
    }
  });

  it('prioritizes voiced themes and voiced questions when selecting rounds', () => {
    const conn = createDatabase(':memory:');
    try {
      runMigrations(conn.db);
      const now = new Date().toISOString();

      const insertQ = (id: string, category: string, voiced: boolean): void => {
        conn.db
          .insert(questions)
          .values({
            id,
            category,
            difficulty: 'easy',
            textScreen: `${id} ?`,
            textTts: `${id} ?`,
            choicesJson: JSON.stringify(['A', 'B', 'C', 'D']),
            correctIndex: 0,
            ttsFilename: voiced ? `${id}.mp3` : null,
            ttsDurationMs: voiced ? 3000 : null,
            tagsJson: '[]',
            createdAt: now,
          })
          .run();
      };

      for (let i = 1; i <= 4; i += 1) {
        insertQ(`v-${i}`, 'Thème Audio', true);
      }
      for (let i = 1; i <= 4; i += 1) {
        insertQ(`s-${i}`, 'Thème Muet', false);
      }

      const cats = pickRandomThemeCategories(conn.db, 1, 4);
      expect(cats).toEqual(['Thème Audio']);

      // Mixte dans un même thème : la question audio doit passer avant les muettes
      insertQ('m-1', 'Mixte', true);
      insertQ('m-2', 'Mixte', false);
      insertQ('m-3', 'Mixte', false);
      const picked = selectQuestionsForRoundTheme(conn.db, 'Mixte', 1);
      expect(picked[0]?.id).toBe('m-1');
    } finally {
      conn.close();
    }
  });
});
