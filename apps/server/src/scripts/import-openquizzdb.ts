import path from 'node:path';
import { loadConfig, MONOREPO_ROOT } from '../config.js';
import { importOpenQuizzDbDirectory } from '../db/import-openquizzdb.js';
import { createDatabase, runMigrations } from '../db/index.js';

interface ParsedCliArgs {
  dataDir: string;
  lang: string;
  cleanSeed: boolean;
}

function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let dataDir = path.resolve(MONOREPO_ROOT, 'storage/openquizzdb');
  let lang = 'fr';
  let cleanSeed = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      const rawDir = argv[i + 1] as string;
      dataDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(MONOREPO_ROOT, rawDir);
      i += 1;
    } else if (arg?.startsWith('--dir=')) {
      const rawDir = arg.slice('--dir='.length);
      dataDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(MONOREPO_ROOT, rawDir);
    } else if (arg === '--lang' && argv[i + 1]) {
      lang = argv[i + 1] as string;
      i += 1;
    } else if (arg?.startsWith('--lang=')) {
      lang = arg.slice('--lang='.length);
    } else if (arg === '--clean-seed') {
      cleanSeed = true;
    }
  }

  return { dataDir, lang, cleanSeed };
}

function main(): void {
  const config = loadConfig();
  const cli = parseCliArgs(process.argv.slice(2));
  const connection = createDatabase(config.databasePath);

  try {
    runMigrations(connection.db);
    console.log(
      `[db:import-csv] Source=${cli.dataDir} | Lang=${cli.lang} | CleanSeed=${cli.cleanSeed}`,
    );

    const summary = importOpenQuizzDbDirectory({
      db: connection.db,
      sqlite: connection.sqlite,
      dataDir: cli.dataDir,
      lang: cli.lang,
      cleanSeed: cli.cleanSeed,
    });

    console.log('');
    console.log('=== Récapitulatif Import OpenQuizzDB ===');
    console.log(`Fichiers CSV scannés   : ${summary.filesScanned}`);
    console.log(`Sous-thèmes (catég.)   : ${summary.categoriesFound}`);
    console.log(`Questions ajoutées     : ${summary.inserted}`);
    console.log(`Déjà présentes (skip)  : ${summary.alreadyPresent}`);
    console.log(`Autres langues ignor.  : ${summary.rowsSkippedLanguage}`);
    console.log(`Lignes invalides ignor.: ${summary.rowsSkippedInvalid}`);
    if (cli.cleanSeed) {
      console.log(`Seed démo supprimées   : ${summary.seedRemoved}`);
    }
    console.log(`Base SQLite            : ${config.databasePath}`);
    console.log('========================================');
  } finally {
    connection.close();
  }
}

main();
