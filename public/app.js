// AlzaLaVoz — lógica del cliente (app del alumno)
let token = null;
let miAlias = null;
let grabador = null;
let audioVoz = null;
// Cuando el niño se camufla o cierra sesión, la grabación en curso debe morir.
// MediaRecorder.stop() encola su evento: sin esta bandera, el "onstop" llega
// después y vuelve a dejar su voz en memoria.
let descartandoGrabacion = false;
// Borrador SOLO en memoria (nunca en disco: en disco delataría al niño). Va
// atado al alias para que en un teléfono compartido nadie herede lo de otro.
let borrador = null;

const $ = id => document.getElementById(id);

// ---------- Registro visual según la edad ----------
// El producto es idéntico; cambia con quién parece que está hablando el niño.
// A los 16 nadie le cuenta algo grave a una luciérnaga.
let franja = 'medianos';
let compa = 'lumi';

// Cada franja tiene su repertorio: personajes para los pequeños, emblemas para
// los mayores. Nadie de 16 quiere un gatito, y nadie de 9 quiere un osciloscopio.
const COMPAS_POR_FRANJA = {
  peques: ['lumi', 'michi', 'uma', 'chispa'],
  medianos: ['lumi', 'michi', 'uma', 'chispa'],
  grandes: ['senal', 'pulso', 'orbita']
};

const TEXTOS = {
  peques: {
    lema: 'Aquí puedes contar lo que te pasa.<br>Nadie sabrá quién eres. Solo tú.',
    animoTitulo: '¿Cómo te sientes hoy?',
    animoPie: 'Toca la carita que más se parece a cómo estás',
    botonContar: 'Quiero contar lo que me pasa',
    cieloTitulo: 'Mi cielo',
    cieloPie: 'Cada cosa que cuentas es un farolillo. Se enciende más cuando alguien lo está atendiendo.',
    contarTitulo: 'Cuéntame qué pasó',
    contarSub: 'Tómate el tiempo que necesites.<br>Estás haciendo algo valiente.',
    botonEnviar: 'Soltar mi farolillo',
    graciasTitulo: 'Tu farolillo ya está en el cielo',
    graciasSub: 'Llegó seguro. Un adulto que te cuida lo va a leer.<br>Lo hiciste muy bien.',
    botonVolver: 'Volver a mi cielo',
    tipoLabel: '¿Qué está pasando?',
    descLabel: '¿Qué pasó?',
    vozLabel: '¿Prefieres contarlo hablando?',
    botonGrabar: '🎤 Grabar mi voz',
    checkinPh: '¿Quieres contarme algo más? (si no quieres, no pasa nada)',
    descPh: 'Con tus palabras. Todo lo que cuentes ayuda.',
    botonRapido: 'Contarlo rápido, hablando',
    rapidoTitulo: 'Cuéntalo hablando',
    rapidoSub: 'Aprieta y habla. Con eso basta.<br>Lo demás es opcional.',
    aQuienLabel: '¿A quién le está pasando?',
    quienLabel: '¿Quién lo está haciendo? (si quieres)',
    adultoLabel: 'Es un adulto del colegio',
    botonEnviarRapido: 'Enviar mi farolillo'
  },
  medianos: {
    lema: 'Cuenta lo que está pasando.<br>Nadie sabrá quién eres.',
    animoTitulo: '¿Cómo estás hoy?',
    animoPie: 'Elige lo que más se parece a cómo te sientes',
    botonContar: 'Contar lo que me pasa',
    cieloTitulo: 'Mi cielo',
    cieloPie: 'Cada cosa que cuentas es un farolillo. Brilla más según cómo avanza.',
    contarTitulo: 'Cuéntanos qué pasó',
    contarSub: 'Tómate el tiempo que necesites.<br>Hacer esto es de valientes.',
    botonEnviar: 'Enviar',
    graciasTitulo: 'Tu farolillo ya está en el cielo',
    graciasSub: 'Llegó seguro. Un adulto responsable lo va a revisar.',
    botonVolver: 'Volver a mi cielo',
    tipoLabel: '¿Qué está pasando?',
    descLabel: '¿Qué pasó?',
    vozLabel: '¿Prefieres contarlo hablando?',
    botonGrabar: '🎤 Grabar mi voz',
    checkinPh: '¿Quieres contar algo más? (opcional)',
    descPh: 'Con tus palabras. Todo lo que cuentes ayuda.',
    botonRapido: 'Contarlo rápido, hablando',
    rapidoTitulo: 'Cuéntalo hablando',
    rapidoSub: 'Aprieta y habla. Con eso basta.<br>Lo demás es opcional.',
    aQuienLabel: '¿A quién le está pasando?',
    quienLabel: '¿Quién lo está haciendo? (si quieres)',
    adultoLabel: 'Es un adulto del colegio',
    botonEnviarRapido: 'Enviar'
  },
  grandes: {
    lema: 'Reporta lo que está pasando.<br>Anónimo y cifrado. Nadie sabe quién eres.',
    animoTitulo: 'Cómo estás hoy',
    animoPie: 'Solo tú y el equipo del colegio ven esto',
    botonContar: 'Nuevo reporte',
    cieloTitulo: 'Mis reportes',
    cieloPie: 'Estado de cada reporte que has enviado.',
    contarTitulo: 'Qué pasó',
    contarSub: 'Cuanto más concreto, más fácil es actuar.',
    botonEnviar: 'Enviar reporte',
    graciasTitulo: 'Reporte enviado',
    graciasSub: 'Llegó cifrado. El equipo responsable del colegio lo va a revisar.',
    botonVolver: 'Ver mis reportes',
    tipoLabel: 'Tipo de situación',
    descLabel: 'Qué pasó',
    vozLabel: 'Nota de voz (opcional)',
    botonGrabar: 'Grabar audio',
    checkinPh: 'Añade contexto si quieres (opcional)',
    descPh: 'Qué pasó, quién estaba, cuándo y dónde. Cuanto más concreto, mejor.',
    botonRapido: 'Reporte rápido por voz',
    rapidoTitulo: 'Reporte por voz',
    rapidoSub: 'Mantén apretado y habla.<br>Todo lo demás es opcional.',
    aQuienLabel: '¿A quién le está pasando?',
    quienLabel: 'Quién lo está haciendo (opcional)',
    adultoLabel: 'Es un adulto del colegio',
    botonEnviarRapido: 'Enviar reporte'
  }
};

// Los botones del selector se rellenan clonando cada compañero: un <use> no
// pinta nada si el original está oculto, y ocultos están todos menos el activo.
// Al clon se le quitan los ids (para no duplicarlos); las referencias url(#...)
// siguen apuntando a los degradados originales, que sí resuelven.
function pintarSelectores() {
  const parser = new DOMParser();
  for (const b of document.querySelectorAll('.compas button')) {
    if (b.querySelector('svg')) continue;
    const original = $(`compa-${b.dataset.compa}`);
    if (!original) continue;
    // Se renombran los ids del clon Y sus referencias url(#...) para que sea
    // autocontenido: apuntar a los degradados del original no basta, porque el
    // original está oculto y algunos dejan de resolverse.
    const marca = `sel-${b.dataset.compa}-`;
    const texto = original.outerHTML
      .replace(/id="([^"]+)"/g, (_, i) => `id="${marca}${i}"`)
      .replace(/url\(#([^)]+)\)/g, (_, i) => `url(#${marca}${i})`);
    // El outerHTML de un <svg> incrustado en HTML no lleva xmlns, y sin él
    // parseFromString devuelve un error de parseo en vez del dibujo.
    const doc = parser.parseFromString(
      texto.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), 'image/svg+xml');
    if (doc.querySelector('parsererror')) continue;
    const clon = doc.documentElement;
    clon.removeAttribute('id');
    clon.removeAttribute('class');
    clon.setAttribute('aria-hidden', 'true');
    b.insertBefore(document.importNode(clon, true), b.firstChild);
  }
}

function aplicarCompa(c) {
  const permitidos = COMPAS_POR_FRANJA[franja];
  compa = permitidos.includes(c) ? c : permitidos[0];
  document.body.dataset.compa = compa;
  for (const b of document.querySelectorAll('.compas button')) {
    b.classList.toggle('elegida', b.dataset.compa === compa);
  }
}

function aplicarFranja(f, c) {
  franja = TEXTOS[f] ? f : 'medianos';
  document.body.dataset.franja = franja;
  // El repertorio cambia con la edad: se muestra el que toca y se reajusta la
  // elección si el compañero actual no pertenece a esta franja.
  $('compas').classList.toggle('oculto', franja === 'grandes');
  $('emblemas').classList.toggle('oculto', franja !== 'grandes');
  $('compas-label').textContent = franja === 'grandes' ? 'Elige tu emblema' : '¿Quién te acompaña?';
  // De 15 en adelante consiente el propio adolescente (LOPDP, ejercicio
  // progresivo de derechos). Por debajo, el consentimiento lo recoge el colegio
  // de las familias, así que aquí no se le pide nada al niño.
  $('consentimiento').classList.toggle('oculto', franja !== 'grandes');
  aplicarCompa(c || compa);
  const t = TEXTOS[franja];
  for (const el of document.querySelectorAll('[data-ph]')) {
    if (t[el.dataset.ph] !== undefined) el.placeholder = t[el.dataset.ph];
  }
  for (const el of document.querySelectorAll('[data-txt]')) {
    const valor = t[el.dataset.txt];
    if (valor === undefined) continue;
    // Solo se permite <br> del propio diccionario; nada de contenido externo.
    el.replaceChildren();
    valor.split('<br>').forEach((trozo, i) => {
      if (i) el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(trozo));
    });
  }
}

function mostrar(idPantalla) {
  document.querySelectorAll('.pantalla').forEach(p => p.classList.remove('activa'));
  $(idPantalla).classList.add('activa');
}

// Los alert() del navegador anuncian el dominio real ("alzalavoz.app dice:"),
// justo delante de quien no debe saber qué app es esta.
function avisar(mensaje) {
  const caja = $('aviso');
  caja.textContent = mensaje;
  caja.classList.remove('oculto');
  clearTimeout(avisar.temporizador);
  avisar.temporizador = setTimeout(() => caja.classList.add('oculto'), 6000);
}

async function api(ruta, opciones = {}) {
  let r;
  try {
    r = await fetch(ruta, {
      ...opciones,
      headers: {
        ...(opciones.body && !(opciones.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...opciones.headers
      }
    });
  } catch (e) {
    // "Failed to fetch" / "Load failed" no le dicen nada a un niño asustado.
    throw new Error(e.name === 'AbortError'
      ? 'Tardó demasiado. Revisa tu conexión e intenta otra vez.'
      : 'No hay conexión ahora mismo. Intenta otra vez en un momento.');
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(datos.error || 'Algo salió mal');
    err.datos = datos;
    throw err;
  }
  return datos;
}

// ---------- Sesión ----------
async function registrar() {
  if (franja === 'grandes' && !$('acepto').checked) {
    avisar('Marca la casilla para confirmar que entiendes qué pasa con tus datos.');
    return;
  }
  const caja = $('sugerencias');
  caja.replaceChildren();
  caja.classList.add('oculto');
  try {
    const d = await api('/api/registro', {
      method: 'POST',
      body: JSON.stringify({
        codigoColegio: $('reg-codigo').value.trim().toUpperCase(),
        alias: $('reg-alias').value.trim(),
        pin: $('reg-pin').value,
        pinCoaccion: $('reg-pin-sos').value || null,
        franja: document.querySelector('.franjas .elegida')?.dataset.franja || 'medianos',
        compa
      })
    });
    token = d.token; miAlias = d.alias;
    aplicarFranja(d.franja, d.compa);
    entrarHome();
  } catch (e) {
    // Alias ocupado: ofrecer alternativas de un toque en vez de dejar al niño
    // adivinando cuál está libre.
    if (e.datos?.sugerencias?.length) {
      for (const s of e.datos.sugerencias) {
        const b = document.createElement('button');
        b.className = 'secundario';
        b.textContent = s;
        b.addEventListener('click', () => { $('reg-alias').value = s; caja.classList.add('oculto'); });
        caja.appendChild(b);
      }
      caja.classList.remove('oculto');
    }
    avisar(e.message);
  }
}

async function entrar() {
  const alias = $('alias').value.trim();
  try {
    const d = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ alias, pin: $('pin').value })
    });
    if (d.camuflaje) { activarCamuflaje(); return; } // PIN de emergencia
    token = d.token; miAlias = alias;
    aplicarFranja(d.franja, d.compa);
    entrarHome();
  } catch (e) { avisar(e.message); }
}

function entrarHome() {
  $('home-alias').textContent = miAlias;
  // Si este mismo niño había dejado una denuncia a medias antes de camuflarse,
  // se la devolvemos: perder su relato es perderlo a él.
  if (borrador && borrador.alias === miAlias) {
    $('den-tipo').value = borrador.tipo;
    $('den-desc').value = borrador.desc;
    $('den-lugar').value = borrador.lugar;
    if (borrador.desc) avisar('Recuperamos lo que estabas escribiendo. Está en "Quiero denunciar algo".');
  }
  mostrar('pantalla-home');
  cargarDenuncias();
}

// Borra TODO rastro del niño de la pantalla y de la memoria. La usan tanto el
// camuflaje como "Cerrar sesión": en un teléfono compartido, lo que queda de
// uno acaba enviándose en la denuncia del siguiente.
// borrador: 'guardar' (camuflarse — su relato debe sobrevivir), 'descartar'
// (cerrar sesión a propósito: en un teléfono compartido no puede quedar nada)
// o 'conservar' (salir del camuflaje: ya se guardó al entrar, no tocarlo).
function limpiarRastro({ borrador: accion }) {
  if (accion === 'guardar') {
    borrador = miAlias && $('den-desc').value.trim()
      ? { alias: miAlias, tipo: $('den-tipo').value, desc: $('den-desc').value, lugar: $('den-lugar').value }
      : null;
  } else if (accion === 'descartar') {
    borrador = null;
  }
  token = null;
  miAlias = null;
  // La voz JAMÁS se conserva: es lo que más identifica a un niño.
  audioVoz = null;
  descartandoGrabacion = true;
  if (grabador?.state === 'recording') { try { grabador.stop(); } catch { /* ya parado */ } }
  grabador = null;

  for (const campo of document.querySelectorAll('#app input, #app textarea')) {
    if (campo.type === 'file') campo.value = null; else campo.value = '';
  }
  document.querySelectorAll('.animo button').forEach(b => b.classList.remove('elegido'));
  $('home-alias').textContent = '';
  $('estado-grabacion').textContent = '';
  $('btn-grabar').textContent = '● Grabar';
  $('caja-recursos').replaceChildren();
  $('caja-recursos').classList.add('oculto');
  $('sugerencias').replaceChildren();
  $('sugerencias').classList.add('oculto');
  $('lista-denuncias').replaceChildren();
  $('estado-rapido').textContent = '';
  $('grabador-texto').textContent = 'Mantén apretado para hablar';
  $('btn-grabar-rapido').classList.remove('grabando');
  sobreRapido = 'mi'; sobreDetalle = 'mi';
  for (const caja of ['sobre-rapido', 'sobre-detalle']) {
    $(caja).querySelectorAll('button').forEach((b, i) => b.classList.toggle('elegida', i === 0));
  }
  $('aviso').classList.add('oculto');
  mostrar('pantalla-inicio');
}

function salir() {
  limpiarRastro({ borrador: 'descartar' });
}

// ---------- Check-in emocional ----------
// Lumi reacciona: cuando el niño dice que está mal, se acerca y brilla más
// fuerte. Es la diferencia entre una app que registra un dato y una que
// acompaña a alguien.
const RESPUESTA_ANIMO = {
  peques: {
    1: 'Gracias por decírmelo. Hoy me quedo cerquita de ti.',
    2: 'Está bien no estar bien. Aquí estoy.',
    3: 'Gracias por contarme cómo vas.',
    4: '¡Qué bueno! Me alegra saberlo.',
    5: '¡Qué alegría! Guarda un poquito para mañana.'
  },
  medianos: {
    1: 'Gracias por decirlo. No tienes que pasar por esto solo.',
    2: 'Está bien no estar bien. Aquí estamos.',
    3: 'Gracias por contarnos cómo vas.',
    4: 'Nos alegra saberlo.',
    5: 'Qué bueno. Ojalá siga así.'
  },
  grandes: {
    1: 'Registrado. Si quieres hablar con alguien ahora, tienes los contactos abajo.',
    2: 'Registrado. Puedes escribir más detalle cuando quieras.',
    3: 'Registrado.',
    4: 'Registrado.',
    5: 'Registrado.'
  }
};

function lumiAcompana(nivel) {
  // Reacciona el compañero que el chico eligió, sea cual sea.
  const el = $(`compa-${compa}`);
  if (!el) return;
  document.querySelectorAll('.compa').forEach(c => c.classList.remove('cerca', 'contenta'));
  if (nivel <= 2) el.classList.add('cerca');
  else if (nivel >= 4) el.classList.add('contenta');
  $('etiqueta-animo').textContent = RESPUESTA_ANIMO[franja]?.[nivel] || '';
}

$('animo').addEventListener('click', async ev => {
  const btn = ev.target.closest('button');
  if (!btn) return;
  const nivel = Number(btn.dataset.nivel);
  document.querySelectorAll('.animo button').forEach(b => b.classList.remove('elegido'));
  btn.classList.add('elegido');
  lumiAcompana(nivel);
  try {
    const d = await api('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({ nivel, nota: $('checkin-nota').value })
    });
    if (d.crisis && d.recursos) mostrarRecursos(d.recursos, true);
    else if (nivel <= 2) avisar('Gracias por contármelo. Aquí estoy contigo. 💛');
  } catch { /* el check-in nunca debe romper la app */ }
});

function mostrarRecursos(rec, irAPantalla = false) {
  // Construcción con DOM seguro (textContent), nunca innerHTML con datos externos.
  const caja = $('caja-recursos');
  caja.replaceChildren();
  const titulo = document.createElement('h3');
  titulo.textContent = `💙 ${rec.mensaje}`;
  caja.appendChild(titulo);
  for (const r of rec.recursos) {
    const div = document.createElement('div');
    div.className = `ayuda recurso${r.abierto === false ? ' cerrado' : ''}`;
    const nombre = document.createElement('strong');
    nombre.textContent = r.nombre;
    const detalle = document.createElement('small');
    // Si la línea está cerrada ahora mismo, decirlo: que un niño llame y no le
    // conteste nadie es la peor confirmación de que no hay ayuda.
    detalle.textContent = r.abierto === false
      ? `${r.cuando} · Ahora está cerrada${r.nota ? ` — ${r.nota}` : ''}`
      : r.nota ? `${r.cuando} · ${r.nota}` : r.cuando;
    div.append(nombre, ` — ${r.contacto}`, document.createElement('br'), detalle);
    caja.appendChild(div);
  }
  caja.classList.remove('oculto');
  if (irAPantalla) mostrar('pantalla-gracias');
}

// ---------- Grabación de voz ----------
async function alternarGrabacion() {
  if (grabador?.state === 'recording') { grabador.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    descartandoGrabacion = false;
    grabador = new MediaRecorder(stream);
    const trozos = [];
    grabador.ondataavailable = e => trozos.push(e.data);
    grabador.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      // Si mientras tanto el niño se camufló o cerró sesión, la grabación se
      // tira: este evento llega DESPUÉS de la limpieza.
      if (descartandoGrabacion) { descartandoGrabacion = false; return; }
      audioVoz = new Blob(trozos, { type: grabador.mimeType });
      $('btn-grabar').textContent = '● Grabar de nuevo';
      $('estado-grabacion').textContent = '✓ Grabado';
      $('estado-rapido').textContent = '✓ Grabado. Ya puedes enviarlo.';
    };
    grabador.start();
    $('btn-grabar').textContent = '■ Detener';
    $('estado-grabacion').textContent = 'Grabando…';
  } catch { avisar('No pudimos acceder al micrófono.'); }
}

// ---------- Denuncia rápida ----------
// Mantener apretado y hablar. Escribir es la barrera que hace que un niño
// abandone a mitad; una nota de voz sola ya es una denuncia válida.
let sobreRapido = 'mi';
let sobreDetalle = 'mi';

for (const [caja, set] of [['sobre-rapido', v => sobreRapido = v], ['sobre-detalle', v => sobreDetalle = v]]) {
  $(caja).addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    for (const x of $(caja).querySelectorAll('button')) x.classList.toggle('elegida', x === b);
    set(b.dataset.sobre);
  });
}

async function grabarRapido(empezar) {
  const boton = $('btn-grabar-rapido');
  if (empezar) {
    if (grabador?.state === 'recording') return;
    await alternarGrabacion();
    if (grabador?.state === 'recording') {
      boton.classList.add('grabando');
      $('grabador-texto').textContent = 'Te escucho… suelta cuando termines';
    }
    return;
  }
  if (grabador?.state === 'recording') grabador.stop();
  boton.classList.remove('grabando');
  $('grabador-texto').textContent = 'Mantén apretado para hablar';
}

async function enviarRapido() {
  const boton = $('btn-enviar-rapido');
  if (boton.disabled) return;
  if (!audioVoz) {
    avisar('Primero mantén apretado el botón y cuéntalo hablando.');
    return;
  }
  const fd = new FormData();
  fd.append('tipo', 'otro');
  fd.append('descripcion', '');
  fd.append('sobre', sobreRapido);
  fd.append('senalados', $('rapido-quien').value.trim());
  fd.append('soloDece', $('rapido-adulto').checked ? 'true' : 'false');
  fd.append('vozNota', audioVoz, 'voz.webm');
  boton.disabled = true;
  boton.textContent = 'Enviando…';
  const corte = new AbortController();
  const temporizador = setTimeout(() => corte.abort(), 120000);
  try {
    const d = await api('/api/denuncias', { method: 'POST', body: fd, signal: corte.signal });
    audioVoz = null;
    $('rapido-quien').value = '';
    $('rapido-adulto').checked = false;
    $('estado-rapido').textContent = '';
    $('caja-recursos').classList.add('oculto');
    if (d.recursos) mostrarRecursos(d.recursos);
    mostrar('pantalla-gracias');
  } catch (e) {
    avisar(`${e.message} Tu grabación sigue aquí: intenta enviarla otra vez.`);
  } finally {
    clearTimeout(temporizador);
    boton.disabled = false;
    boton.textContent = TEXTOS[franja].botonEnviarRapido;
  }
}

// ---------- Denuncias ----------
const MAX_BYTES = 25 * 1024 * 1024;

async function enviarDenuncia() {
  const boton = $('btn-enviar');
  if (boton.disabled) return;

  // Avisar del tamaño ANTES de que suba minutos por 3G para recibir un error.
  for (const f of $('den-archivos').files) {
    if (f.size > MAX_BYTES) {
      avisar(`"${f.name}" pesa demasiado (máximo 25 MB). Prueba con una foto o un video más corto.`);
      return;
    }
  }

  const fd = new FormData();
  fd.append('tipo', $('den-tipo').value);
  fd.append('descripcion', $('den-desc').value.trim());
  fd.append('lugar', $('den-lugar').value.trim());
  fd.append('sobre', sobreDetalle);
  fd.append('senalados', $('den-quien').value.trim());
  fd.append('soloDece', $('den-adulto').checked ? 'true' : 'false');
  for (const f of $('den-archivos').files) fd.append('evidencias', f);
  if (audioVoz) fd.append('vozNota', audioVoz, 'voz.webm');

  // Con mala señal el envío tarda; sin bloquear el botón el niño toca varias
  // veces y llegan cinco copias de la misma denuncia.
  boton.disabled = true;
  boton.textContent = 'Enviando…';
  // Y sin límite de tiempo, una red que no cierra la conexión deja la app
  // congelada en "Enviando…" para siempre.
  const corte = new AbortController();
  const temporizador = setTimeout(() => corte.abort(), 120000);
  try {
    const d = await api('/api/denuncias', { method: 'POST', body: fd, signal: corte.signal });
    borrador = null;
    $('den-desc').value = ''; $('den-lugar').value = ''; $('den-archivos').value = '';
    audioVoz = null; $('estado-grabacion').textContent = '';
    $('btn-grabar').textContent = '● Grabar';
    $('caja-recursos').classList.add('oculto');
    if (d.recursos) mostrarRecursos(d.recursos);
    mostrar('pantalla-gracias');
  } catch (e) {
    // Nunca se borra lo que escribió: si falla la red, su relato sigue ahí.
    avisar(`${e.message} Lo que escribiste no se ha perdido: intenta enviarlo otra vez.`);
  } finally {
    clearTimeout(temporizador);
    boton.disabled = false;
    boton.textContent = 'Enviar denuncia';
  }
}

// El cielo del niño: cada cosa que ha contado es un farolillo. Cuanto más
// avanza su caso, más brilla — se entiende de un vistazo, sin leer nada.
const ESTADO_FAROL = {
  nueva: 'Recibido',
  'en-revision': 'Lo están viendo',
  atendida: 'Te ayudaron',
  cerrada: 'Cerrado'
};

async function cargarDenuncias() {
  try {
    const lista = await api('/api/mis-denuncias');
    const ul = $('lista-denuncias');
    ul.replaceChildren();
    if (!lista.length) {
      const li = document.createElement('li');
      li.className = 'vacio';
      li.textContent = 'Tu cielo todavía está esperando tu primera luz.';
      ul.appendChild(li);
      return;
    }
    for (const d of lista) {
      const li = document.createElement('li');
      li.className = `farolillo ${d.estado}`;

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 60 90');
      svg.setAttribute('aria-hidden', 'true');
      const uso = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      uso.setAttribute('href', '#farolillo');
      svg.appendChild(uso);

      const estado = document.createElement('span');
      estado.className = 'estado';
      estado.textContent = ESTADO_FAROL[d.estado] || d.estado;

      const fecha = document.createElement('span');
      fecha.className = 'etiqueta';
      fecha.textContent = new Date(d.creadoEn).toLocaleDateString();

      li.append(svg, estado, fecha);
      ul.appendChild(li);
    }
  } catch { /* silencioso */ }
}

// ---------- Camuflaje (calculadora) ----------
const TEMA_APP = '#0f1420';
const TEMA_CALC = '#f2f2f7';

function activarCamuflaje() {
  // La calculadora se muestra PRIMERO. Si el borrado fallara a mitad, el niño
  // ya está cubierto; al revés, un error dejaría su pantalla a la vista.
  $('camuflaje').classList.remove('oculto');
  // La barra de estado del móvil delataría una app oscura tras una calculadora
  // blanca.
  document.querySelector('meta[name="theme-color"]').content = TEMA_CALC;
  // Sobrevive a que el agresor recargue o tire de "pull to refresh".
  try { sessionStorage.setItem('vista', 'calc'); } catch { /* modo privado */ }
  try {
    limpiarRastro({ borrador: 'guardar' });
  } catch { /* la cobertura ya está puesta: eso es lo que protege al niño */ }
}

function quitarCamuflaje() {
  $('camuflaje').classList.add('oculto');
  document.querySelector('meta[name="theme-color"]').content = TEMA_APP;
  try { sessionStorage.removeItem('vista'); } catch { /* modo privado */ }
  // 'conservar': el borrador se guardó al camuflarse; borrarlo aquí le quitaría
  // al niño el relato que la app le prometió que seguía ahí.
  limpiarRastro({ borrador: 'conservar' });
}

// Si la última vista era la calculadora, la app arranca camuflada.
try {
  if (sessionStorage.getItem('vista') === 'calc') {
    $('camuflaje').classList.remove('oculto');
    document.querySelector('meta[name="theme-color"]').content = TEMA_CALC;
  }
} catch { /* modo privado */ }

const botonRapido = $('btn-grabar-rapido');
botonRapido.addEventListener('pointerdown', ev => { ev.preventDefault(); grabarRapido(true); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  botonRapido.addEventListener(ev, () => grabarRapido(false));
}
botonRapido.addEventListener('contextmenu', e => e.preventDefault());

$('btn-escape').addEventListener('click', activarCamuflaje);
document.addEventListener('keydown', e => { if (e.key === 'Escape') activarCamuflaje(); });

// ---------- Acciones de la interfaz ----------
// Un solo listener delegado: la CSP prohíbe los onclick inline, y así el HTML
// queda sin una línea de JavaScript.
// Selector de edad en el registro: la app se previsualiza al instante, para
// que el chico vea en qué se convierte antes de decidir.
$('franjas').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  document.querySelectorAll('.franjas button').forEach(x => x.classList.remove('elegida'));
  b.classList.add('elegida');
  aplicarFranja(b.dataset.franja);
});

// Elegir compañero: se aplica al instante para que el chico vea con quién va a
// hablar antes de decidir.
for (const caja of ['compas', 'emblemas']) {
  $(caja).addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (b) aplicarCompa(b.dataset.compa);
  });
}

pintarSelectores();
aplicarFranja('medianos');

const ACCIONES = {
  entrar,
  registrar,
  salir,
  grabar: alternarGrabacion,
  enviar: enviarDenuncia,
  'enviar-rapido': enviarRapido,
  'volver-home': () => { mostrar('pantalla-home'); cargarDenuncias(); }
};

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-accion], [data-pantalla]');
  if (!b) return;
  if (b.dataset.pantalla) return mostrar(b.dataset.pantalla);
  ACCIONES[b.dataset.accion]?.();
});

// Calculadora funcional (el camuflaje solo protege si es creíble: si no suma,
// quien obliga al niño a abrir la app se da cuenta al instante).
// Evaluación propia, sin eval ni Function: la CSP estricta los bloquea, y una
// calculadora rota delataría al niño.
const OPERADORES = ['+', '−', '-', '×', '÷'];

function calcular(expresion) {
  // Ojo con el signo menos: las teclas usan «−» (U+2212), no el guion ASCII.
  // Y «\d*\.?\d+» acepta «.5», que es como los niños escriben los decimales.
  let tokens = expresion.match(/\d*\.?\d+|[+\-−×÷]/g);
  if (!tokens?.length) return null;
  // Un operador colgante («5+» y pulsar «=») es lo más común al juguetear con
  // una calculadora: ninguna del mercado da error ahí.
  while (tokens.length && OPERADORES.includes(tokens[tokens.length - 1])) tokens.pop();
  // Menos inicial = número negativo, no una operación incompleta.
  if (tokens.length > 1 && (tokens[0] === '−' || tokens[0] === '-')) {
    tokens = [String(-Number(tokens[1])), ...tokens.slice(2)];
  }
  if (!tokens.length) return null;

  for (const ops of [['×', '÷'], ['+', '−', '-']]) {
    for (let i = 1; i < tokens.length - 1;) {
      if (!ops.includes(tokens[i])) { i++; continue; }
      const a = Number(tokens[i - 1]);
      const b = Number(tokens[i + 1]);
      if (Number.isNaN(a) || Number.isNaN(b)) return null;
      let r;
      if (tokens[i] === '×') r = a * b;
      else if (tokens[i] === '÷') r = b === 0 ? null : a / b;
      else if (tokens[i] === '+') r = a + b;
      else r = a - b; // «−» o «-»
      if (r === null) return null;
      tokens.splice(i - 1, 3, String(r));
      i = Math.max(i - 1, 1);
    }
  }
  const n = Number(tokens[0]);
  if (tokens.length !== 1 || Number.isNaN(n)) return null;
  // Recortar la basura de coma flotante (0.1+0.2) sin parecer una app rara.
  return String(Math.round(n * 1e10) / 1e10);
}

let calcExpr = '';
document.querySelector('.calc-teclas').addEventListener('click', ev => {
  const t = ev.target.closest('button');
  if (!t) return;
  const v = t.textContent;
  const pantalla = $('calc-pantalla');
  if (v === 'C') { calcExpr = ''; pantalla.textContent = '0'; return; }
  if (v === '=') {
    const r = calcular(calcExpr);
    calcExpr = r ?? '';
    pantalla.textContent = r ?? 'Error';
    return;
  }
  // Dos operadores seguidos: se queda el último, como en cualquier calculadora.
  if (OPERADORES.includes(v) && OPERADORES.includes(calcExpr.slice(-1))) {
    calcExpr = calcExpr.slice(0, -1);
  }
  calcExpr += v;
  pantalla.textContent = calcExpr;
});

// PWA: registrar el service worker (instalable + funciona sin señal)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Salir del camuflaje: mantener presionada la pantalla de la calculadora 3 s.
// Con un temporizador y no midiendo al soltar: en un móvil el dedo se mueve y
// el "pointerup" puede caer fuera del elemento — así el niño se quedaría
// encerrado en la calculadora sin forma de volver a la app.
const calcPantalla = $('calc-pantalla');
let temporizadorSalida = null;

calcPantalla.addEventListener('pointerdown', () => {
  clearTimeout(temporizadorSalida);
  temporizadorSalida = setTimeout(quitarCamuflaje, 3000);
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  calcPantalla.addEventListener(ev, () => clearTimeout(temporizadorSalida));
}
// Mantener pulsado en un móvil abre el menú de selección de texto encima; sin
// esto, el gesto de salida pelea con el navegador.
calcPantalla.addEventListener('contextmenu', e => e.preventDefault());
