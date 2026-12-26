import pg from 'pg';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    token_hash TEXT NOT NULL,
    item TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    contact TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL,
    account TEXT NOT NULL,
    amount_bdt INTEGER NOT NULL CHECK (amount_bdt > 0),
    amount_due TEXT NOT NULL,
    reference TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
  )`,
  // One transaction ID can only be claimed once (unless the earlier claim was rejected).
  `CREATE UNIQUE INDEX IF NOT EXISTS orders_reference_once ON orders (lower(reference)) WHERE status <> 'rejected'`,
  `CREATE TABLE IF NOT EXISTS methods (
    id TEXT PRIMARY KEY, account TEXT NOT NULL DEFAULT '', enabled BOOLEAN NOT NULL DEFAULT false, rate DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS audit (id SERIAL PRIMARY KEY, action TEXT NOT NULL, detail TEXT NOT NULL, ip TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
];

export async function openDb(): Promise<Db> {
  let db: Db;
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    pool.on('error', (e) => console.error('Database connection error:', e.message));
    db = { query: (sql, params) => pool.query(sql, params) as any, close: () => pool.end() };
  } else {
    if (process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required in production.');
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite(process.env.PGLITE_DIR);
    db = { query: (sql, params) => lite.query(sql, params as any[]) as any, close: () => lite.close() };
  }
  for (const statement of SCHEMA) await db.query(statement);
  return db;
}
