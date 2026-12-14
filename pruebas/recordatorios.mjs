// Integración sobre una BD local vacía y propia, nunca producción.
import assert from 'node:assert/strict';
import pg from 'pg';
import { barrerConExclusion } from '../server/escalado-core.js';
const url = process.env.DATABASE_URL;
if (!url || !/^postgres:\/\/postgres@127\.0\.0\.1:16583\/bza3b_recordatorios_ensayo$/.test(url)) throw Error('SOLO_ENSAYO_LOCAL');
const pool = new pg.Pool({ connectionString: url, max: 4 });
try {
  await pool.query(`CREATE TABLE alertas (id text PRIMARY KEY, tipo text, severidad text, recordatorios int, colegio_id text, creado_en timestamptz, atendida boolean);
    INSERT INTO alertas VALUES ('pendiente', 'crisis', 'alta', 0, 'sintetico', now()-interval '1 day', false),
    ('reciente', 'baja', 'baja', 0, 'sintetico', now(), false),
    ('atendida', 'crisis', 'alta', 0, 'sintetico', now()-interval '1 day', true),
    ('tope', 'crisis', 'alta', 4, 'sintetico', now()-interval '1 day', false)`);
  const before = (await pool.query('SELECT * FROM alertas ORDER BY id')).rows;
  assert.deepEqual(await barrerConExclusion(pool), { simulado: true, colegios: 1, alertas: 1 });
  assert.deepEqual((await pool.query('SELECT * FROM alertas ORDER BY id')).rows, before);
  console.log('OK: simulación sin envíos ni escrituras');
  let release, started;
  const blocked = new Promise(r => { release = r; });
  const entered = new Promise(r => { started = r; });
  let sends = 0;
  const first = barrerConExclusion(pool, { simular: false, push: async () => { sends++; started(); await blocked; }, whatsapp: async () => {} });
  await entered;
  assert.deepEqual(await barrerConExclusion(pool, { simular: false, push: async () => { sends++; }, whatsapp: async () => {} }), { omitido: 'otro-ejecutor' });
  release(); await first;
  assert.equal(sends, 1);
  const rows = (await pool.query('SELECT id,recordatorios FROM alertas ORDER BY id')).rows;
  assert.deepEqual(rows, [{id:'atendida',recordatorios:0},{id:'pendiente',recordatorios:1},{id:'reciente',recordatorios:0},{id:'tope',recordatorios:4}]);
  console.log('OK: dos ejecutores simultáneos, un envío y un incremento');
  await assert.rejects(barrerConExclusion(pool, {simular:false}), /NOTIFICADORES_REQUERIDOS/);
  const r = await barrerConExclusion(pool);
  assert.equal(r.simulado, true);
  console.log('OK: exclusión liberada tras error');
  const ro = new pg.Pool({ connectionString: url, options: '-c default_transaction_read_only=on' });
  try { assert.equal((await barrerConExclusion(ro)).simulado, true); }
  finally { await ro.end(); }
  console.log('OK: simulación compatible con conexión read_only=on');
} finally { await pool.end(); }
