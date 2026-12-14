// Una base LOCAL vacía y read-only demuestra que publicar no ejecuta migraciones.
// El archivo histórico sintético debe permanecer intacto salvo opt-in explícito.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import pg from 'pg';

const conexion = process.env.DATABASE_URL;
if (!conexion || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(conexion).hostname)) {
  throw new Error('Se exige DATABASE_URL local con base sintética vacía.');
}
const pool = new pg.Pool({ connectionString: conexion, options: '-c default_transaction_read_only=on' });
const contar = async () => Number((await pool.query("SELECT count(*) AS n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n);
assert.equal(await contar(), 0, 'Usa una base LOCAL vacía, no una base con datos.');
const raiz = await fs.mkdtemp(path.join(os.tmpdir(), 'alzalavoz-startup-'));
try {
  for (const bandera of [undefined, '0', '1']) {
    const carpeta = path.join(raiz, String(bandera));
    await fs.mkdir(carpeta);
    const original = path.join(carpeta, 'evidencia-sintetica');
    const contenido = Buffer.from('Archivo histórico de prueba sin datos reales');
    await fs.writeFile(original, contenido);
    const env = { ...process.env, DATABASE_SSL: 'off', PGOPTIONS: '-c default_transaction_read_only=on',
      ALZALAVOZ_MASTER_KEY: crypto.randomBytes(24).toString('hex'),
      ALZALAVOZ_CLAVE_CIFRADO: crypto.randomBytes(32).toString('hex'),
      MIGRACIONES_ACTIVAS: '0', ESCALADO_ACTIVO: '0', PORT: '0', UPLOADS_DIR: carpeta };
    delete env.CIFRAR_EVIDENCIAS_ANTIGUAS;
    if (bandera !== undefined) env.CIFRAR_EVIDENCIAS_ANTIGUAS = bandera;
    const hijo = spawn(process.execPath, ['server/index.js'], { cwd: new URL('..', import.meta.url), env, stdio: ['ignore', 'pipe', 'pipe'] });
    let salida = '';
    const salidaProceso = once(hijo, 'exit');
    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timeout de arranque')), 10000);
        hijo.stdout.on('data', datos => { salida += datos; if (salida.includes('AlzaLaVoz escuchando')) { clearTimeout(timeout); resolve(); } });
        hijo.once('exit', () => { clearTimeout(timeout); reject(new Error('El servidor terminó sin arrancar')); });
      });
      if (bandera === '1') {
        assert.equal((await fs.readdir(carpeta)).includes('evidencia-sintetica'), false);
        assert.equal((await fs.stat(original + '.enc')).isFile(), true);
      } else {
        assert.deepEqual(await fs.readdir(carpeta), ['evidencia-sintetica']);
        assert.deepEqual(await fs.readFile(original), contenido);
      }
      assert.equal(await contar(), 0, 'El arranque no crea tablas.');
    } finally {
      hijo.kill('SIGTERM');
      await salidaProceso;
    }
  }
  console.log('ARRANQUE SEGURO: sin tablas ni cambios en evidencias por defecto/0; mantenimiento solo con 1 explícito');
} finally {
  await pool.end();
  await fs.rm(raiz, { recursive: true, force: true });
}
