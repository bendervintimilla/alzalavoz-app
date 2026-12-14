// Cuánto puede esperar cada cosa antes de volver a avisar.
// Una crisis o una coacción se reavisan en minutos; un caso leve, en horas.
const ESPERA_MINUTOS = {
  coaccion: 10,
  crisis: 15,
  critica: 15,
  alta: 60,
  'cuenta-atacada': 120,
  media: 8 * 60,
  'animo-bajo': 8 * 60,
  baja: 24 * 60
};

// Tope de insistencias: pasado esto, la alerta se queda visible y contada en el
// panel (y en la vista de familias), pero se deja de repetir el aviso.
const MAX_RECORDATORIOS = 4;

function esperaDe(alerta) {
  return ESPERA_MINUTOS[alerta.tipo] ?? ESPERA_MINUTOS[alerta.severidad] ?? 240;
}

async function ejecutar(client, { simular, push, whatsapp }) {
  const { rows } = await client.query(
    `SELECT a.id, a.tipo, a.severidad, a.recordatorios, a.colegio_id, a.creado_en,
            EXTRACT(EPOCH FROM (now() - a.creado_en)) / 60 AS minutos
       FROM alertas a
      WHERE a.atendida = false AND a.recordatorios < $1`,
    [MAX_RECORDATORIOS]
  );

  const porColegio = new Map();
  for (const a of rows) {
    // Cada recordatorio espera un poco más que el anterior: insistir sin
    // volverse ruido que el colegio aprenda a ignorar.
    const umbral = esperaDe(a) * (a.recordatorios + 1);
    if (Number(a.minutos) < umbral) continue;
    if (!porColegio.has(a.colegio_id)) porColegio.set(a.colegio_id, []);
    porColegio.get(a.colegio_id).push(a);
  }

  if (simular) return { simulado: true, colegios: porColegio.size, alertas: [...porColegio.values()].reduce((n, a) => n + a.length, 0) };

  for (const [colegioId, alertas] of porColegio) {
    const horas = Math.floor(Math.max(...alertas.map(a => Number(a.minutos))) / 60);
    const cuanto = horas >= 1 ? `${horas} h` : 'más de una hora';
    // El aviso no lleva contenido del caso: solo cuántos y cuánto llevan.
    await push(colegioId, {
      titulo: `⏰ ${alertas.length} alerta(s) sin atender`,
      cuerpo: `La más antigua lleva ${cuanto}. Abre el panel de AlzaLaVoz.`
    }).catch(() => {});
    await whatsapp(colegioId).catch(() => {});
    await client.query(
      `UPDATE alertas SET recordatorios = recordatorios + 1 WHERE id = ANY($1)`,
      [alertas.map(a => a.id)]
    );

  }
  return { colegios: porColegio.size };
}

// Un único cliente conserva el advisory lock durante todo el barrido.
// Los consumidores históricos de Railway no usan este lock: el relevo debe
// confirmarse antes de habilitar el Job. No promete entrega exactamente una vez.
export async function barrerConExclusion(pool, { simular = true, push, whatsapp } = {}) {
  const client = await pool.connect();
  let bloqueado = false;
  let descartar = false;
  try {
    const { rows } = await client.query('SELECT pg_try_advisory_lock(17491203, 1) AS adquirido');
    bloqueado = rows[0].adquirido;
    if (!bloqueado) return { omitido: 'otro-ejecutor' };
    if (!simular && (typeof push !== 'function' || typeof whatsapp !== 'function')) {
      throw new Error('NOTIFICADORES_REQUERIDOS');
    }
    return await ejecutar(client, { simular, push, whatsapp });
  } finally {
    if (bloqueado) {
      try { await client.query('SELECT pg_advisory_unlock(17491203, 1)'); }
      catch { descartar = true; }
    }
    client.release(descartar);
  }
}
