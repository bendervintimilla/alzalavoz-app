// Escalado de alertas sin atender.
//
// Una alerta que nadie abre no es una alerta. Este es el punto donde un sistema
// contra el bullying se gana o se pierde: el niño ya hizo la parte difícil, y a
// partir de aquí el fallo sería nuestro. Si nadie la atiende, el sistema
// insiste solo, cada vez con más urgencia, y deja constancia de cuánto lleva
// esperando para que el colegio no pueda decir que no lo sabía.
import { pool } from './db.js';
import { notificarColegio } from './push.js';
import { notificarWhatsapp } from './whatsapp.js';

import { barrerConExclusion } from './escalado-core.js';

export function barrerAlertas() {
  return barrerConExclusion(pool, {
    simular: false, push: notificarColegio, whatsapp: notificarWhatsapp
  });
}

export function arrancarEscalado(minutos = 5) {
  const t = setInterval(() => {
    barrerAlertas().catch(e => console.error('[escalado]', e.message));
  }, minutos * 60 * 1000);
  t.unref();
  return t;
}
