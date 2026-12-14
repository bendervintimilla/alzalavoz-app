// AlzaLaVoz — servidor multi-colegio sobre Postgres
// Denuncias anónimas de bullying con evidencias, PIN de coacción con sesión
// señuelo, triaje de crisis, panel de adultos por colegio y Web Push.
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  pool, migrar, cifrar, descifrar, limpiarTexto,
  cifrarArchivo, descifrarArchivo
} from './db.js';
import { crearColegio, colegioPorCodigoAlumnos, colegioPorCodigoAdultos } from './tenants.js';
import {
  hashPin, nuevaSal, pinCoincide,
  crearSesionChico, crearSesionAdulto, sesionDe,
  credencialBloqueada, registrarFallo, limpiarFallos, ipSondeando,
  gastarTiempoComoSiExistiera
} from './auth.js';
import { clasificarDenuncia, evaluarCheckin } from './triage.js';
import { pushActivo, clavePublica, notificarColegio, endpointPushValido } from './push.js';
import { whatsappActivo, notificarWhatsapp, normalizarTelefono } from './whatsapp.js';
import { arrancarEscalado, barrerAlertas } from './escalado.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(__dirname, '..');
const PORT = process.env.PORT || 4173;
const UPLOADS = process.env.UPLOADS_DIR || path.join(RAIZ, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

// Clave maestra: solo para crear colegios (operación nuestra, no de usuarios).
const MASTER_KEY = process.env.ALZALAVOZ_MASTER_KEY;
if (!MASTER_KEY) throw new Error('Falta ALZALAVOZ_MASTER_KEY. Genera una con: openssl rand -hex 24');

// Recursos de crisis por país (config/recursos/<pais>.json)
const RECURSOS = {};
for (const archivo of fs.readdirSync(path.join(RAIZ, 'config', 'recursos'))) {
  if (archivo.endsWith('.json')) {
    RECURSOS[archivo.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(RAIZ, 'config', 'recursos', archivo), 'utf8'));
  }
}

const subida = multer({
  dest: UPLOADS,
  limits: { fileSize: 25 * 1024 * 1024, files: 6 }
});

const app = express();
// Confiar en las cabeceras del proxy es una DECISIÓN DE DESPLIEGUE, no algo
// que se pueda dar por hecho: si no hay un proxy delante que las reescriba,
// cualquiera manda su propia X-Forwarded-For y se salta todos los límites
// rotando un valor inventado. Por eso va apagado salvo que se active a mano
// (CONFIAR_PROXY=1), que es como corre en Railway.
const CONFIAR_PROXY = process.env.CONFIAR_PROXY === '1';
app.set('trust proxy', CONFIAR_PROXY);
app.disable('x-powered-by');

// Cabeceras de seguridad. La CSP no lleva 'unsafe-inline' en script-src: por eso
// no hay ni un onclick en el HTML, todo se engancha con addEventListener.
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), interest-cohort=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(RAIZ, 'public')));

// ---------- Helpers ----------
const id = () => crypto.randomBytes(8).toString('hex');
const ahora = () => new Date().toISOString();

// IP real del cliente, de la que dependen TODOS los frenos anti fuerza bruta.
// `req.ip` de Express no sirve tras el proxy de Railway: medido en producción,
// daba cuatro valores distintos en seis peticiones del mismo equipo, así que
// los contadores no acumulaban y no protegían de nada — sin ningún síntoma.
// La primera entrada de X-Forwarded-For sí es el cliente original, pero solo
// vale cuando hay un proxy de confianza delante que la reescriba (verificado
// en Railway: descarta la cabecera que manda el cliente). Sin ese proxy se usa
// la conexión TCP, que no se puede falsificar con una cabecera.
function clienteIp(req) {
  if (CONFIAR_PROXY) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return req.socket?.remoteAddress || 'desconocida';
}

// Express 4 NO captura los rechazos de un handler async: sin esta envoltura, un
// error de Postgres (basta un byte NUL en cualquier campo) deja la petición
// colgada y tumba el proceso entero — todos los colegios sin servicio.
const ruta = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const requiereChico = ruta(async (req, res, next) => {
  const s = await sesionDe(req, 'chico');
  if (!s) return res.status(401).json({ error: 'Sesión inválida' });
  req.sesion = s;
  next();
});

const requiereAdulto = ruta(async (req, res, next) => {
  const s = await sesionDe(req, 'adulto');
  if (!s) return res.status(401).json({ error: 'Sesión inválida' });
  req.adulto = s;
  next();
});

// El código de adultos del colegio circula entre decenas de familias. Con él,
// un padre cualquiera podía leer lo que había contado CADA niño del colegio:
// el secreto de una niña, en manos del padre de su compañero de curso. Quien
// atiende casos es el DECE y el equipo docente; una familia no.
const requierePersonal = ruta(async (req, res, next) => {
  const s = await sesionDe(req, 'adulto');
  if (!s) return res.status(401).json({ error: 'Sesión inválida' });
  if (s.rol === 'padre') {
    return res.status(403).json({ error: 'Las familias no tienen acceso a los casos de otros alumnos.' });
  }
  req.adulto = s;
  next();
});

function requiereMaster(req, res, next) {
  const recibido = Buffer.from(String(req.headers['x-master-key'] || ''));
  const esperado = Buffer.from(MASTER_KEY);
  const ok = recibido.length === esperado.length && crypto.timingSafeEqual(recibido, esperado);
  if (!ok) return res.status(401).json({ error: 'No autorizado' });
  next();
}

// Freno por IP para los endpoints que crean cuentas.
// Ojo con el umbral: un aula entera se registra a la vez, el día de la charla,
// detrás de UNA sola IP pública del colegio. Un límite bajo no para a un bot:
// deja fuera a treinta niños el día del lanzamiento. Por eso se separa en dos:
// quien trae un código de colegio válido es legítimo y tiene margen de sobra;
// quien no lo trae está probando códigos y se corta enseguida.
// Para no repetir la misma alerta de sondeo cada minuto.
const avisadoSondeo = new Set();
setInterval(() => avisadoSondeo.clear(), 60 * 60 * 1000).unref();

const intentosPorIp = new Map(); // ip -> { validos, invalidos }
const MAX_VALIDOS_HORA = 300;    // ~10 aulas por hora desde la misma IP
const MAX_INVALIDOS_HORA = 10;   // probar códigos a ciegas se corta rápido
setInterval(() => intentosPorIp.clear(), 60 * 60 * 1000).unref();

// Devuelve true si hay que cortar. `valido` = traía un código de colegio real.
function excedeRegistros(ip, valido) {
  const r = intentosPorIp.get(ip) || { validos: 0, invalidos: 0 };
  if (valido) r.validos += 1; else r.invalidos += 1;
  intentosPorIp.set(ip, r);
  return valido ? r.validos > MAX_VALIDOS_HORA : r.invalidos > MAX_INVALIDOS_HORA;
}

// Aviso de que alguien está probando apodos. Va aparte y en segundo plano.
async function avisarSondeo(codigoColegio) {
  const c = await colegioPorCodigoAlumnos(codigoColegio);
  if (!c) return;
  await crearAlerta(c.id, null, 'sondeo',
    'Alguien está probando apodos desde la red del colegio para averiguar quién tiene cuenta.',
    { severidad: 'alta' });
}

async function crearAlerta(colegioId, usuarioId, tipo, detalle, { severidad = 'media', denunciaId = null, soloDece = false } = {}) {
  await pool.query(
    `INSERT INTO alertas (id, colegio_id, usuario_id, tipo, detalle_cif, severidad, denuncia_id, solo_dece)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id(), colegioId, usuarioId, tipo, cifrar(detalle), severidad, denunciaId, soloDece]
  );
  const TITULOS = {
    coaccion: '🚨 PIN de emergencia usado',
    crisis: '🚨 Posible crisis de un alumno',
    'animo-bajo': 'Alumno con ánimo bajo',
    'cuenta-atacada': '⚠️ Intentos de entrar a la cuenta de un alumno',
    sondeo: '⚠️ Alguien busca quién tiene cuenta',
    denuncia: 'Nuevo caso por atender'
  };
  // Ni el push ni el WhatsApp pueden tumbar la petición del chico: si el aviso
  // falla, la denuncia YA está guardada y el panel la muestra igual.
  notificarColegio(colegioId, {
    titulo: TITULOS[tipo] || 'Alerta',
    cuerpo: 'Abre el panel de AlzaLaVoz para atenderla.'
  }).catch(() => {});
  notificarWhatsapp(colegioId).catch(() => {});
}

// Un niño en crisis a las 2 de la mañana no puede llamar al 171: en Ecuador esa
// línea cierra a las 20:00 (verificado en salud.gob.ec). Mostrarle un número
// cerrado es peor que no mostrarle nada, así que se calcula qué está abierto
// AHORA en la hora del país y lo abierto va primero.
export function estaAbierto(recurso, zona, cuando = new Date()) {
  if (recurso.horario === '24h' || !recurso.horario) return true;
  const hora = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hour: 'numeric', hour12: false
  }).format(cuando));
  const { desde, hasta } = recurso.horario;
  return desde <= hasta ? hora >= desde && hora < hasta : hora >= desde || hora < hasta;
}

function recursosDe(pais) {
  const base = RECURSOS[pais] || RECURSOS.ec;
  const zona = base.zona || 'America/Guayaquil';
  const conEstado = base.recursos.map(r => ({ ...r, abierto: estaAbierto(r, zona) }));
  return {
    ...base,
    // Lo que puede atenderle ahora, arriba. Sin reordenar dentro de cada grupo:
    // el 911 tiene que seguir siendo el primero.
    recursos: [...conEstado.filter(r => r.abierto), ...conEstado.filter(r => !r.abierto)]
  };
}

function archivosDe(req) {
  return [...(req.files?.evidencias || []), ...(req.files?.vozNota || [])];
}

async function borrarArchivos(req) {
  for (const f of archivosDe(req)) {
    await fs.promises.unlink(f.path).catch(() => {});
    await fs.promises.unlink(`${f.path}.enc`).catch(() => {});
  }
}

// Las evidencias son lo más sensible que existe aquí: se cifran en disco y el
// original en claro se borra en el acto.
async function guardarCifrados(req) {
  for (const f of archivosDe(req)) {
    await cifrarArchivo(f.path, `${f.path}.enc`);
    await fs.promises.unlink(f.path).catch(() => {});
  }
}

// El mime lo elige quien sube el archivo. Si lo devolviéramos tal cual, un
// alumno podría subir un .html y el panel del adulto lo ejecutaría en nuestro
// origen (XSS almacenado). Solo se sirven tipos que un visor sabe pintar.
//
// ⚠️ NO AMPLIAR esta lista sin pensarlo dos veces. Es lo único que separa esto
// de un XSS de mismo origen con robo del token del DECE. En concreto:
// NUNCA añadir text/html ni image/svg+xml (un SVG ejecuta JavaScript), y no
// quitar el Content-Disposition: attachment de más abajo.
const MIMES_SEGUROS = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif',
  'video/mp4', 'video/webm', 'video/quicktime',
  'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-m4a'
]);
const mimeSeguro = m => (MIMES_SEGUROS.has(String(m).toLowerCase()) ? String(m).toLowerCase() : 'application/octet-stream');

// ---------- Salud (healthcheck de Railway) ----------
app.get(['/salud', '/health', '/api/health'], ruta(async (req, res) => {
  try {
    await pool.query('SELECT 1');
    // huellaIp es un hash corto de la IP que ve el servidor (no la IP). Sirve
    // para comprobar que el proxy nos entrega SIEMPRE la misma: todos los
    // frenos anti fuerza bruta se apoyan en eso, y si cambia a cada petición
    // dejan de proteger sin dar ningún síntoma.
    res.json({
      ok: true,
      push: pushActivo,
      whatsapp: whatsappActivo,
      // Hash corto de la IP que el servidor atribuye al cliente (no la IP).
      // Debe ser IDÉNTICO entre peticiones del mismo equipo: si empieza a
      // cambiar, el proxy dejó de entregarla bien y todos los frenos anti
      // fuerza bruta se apagan sin dar ningún síntoma. La batería lo comprueba.
      huellaCliente: crypto.createHash('sha256').update(clienteIp(req)).digest('hex').slice(0, 12)
    });
  } catch {
    res.status(500).json({ ok: false });
  }
}));

// ---------- Colegios (solo con clave maestra) ----------
app.post('/api/colegios', requiereMaster, ruta(async (req, res) => {
  try {
    const c = await crearColegio({ nombre: limpiarTexto(req.body?.nombre, 200), pais: req.body?.pais || 'ec' });
    res.json({
      ...c,
      aviso: 'Los alumnos menores de 15 no podrán registrarse hasta que certifiques el consentimiento de las familias: POST /api/colegios/' + c.id + '/consentimiento'
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}));

// El colegio certifica que recogió el consentimiento de las familias. La LOPDP
// lo exige para menores de 15; el propio adolescente puede consentir desde los
// 15 (ejercicio progresivo de derechos), y por eso esa franja no se bloquea.
// No se guarda qué familia consintió por qué alumno: eso ataría cada alias a
// una familia y destruiría el anonimato del que depende todo lo demás.
app.post('/api/colegios/:id/consentimiento', requiereMaster, ruta(async (req, res) => {
  const metodo = limpiarTexto(req.body?.metodo, 200).trim();
  const por = limpiarTexto(req.body?.por, 200).trim();
  if (!metodo || !por) {
    return res.status(400).json({ error: 'Hacen falta el método de recogida y quién lo certifica.' });
  }
  const r = await pool.query(
    `UPDATE colegios SET consentimiento_en = now(), consentimiento_metodo = $1, consentimiento_por = $2
     WHERE id = $3`, [metodo, por, req.params.id]
  );
  if (!r.rowCount) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
}));

// ---------- Cuentas anónimas de chicos ----------
// Tres registros visuales. Un chico de 16 que abre una app con una luciérnaga
// tierna la cierra y no vuelve — y aquí no volver significa no contar lo que le
// pasa. Guardamos la franja, nunca la edad exacta: es un dato identificativo de
// un menor que no necesitamos para nada.
const FRANJAS = ['peques', 'medianos', 'grandes'];
// Compañeros para 8-14 y emblemas para 15-18. Es una preferencia estética que
// elige el propio chico, no un dato sobre él.
const COMPAS = ['lumi', 'michi', 'uma', 'chispa', 'senal', 'pulso', 'orbita'];

app.post('/api/registro', ruta(async (req, res) => {
  const { codigoColegio, pin, pinCoaccion } = req.body || {};
  const franja = FRANJAS.includes(req.body?.franja) ? req.body.franja : 'medianos';
  const compa = COMPAS.includes(req.body?.compa) ? req.body.compa : (franja === 'grandes' ? 'senal' : 'lumi');
  const alias = limpiarTexto(req.body?.alias, 40).trim();
  if (!alias || !/^\d{4,6}$/.test(pin || '')) {
    return res.status(400).json({ error: 'Alias y PIN de 4 a 6 dígitos son obligatorios' });
  }
  if (pinCoaccion && !/^\d{4,6}$/.test(pinCoaccion)) {
    return res.status(400).json({ error: 'El PIN de emergencia debe tener 4 a 6 dígitos' });
  }
  if (pinCoaccion && pinCoaccion === pin) {
    return res.status(400).json({ error: 'El PIN de emergencia debe ser distinto al PIN normal' });
  }
  const colegio = await colegioPorCodigoAlumnos(codigoColegio);
  if (excedeRegistros(clienteIp(req), Boolean(colegio))) {
    return res.status(429).json({ error: 'Demasiados intentos desde aquí. Intenta más tarde.' });
  }
  if (!colegio) return res.status(400).json({ error: 'Código de colegio inválido. Pídelo a tu profe.' });
  // Menores de 15: hace falta que el colegio haya recogido el consentimiento de
  // las familias. De 15 en adelante consiente el propio adolescente.
  if (franja !== 'grandes' && !colegio.consentimiento_en) {
    return res.status(409).json({
      error: 'Tu colegio todavía no ha terminado de activar AlzaLaVoz. Avísale a tu profe o al DECE.',
      motivo: 'sin-consentimiento'
    });
  }

  const sal = nuevaSal();
  const usuarioId = id();
  try {
    await pool.query(
      `INSERT INTO usuarios (id, colegio_id, alias, sal, pin_hash, pin_coaccion_hash, franja, compa) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [usuarioId, colegio.id, alias, sal, hashPin(pin, sal), pinCoaccion ? hashPin(pinCoaccion, sal) : null, franja, compa]
    );
  } catch (e) {
    if (e.code !== '23505') throw e;
    // El alias es único en toda la plataforma para que entrar solo pida alias +
    // PIN. A cambio, cuando está ocupado hay que ofrecer alternativas o el niño
    // se queda atascado en la pantalla de registro.
    const libres = [];
    for (let i = 0; libres.length < 3 && i < 20; i++) {
      const cand = `${alias}${crypto.randomInt(10, 999)}`.slice(0, 40);
      const { rows } = await pool.query(`SELECT 1 FROM usuarios WHERE lower(alias) = lower($1)`, [cand]);
      if (!rows.length) libres.push(cand);
    }
    return res.status(409).json({ error: 'Ese alias ya existe, elige otro', sugerencias: libres });
  }
  res.json({ token: await crearSesionChico({ usuarioId, colegioId: colegio.id }), alias, franja, compa });
}));

app.post('/api/login', ruta(async (req, res) => {
  const { pin } = req.body || {};
  const alias = limpiarTexto(req.body?.alias, 40).trim();
  const credencial = `chico:${alias.toLowerCase()}`;
  const ip = clienteIp(req);
  if (credencialBloqueada(credencial, ip)) {
    return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  }
  const { rows } = await pool.query(`SELECT * FROM usuarios WHERE lower(alias) = lower($1)`, [alias]);
  const u = rows[0];
  // El login gasta SIEMPRE dos scrypt, pase lo que pase. Con uno solo, el reloj
  // delataba dos cosas: si el alias existe (1 ms contra 36) y, entre los que
  // existen, si el niño llegó a configurar un PIN de emergencia — porque ese
  // camino ejecutaba scrypt dos veces y el otro una.
  if (!u) {
    gastarTiempoComoSiExistiera(pin);
    gastarTiempoComoSiExistiera(pin);
    registrarFallo(credencial, ip, false);
    // Si alguien está probando apodos a ver cuáles existen, el colegio se
    // entera — pero NO se le corta el acceso a nadie: la víctima tiene que
    // poder entrar aunque su acosador esté sondeando desde la misma red.
    // El aviso NUNCA puede cambiar la respuesta: un 500 aquí sería justo el
    // oráculo que estamos tapando (500 = pasó algo, 401 = normal).
    if (ipSondeando(ip) && !avisadoSondeo.has(ip)) {
      avisadoSondeo.add(ip);
      avisarSondeo(req.body?.codigoColegio).catch(e => console.error('[sondeo]', e.message));
    }
    return res.status(401).json({ error: 'Alias o PIN incorrecto' });
  }
  if (!u.pin_coaccion_hash) gastarTiempoComoSiExistiera(pin);
  // PIN de coacción → sesión SEÑUELO: nunca da acceso a los datos reales,
  // y alerta en silencio a los adultos del colegio.
  if (u.pin_coaccion_hash && pinCoincide(pin, u.sal, u.pin_coaccion_hash)) {
    limpiarFallos(credencial, clienteIp(req));
    await crearAlerta(u.colegio_id, u.id, 'coaccion', 'Se usó el PIN de emergencia: posible coacción para abrir la app.');
    // Misma forma que un login normal: si a la respuesta señuelo le faltan
    // campos, quien mire el tráfico distingue los dos PIN.
    return res.json({
      token: await crearSesionChico({ usuarioId: u.id, colegioId: u.colegio_id, camuflaje: true }),
      alias: u.alias, franja: u.franja, compa: u.compa, camuflaje: true
    });
  }
  if (!pinCoincide(pin, u.sal, u.pin_hash)) {
    // Muchos fallos contra una cuenta concreta pueden ser el propio acosador
    // intentando entrar: el colegio se entera.
    if (registrarFallo(credencial, clienteIp(req))) {
      await crearAlerta(u.colegio_id, u.id, 'cuenta-atacada',
        'Muchos intentos fallidos de entrar a esta cuenta desde varios dispositivos.');
    }
    return res.status(401).json({ error: 'Alias o PIN incorrecto' });
  }
  limpiarFallos(credencial, clienteIp(req));
  res.json({ token: await crearSesionChico({ usuarioId: u.id, colegioId: u.colegio_id }), alias: u.alias, franja: u.franja, compa: u.compa });
}));

// ---------- Check-in emocional ----------
app.post('/api/checkin', requiereChico, ruta(async (req, res) => {
  const nivel = Number(req.body?.nivel);
  const nota = limpiarTexto(req.body?.nota, 2000);
  if (!(nivel >= 1 && nivel <= 5)) return res.status(400).json({ error: 'Nivel inválido' });
  const { crisis: crisisReal, alerta: alertaReal } = evaluarCheckin({ nivel, nota });

  // Igual que en las denuncias: no se guarda nada, pero la respuesta imita a la
  // real. Devolver siempre "sin crisis" delataba el señuelo.
  if (req.sesion.camuflaje) {
    const { rows } = await pool.query(`SELECT pais FROM colegios WHERE id = $1`, [req.sesion.colegioId]);
    return res.json({
      ok: true, crisis: crisisReal,
      recursos: crisisReal || alertaReal ? recursosDe(rows[0]?.pais) : null
    });
  }

  await pool.query(
    `INSERT INTO checkins (id, colegio_id, usuario_id, nivel, nota_cif) VALUES ($1,$2,$3,$4,$5)`,
    [id(), req.sesion.colegioId, req.sesion.usuarioId, nivel, cifrar(nota)]
  );
  const crisis = crisisReal, alerta = alertaReal;
  if (alerta) {
    await crearAlerta(req.sesion.colegioId, req.sesion.usuarioId, crisis ? 'crisis' : 'animo-bajo',
      `Check-in nivel ${nivel}/5${nota ? ` — "${nota.slice(0, 200)}"` : ''}`);
  }
  const { rows } = await pool.query(`SELECT pais FROM colegios WHERE id = $1`, [req.sesion.colegioId]);
  res.json({ ok: true, crisis, recursos: crisis || alerta ? recursosDe(rows[0]?.pais) : null });
}));

// ---------- Denuncias ----------
app.post('/api/denuncias', requiereChico, subida.fields([
  { name: 'evidencias', maxCount: 5 },
  { name: 'vozNota', maxCount: 1 }
]), ruta(async (req, res) => {
  const tipo = limpiarTexto(req.body?.tipo, 40);
  const descripcion = limpiarTexto(req.body?.descripcion, 5000);
  const lugar = limpiarTexto(req.body?.lugar, 300);
  // A quién le pasa: la mayoría del acoso lo ven testigos, no solo la víctima.
  const sobre = req.body?.sobre === 'otro' ? 'otro' : 'mi';
  // A quién señala. Es dato de OTRO menor: se cifra igual que todo lo demás.
  const senalados = limpiarTexto(req.body?.senalados, 300);
  // Si el acoso viene de un adulto del colegio, esto NO puede verlo un docente:
  // el denunciado podría ser justo quien abre el panel.
  const soloDece = req.body?.soloDece === 'true' || req.body?.soloDece === true;
  // Una nota de voz sola ya es una denuncia válida: obligar a escribir es la
  // barrera que hace que un niño abandone a mitad.
  const hayVoz = Boolean(req.files?.vozNota?.length);
  if (!tipo || (!descripcion && !hayVoz)) {
    await borrarArchivos(req);
    return res.status(400).json({ error: 'Cuéntanos qué pasó' });
  }
  const severidad = clasificarDenuncia({ tipo, descripcion, soloDece, sinTexto: !descripcion });

  // Sesión camuflaje: NO se guarda nada, pero la respuesta tiene que ser
  // indistinguible de la real. Antes devolvía siempre "baja": quien obligaba al
  // niño a poner una denuncia de prueba delante suyo veía "baja" donde una
  // sesión real habría dicho "alta", y así descubría que existe un PIN señuelo.
  if (req.sesion.camuflaje) {
    await borrarArchivos(req);
    const { rows } = await pool.query(`SELECT pais FROM colegios WHERE id = $1`, [req.sesion.colegioId]);
    return res.json({
      ok: true, id: id(), severidad,
      recursos: severidad === 'critica' ? recursosDe(rows[0]?.pais) : null
    });
  }
  const archivos = (req.files?.evidencias || []).map(f => ({
    id: f.filename, nombre: limpiarTexto(f.originalname, 200), mime: mimeSeguro(f.mimetype), bytes: f.size
  }));
  const voz = req.files?.vozNota?.[0];
  const denunciaId = id();

  try {
    await guardarCifrados(req);
    await pool.query(
      `INSERT INTO denuncias (id, colegio_id, usuario_id, tipo, descripcion_cif, lugar_cif, archivos, voz_nota, severidad, historial, sobre, senalados_cif, solo_dece)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [denunciaId, req.sesion.colegioId, req.sesion.usuarioId, tipo,
       cifrar(descripcion), cifrar(lugar),
       JSON.stringify(archivos), voz ? JSON.stringify({ id: voz.filename, mime: mimeSeguro(voz.mimetype), bytes: voz.size }) : null,
       severidad, JSON.stringify([{ evento: 'creada', en: ahora() }]),
       sobre, cifrar(senalados), soloDece]
    );
  } catch (e) {
    // Si la denuncia no llegó a guardarse, las evidencias no deben quedar
    // huérfanas en el disco para siempre.
    await borrarArchivos(req);
    throw e;
  }

  // TODA denuncia deja una alerta rastreable, no solo las críticas. Antes, un
  // caso "bajo" solo disparaba un push: si nadie lo veía, no quedaba constancia
  // de que hubiera algo pendiente y el caso desaparecía de la vista.
  const resumen = descripcion
    ? `"${descripcion.slice(0, 180)}"`
    : 'Llegó como nota de voz: hay que escucharla.';
  await crearAlerta(
    req.sesion.colegioId, req.sesion.usuarioId,
    severidad === 'critica' ? 'crisis' : 'denuncia',
    severidad === 'critica' ? `Denuncia crítica: ${resumen}` : resumen,
    { severidad, denunciaId, soloDece }
  );
  const { rows } = await pool.query(`SELECT pais FROM colegios WHERE id = $1`, [req.sesion.colegioId]);
  res.json({ ok: true, id: denunciaId, severidad, recursos: severidad === 'critica' ? recursosDe(rows[0]?.pais) : null });
}));

app.get('/api/mis-denuncias', requiereChico, ruta(async (req, res) => {
  // Sesión camuflaje: la cuenta parece vacía, las denuncias reales no existen aquí.
  if (req.sesion.camuflaje) return res.json([]);
  const { rows } = await pool.query(
    `SELECT id, tipo, severidad, estado, creado_en FROM denuncias WHERE usuario_id = $1 ORDER BY creado_en DESC LIMIT 100`,
    [req.sesion.usuarioId]
  );
  res.json(rows.map(r => ({ id: r.id, tipo: r.tipo, severidad: r.severidad, estado: r.estado, creadoEn: r.creado_en })));
}));

app.get('/api/recursos', ruta(async (req, res) => {
  const s = await sesionDe(req, 'chico');
  let pais = 'ec';
  if (s) {
    const { rows } = await pool.query(`SELECT pais FROM colegios WHERE id = $1`, [s.colegioId]);
    pais = rows[0]?.pais || 'ec';
  }
  res.json(recursosDe(pais));
}));

// ---------- Cuentas de adultos ----------
app.post('/api/adulto/registro', ruta(async (req, res) => {
  const { codigoColegio, password, rol } = req.body || {};
  const email = limpiarTexto(req.body?.email, 200).trim();
  const nombre = limpiarTexto(req.body?.nombre, 120).trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Email inválido' });
  if ((password || '').length < 10) return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres' });
  if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
  if (!['docente', 'dece', 'padre'].includes(rol)) return res.status(400).json({ error: 'Rol inválido' });
  // El código de adultos circula entre las familias: con él solo se crean cuentas
  // de familia. Si el rol lo elige quien se registra, cualquier padre (o el propio
  // docente denunciado) se hacía «dece» y leía todos los casos del colegio.
  // Las cuentas del personal las crea el administrador: POST /api/colegios/:id/personal.
  if (rol !== 'padre') {
    return res.status(403).json({ error: 'Las cuentas de docentes y DECE las crea el administrador del colegio.' });
  }
  const colegio = await colegioPorCodigoAdultos(codigoColegio);
  if (excedeRegistros(clienteIp(req), Boolean(colegio))) {
    return res.status(429).json({ error: 'Demasiados intentos desde aquí. Intenta más tarde.' });
  }
  if (!colegio) return res.status(400).json({ error: 'Código de colegio inválido' });

  const sal = nuevaSal();
  const adultoId = id();
  try {
    await pool.query(
      `INSERT INTO adultos (id, colegio_id, email, nombre, rol, sal, pass_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [adultoId, colegio.id, email, nombre, rol, sal, hashPin(password, sal)]
    );
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ese email ya está registrado' });
    throw e;
  }
  res.json({ token: await crearSesionAdulto({ adultoId, colegioId: colegio.id, rol }), nombre, colegio: colegio.nombre, rol });
}));

// Alta del personal (docente o DECE) por el administrador, nunca por autoservicio.
app.post('/api/colegios/:id/personal', requiereMaster, ruta(async (req, res) => {
  const { password, rol } = req.body || {};
  const email = limpiarTexto(req.body?.email, 200).trim();
  const nombre = limpiarTexto(req.body?.nombre, 120).trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Email inválido' });
  if ((password || '').length < 10) return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres' });
  if (!nombre) return res.status(400).json({ error: 'Nombre obligatorio' });
  if (!['docente', 'dece'].includes(rol)) return res.status(400).json({ error: 'Rol inválido' });
  const { rows } = await pool.query(`SELECT id FROM colegios WHERE id = $1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Colegio no encontrado' });
  const sal = nuevaSal();
  const adultoId = id();
  try {
    await pool.query(
      `INSERT INTO adultos (id, colegio_id, email, nombre, rol, sal, pass_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [adultoId, req.params.id, email, nombre, rol, sal, hashPin(password, sal)]
    );
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Ese email ya está registrado' });
    throw e;
  }
  res.json({ id: adultoId, email, nombre, rol });
}));

app.post('/api/adulto/login', ruta(async (req, res) => {
  const { password } = req.body || {};
  const email = limpiarTexto(req.body?.email, 200).trim();
  const credencial = `adulto:${email.toLowerCase()}`;
  if (credencialBloqueada(credencial, clienteIp(req))) {
    return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  }
  const { rows } = await pool.query(
    `SELECT a.*, c.nombre AS colegio_nombre FROM adultos a JOIN colegios c ON c.id = a.colegio_id WHERE lower(a.email) = lower($1)`,
    [email]
  );
  const a = rows[0];
  if (!a || !pinCoincide(password, a.sal, a.pass_hash)) {
    registrarFallo(credencial, clienteIp(req));
    return res.status(401).json({ error: 'Email o contraseña incorrectos' });
  }
  limpiarFallos(credencial, clienteIp(req));
  res.json({ token: await crearSesionAdulto({ adultoId: a.id, colegioId: a.colegio_id, rol: a.rol }), nombre: a.nombre, colegio: a.colegio_nombre, rol: a.rol });
}));

// ---------- Panel de adultos (siempre acotado a SU colegio) ----------
const TOPE_PANEL = 200;

app.get('/api/adulto/resumen', requierePersonal, ruta(async (req, res) => {
  const cid = req.adulto.colegioId;
  // Filtros del backoffice. Se aplican en SQL, no en el navegador: con 200
  // casos filtrar en el cliente esconde justo los que quedaron fuera del tope.
  const estado = ['nueva', 'en-revision', 'atendida', 'cerrada'].includes(req.query.estado) ? req.query.estado : null;
  const severidad = ['baja', 'media', 'alta', 'critica'].includes(req.query.severidad) ? req.query.severidad : null;
  const soloTestigos = req.query.testigos === '1';
  const [den, ale, totales] = await Promise.all([
    // Un docente no ve las denuncias marcadas "es un adulto del colegio":
    // esas son solo del DECE, porque el señalado podría ser él mismo.
    pool.query(`SELECT d.*, u.alias FROM denuncias d JOIN usuarios u ON u.id = d.usuario_id
                WHERE d.colegio_id = $1 AND ($2 = 'dece' OR d.solo_dece = false)
                  AND ($3::text IS NULL OR d.estado = $3)
                  AND ($4::text IS NULL OR d.severidad = $4)
                  AND ($5 = false OR d.sobre = 'otro')
                -- Lo más grave y lo más nuevo primero: el orden importa cuando
                -- alguien abre el panel con veinte casos y diez minutos.
                ORDER BY CASE d.severidad WHEN 'critica' THEN 0 WHEN 'alta' THEN 1
                                          WHEN 'media' THEN 2 ELSE 3 END,
                         d.creado_en DESC LIMIT $6`,
      [cid, req.adulto.rol, estado, severidad, soloTestigos, TOPE_PANEL]),
    // Las alertas sin atender van primero: si hay más de 200, lo que nunca debe
    // quedar fuera de la pantalla es justo lo que nadie ha atendido todavía.
    // Las alertas se filtran por rol igual que las denuncias: el detalle de la
    // alerta contiene el texto del caso, así que sin esto la marca solo_dece
    // no servía de nada.
    pool.query(`SELECT a.*, COALESCE(u.alias, '—') AS alias
                  FROM alertas a LEFT JOIN usuarios u ON u.id = a.usuario_id
                WHERE a.colegio_id = $1 AND ($2 = 'dece' OR a.solo_dece = false)
                ORDER BY a.atendida ASC, a.creado_en DESC LIMIT $3`, [cid, req.adulto.rol, TOPE_PANEL]),
    pool.query(`SELECT (SELECT count(*) FROM denuncias WHERE colegio_id = $1) AS denuncias,
                       (SELECT count(*) FROM alertas   WHERE colegio_id = $1) AS alertas`, [cid])
  ]);
  const t = totales.rows[0];
  res.json({
    denuncias: den.rows.map(d => ({
      id: d.id, alias: d.alias, tipo: d.tipo, severidad: d.severidad, estado: d.estado,
      descripcion: descifrar(d.descripcion_cif), lugar: descifrar(d.lugar_cif),
      sobre: d.sobre, senalados: descifrar(d.senalados_cif), soloDece: d.solo_dece,
      archivos: d.archivos, vozNota: d.voz_nota, creadoEn: d.creado_en,
      historial: d.historial,
      notas: (d.notas || []).map(n => ({ ...n, texto: descifrar(n.texto_cif) }))
    })),
    alertas: ale.rows.map(a => ({
      id: a.id, alias: a.alias, tipo: a.tipo, detalle: descifrar(a.detalle_cif),
      severidad: a.severidad, recordatorios: a.recordatorios,
      // Cuánto lleva esperando: el dato que convierte "hay una alerta" en
      // "llevamos dos días sin atender a un niño".
      minutosEsperando: Math.floor((Date.now() - new Date(a.creado_en).getTime()) / 60000),
      atendida: a.atendida, creadoEn: a.creado_en
    })),
    // Sin esto, el panel mostraría 200 casos como si fueran todos.
    totales: { denuncias: Number(t.denuncias), alertas: Number(t.alertas), tope: TOPE_PANEL }
  });
}));

// Vista de familias. Deliberadamente SIN casos: solo el pulso del colegio y
// qué hacer. Un padre necesita saber que el canal funciona y que alguien
// responde; no necesita —ni debe— leer lo que contó el hijo de otro.
app.get('/api/familia/resumen', requiereAdulto, ruta(async (req, res) => {
  const cid = req.adulto.colegioId;
  const { rows } = await pool.query(
    `SELECT (SELECT count(*) FROM denuncias WHERE colegio_id = $1 AND creado_en > now() - interval '30 days') AS recibidas,
            (SELECT count(*) FROM denuncias WHERE colegio_id = $1 AND estado IN ('atendida','cerrada') AND creado_en > now() - interval '30 days') AS atendidas,
            (SELECT count(*) FROM alertas   WHERE colegio_id = $1 AND atendida = false) AS pendientes,
            (SELECT pais FROM colegios WHERE id = $1) AS pais`, [cid]);
  const t = rows[0];
  res.json({
    ultimos30dias: { recibidas: Number(t.recibidas), atendidas: Number(t.atendidas) },
    alertasPendientes: Number(t.pendientes),
    recursos: recursosDe(t.pais)
  });
}));

app.post('/api/adulto/denuncias/:id/estado', requierePersonal, ruta(async (req, res) => {
  const estado = String(req.body?.estado || '');
  if (!['nueva', 'en-revision', 'atendida', 'cerrada'].includes(estado)) {
    return res.status(400).json({ error: 'Estado inválido' });
  }
  const r = await pool.query(
    `UPDATE denuncias SET estado = $1, historial = historial || $2::jsonb
     WHERE id = $3 AND colegio_id = $4 AND ($5 = 'dece' OR solo_dece = false)`,
    [estado, JSON.stringify([{ evento: `estado → ${estado}`, en: ahora(), rol: req.adulto.rol }]), req.params.id, req.adulto.colegioId, req.adulto.rol]
  );
  if (!r.rowCount) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
}));

// Notas internas del equipo sobre un caso. Quedan con quién y cuándo: un caso
// de acoso se atiende entre varias personas y a lo largo de semanas.
app.post('/api/adulto/denuncias/:id/nota', requierePersonal, ruta(async (req, res) => {
  const texto = limpiarTexto(req.body?.texto, 2000).trim();
  if (!texto) return res.status(400).json({ error: 'La nota está vacía' });
  const { rows } = await pool.query(`SELECT nombre FROM adultos WHERE id = $1`, [req.adulto.adultoId]);
  const nota = { texto_cif: cifrar(texto), autor: rows[0]?.nombre || 'Equipo', en: ahora() };
  const r = await pool.query(
    `UPDATE denuncias SET notas = notas || $1::jsonb
      WHERE id = $2 AND colegio_id = $3 AND ($4 = 'dece' OR solo_dece = false)`,
    [JSON.stringify([nota]), req.params.id, req.adulto.colegioId, req.adulto.rol]
  );
  if (!r.rowCount) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
}));

app.post('/api/adulto/alertas/:id/atender', requierePersonal, ruta(async (req, res) => {
  const r = await pool.query(
    `UPDATE alertas SET atendida = true
      WHERE id = $1 AND colegio_id = $2 AND ($3 = 'dece' OR solo_dece = false)`,
    [req.params.id, req.adulto.colegioId, req.adulto.rol]
  );
  if (!r.rowCount) return res.status(404).json({ error: 'No existe' });
  res.json({ ok: true });
}));

app.get('/api/adulto/archivo/:id', requierePersonal, ruta(async (req, res) => {
  // Los nombres de multer son aleatorios; validar formato contra path traversal
  // y comprobar que el archivo pertenece a una denuncia DE SU COLEGIO.
  if (!/^[a-f0-9]{16,}$/.test(req.params.id)) return res.status(400).end();
  const { rows } = await pool.query(
    `SELECT archivos, voz_nota FROM denuncias WHERE colegio_id = $1
       AND ($4 = 'dece' OR solo_dece = false)
       AND (archivos @> $2::jsonb OR voz_nota->>'id' = $3) LIMIT 1`,
    [req.adulto.colegioId, JSON.stringify([{ id: req.params.id }]), req.params.id, req.adulto.rol]
  );
  if (!rows.length) return res.status(404).end();
  const meta = [...(rows[0].archivos || []), rows[0].voz_nota].find(a => a?.id === req.params.id);
  const ruta = path.join(UPLOADS, `${req.params.id}.enc`);
  if (!fs.existsSync(ruta)) return res.status(404).end();

  const contenido = await descifrarArchivo(ruta);
  res.setHeader('Content-Type', mimeSeguro(meta?.mime));
  res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('Cache-Control', 'no-store');
  res.send(contenido);
}));

// ---------- WhatsApp ----------
// Solo personal del colegio: las familias no reciben avisos de casos.
app.post('/api/adulto/whatsapp', requierePersonal, ruta(async (req, res) => {
  const crudo = req.body?.telefono;
  // Cadena vacía = darse de baja.
  if (crudo === '' || crudo === null) {
    await pool.query(`UPDATE adultos SET telefono_cif = NULL WHERE id = $1`, [req.adulto.adultoId]);
    return res.json({ ok: true, activo: false });
  }
  const tel = normalizarTelefono(crudo);
  if (!tel) return res.status(400).json({ error: 'Número inválido. Escríbelo con el código del país, por ejemplo 5939XXXXXXXX.' });
  await pool.query(`UPDATE adultos SET telefono_cif = $1 WHERE id = $2`, [cifrar(tel), req.adulto.adultoId]);
  res.json({ ok: true, activo: true, configurado: whatsappActivo });
}));

// ---------- Web Push ----------
app.get('/api/adulto/vapid-key', requierePersonal, (_req, res) => {
  res.json({ clave: clavePublica() });
});

// Solo personal: un familiar con el código de adultos recibía en tiempo real
// "🚨 PIN de emergencia usado". Si el maltrato viene de casa, eso avisa al
// maltratador de que el niño acaba de pedir ayuda.
app.post('/api/adulto/push-sub', requierePersonal, ruta(async (req, res) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !endpointPushValido(sub.endpoint)) {
    return res.status(400).json({ error: 'Suscripción inválida' });
  }
  await pool.query(
    `INSERT INTO push_subs (id, colegio_id, adulto_id, sub) VALUES ($1,$2,$3,$4)
     ON CONFLICT (adulto_id, (sub->>'endpoint')) DO NOTHING`,
    [id(), req.adulto.colegioId, req.adulto.adultoId, JSON.stringify(sub)]
  );
  res.json({ ok: true });
}));

// Barrido de escalado a demanda: lo usa la batería y sirve como enganche para
// un cron externo si algún día hay varias instancias.
app.post('/api/escalado/barrer', requiereMaster, ruta(async (_req, res) => {
  res.json(await barrerAlertas());
}));

// ---------- Errores ----------
// Último cortafuegos: cualquier fallo se responde con un mensaje neutro. El
// detalle va al log del servidor, nunca al niño ni a un atacante.
app.use((err, req, res, _next) => {
  console.error('[error]', req.method, req.path, err?.message);
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'El archivo es muy grande (máximo 25 MB).' });
  }
  if (res.headersSent) return;
  res.status(500).json({ error: 'Algo salió mal de nuestro lado. Intenta de nuevo.' });
});

// Red de emergencia: que un fallo imprevisto no deje a los colegios sin canal.
process.on('unhandledRejection', e => console.error('[rechazo no capturado]', e));
process.on('uncaughtException', e => console.error('[excepción no capturada]', e));

// Evidencias que se guardaron en claro antes de que existiera el cifrado de
// archivos: se cifran al arrancar y el original se borra. Idempotente.
async function cifrarEvidenciasAntiguas() {
  let n = 0;
  for (const nombre of await fs.promises.readdir(UPLOADS)) {
    if (nombre.endsWith('.enc')) continue;
    const claro = path.join(UPLOADS, nombre);
    if (!(await fs.promises.stat(claro)).isFile()) continue;
    await cifrarArchivo(claro, `${claro}.enc`);
    await fs.promises.unlink(claro);
    n++;
  }
  if (n) console.log(`Evidencias antiguas cifradas: ${n}`);
}

// ---------- Arranque ----------
if (process.env.MIGRACIONES_ACTIVAS !== '0') await migrar();
// Este mantenimiento escribe y elimina archivos históricos. Solo se habilita
// explícitamente en una ventana aprobada de datos, nunca por un deploy de código.
if (process.env.CIFRAR_EVIDENCIAS_ANTIGUAS === '1') await cifrarEvidenciasAntiguas();
// Reavisa solo si el colegio no atiende. El niño ya hizo la parte difícil.
if (process.env.ESCALADO_ACTIVO !== '0') arrancarEscalado(5);
app.listen(PORT, () => {
  console.log(`AlzaLaVoz escuchando en http://localhost:${PORT}`);
  console.log(`Push: ${pushActivo ? 'activo' : 'DESACTIVADO (faltan claves VAPID)'}`);
});
