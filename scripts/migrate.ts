import nextEnv from '@next/env';
import { connect } from '../lib/db.ts';
import { migrate } from '../lib/migrations.ts';
nextEnv.loadEnvConfig(process.cwd());
const db = connect();
try {
  await migrate(db);
  console.log('PostgreSQL migrations applied.');
} finally {
  await db.close();
}
