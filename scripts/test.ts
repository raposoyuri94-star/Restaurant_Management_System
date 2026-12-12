import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';

const server = createServer();
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;
await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
const password = randomBytes(24).toString('hex');
const directory = mkdtempSync(path.join(tmpdir(), 'nexzo-pg-test-'));
const cluster = new EmbeddedPostgres({
  databaseDir: directory,
  user: 'postgres',
  password,
  port,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-h', '127.0.0.1'],
  onLog: () => {},
  onError: () => {},
});
try {
  await cluster.initialise();
  await cluster.start();
  const child = spawn(process.execPath, ['--experimental-strip-types', '--test', '--test-isolation=none', 'tests/*.test.ts'], {
    stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:${port}/postgres` },
  });
  process.exitCode = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
} finally {
  await cluster.stop();
  const relative = path.relative(tmpdir(), directory);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !path.basename(directory).startsWith('nexzo-pg-test-'))
    throw new Error('Unsafe temporary directory.');
  await rm(directory, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
