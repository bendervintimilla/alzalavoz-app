// La línea 171 de Ecuador cierra a las 20:00. Un niño en crisis de madrugada
// no puede ver ese número como si estuviera disponible.
import { estaAbierto } from '../server/index.js';

const msp = { horario: { desde: 7, hasta: 20 } };
const ecu911 = { horario: '24h' };
const ZONA = 'America/Guayaquil';

// Fechas en UTC; Ecuador es UTC-5.
const aLasEcuador = h => new Date(Date.UTC(2026, 7, 1, (h + 5) % 24, 30));

const casos = [
  ['02:30 madrugada', 2, false],
  ['06:30 antes de abrir', 6, false],
  ['07:30 recién abierto', 7, true],
  ['13:00 mediodía', 13, true],
  ['19:30 antes de cerrar', 19, true],
  ['20:30 ya cerró', 20, false],
  ['23:30 noche', 23, false]
];

let fallos = 0;
for (const [nombre, hora, esperado] of casos) {
  const real = estaAbierto(msp, ZONA, aLasEcuador(hora));
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗'} línea 171 a las ${nombre}: ${real ? 'abierta' : 'cerrada'}`);
}
// El 911 nunca cierra: es el respaldo cuando todo lo demás está cerrado.
for (const [nombre, hora] of casos) {
  if (!estaAbierto(ecu911, ZONA, aLasEcuador(hora))) {
    console.log(`  ✗ el 911 aparece cerrado a las ${nombre}`); fallos++;
  }
}
console.log(`  ✓ el 911 está abierto a todas horas`);
console.log(fallos === 0 ? '\nHORARIOS: todo correcto' : `\nHORARIOS: ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
