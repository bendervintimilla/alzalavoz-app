// Autenticación: chicos (alias + PIN anónimo) y adultos (email + contraseña).
// PINs y contraseñas con scrypt. Las sesiones viven en Postgres (ver db.js):
// en memoria, cada despliegue cerraba la sesión de todos.
import crypto from 'node:crypto';
import { pool } from './db.js';

const DURACION_HORAS = 12;

// El token viaja al cliente en claro, pero en la base solo se guarda su hash.
// Si alguien se lleva la base, no se lleva sesiones utilizables.
const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');

export function hashPin(pin, sal) {
  return crypto.scryptSync(String(pin), sal, 32).toString('hex');
}

export function nuevaSal() {
  return crypto.randomBytes(16).toString('hex');
}

// Comparación en tiempo constante para no filtrar información por timing.
export function pinCoincide(pin, sal, hashGuardado) {
  const h = hashPin(pin, sal);
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hashGuardado));
}

// Cuando el alias no existe hay que gastar el MISMO tiempo que si existiera.
// Sin esto, responder en 1 ms en vez de 36 revela que ese apodo tiene cuenta en
// AlzaLaVoz: una sola petición basta, y con eso un acosador confirma que su
// víctima está usando la app.
const SAL_FANTASMA = crypto.randomBytes(16).toString('hex');
export function gastarTiempoComoSiExistiera(pin) {
  hashPin(pin ?? '', SAL_FANTASMA);
}

async function guardarSesion(tipo, datos) {
  const token = crypto.randomBytes(24).toString('hex');
  await pool.query(
    `INSERT INTO sesiones (token_hash, tipo, datos) VALUES ($1,$2,$3)`,
    [hashToken(token), tipo, JSON.stringify(datos)]
  );
  return token;
}

export function crearSesionChico({ usuarioId, colegioId, camuflaje = false }) {
  return guardarSesion('chico', { usuarioId, colegioId, camuflaje });
}

export function crearSesionAdulto({ adultoId, colegioId, rol }) {
  return guardarSesion('adulto', { adultoId, colegioId, rol });
}

export async function sesionDe(req, tipo) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT datos FROM sesiones
      WHERE token_hash = $1 AND tipo = $2 AND creado_en > now() - ($3 || ' hours')::interval`,
    [hashToken(token), tipo, String(DURACION_HORAS)]
  );
  if (!rows.length) return null;
  return { tipo, ...rows[0].datos };
}

export async function cerrarSesionesCaducadas() {
  const r = await pool.query(
    `DELETE FROM sesiones WHERE creado_en < now() - ($1 || ' hours')::interval`,
    [String(DURACION_HORAS)]
  );
  return r.rowCount;
}

// Las sesiones caducadas se barren cada media hora para que la tabla no crezca.
setInterval(() => {
  cerrarSesionesCaducadas().catch(e => console.error('[sesiones]', e.message));
}, 30 * 60 * 1000).unref();

// ---------- Límite de intentos ----------
// Doble llave a propósito. Bloquear SOLO por alias permitiría que un acosador
// que conoce el alias de su víctima la deje encerrada fuera de la app a base de
// PINs errados — silenciar a quien denuncia es justo lo que hay que impedir.
// Por eso el bloqueo corto es por (credencial + IP): el atacante se bloquea a
// sí mismo y la víctima entra desde su propio teléfono. El contador global por
// credencial existe igual, pero con un umbral mucho más alto, para acotar un
// ataque distribuido sin convertirse en un arma de bloqueo.
const porOrigen = new Map();      // "credencial|ip" -> { fallos, bloqueadoHasta }
const porCredencial = new Map();  // "credencial"    -> { fallos, ventanaHasta }

// Sondeo de alias: probar MUCHOS alias distintos desde una IP. El bloqueo por
// credencial+IP no lo detecta, porque cada alias nuevo empieza de cero.
//
// Lo que separa a un colegio de un atacante NO es cuántos fallan ni cuántos
// alias distintos hay —un curso entero equivocándose de PIN son 50 alias
// distintos, igual que un sondeo—. Lo que los separa es que el niño se equivoca
// con un alias que EXISTE (el suyo), y quien sondea prueba alias que no
// existen, porque justo eso es lo que quiere averiguar.
// Así que solo cuentan los alias INEXISTENTES: un alumno legítimo nunca teclea
// veinticinco apodos que no son de nadie.
const porIpSola = new Map(); // ip -> { inexistentes:Set, ventanaHasta }
const MAX_ALIAS_INEXISTENTES_HORA = 25;

const MAX_POR_ORIGEN = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
const MAX_GLOBAL = 50;
const VENTANA_GLOBAL_MS = 60 * 60 * 1000;

setInterval(() => {
  const ahora = Date.now();
  for (const [k, r] of porOrigen) if (r.bloqueadoHasta < ahora) porOrigen.delete(k);
  for (const [k, r] of porCredencial) if (r.ventanaHasta < ahora) porCredencial.delete(k);
  for (const [k, r] of porIpSola) if (r.ventanaHasta < ahora) porIpSola.delete(k);
}, 30 * 60 * 1000).unref();

// Detecta sondeo, pero NO se usa para bloquear el login. Bloquear por IP
// dejaría fuera a TODO el colegio —que sale por una sola IP— en cuanto un
// acosador se pusiera a sondear desde el wifi del propio colegio: la víctima se
// quedaría sin poder denunciar por culpa de su acosador. Y el oráculo que esto
// venía a tapar ya está cerrado por el tiempo constante del login.
// Sirve para AVISAR al colegio: alguien está buscando quién tiene cuenta.
export function ipSondeando(ip) {
  const r = porIpSola.get(ip);
  return Boolean(r && r.ventanaHasta > Date.now() && r.inexistentes.size >= MAX_ALIAS_INEXISTENTES_HORA);
}

export function credencialBloqueada(credencial, ip) {
  const ahora = Date.now();
  const o = porOrigen.get(`${credencial}|${ip}`);
  if (o && o.bloqueadoHasta > ahora) return true;
  const g = porCredencial.get(credencial);
  return Boolean(g && g.ventanaHasta > ahora && g.fallos >= MAX_GLOBAL);
}

// Devuelve true cuando la credencial acaba de cruzar el umbral global: quien
// llama puede avisar al colegio de que esa cuenta está siendo atacada.
// `existe` = si la credencial corresponde a una cuenta real. Solo los fallos
// contra cuentas INEXISTENTES cuentan como sondeo.
export function registrarFallo(credencial, ip, existe = true) {
  const ahora = Date.now();
  if (!existe) {
    let ipr = porIpSola.get(ip);
    if (!ipr || ipr.ventanaHasta < ahora) ipr = { inexistentes: new Set(), ventanaHasta: ahora + VENTANA_GLOBAL_MS };
    ipr.inexistentes.add(credencial);
    porIpSola.set(ip, ipr);
  }

  const clave = `${credencial}|${ip}`;
  const o = porOrigen.get(clave) || { fallos: 0, bloqueadoHasta: 0 };
  o.fallos += 1;
  if (o.fallos >= MAX_POR_ORIGEN) o.bloqueadoHasta = ahora + BLOQUEO_MS;
  porOrigen.set(clave, o);

  let g = porCredencial.get(credencial);
  if (!g || g.ventanaHasta < ahora) g = { fallos: 0, ventanaHasta: ahora + VENTANA_GLOBAL_MS };
  g.fallos += 1;
  porCredencial.set(credencial, g);
  return g.fallos === MAX_GLOBAL;
}

export function limpiarFallos(credencial, ip) {
  porOrigen.delete(`${credencial}|${ip}`);
  porCredencial.delete(credencial);
}
