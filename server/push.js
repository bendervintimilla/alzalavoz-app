// Web Push a los adultos del colegio cuando hay una alerta.
// Claves VAPID por entorno; si faltan, el push se desactiva sin romper nada.
import webpush from 'web-push';
import { pool } from './db.js';

const PUB = process.env.VAPID_PUBLIC_KEY;
const PRIV = process.env.VAPID_PRIVATE_KEY;
const CONTACTO = process.env.VAPID_CONTACT || 'mailto:hola@alzalavoz.app';

export const pushActivo = Boolean(PUB && PRIV);
if (pushActivo) webpush.setVapidDetails(CONTACTO, PUB, PRIV);

export function clavePublica() {
  return PUB || null;
}

// Anti-SSRF: el endpoint lo envía el cliente y el servidor le hará POST en cada
// alerta. Sin esta lista blanca, un adulto autenticado podría registrar una URL
// interna (p. ej. postgres.railway.internal) y usar el servidor como proxy.
// Solo existen estos servicios de push en los navegadores reales:
const DOMINIOS_PUSH = [
  'fcm.googleapis.com',            // Chrome / Edge / Brave / Opera
  'push.apple.com',                // Safari
  'push.services.mozilla.com',     // Firefox
  'notify.windows.com'             // Edge legado (WNS)
];

export function endpointPushValido(endpoint) {
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  return DOMINIOS_PUSH.some(d => url.hostname === d || url.hostname.endsWith(`.${d}`));
}

// Notifica a TODOS los adultos suscritos del colegio (riesgo #2 del plan:
// una alerta crítica jamás debe depender de un solo adulto).
export async function notificarColegio(colegioId, { titulo, cuerpo }) {
  if (!pushActivo) return;
  // Solo al personal. Las familias no reciben avisos de casos: entre ellas
  // puede estar quien le hace daño al niño.
  const { rows } = await pool.query(
    `SELECT p.id, p.sub FROM push_subs p JOIN adultos a ON a.id = p.adulto_id
      WHERE p.colegio_id = $1 AND a.rol IN ('dece','docente')`, [colegioId]);
  await Promise.allSettled(rows.map(async r => {
    try {
      await webpush.sendNotification(r.sub, JSON.stringify({ titulo, cuerpo, url: '/adulto.html' }));
    } catch (e) {
      // 404/410 = suscripción muerta (navegador desinstalado): limpiarla.
      if (e.statusCode === 404 || e.statusCode === 410) {
        await pool.query(`DELETE FROM push_subs WHERE id = $1`, [r.id]);
      }
    }
  }));
}
