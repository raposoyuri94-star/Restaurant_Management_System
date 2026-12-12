import nextEnv from '@next/env';
import { connect } from '../lib/db.ts';
import { migrate } from '../lib/migrations.ts';
import { importSqlite } from './sqlite-import.ts';
nextEnv.loadEnvConfig(process.cwd());
const filename = process.argv[2];
if (!filename) throw new Error('Usage: npm run db:import-sqlite -- data/gather.sqlite');
const db = connect();
try {
  await migrate(db);
  console.log('Imported records:', await importSqlite(db, filename));
  console.log('SQLite source unchanged. Passwords preserved; sign in again on the new deployment.');
} finally {
  await db.close();
}
