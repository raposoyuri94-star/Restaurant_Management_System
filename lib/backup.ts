import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { type Database } from './db.ts';
import { migrate } from './migrations.ts';

// Parent rows precede dependent rows. Keep this list explicit and reject unknown tables.
export const BACKUP_TABLES = ['restaurants', 'admins', 'tables', 'reservations', 'opening_hours', 'subscriptions', 'table_blocks', 'notifications', 'activity', 'password_resets', 'restaurant_menus', 'sessions', 'admin_sessions', 'schema_migrations'] as const;
type Row = Record<string, unknown>;
export type Snapshot = { version: 1; createdAt: string; tables: Record<string, Row[]>; checksums: Record<string, string> };
const canonical = (value: unknown): string => JSON.stringify(value, (_key, child) => child && typeof child === 'object' && !Array.isArray(child) ? Object.fromEntries(Object.entries(child).sort(([a], [b]) => a.localeCompare(b))) : child);
export const rowsChecksum = (rows: Row[]) => createHash('sha256').update(rows.map(canonical).sort().join('\n')).digest('hex');

export async function snapshot(db: Database): Promise<Snapshot> {
  return db.transaction(async tx => {
    await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const tables = await tx.prepare("SELECT tablename FROM pg_tables WHERE schemaname=current_schema()").all();
    for (const row of tables) if (!BACKUP_TABLES.includes(String(row.tablename) as typeof BACKUP_TABLES[number])) throw new Error('Unknown table; update backup support before proceeding.');
    const result: Snapshot = { version: 1, createdAt: new Date().toISOString(), tables: {}, checksums: {} };
    for (const table of BACKUP_TABLES) {
      result.tables[table] = await tx.prepare(`SELECT * FROM "${table}"`).all();
      result.checksums[table] = rowsChecksum(result.tables[table]);
    }
    return result;
  });
}

export function encryptBackup(value: Snapshot, key: Buffer): Buffer {
  if (key.length !== 32) throw new Error('Backup key must be 32 bytes.');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from('NEXZO1'), nonce, cipher.getAuthTag(), encrypted]);
}
export function decryptBackup(value: Buffer, key: Buffer): Snapshot {
  if (value.subarray(0, 6).toString() !== 'NEXZO1') throw new Error('Unknown backup format.');
  const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(6, 18));
  decipher.setAuthTag(value.subarray(18, 34));
  const result = JSON.parse(Buffer.concat([decipher.update(value.subarray(34)), decipher.final()]).toString('utf8')) as Snapshot;
  if (result.version !== 1) throw new Error('Unsupported backup version.');
  for (const table of BACKUP_TABLES) if (!Array.isArray(result.tables[table]) || rowsChecksum(result.tables[table]) !== result.checksums[table]) throw new Error('Backup integrity check failed.');
  return result;
}

/** Restore only into an empty local database; never overwrite production or an existing local account. */
export async function restoreSnapshot(db: Database, value: Snapshot) {
  const address = await db.prepare('SELECT host(inet_server_addr()) AS address').get();
  if (!['127.0.0.1', '::1'].includes(String(address?.address))) throw new Error('Restore verification requires an isolated loopback PostgreSQL server.');
  await migrate(db);
  await db.transaction(async tx => {
    for (const table of BACKUP_TABLES) {
      if (table === 'schema_migrations') continue;
      const count = await tx.prepare(`SELECT count(*) AS count FROM "${table}"`).get();
      if (Number(count?.count) !== 0) throw new Error('Restore target is not empty; refusing to overwrite data.');
    }
    const migrations = await tx.prepare('SELECT name,checksum FROM schema_migrations').all();
    const saved = value.tables.schema_migrations;
    if (saved.length !== migrations.length || migrations.some(m => !saved.some(s => s.name === m.name && s.checksum === m.checksum))) throw new Error('Backup schema differs from this checkout. Use the matching application revision.');
    await tx.exec('DELETE FROM schema_migrations');
    for (const table of BACKUP_TABLES) {
      const columns = await tx.prepare("SELECT column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? ORDER BY ordinal_position").all(table);
      const names = columns.map(c => String(c.column_name));
      for (const row of value.tables[table]) {
        if (Object.keys(row).length !== names.length || names.some(name => !(name in row))) throw new Error('Backup columns differ from target schema.');
        const fields = columns.map(c => c.data_type === 'jsonb' && row[String(c.column_name)] !== null ? JSON.stringify(row[String(c.column_name)]) : row[String(c.column_name)]);
        await tx.prepare(`INSERT INTO "${table}" (${names.map(n => '"' + n + '"').join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(...fields);
      }
      if (names.includes('id')) {
        await tx.prepare(`SELECT setval(pg_get_serial_sequence(?, 'id'), COALESCE((SELECT MAX(id) FROM "${table}"),1), EXISTS(SELECT 1 FROM "${table}")) WHERE pg_get_serial_sequence(?, 'id') IS NOT NULL`).get(table, table);
      }
      const restored = await tx.prepare(`SELECT * FROM "${table}"`).all();
      if (rowsChecksum(restored) !== value.checksums[table]) throw new Error(`Restore data mismatch in ${table}.`);
    }
  });
}
