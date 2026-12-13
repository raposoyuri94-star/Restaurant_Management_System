import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import nextEnv from '@next/env';
import { connect } from '../lib/db.ts';

const index = process.argv.indexOf('--env-file');
if (index >= 0) Object.assign(process.env, parseEnv(readFileSync(process.argv[index + 1], 'utf8')));
else nextEnv.loadEnvConfig(process.cwd());
const origin = process.env.APP_URL || 'https://reservas.nexzoagency.co';
const health = await fetch(new URL('/api/health', origin), { signal: AbortSignal.timeout(20000) });
if (!health.ok || (await health.json()).status !== 'ok') throw new Error('Application health check failed.');
const db = connect();
try {
  const now = Date.now();
  const summary = await db.prepare(`SELECT
    (SELECT count(*) FROM reservations WHERE created_at>=?) AS bookings_last_day,
    (SELECT count(*) FROM notifications WHERE status='failed') AS failed_emails,
    (SELECT count(*) FROM notifications WHERE status='queued' AND created_at<?) AS overdue_emails,
    (SELECT count(*) FROM notifications WHERE status='sending' AND claimed_at<?) AS interrupted_emails`).get(now - 86400000, now - 300000, now - 600000);
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), health: 'ok', ...summary }));
  if (Number(summary?.failed_emails) || Number(summary?.overdue_emails) || Number(summary?.interrupted_emails)) process.exitCode = 1;
} finally { await db.close(); }
