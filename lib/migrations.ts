import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Database } from './db.ts';

/** Versioned, atomic schema changes. Run explicitly during deployment, not during requests. */
export async function migrate(db: Database) {
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(724819302)');
    await tx.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
    );
    const directory = path.join(process.cwd(), 'migrations');
    for (const name of readdirSync(directory)
      .filter((n) => /^\d+.*\.sql$/.test(n))
      .sort()) {
      const sql = readFileSync(path.join(directory, name), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = await tx.prepare('SELECT checksum FROM schema_migrations WHERE name=?').get(name);
      if (previous) {
        if (previous.checksum !== checksum) throw new Error(`Applied migration ${name} was modified. Add a new migration instead.`);
        continue;
      }
      await tx.exec(sql);
      await tx.prepare('INSERT INTO schema_migrations(name,checksum) VALUES(?,?)').run(name, checksum);
    }
  });
}
