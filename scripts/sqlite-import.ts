import { DatabaseSync } from 'node:sqlite';
import type { Database } from '../lib/db.ts';

const tables = [
  'restaurants',
  'admins',
  'tables',
  'opening_hours',
  'subscriptions',
  'reservations',
  'table_blocks',
  'notifications',
  'activity',
] as const;
const identityTables = ['restaurants', 'admins', 'tables', 'reservations', 'table_blocks', 'notifications', 'activity'];

/** A read-only SQLite snapshot -> an empty PostgreSQL database. Never overwrites either database. */
export async function importSqlite(target: Database, filename: string) {
  const source = new DatabaseSync(filename, { readOnly: true });
  source.exec('BEGIN');
  try {
    return await target.transaction(async (db) => {
      await db.exec(`LOCK TABLE ${[...tables, 'sessions', 'admin_sessions'].join(',')} IN ACCESS EXCLUSIVE MODE`);
      for (const table of [...tables, 'sessions', 'admin_sessions']) {
        const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
        if (row?.n !== 0) throw new Error('Import cancelled: the destination must be empty. No existing data was changed.');
      }
      const counts: Record<string, number> = {};
      for (const table of tables) {
        if (!source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
        const sourceColumns = (source.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
        const targetColumns = (
          await db
            .prepare('SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?')
            .all(table)
        ).map((c) => String(c.column_name));
        const columns = sourceColumns.filter((c) => targetColumns.includes(c));
        const quoted = columns.map((c) => `"${c}"`).join(',');
        const rows = source.prepare(`SELECT ${quoted} FROM ${table}`).all();
        for (const row of rows) {
          await db
            .prepare(`INSERT INTO ${table}(${quoted}) VALUES(${columns.map(() => '?').join(',')})`)
            .run(...columns.map((c) => row[c]));
        }
        counts[table] = rows.length;
        const saved = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
        if (saved?.n !== rows.length) throw new Error(`Row count mismatch in ${table}. Import rolled back.`);
      }
      for (const table of identityTables) {
        await db.exec(`SELECT setval(pg_get_serial_sequence('${table}','id'),COALESCE(MAX(id),1),MAX(id) IS NOT NULL) FROM ${table}`);
      }
      return counts;
    });
  } finally {
    source.exec('ROLLBACK');
    source.close();
  }
}
