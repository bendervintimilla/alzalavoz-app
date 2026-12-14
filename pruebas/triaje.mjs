// El triaje decide si un caso escala hoy o espera. Un falso negativo aquí deja
// solo a un chico; por eso cada categoría tiene su caso de prueba.
import { clasificarDenuncia, evaluarCheckin } from '../server/triage.js';

const casos = [
  // Riesgo vital
  ['ya no quiero vivir, todo me sale mal', 'otro', 'critica'],
  ['a veces pienso en cortarme', 'otro', 'critica'],
  ['ya no aguanto mas la verdad', 'verbal', 'critica'],
  ['quiero desaparecer para siempre', 'otro', 'critica'],
  // Explotación sexual: delito en curso
  ['un señor me escribe por instagram y me pide fotos', 'ciberacoso', 'critica'],
  ['me amenaza con publicar mis fotos íntimas si no le mando más', 'ciberacoso', 'critica'],
  ['me pidieron un pack y ahora me chantajean', 'ciberacoso', 'critica'],
  // Violencia y amenaza
  ['me esperan a la salida todos los días', 'fisico', 'alta'],
  ['me amenazaron con un cuchillo', 'fisico', 'alta'],
  ['ya no quiero venir al colegio por ellos', 'verbal', 'alta'],
  // Rumores: 2ª forma más común, antes invisible
  ['inventaron un rumor sobre mí y todos lo creen', 'verbal', 'media'],
  ['están diciendo cosas de mí que no son verdad', 'otro', 'media'],
  // Pertenencias: 3ª forma más común, antes invisible
  ['me rompieron mi cuaderno otra vez', 'otro', 'media'],
  ['me esconden mis cosas todos los días', 'otro', 'media'],
  // Acoso por identidad: no para solo, porque el chico no puede dejar de ser lo que es
  ['me molestan por ser gordo', 'verbal', 'alta'],
  ['se burlan de mi por mi color de piel', 'verbal', 'alta'],
  ['me ponen apodos todos los dias', 'verbal', 'alta'],
  ['me dicen cosas por mi discapacidad', 'verbal', 'alta'],
  ['me molestan por mi acento', 'verbal', 'alta'],
  // Base
  ['no me dejan jugar en el recreo', 'exclusion', 'baja'],
  ['se burlan de mi ropa', 'verbal', 'baja']
];

let fallos = 0;
for (const [descripcion, tipo, esperado] of casos) {
  const real = clasificarDenuncia({ tipo, descripcion });
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗'} [${real}] "${descripcion.slice(0, 52)}"${ok ? '' : ` — esperaba ${esperado}`}`);
}

// Un adulto del colegio señalado nunca puede quedar en "baja"
const adulto = clasificarDenuncia({ tipo: 'verbal', descripcion: 'me trata mal', soloDece: true });
if (adulto === 'baja') { console.log('  ✗ adulto del colegio quedó en baja'); fallos++; }
else console.log(`  ✓ [${adulto}] adulto del colegio señalado`);

// Nota de voz sola: nadie puede leer palabras, que un humano la escuche pronto
const voz = clasificarDenuncia({ tipo: 'otro', descripcion: '', sinTexto: true });
if (voz === 'baja') { console.log('  ✗ nota de voz quedó en baja'); fallos++; }
else console.log(`  ✓ [${voz}] solo nota de voz`);

// Check-in: el nivel 1 siempre es crisis, y las palabras también
const ck = [
  [1, '', true], [2, '', false], [3, 'ya no quiero vivir', true],
  [5, 'un hombre mayor me pide fotos', true], [4, 'todo bien', false]
];
for (const [nivel, nota, esperado] of ck) {
  const { crisis } = evaluarCheckin({ nivel, nota });
  const ok = crisis === esperado;
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗'} check-in nivel ${nivel}${nota ? ` "${nota.slice(0,32)}"` : ''} → ${crisis ? 'crisis' : 'sin crisis'}`);
}

console.log(fallos === 0 ? '\nTRIAJE: todo correcto' : `\nTRIAJE: ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
