// Colegios (tenants): cada colegio tiene dos códigos de invitación —
// uno para alumnos y otro para adultos. Todo dato queda aislado por colegio.
import crypto from 'node:crypto';
import { pool } from './db.js';

const PAISES = ['ec', 'mx', 'us'];

// Códigos legibles y dictables por teléfono: sin 0/O ni 1/I/L.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function codigo(prefijo) {
  let c = '';
  for (let i = 0; i < 6; i++) c += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return `${prefijo}-${c.slice(0, 3)}-${c.slice(3)}`;
}

export async function crearColegio({ nombre, pais }) {
  if (!nombre?.trim()) throw new Error('Nombre del colegio obligatorio');
  if (!PAISES.includes(pais)) throw new Error(`País debe ser uno de: ${PAISES.join(', ')}`);
  const id = crypto.randomBytes(8).toString('hex');
  const codAlumnos = codigo('ALZA');
  const codAdultos = codigo('GUIA');
  await pool.query(
    `INSERT INTO colegios (id, nombre, pais, codigo_alumnos, codigo_adultos) VALUES ($1,$2,$3,$4,$5)`,
    [id, nombre.trim(), pais, codAlumnos, codAdultos]
  );
  return { id, nombre: nombre.trim(), pais, codigoAlumnos: codAlumnos, codigoAdultos: codAdultos };
}

export async function colegioPorCodigoAlumnos(cod) {
  const r = await pool.query(`SELECT * FROM colegios WHERE codigo_alumnos = $1`, [String(cod || '').toUpperCase().trim()]);
  return r.rows[0] || null;
}

export async function colegioPorCodigoAdultos(cod) {
  const r = await pool.query(`SELECT * FROM colegios WHERE codigo_adultos = $1`, [String(cod || '').toUpperCase().trim()]);
  return r.rows[0] || null;
}
