import EmbeddedPostgres from 'embedded-postgres';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

// Development only. Production uses the DATABASE_URL from a managed PostgreSQL provider.
const directory = path.join(process.cwd(), 'data', 'postgres-local');
mkdirSync(directory, { recursive: true });
const settingsFile = path.join(directory, 'connection.json');
const settings = existsSync(settingsFile)
  ? (JSON.parse(readFileSync(settingsFile, 'utf8')) as { password: string; port: number })
  : { password: randomBytes(32).toString('hex'), port: 5432 };
if (!existsSync(settingsFile)) writeFileSync(settingsFile, JSON.stringify(settings), { mode: 0o600 });
const databaseDir = path.join(directory, 'cluster');
const cluster = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password: settings.password,
  port: settings.port,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-h', '127.0.0.1'],
  onLog: () => {},
  onError: () => {},
});
if (!existsSync(path.join(databaseDir, 'PG_VERSION'))) await cluster.initialise();
await cluster.start();
const client = cluster.getPgClient();
await client.connect();
try {
  if (!(await client.query("SELECT 1 FROM pg_database WHERE datname='nexzo'")).rowCount) await client.query('CREATE DATABASE nexzo');
} finally {
  await client.end();
}
if (!existsSync('.env.local')) {
  writeFileSync(
    '.env.local',
    `DATABASE_URL=postgresql://postgres:${settings.password}@127.0.0.1:${settings.port}/nexzo\nAPP_URL=http://localhost:3000\nTZ=Africa/Maputo\n`,
    { mode: 0o600 },
  );
  console.log('Created .env.local for the local development database. Credentials stay out of Git.');
}
console.log('Local PostgreSQL ready. Keep this terminal running. Next: npm run db:migrate');
await new Promise<void>((resolve) => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      void cluster.stop().finally(resolve);
    });
});
