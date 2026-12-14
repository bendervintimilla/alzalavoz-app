// Postgres (Railway en prod, local en dev) + cifrado AES-256-GCM de campos sensibles.
// Lo que un niño escribe jamás se guarda en claro: si alguien vuelca la base,
// ve blobs cifrados. La clave vive solo en la variable de entorno.
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://localhost/alzalavoz_dev';

// Modo SSL explícito vía DATABASE_SSL: 'off' (red privada de Railway o local),
// 'require' (verificación completa), o 'no-verify' (solo si el servidor usa
// certificado autofirmado y se acepta el riesgo a sabiendas).
const SSL_MODE = process.env.DATABASE_SSL || 'off';
export const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: SSL_MODE === 'off' ? false : SSL_MODE === 'no-verify' ? { rejectUnauthorized: false } : true,
  max: Number(process.env.DB_POOL_MAX || 10),
  connectionTimeoutMillis: Number(process.env.DB_CONN_TIMEOUT_MS || 5000),
  idleTimeoutMillis: 30000
});

// ---------- Cifrado de campos sensibles ----------
const CLAVE_HEX = process.env.ALZALAVOZ_CLAVE_CIFRADO;
if (!CLAVE_HEX || CLAVE_HEX.length !== 64) {
  throw new Error('Falta ALZALAVOZ_CLAVE_CIFRADO (32 bytes en hex = 64 caracteres). Genera una con: openssl rand -hex 32');
}
const CLAVE = Buffer.from(CLAVE_HEX, 'hex');

export function cifrar(texto) {
  if (texto == null || texto === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CLAVE, iv);
  const datos = Buffer.concat([cipher.update(String(texto), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${datos.toString('base64')}`;
}

export function descifrar(blob) {
  if (!blob) return '';
  const [v, iv, tag, datos] = blob.split(':');
  if (v !== 'v1') throw new Error('Versión de cifrado desconocida');
  const decipher = crypto.createDecipheriv('aes-256-gcm', CLAVE, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(datos, 'base64')), decipher.final()]).toString('utf8');
}

// Postgres rechaza el byte NUL en columnas text. Sin esto, un solo carácter
// invisible en cualquier campo revienta la query (y antes tumbaba el proceso).
export function limpiarTexto(v, maximo) {
  return String(v ?? '').replace(/\0/g, '').slice(0, maximo);
}

// ---------- Cifrado de archivos (evidencias) ----------
// Las fotos y capturas son lo MÁS sensible que guarda la app (pueden incluir
// imágenes íntimas de menores). Van al disco cifradas, en streaming para no
// cargar 25 MB en memoria: [IV 12 bytes][tag 16 bytes][datos].
const IV_BYTES = 12;
const TAG_BYTES = 16;

export async function cifrarArchivo(rutaOrigen, rutaDestino) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', CLAVE, iv);
  const entrada = fs.createReadStream(rutaOrigen);
  const trozos = [];
  await pipeline(entrada, cipher, async function* (fuente) {
    for await (const t of fuente) trozos.push(t);
  });
  // El tag GCM solo existe al final; se escribe en la cabecera del archivo.
  await fs.promises.writeFile(rutaDestino, Buffer.concat([iv, cipher.getAuthTag(), ...trozos]));
}

export async function descifrarArchivo(ruta) {
  const contenido = await fs.promises.readFile(ruta);
  const iv = contenido.subarray(0, IV_BYTES);
  const tag = contenido.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', CLAVE, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(contenido.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
}

// ---------- Esquema ----------
export async function migrar() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS colegios (
      id text PRIMARY KEY,
      nombre text NOT NULL,
      pais text NOT NULL DEFAULT 'ec',
      codigo_alumnos text UNIQUE NOT NULL,
      codigo_adultos text UNIQUE NOT NULL,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    -- Consentimiento de las familias, recogido por el colegio. La LOPDP exige
    -- consentimiento del representante legal para tratar datos de menores de
    -- 15 años; de 15 en adelante el propio adolescente puede consentir.
    -- No se guarda quién consintió por quién: eso ataría cada alias a una
    -- familia y rompería el anonimato que sostiene toda la app.
    ALTER TABLE colegios ADD COLUMN IF NOT EXISTS consentimiento_en timestamptz;
    ALTER TABLE colegios ADD COLUMN IF NOT EXISTS consentimiento_metodo text;
    ALTER TABLE colegios ADD COLUMN IF NOT EXISTS consentimiento_por text;
    CREATE TABLE IF NOT EXISTS usuarios (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      alias text NOT NULL,
      sal text NOT NULL,
      pin_hash text NOT NULL,
      pin_coaccion_hash text,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS usuarios_alias_unico ON usuarios (lower(alias));
    -- Franja de edad: NO se guarda la edad exacta (es un dato identificativo de
    -- un menor y no lo necesitamos). Solo el registro visual que le toca.
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS franja text NOT NULL DEFAULT 'medianos';
    -- Compañero elegido. Es una PREFERENCIA, no el género del niño: preguntar
    -- "¿niño o niña?" guardaría un dato identificativo de un menor que no
    -- necesitamos, y encasillaría a quien no se reconozca en ninguna casilla.
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS compa text NOT NULL DEFAULT 'lumi';
    CREATE TABLE IF NOT EXISTS adultos (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      email text NOT NULL,
      nombre text NOT NULL,
      rol text NOT NULL CHECK (rol IN ('docente','dece','padre')),
      sal text NOT NULL,
      pass_hash text NOT NULL,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS adultos_email_unico ON adultos (lower(email));
    -- Teléfono para avisos por WhatsApp. Cifrado y opcional: es un dato de
    -- contacto real, y el aviso nunca lleva contenido del caso.
    ALTER TABLE adultos ADD COLUMN IF NOT EXISTS telefono_cif text;
    CREATE TABLE IF NOT EXISTS denuncias (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      usuario_id text NOT NULL REFERENCES usuarios(id),
      tipo text NOT NULL,
      descripcion_cif text NOT NULL,
      lugar_cif text,
      archivos jsonb NOT NULL DEFAULT '[]',
      voz_nota jsonb,
      severidad text NOT NULL,
      estado text NOT NULL DEFAULT 'nueva',
      historial jsonb NOT NULL DEFAULT '[]',
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS denuncias_colegio ON denuncias (colegio_id, creado_en DESC);
    -- 'mi' o 'otro': la mayoría del acoso lo ven testigos, no solo quien lo sufre.
    ALTER TABLE denuncias ADD COLUMN IF NOT EXISTS sobre text NOT NULL DEFAULT 'mi';
    -- A quién señala el alumno. Cifrado: son datos de OTRO menor que no ha
    -- consentido nada y que puede ser acusado en falso.
    ALTER TABLE denuncias ADD COLUMN IF NOT EXISTS senalados_cif text;
    -- Cuando el acoso viene de un adulto del colegio, los docentes no pueden
    -- verlo: el denunciado podría ser justo quien lo lee.
    ALTER TABLE denuncias ADD COLUMN IF NOT EXISTS solo_dece boolean NOT NULL DEFAULT false;
    -- Una nota de voz sola ya es una denuncia válida: el texto puede no existir.
    ALTER TABLE denuncias ALTER COLUMN descripcion_cif DROP NOT NULL;
    -- Notas internas del equipo del colegio sobre el caso. Cifradas: contienen
    -- lo que el DECE averigua sobre menores concretos.
    ALTER TABLE denuncias ADD COLUMN IF NOT EXISTS notas jsonb NOT NULL DEFAULT '[]';
    CREATE TABLE IF NOT EXISTS checkins (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      usuario_id text NOT NULL REFERENCES usuarios(id),
      nivel int NOT NULL,
      nota_cif text,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS alertas (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      usuario_id text NOT NULL REFERENCES usuarios(id),
      tipo text NOT NULL,
      detalle_cif text,
      atendida boolean NOT NULL DEFAULT false,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS alertas_colegio ON alertas (colegio_id, atendida, creado_en DESC);
    -- Severidad de la alerta y cuántas veces se ha vuelto a avisar. Una alerta
    -- que nadie atiende no es una alerta: el sistema insiste solo.
    ALTER TABLE alertas ADD COLUMN IF NOT EXISTS severidad text NOT NULL DEFAULT 'media';
    ALTER TABLE alertas ADD COLUMN IF NOT EXISTS recordatorios int NOT NULL DEFAULT 0;
    ALTER TABLE alertas ADD COLUMN IF NOT EXISTS denuncia_id text;
    -- La alerta arrastra el texto de la denuncia. Sin esta marca, un docente
    -- que no puede ver el caso que lo señala lo leía entero en la alerta.
    ALTER TABLE alertas ADD COLUMN IF NOT EXISTS solo_dece boolean NOT NULL DEFAULT false;
    -- Hay alertas que no son de ningún alumno concreto (p. ej. alguien sondeando
    -- apodos desde la red del colegio).
    ALTER TABLE alertas ALTER COLUMN usuario_id DROP NOT NULL;
    CREATE TABLE IF NOT EXISTS push_subs (
      id text PRIMARY KEY,
      colegio_id text NOT NULL REFERENCES colegios(id),
      adulto_id text NOT NULL REFERENCES adultos(id),
      sub jsonb NOT NULL,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS push_sub_unica ON push_subs (adulto_id, (sub->>'endpoint'));
    -- Sesiones en la base, no en memoria. En memoria, CADA despliegue cerraba
    -- la sesión de todos: un niño a mitad de escribir su denuncia veía "sesión
    -- inválida" justo cuando había reunido el valor para contarlo.
    -- Se guarda el HASH del token, nunca el token: si la base se filtra, lo que
    -- hay dentro no sirve para entrar.
    CREATE TABLE IF NOT EXISTS sesiones (
      token_hash text PRIMARY KEY,
      tipo text NOT NULL,
      datos jsonb NOT NULL,
      creado_en timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS sesiones_edad ON sesiones (creado_en);
    -- Sin estos índices, "mis denuncias" hace scan completo de la tabla: con
    -- miles de alumnos por colegio la app se arrastra justo cuando crece.
    CREATE INDEX IF NOT EXISTS denuncias_usuario ON denuncias (usuario_id, creado_en DESC);
    CREATE INDEX IF NOT EXISTS checkins_usuario ON checkins (usuario_id, creado_en DESC);
    CREATE INDEX IF NOT EXISTS alertas_usuario ON alertas (usuario_id, creado_en DESC);
  `);
}
