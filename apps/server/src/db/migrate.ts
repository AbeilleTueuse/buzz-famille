import { loadConfig } from '../config.js';
import { createDatabase, runMigrations } from './index.js';

function main(): void {
  const config = loadConfig();
  const connection = createDatabase(config.databasePath);
  try {
    runMigrations(connection.db);
    console.log(`[db:migrate] Migrations appliquées sur ${config.databasePath}`);
  } finally {
    connection.close();
  }
}

main();
