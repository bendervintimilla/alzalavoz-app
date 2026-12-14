// Avisos por WhatsApp al personal del colegio.
//
// REGLA DURA: el mensaje NUNCA lleva el contenido de la denuncia, ni el alias
// del alumno, ni la severidad. Un WhatsApp aparece en la pantalla de bloqueo de
// un teléfono que puede estar sobre una mesa, o compartido en casa. Lo único
// que viaja es "hay algo que atender, entra al panel".
//
// Se usa la Cloud API oficial de Meta. Baileys u otras vías no oficiales no
// entran aquí: un bloqueo de cuenta dejaría a los colegios sin canal de aviso,
// y estamos hablando de casos de menores.
import { pool, descifrar } from './db.js';

const TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_ID = process.env.WHATSAPP_PHONE_ID;
// Meta exige plantilla aprobada para mensajes iniciados por el negocio.
const PLANTILLA = process.env.WHATSAPP_PLANTILLA || 'alzalavoz_aviso';
const IDIOMA = process.env.WHATSAPP_IDIOMA || 'es';

export const whatsappActivo = Boolean(TOKEN && PHONE_ID);

// Solo dígitos y prefijo internacional. Guardamos lo que se manda a Meta, no
// lo que teclea el usuario.
export function normalizarTelefono(valor) {
  const limpio = String(valor || '').replace(/[^\d]/g, '');
  if (limpio.length < 8 || limpio.length > 15) return null;
  return limpio;
}

async function enviarUno(telefono, nombreColegio) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: telefono,
      type: 'template',
      template: {
        name: PLANTILLA,
        language: { code: IDIOMA },
        // El ÚNICO dato variable es el nombre del colegio. Nada del caso.
        components: [{ type: 'body', parameters: [{ type: 'text', text: nombreColegio }] }]
      }
    })
  });
  if (!r.ok) {
    const detalle = await r.text().catch(() => '');
    throw new Error(`WhatsApp ${r.status}: ${detalle.slice(0, 200)}`);
  }
}

// Avisa al personal del colegio (DECE y docentes) que dio su número.
// Las familias NO reciben avisos de casos: ver requierePersonal en index.js.
export async function notificarWhatsapp(colegioId) {
  if (!whatsappActivo) return { enviados: 0, motivo: 'no configurado' };
  const { rows } = await pool.query(
    `SELECT a.id, a.telefono_cif, c.nombre AS colegio
       FROM adultos a JOIN colegios c ON c.id = a.colegio_id
      WHERE a.colegio_id = $1 AND a.telefono_cif IS NOT NULL AND a.rol IN ('dece','docente')`,
    [colegioId]
  );
  let enviados = 0;
  await Promise.allSettled(rows.map(async r => {
    try {
      await enviarUno(descifrar(r.telefono_cif), r.colegio);
      enviados++;
    } catch (e) {
      console.error('[whatsapp]', e.message);
    }
  }));
  return { enviados };
}
