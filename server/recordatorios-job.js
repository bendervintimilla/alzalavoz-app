// Un Job no arranca HTTP, migraciones ni temporizadores.
import pg from 'pg';
import { barrerConExclusion } from './escalado-core.js';

const aplicar = process.env.RECORDATORIOS_APLICAR === '1';
let pool;
try {
  if (aplicar) {
    // Estas confirmaciones requieren evidencia del operador; no sustituyen el
    // cese real de consumidores anteriores y no se activan en el ensayo.
    if (process.env.RELEVO_RAILWAY_CONFIRMADO !== '1' || process.env.ESCALADO_ACTIVO !== '0') {
      throw new Error('RELEVO_NO_CONFIRMADO');
    }
    process.env.DB_CONN_TIMEOUT_MS ||= '20000';
    process.env.DB_POOL_MAX ||= '1';
    const db = await import('./db.js');
    pool = db.pool;
    const { barrerAlertas } = await import('./escalado.js');
    console.log(JSON.stringify(await barrerAlertas()));
  } else {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: false, max: 1, connectionTimeoutMillis: 20000,
      options: '-c default_transaction_read_only=on -c statement_timeout=15000'
    });
    console.log(JSON.stringify(await barrerConExclusion(pool)));
  }
} catch (e) {
  const codigo = e && typeof e.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(e.code) ? e.code : 'RECORDATORIOS_FALLO';
  console.error(JSON.stringify({ error: codigo, aplicar }));
  process.exitCode = 1;
} finally {
  if (pool) await pool.end();
}
