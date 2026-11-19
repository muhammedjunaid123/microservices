import mysql from 'mysql2/promise';

// mysql2 returns [rows, fields] for SELECTs and [ResultSetHeader, ...] for writes.
// Normalise both to { rows, rowCount } so repositories don't care which one they got.
function toResult([result]) {
  return Array.isArray(result)
    ? { rows: result, rowCount: result.length }
    : { rows: [], rowCount: result.affectedRows };
}

const wrap = (conn) => ({ query: (sql, params) => conn.query(sql, params).then(toResult) });

export function createPool(config, logger) {
  const pool = mysql.createPool({
    uri: config.DATABASE_URL,
    connectionLimit: config.DATABASE_POOL_MAX,
    maxIdle: config.DATABASE_POOL_MAX,
    idleTimeout: 30_000,
    connectTimeout: 5_000,
    timezone: 'Z', // JS Dates are written and read as UTC
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: true, ca: config.DATABASE_SSL_CA } : undefined,
  });

  // Every connection works in UTC (NOW(), CURRENT_TIMESTAMP) and caps SELECT run time.
  // Queued before the connection is handed out, so it always runs first.
  pool.pool.on('connection', (conn) => {
    conn.query(
      `SET time_zone = '+00:00', SESSION max_execution_time = ${Number(config.DATABASE_STATEMENT_TIMEOUT_MS)}`,
      (err) => err && logger.error({ err }, 'database session setup failed'),
    );
  });

  return {
    ...wrap(pool),
    // A dedicated connection, for transactions and locks. Must be released.
    async connect() {
      const conn = await pool.getConnection();
      return { ...wrap(conn), release: () => conn.release() };
    },
    end: () => pool.end(),
  };
}

// Runs fn inside a transaction. fn receives a client and must use it for every query.
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('START TRANSACTION');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
