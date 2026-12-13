import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import nextEnv from '@next/env';
import { connect } from '../lib/db.ts';
import { snapshot, encryptBackup } from '../lib/backup.ts';

const index = process.argv.indexOf('--env-file');
if (index >= 0) {
  const file = process.argv[index + 1];
  if (!file) throw new Error('Provide an environment file path.');
  Object.assign(process.env, parseEnv(readFileSync(file, 'utf8')));
} else nextEnv.loadEnvConfig(process.cwd());
const directory = path.resolve('data/backups');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const keyPath = path.join(directory, 'backup-key.txt');
if (!existsSync(keyPath)) writeFileSync(keyPath, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
const key = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'hex');
const db = connect();
try {
  const value = await snapshot(db);
  const name = `nexzo-${new Date().toISOString().replace(/[:.]/g, '-')}.backup`;
  writeFileSync(path.join(directory, name), encryptBackup(value, key), { mode: 0o600, flag: 'wx' });
  console.log(`Encrypted backup saved: data/backups/${name}`);
  console.log('Keep backup-key.txt private and store a separate secure copy. Both files are excluded from Git.');
  console.log(`Captured ${Object.keys(value.tables).length} tables in one consistent read-only snapshot.`);
} finally { await db.close(); }
