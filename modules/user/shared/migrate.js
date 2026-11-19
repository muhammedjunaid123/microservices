import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// Named lock; only one process at a time may run migrations.
const LOCK_NAME = 'modular-monolith:migrations';
const LOCK_TIMEOUT_SECONDS = 60;

// Splits a .sql file into statements (one per `;` at the end of a line).
const statements = (sql) =>
  sql
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);

// Applies each module's *.sql files once, in order.
// Every module owns its own migrations folder, which keeps its tables private to it.
// Note: MySQL commits DDL implicitly, so a failed migration can leave earlier statements of
// that file applied. Keep each migration file small and fix forward.
export async function runMigrations(pool, sources, logger) {
  const client = await pool.connect();
  try {
    const { rows: [lock] } = await client.query('SELECT GET_LOCK(?, ?) AS acquired', [LOCK_NAME, LOCK_TIMEOUT_SECONDS]);
    if (lock.acquired !== 1) throw new Error('Could not acquire the migration lock');

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id varchar(255) PRIMARY KEY,
        applied_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
      )`);
    const { rows } = await client.query('SELECT id FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.id));

    for (const { module, dir } of sources) {
      const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
      for (const file of files) {
        const id = `${module}/${file}`;
        if (applied.has(id)) continue;
        const sql = await readFile(path.join(dir, file), 'utf8');
        try {
          for (const statement of statements(sql)) await client.query(statement);
          await client.query('INSERT INTO schema_migrations (id) VALUES (?)', [id]);
          logger.info({ migration: id }, 'migration applied');
        } catch (err) {
          throw new Error(`Migration ${id} failed: ${err.message}`, { cause: err });
        }
      }
    }
  } finally {
    await client.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => {});
    client.release();
  }
}
