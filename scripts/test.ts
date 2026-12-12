import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';

/** Embedded PostgreSQL on Windows sometimes never finishes starting or stopping; don't wait forever. */
function within<T>(promise: Promise<T>, ms: number, what: string) {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000}s.`)), ms))),
  ]);
}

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
  await within(cluster.initialise(), 120_000, 'Creating the test PostgreSQL');
  await within(cluster.start(), 120_000, 'Starting the test PostgreSQL');
  const child = spawn(process.execPath, ['--experimental-strip-types', '--test', '--test-isolation=none', 'tests/*.test.ts'], {
    stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:${port}/postgres` },
  });
  process.exitCode = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
} finally {
  try {
    await within(cluster.stop(), 20_000, 'Stopping the test PostgreSQL');
  } catch (error) {
    // The tests already finished; report the leftover server and exit with their result.
    console.error(`${(error as Error).message} Its processes may still be running (port ${port}).`);
    process.exit(process.exitCode ?? 1);
  }
  const relative = path.relative(tmpdir(), directory);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !path.basename(directory).startsWith('nexzo-pg-test-'))
    throw new Error('Unsafe temporary directory.');
  await rm(directory, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
