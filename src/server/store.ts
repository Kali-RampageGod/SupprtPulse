import pg from 'pg';

let pool: pg.Pool | null = null;
let pending: Promise<void> = Promise.resolve();

function getPool(): pg.Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not set. Add it to your .env file.');
    }
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    pool.on('error', (err) => console.error('PostgreSQL connection error:', err));
  }
  return pool;
}

export async function readState<T>(): Promise<T | null> {
  await getPool().query(
    `CREATE TABLE IF NOT EXISTS app_state (
      id integer PRIMARY KEY CHECK (id = 1),
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`
  );
  const result = await getPool().query('SELECT data FROM app_state WHERE id = 1');
  return (result.rows[0]?.data as T) ?? null;
}

export function writeState(state: unknown): Promise<void> {
  const snapshot = JSON.stringify(state, (_key, value) =>
    typeof value === 'string' ? value.replaceAll('\u0000', '') : value
  );
  pending = pending.then(async () => {
    try {
      await getPool().query(
        `INSERT INTO app_state (id, data) VALUES (1, $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [snapshot]
      );
    } catch (err) {
      console.error('Failed to persist database:', err);
    }
  });
  return pending;
}
