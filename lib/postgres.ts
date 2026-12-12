import pg, { type PoolClient, type PoolConfig } from 'pg';

// Epoch milliseconds and COUNT(*) fit in JavaScript's exact integer range.
const types = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (oid === 20 && format !== 'binary')
      return (value: string) => {
        const number = Number(value);
        if (!Number.isSafeInteger(number)) throw new Error('PostgreSQL integer exceeds JavaScript safe range.');
        return number;
      };
    return pg.types.getTypeParser(oid, format);
  },
};

/** Convert positional parameters, leaving quoted SQL literals untouched. */
export function parameters(sql: string) {
  let index = 0;
  return sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?/g, (token) => (token === '?' ? `$${++index}` : token));
}

export class Database {
  private readonly pool: pg.Pool;
  private readonly client?: PoolClient;
  constructor(pool: pg.Pool, client?: PoolClient) {
    this.pool = pool;
    this.client = client;
  }
  async query(sql: string, values: unknown[] = []) {
    return (this.client ?? this.pool).query(parameters(sql), values);
  }
  prepare(sql: string) {
    return {
      get: async (...values: unknown[]) => (await this.query(sql, values)).rows[0] as Record<string, unknown> | undefined,
      all: async (...values: unknown[]) => (await this.query(sql, values)).rows as Record<string, unknown>[],
      run: async (...values: unknown[]) => {
        const returning =
          /^\s*INSERT INTO (restaurants|reservations)\b/i.test(sql) && !/\bRETURNING\b/i.test(sql)
            ? sql.replace(/;\s*$/, '') + ' RETURNING id'
            : sql;
        const result = await this.query(returning, values);
        return { changes: result.rowCount ?? 0, lastInsertRowid: result.rows[0]?.id as number | undefined };
      },
    };
  }
  async exec(sql: string) {
    await this.query(sql);
  }
  /** All statements in a transaction use one checked-out connection.
   * Restaurant row locks serialize bookings, staff moves, blocks and setup changes across instances. */
  async transaction<T>(work: (db: Database) => Promise<T>, restaurantId?: number): Promise<T> {
    if (this.client) return work(this);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '10s'");
      if (restaurantId !== undefined) await client.query('SELECT id FROM restaurants WHERE id=$1 FOR UPDATE', [restaurantId]);
      const result = await work(new Database(this.pool, client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  async close() {
    if (!this.client) await this.pool.end();
  }
}

export function connect(url = process.env.DATABASE_URL, options: PoolConfig = {}) {
  if (!url || !/^postgres(?:ql)?:\/\//.test(url))
    throw new Error('Configure DATABASE_URL with a PostgreSQL connection URL before starting the app.');
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, types, ...options });
  pool.on('error', () => console.error('Idle PostgreSQL connection failed. Check database availability.'));
  return new Database(pool);
}
const globalDatabase = globalThis as typeof globalThis & { nexzoDatabase?: Database };
export function database() {
  return (globalDatabase.nexzoDatabase ??= connect());
}
