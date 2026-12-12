import { after } from 'node:test';
import { randomBytes } from 'node:crypto';
import { connect } from '../lib/db.ts';
import { migrate } from '../lib/migrations.ts';

const cleanup: (() => Promise<void>)[] = [];
after(async () => {
  for (const close of cleanup) await close();
});
export async function testDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Run npm test to start an isolated PostgreSQL test server.');
  const control = connect(url);
  const schema = 'test_' + randomBytes(12).toString('hex');
  await control.exec(`CREATE SCHEMA ${schema}`);
  const db = connect(url, { options: `-c search_path=${schema},public` });
  const close = db.close.bind(db);
  let closed = false;
  db.close = async () => {
    if (closed) return;
    closed = true;
    await close();
    try {
      await control.exec(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await control.close();
    }
  };
  cleanup.push(db.close);
  await migrate(db);
  return db;
}
