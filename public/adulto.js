// Panel de adultos — todo el renderizado usa textContent/createElement:
// las descripciones vienen de niños y JAMÁS se interpretan como HTML.
let token = null;
let modoAcceso = 'login';
let rol = null;
const urlsTemporales = [];
const $ = id => document.getElementById(id);

async function api(ruta, opciones = {}) {
  const r = await fetch(ruta, {
    ...opciones,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opciones.body ? { 'Content-Type': 'application/json' } : {})
    }
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || 'Error');
  return datos;
}

function modo(m) {
  modoAcceso = m;
  $('form-registro').classList.toggle('oculto', m !== 'registro');
  $('tab-login').className = m === 'login' ? 'principal' : 'secundario';
  $('tab-registro').className = m === 'registro' ? 'principal' : 'secundario';
}

async function entrar() {
  try {
    const d = modoAcceso === 'registro'
      ? await api('/api/adulto/registro', {
          method: 'POST',
          body: JSON.stringify({
            codigoColegio: $('reg-codigo').value.trim().toUpperCase(),
            nombre: $('reg-nombre').value.trim(),
            rol: 'padre',
            email: $('email').value.trim(),
            password: $('password').value
          })
        })
      : await api('/api/adulto/login', {
          method: 'POST',
          body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value })
        });
    token = d.token;
    rol = d.rol;
    $('quien').textContent = `${d.nombre} — ${d.colegio}`;
    $('quien-familia').textContent = `${d.nombre} — ${d.colegio}`;
    $('acceso').classList.add('oculto');
    // Las familias NO ven los casos de otros alumnos: tienen su propia vista.
    if (rol === 'padre') {
      $('lema-panel').textContent = 'Vista para familias. Los casos concretos son de los alumnos y los atiende el equipo del colegio.';
      await cargarFamilia();
      $('panel-familia').classList.remove('oculto');
    } else {
      $('lema-panel').textContent = 'Aquí llegan los casos y las alertas. Los alumnos son anónimos: verás su alias, nunca su nombre.';
      await cargar();
      $('panel').classList.remove('oculto');
    }
  } catch (e) { alert(e.message); }
}

// ---------- Notificaciones push ----------
function base64aUint8(base64) {
  const relleno = '='.repeat((4 - base64.length % 4) % 4);
  const crudo = atob((base64 + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(crudo, c => c.charCodeAt(0));
}

async function activarPush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      alert('Este navegador no soporta notificaciones push.');
      return;
    }
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') { alert('Sin permiso de notificaciones no podremos avisarte de alertas.'); return; }
    const { clave } = await api('/api/adulto/vapid-key');
    if (!clave) { alert('El servidor no tiene push configurado.'); return; }
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64aUint8(clave)
    });
    await api('/api/adulto/push-sub', { method: 'POST', body: JSON.stringify({ subscription: sub }) });
    $('btn-push').textContent = '🔔 Alertas activadas en este dispositivo';
    $('btn-push').disabled = true;
  } catch (e) { alert(`No se pudo activar: ${e.message}`); }
}

// ---------- WhatsApp ----------
async function guardarWhatsapp(telefono) {
  try {
    const d = await api('/api/adulto/whatsapp', { method: 'POST', body: JSON.stringify({ telefono }) });
    if (!d.activo) { alert('Listo: ya no recibirás avisos por WhatsApp.'); $('wa-telefono').value = ''; return; }
    alert(d.configurado
      ? 'Guardado. Te avisaremos por WhatsApp cuando haya algo que atender.'
      : 'Número guardado. El envío por WhatsApp aún no está configurado en el servidor, así que por ahora no llegarán mensajes.');
  } catch (e) { alert(e.message); }
}

// Vista de familias: el pulso del colegio, sin un solo caso concreto.
async function cargarFamilia() {
  const d = await api('/api/familia/resumen');
  const cont = $('familia');
  cont.replaceChildren();
  const linea = (titulo, valor, nota) => {
    const caja = document.createElement('div');
    caja.className = 'tarjeta';
    const h = document.createElement('h3'); h.textContent = titulo;
    const v = document.createElement('p'); v.className = 'cifra'; v.textContent = valor;
    const n = document.createElement('p'); n.className = 'meta'; n.textContent = nota;
    caja.append(h, v, n);
    cont.appendChild(caja);
  };
  linea('Casos recibidos', String(d.ultimos30dias.recibidas), 'En los últimos 30 días, en todo el colegio');
  linea('Casos atendidos', String(d.ultimos30dias.atendidas), 'Cerrados o en seguimiento por el equipo');
  linea('Alertas sin atender', String(d.alertasPendientes), 'Si esto no baja, pregúntale al colegio');

  const ayuda = document.createElement('div');
  ayuda.className = 'tarjeta';
  const t = document.createElement('h3'); t.textContent = 'Si tu hijo o hija te cuenta algo';
  ayuda.appendChild(t);
  for (const r of d.recursos.recursos) {
    const div = document.createElement('div');
    div.className = 'ayuda';
    const n = document.createElement('strong'); n.textContent = r.nombre;
    const c = document.createElement('small'); c.textContent = r.cuando;
    div.append(n, ` — ${r.contacto}`, document.createElement('br'), c);
    ayuda.appendChild(div);
  }
  cont.appendChild(ayuda);
}

const SEV_TXT = { baja: '🟢 Baja', media: '🔵 Media', alta: '🟠 Alta', critica: '🔴 CRÍTICA' };
const TIPO_TXT = {
  verbal: 'Insultos/burlas', fisico: 'Físico', ciberacoso: 'Ciberacoso',
  discriminacion: 'Por identidad', rumores: 'Rumores', pertenencias: 'Pertenencias',
  exclusion: 'Exclusión', otro: 'Otro'
};

async function cargar() {
  // Las URLs de la tanda anterior se liberan: si no, cada refresco deja las
  // evidencias del colegio retenidas en memoria del navegador.
  while (urlsTemporales.length) URL.revokeObjectURL(urlsTemporales.pop());
  const q = new URLSearchParams();
  if ($('f-estado').value) q.set('estado', $('f-estado').value);
  if ($('f-severidad').value) q.set('severidad', $('f-severidad').value);
  if ($('f-testigos').checked) q.set('testigos', '1');
  const { denuncias, alertas, totales } = await api(`/api/adulto/resumen?${q}`);
  pintarAlertas(alertas.filter(a => !a.atendida));
  pintarDenuncias(denuncias);
  pintarTope(totales, denuncias.length, alertas.length);
}

// El panel muestra como máximo 200 casos. Si hay más, decirlo: callarlo haría
// creer al colegio que ya lo vio todo.
function pintarTope(totales, mostradasDen, mostradasAle) {
  const aviso = $('aviso-tope');
  if (!totales || (totales.denuncias <= mostradasDen && totales.alertas <= mostradasAle)) {
    aviso.classList.add('oculto');
    return;
  }
  aviso.textContent = `Mostrando las ${mostradasDen} denuncias y ${mostradasAle} alertas más recientes `
    + `de ${totales.denuncias} y ${totales.alertas} en total.`;
  aviso.classList.remove('oculto');
}

function pintarAlertas(alertas) {
  const cont = $('alertas');
  cont.replaceChildren();
  if (!alertas.length) return;
  const h = document.createElement('h2');
  h.textContent = `⚠️ Alertas activas (${alertas.length})`;
  cont.appendChild(h);
  const TITULO = {
    denuncia: alias => `Caso por atender — ${alias}`,
    coaccion: alias => `🚨 ${alias} usó su PIN de emergencia`,
    crisis: alias => `🚨 Posible crisis — ${alias}`,
    'cuenta-atacada': alias => `⚠️ Intentos de entrar a la cuenta de ${alias}`,
    sondeo: () => '⚠️ Alguien está probando apodos desde la red del colegio',
    'animo-bajo': alias => `Ánimo bajo — ${alias}`
  };
  for (const a of alertas) {
    const caja = document.createElement('div');
    caja.className = 'tarjeta alerta-caja';
    const tit = document.createElement('strong');
    tit.textContent = (TITULO[a.tipo] || (alias => `Alerta — ${alias}`))(a.alias);
    const det = document.createElement('p');
    det.textContent = a.detalle;
    const meta = document.createElement('p');
    meta.className = 'meta';
    // Cuánto lleva esperando es EL dato: convierte "hay una alerta" en
    // "llevamos dos días sin atender a un niño".
    const m = a.minutosEsperando || 0;
    const espera = m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} días`;
    meta.textContent = `${new Date(a.creadoEn).toLocaleString()} · lleva ${espera} sin atender`;
    if (a.recordatorios > 0) {
      const insistencia = document.createElement('span');
      insistencia.className = 'chip grave';
      insistencia.textContent = `Ya te avisamos ${a.recordatorios} ${a.recordatorios === 1 ? 'vez' : 'veces'}`;
      caja.appendChild(insistencia);
    }
    const btn = document.createElement('button');
    btn.className = 'secundario';
    btn.textContent = 'Marcar como atendida';
    btn.addEventListener('click', async () => {
      await api(`/api/adulto/alertas/${a.id}/atender`, { method: 'POST' });
      cargar();
    });
    caja.append(tit, det, meta, btn);
    cont.appendChild(caja);
  }
}

// Descarga la evidencia y la muestra según su tipo. El servidor ya limita el
// Content-Type a una lista segura, así que nada de lo que suba un alumno puede
// ejecutarse como HTML dentro de este panel.
async function abrirEvidencia(archivoId, mime, contenedor) {
  try {
    const r = await fetch(`/api/adulto/archivo/${archivoId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error('No se pudo abrir');
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    urlsTemporales.push(url);
    let el;
    if (mime?.startsWith('image/')) { el = document.createElement('img'); el.className = 'evidencia'; el.alt = 'Evidencia adjunta'; }
    else if (mime?.startsWith('video/')) { el = document.createElement('video'); el.className = 'evidencia'; el.controls = true; }
    else if (mime?.startsWith('audio/')) { el = document.createElement('audio'); el.controls = true; }
    else {
      el = document.createElement('a');
      el.textContent = '⬇️ Descargar archivo';
      el.href = url;
      el.download = `evidencia-${archivoId}`;
      contenedor.appendChild(el);
      return;
    }
    el.src = url;
    contenedor.appendChild(el);
  } catch (e) { alert(e.message); }
}

function pintarDenuncias(denuncias) {
  const cont = $('denuncias');
  cont.replaceChildren();
  if (!denuncias.length) {
    const p = document.createElement('p');
    p.className = 'sub';
    p.textContent = 'No hay denuncias todavía.';
    cont.appendChild(p);
    return;
  }
  for (const d of denuncias) {
    const caja = document.createElement('div');
    caja.className = `tarjeta denuncia sev-${d.severidad}`;

    const cab = document.createElement('div');
    cab.className = 'cabecera';
    const tit = document.createElement('strong');
    tit.textContent = `${SEV_TXT[d.severidad] || d.severidad} · ${TIPO_TXT[d.tipo] || d.tipo} · ${d.alias}`;
    const sel = document.createElement('select');
    sel.className = 'estado';
    for (const [v, t] of [['nueva', 'Nueva'], ['en-revision', 'En revisión'], ['atendida', 'Atendida'], ['cerrada', 'Cerrada']]) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t; o.selected = d.estado === v;
      sel.appendChild(o);
    }
    sel.addEventListener('change', async () => {
      await api(`/api/adulto/denuncias/${d.id}/estado`, { method: 'POST', body: JSON.stringify({ estado: sel.value }) });
      cargar();
    });
    cab.append(tit, sel);

    const desc = document.createElement('p');
    desc.textContent = d.descripcion;

    const etiquetas = document.createElement('p');
    etiquetas.className = 'etiquetas';
    if (d.sobre === 'otro') {
      const e = document.createElement('span');
      e.className = 'chip testigo';
      e.textContent = '👀 Lo cuenta un testigo, no la víctima';
      etiquetas.appendChild(e);
    }
    if (d.soloDece) {
      const e = document.createElement('span');
      e.className = 'chip grave';
      e.textContent = '🔒 Señala a un adulto del colegio';
      etiquetas.appendChild(e);
    }
    if (d.senalados) {
      const e = document.createElement('span');
      e.className = 'chip senalado';
      e.textContent = `Señala a: ${d.senalados}`;
      etiquetas.appendChild(e);
    }

    const meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = `${new Date(d.creadoEn).toLocaleString()}${d.lugar ? ` · Lugar: ${d.lugar}` : ''}`;

    caja.append(cab, desc, etiquetas, meta);

    const adjuntos = [...(d.archivos || []), ...(d.vozNota ? [{ ...d.vozNota, nombre: 'Nota de voz' }] : [])];
    if (adjuntos.length) {
      const fila = document.createElement('div');
      fila.className = 'adjuntos';
      const visor = document.createElement('div');
      adjuntos.forEach((a, i) => {
        const b = document.createElement('button');
        b.textContent = `📎 ${a.nombre || `Evidencia ${i + 1}`}`;
        b.addEventListener('click', () => abrirEvidencia(a.id, a.mime, visor));
        fila.appendChild(b);
      });
      caja.append(fila, visor);
    }

    // Historial y notas: un caso de acoso se atiende entre varias personas y a
    // lo largo de semanas. Sin esto, quien retoma el caso empieza de cero.
    const trabajo = document.createElement('details');
    trabajo.className = 'trabajo';
    const resumen = document.createElement('summary');
    resumen.textContent = `Seguimiento (${(d.notas || []).length} nota${(d.notas || []).length === 1 ? '' : 's'})`;
    trabajo.appendChild(resumen);

    for (const n of d.notas || []) {
      const nota = document.createElement('div');
      nota.className = 'ayuda';
      const autor = document.createElement('strong');
      autor.textContent = `${n.autor} · ${new Date(n.en).toLocaleString()}`;
      const txt = document.createElement('p');
      txt.textContent = n.texto;
      nota.append(autor, txt);
      trabajo.appendChild(nota);
    }
    for (const h of d.historial || []) {
      const linea = document.createElement('p');
      linea.className = 'meta';
      linea.textContent = `${new Date(h.en).toLocaleString()} — ${h.evento}${h.rol ? ` (${h.rol})` : ''}`;
      trabajo.appendChild(linea);
    }
    const campo = document.createElement('textarea');
    campo.placeholder = 'Qué se hizo, con quién se habló, qué sigue…';
    campo.rows = 2;
    const guardar = document.createElement('button');
    guardar.className = 'secundario';
    guardar.textContent = 'Guardar nota';
    guardar.addEventListener('click', async () => {
      if (!campo.value.trim()) return;
      try {
        await api(`/api/adulto/denuncias/${d.id}/nota`, { method: 'POST', body: JSON.stringify({ texto: campo.value }) });
        cargar();
      } catch (e) { alert(e.message); }
    });
    trabajo.append(campo, guardar);
    caja.appendChild(trabajo);

    cont.appendChild(caja);
  }
}

// ---------- Enganches ----------
for (const f of ['f-estado', 'f-severidad', 'f-testigos']) {
  $(f).addEventListener('change', () => cargar().catch(e => alert(e.message)));
}
$('btn-entrar').addEventListener('click', entrar);
$('btn-push').addEventListener('click', activarPush);
$('btn-wa').addEventListener('click', () => $('caja-wa').classList.toggle('oculto'));
$('btn-wa-guardar').addEventListener('click', () => guardarWhatsapp($('wa-telefono').value.trim()));
$('btn-wa-baja').addEventListener('click', () => guardarWhatsapp(''));
for (const b of document.querySelectorAll('[data-modo]')) {
  b.addEventListener('click', () => modo(b.dataset.modo));
}
$('password').addEventListener('keydown', e => { if (e.key === 'Enter') entrar(); });
