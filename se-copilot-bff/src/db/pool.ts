import { Pool, PoolConfig, QueryResult, QueryResultRow } from 'pg';
import { config } from '../config';

/**
 * Shared PostgreSQL connection pool. Repositories depend on the
 * `Queryable` interface (below) rather than this concrete pool so they
 * remain unit-testable without a live database (DI/testability policy).
 */
export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}

const poolConfig: PoolConfig = {
  connectionString: config.db.connectionString,
};

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool(poolConfig);
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
