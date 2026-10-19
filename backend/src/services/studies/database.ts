import { Pool, PoolClient } from 'pg';
import { EditorialError, requireCondition } from './contracts';

export const LOCAL_PROJECT = 'nofluxo-studies-local-20261012';
export function localPool(connectionString: string): Pool {
  let url: URL;
  try { url = new URL(connectionString); } catch { throw new EditorialError('LOCAL_DATABASE_REQUIRED'); }
  requireCondition(url.protocol==='postgresql:' || url.protocol==='postgres:', 'LOCAL_DATABASE_REQUIRED');
  requireCondition(['localhost','127.0.0.1'].includes(url.hostname) && url.port==='58422'
    && url.pathname==='/postgres' && !url.search, 'LOCAL_DATABASE_REQUIRED');
  return new Pool({connectionString, max: 4, ssl: false, connectionTimeoutMillis: 5000,
    application_name: 'nofluxo-study-editorial', statement_timeout: 30000,
    idle_in_transaction_session_timeout: 30000});
}
export async function verifyTarget(client: PoolClient): Promise<void> {
  const result = await client.query('SELECT environment,project_id FROM study.editorial_runtime WHERE singleton');
  requireCondition(result.rows.length===1 && result.rows[0].environment==='local'
    && result.rows[0].project_id===LOCAL_PROJECT, 'UNENROLLED_LOCAL_DATABASE');
}
export async function transaction<T>(pool: Pool, action: (client: PoolClient)=>Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await verifyTarget(client);
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL study.environment='local'");
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
