// Triaje de severidad de denuncias y check-ins.
//
// Este módulo decide QUÉ tan urgente es cada caso y cuándo se dispara el
// protocolo de crisis. Es la pieza con más impacto humano de toda la app: un
// falso negativo deja solo a un chico en riesgo; demasiados falsos positivos
// hacen que los adultos dejen de mirar las alertas.
//
// Las categorías salen de datos reales, no de intuición (UNICEF Ecuador y
// Vistazo, 2024): 6 de cada 10 adolescentes ecuatorianos de 11 a 18 años han
// sufrido acoso, y las formas más frecuentes son, en este orden:
//   1. insultos   2. rumores   3. robo de pertenencias   4. ciberacoso   5. violencia física
// Las dos del medio son las que más se pasan por alto, y aquí sí se detectan.

// ---------------------------------------------------------------------------
// Riesgo vital → CRÍTICA. Protocolo de crisis inmediato.
const PALABRAS_CRITICAS = [
  'suicid', 'suisid', 'matarme', 'me mato', 'quitarme la vida', 'no quiero vivir',
  'no quiero existir', 'desaparecer para siempre', 'mejor sin mi', 'mejor sin mí',
  'hacerme daño', 'hacerme dano', 'cortarme', 'me corto', 'lastimarme',
  'quiero morir', 'quiero morirme', 'ya no aguanto', 'ya no puedo mas', 'ya no puedo más'
];

// Explotación sexual de un menor. También CRÍTICA: hay un delito en curso y el
// patrón documentado (conseguir una imagen → chantajear con difundirla) empuja
// a los chicos a la desesperación antes de que ningún adulto se entere.
const PALABRAS_EXPLOTACION = [
  'grooming', 'sextorsion', 'sextorsión', 'sextin', 'sexting',
  'foto intima', 'fotos intimas', 'foto íntima', 'fotos íntimas',
  'desnud', 'sin ropa', 'nudes',
  // "pack" en boca de un adolescente hispanohablante casi siempre son imágenes
  // íntimas. Un falso positivo aquí solo significa que un adulto lee un caso de
  // más; un falso negativo, un chico sextorsionado al que nadie ve.
  ' pack', 'packs',
  'me pide fotos', 'quiere fotos mias', 'quiere fotos mías',
  'amenaza con publicar', 'va a publicar mis', 'difundir mis fotos',
  'un señor', 'un hombre mayor', 'un adulto me escribe'
];

// Violencia grave, amenaza o coacción → ALTA.
const PALABRAS_ALTAS = [
  'golpe', 'golpear', 'pegar', 'pegaron', 'pegan', 'patada', 'puñete', 'punete',
  'amenaz', 'amenasa', 'arma', 'cuchillo', 'navaja', 'pistola',
  'extorsion', 'extorsión', 'chantaje', 'me obligan', 'me obliga',
  'me siguen', 'me esperan a la salida', 'me esperan afuera',
  'grupo contra mi', 'grupo contra mí', 'todos contra mi', 'todos contra mí',
  'ya no quiero venir', 'no quiero ir al colegio', 'me da miedo ir'
];

// Acoso por lo que el chico ES, no por lo que hace: peso, color, discapacidad,
// orientación, nacionalidad, forma de hablar. UNICEF Ecuador lo documenta como
// el vector principal (38% recibe insultos y apodos ofensivos) y los alumnos
// con necesidades educativas especiales son los más golpeados.
// Se detecta por la ESTRUCTURA de la frase, no listando insultos: un niño no
// escribe el insulto, escribe "me molestan por ser...". Además, meter una lista
// de insultos en el repositorio no protege a nadie.
const PATRONES_DISCRIMINACION = [
  'por ser ', 'porque soy ', 'por mi color', 'por mi peso', 'por mi acento',
  'por como hablo', 'por cómo hablo', 'por mi forma de hablar',
  'por mi religion', 'por mi religión', 'por mi pais', 'por mi país',
  'porque no veo', 'porque no oigo', 'por mi discapacidad', 'mi condicion',
  'me ponen apodos', 'me pusieron un apodo', 'me puso un apodo',
  'se burlan de mi cuerpo', 'se burlan de mi ropa por',
  'me dicen cosas por', 'me molestan por'
];

// Rumores y difamación: la SEGUNDA forma más común y la más invisible, porque
// no deja marcas. Un rumor sostenido destruye la vida social de un chico.
const PALABRAS_RUMORES = [
  'rumor', 'rumores', 'chisme', 'chismes', 'inventaron', 'inventan',
  'dicen que yo', 'estan diciendo', 'están diciendo', 'hablan de mi', 'hablan de mí',
  'me difaman', 'mintieron sobre mi', 'mintieron sobre mí', 'subieron algo mio'
];

// Robo o destrucción de pertenencias: la TERCERA forma más común.
const PALABRAS_PERTENENCIAS = [
  'me robaron', 'me roban', 'me quitaron', 'me quitan',
  // Raíces en vez de formas completas: "esconden", "escondieron" y "esconde"
  // son la misma cosa, y un niño escribe la que le sale.
  'romp', 'dañ', 'danaron mi', 'escond', 'me destroz'
];

// TODO(Juan): esto cubre las CATEGORÍAS documentadas, pero sigue sin cubrir la
// jerga viva. Lo que falta y solo se consigue con chicos reales delante:
//   - los apodos y modismos concretos con que se insultan este año
//   - nombres de apps y de retos que circulen ahora
//   - cómo se dice en cada ciudad (Cuenca, Quito y Guayaquil no hablan igual)
// Sácalo de las denuncias de los pilotos, no de un diccionario: la jerga de un
// diccionario ya está muerta cuando se publica.
// Regla de diseño: ante la duda, escalar. Preferimos revisar de más.

export const SEVERIDADES = ['baja', 'media', 'alta', 'critica'];

function contiene(texto, lista) {
  const t = (texto || '').toLowerCase();
  return lista.some(p => t.includes(p));
}

// Clasifica una denuncia.
// `soloDece` = el alumno señala a un adulto del colegio.
// `sinTexto`  = llegó solo como nota de voz; las palabras no pueden decidir nada.
export function clasificarDenuncia({ tipo, descripcion, soloDece = false, sinTexto = false }) {
  const texto = `${tipo} ${descripcion}`;

  if (contiene(texto, PALABRAS_CRITICAS)) return 'critica';
  // Explotación sexual de un menor: delito en curso, nunca "alta" a secas.
  if (contiene(texto, PALABRAS_EXPLOTACION)) return 'critica';
  // Un adulto del colegio señalado: hay relación de poder y el niño no puede
  // alejarse de esa persona.
  if (soloDece) return 'alta';
  if (contiene(texto, PALABRAS_ALTAS)) return 'alta';
  // El acoso por identidad no se puede esquivar cambiando de conducta: el chico
  // no puede dejar de ser lo que es, así que no para solo y desgasta más.
  if (contiene(texto, PATRONES_DISCRIMINACION) || tipo === 'discriminacion') return 'alta';
  if (tipo === 'fisico' || tipo === 'ciberacoso') return 'media';
  // Rumores y pertenencias son la 2ª y 3ª forma más común de acoso. Que el
  // alumno las elija en el desplegable ya basta: no hace falta que además
  // acierte con las palabras.
  if (tipo === 'rumores' || tipo === 'pertenencias') return 'media';
  if (contiene(texto, PALABRAS_RUMORES) || contiene(texto, PALABRAS_PERTENENCIAS)) return 'media';
  // Sin texto no hay nada que clasificar: que un humano lo escuche pronto.
  if (sinTexto) return 'media';
  return 'baja';
}

// Evalúa un check-in emocional (nivel 1 = muy mal ... 5 = muy bien).
export function evaluarCheckin({ nivel, nota }) {
  const crisis = nivel <= 1
    || contiene(nota, PALABRAS_CRITICAS)
    || contiene(nota, PALABRAS_EXPLOTACION);
  const alerta = crisis || nivel <= 2 || contiene(nota, PALABRAS_ALTAS);
  return { crisis, alerta };
}
