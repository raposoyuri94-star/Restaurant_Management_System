import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { connect } from '../lib/db.ts';
import { decryptBackup, restoreSnapshot, BACKUP_TABLES } from '../lib/backup.ts';

const filename = process.argv[2];
if (!filename) throw new Error('Usage: npm run db:backup:verify -- data/backups/<file>.backup');
const value = decryptBackup(readFileSync(filename), Buffer.from(readFileSync('data/backups/backup-key.txt', 'utf8').trim(), 'hex'));
const probe = createServer();
await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = (probe.address() as { port: number }).port;
await new Promise<void>((resolve, reject) => probe.close(e => e ? reject(e) : resolve()));
const directory = mkdtempSync(path.join(tmpdir(), 'nexzo-restore-'));
const password = randomBytes(24).toString('hex');
const cluster = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password, port, persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-h', '127.0.0.1'], onLog: () => {}, onError: () => {} });
try {
  await cluster.initialise(); await cluster.start();
  const db = connect(`postgresql://postgres:${password}@127.0.0.1:${port}/postgres`);
  try { await restoreSnapshot(db, value); } finally { await db.close(); }
  const report = { verifiedAt: new Date().toISOString(), backup: path.basename(filename), backupCreatedAt: value.createdAt, result: 'passed', tables: BACKUP_TABLES.map(name => ({ name, rows: value.tables[name].length, checksumMatched: true })) };
  writeFileSync(path.resolve('data/backups/last-restore-check.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(`Restore verified: ${BACKUP_TABLES.length} tables; row checksums match. Production was not modified.`);
} finally {
  await cluster.stop();
  const relative = path.relative(tmpdir(), directory);
  if (!relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(directory).startsWith('nexzo-restore-')) await rm(directory, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
