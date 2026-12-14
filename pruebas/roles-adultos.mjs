// Integración P9: solo contra una instancia LOCAL y una base sintética aislada.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const B = process.env.B || 'http://127.0.0.1:4173';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(B).hostname)) {
  throw new Error('Las pruebas de roles solo se permiten en localhost.');
}
const MK = process.env.MK;
if (!MK) throw new Error('Falta MK de pruebas locales.');
const master = { 'x-master-key': MK };
const suf = crypto.randomBytes(8).toString('hex');
let comprobaciones = 0;
const igual = (actual, esperado) => { assert.deepEqual(actual, esperado); comprobaciones++; };
async function post(ruta, datos, headers = {}) {
  const r = await fetch(B + ruta, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(datos)
  });
  return { status: r.status, j: await r.json() };
}
const cabSesion = token => ({ Authorization: `Bearer ${token}` });
async function get(ruta, token) {
  const r = await fetch(B + ruta, { headers: cabSesion(token) });
  return { status: r.status, j: await r.json() };
}
const colegio = await post('/api/colegios', { nombre: 'Roles sintéticos', pais: 'ec' }, master);
igual(colegio.status, 200);
const col = colegio.j;
const otro = await post('/api/colegios', { nombre: 'Otro colegio sintético', pais: 'ec' }, master);
igual(otro.status, 200);
const ruta = `/api/colegios/${col.id}/personal`;
const cuenta = (rol, extra = '') => ({
  email: `${rol}${extra}${suf}@example.invalid`, nombre: 'Persona sintética',
  password: 'solo-local-clave-123', rol
});

// Ataque original: ni el código válido ni una master key en la ruta pública
// permiten que el solicitante elija ser personal.
for (const rol of ['dece', 'docente']) {
  const datos = { ...cuenta(rol), codigoColegio: col.codigoAdultos };
  for (const headers of [{}, master]) {
    const r = await post('/api/adulto/registro', datos, headers);
    igual(r.status, 403);
    igual('token' in r.j, false);
  }
  igual((await post('/api/adulto/login', datos)).status, 401);
}
for (const rol of ['DECE', 'admin', '', null, ['dece']]) {
  igual((await post('/api/adulto/registro', { ...cuenta('invalido'), codigoColegio: col.codigoAdultos, rol })).status, 400);
}
const familia = await post('/api/adulto/registro', { ...cuenta('padre'), codigoColegio: col.codigoAdultos });
igual(familia.status, 200);
igual(familia.j.rol, 'padre');
igual((await get('/api/adulto/resumen', familia.j.token)).status, 403);
igual((await get('/api/familia/resumen', familia.j.token)).status, 200);

// Ni contraseña maestra errónea ni sesión de familia habilitan altas.
for (const headers of [{}, { 'x-master-key': 'incorrecta' }, cabSesion(familia.j.token)]) {
  igual((await post(ruta, cuenta('dece'), headers)).status, 401);
}
for (const cambios of [{ rol: 'padre' }, { rol: 'admin' }, { email: 'invalido' }, { nombre: '' }, { password: 'corta' }]) {
  igual((await post(ruta, { ...cuenta('dece'), ...cambios }, master)).status, 400);
}
igual((await post('/api/colegios/no-existe/personal', cuenta('dece'), master)).status, 404);

const sesiones = {};
for (const rol of ['dece', 'docente']) {
  const datos = cuenta(rol);
  const alta = await post(ruta, datos, master);
  igual(alta.status, 200);
  igual(alta.j.rol, rol);
  igual(Object.keys(alta.j).sort(), ['email', 'id', 'nombre', 'rol']);
  igual((await post(ruta, { ...datos, email: datos.email.toUpperCase() }, master)).status, 409);
  const login = await post('/api/adulto/login', datos);
  igual(login.status, 200);
  igual(login.j.rol, rol);
  sesiones[rol] = login.j.token;
  igual((await post(ruta, cuenta('dece', 'otro'), cabSesion(login.j.token))).status, 401);
}

// El alta autorizada conserva el aislamiento y la visibilidad solo-DECE.
const consentimiento = await post(`/api/colegios/${col.id}/consentimiento`, { metodo: 'sintético', por: 'pruebas' }, master);
igual(consentimiento.status, 200);
const alumno = await post('/api/registro', { codigoColegio: col.codigoAlumnos, alias: `rol${suf}`, pin: '1234' });
igual(alumno.status, 200);
const fd = new FormData();
fd.set('tipo', 'verbal'); fd.set('descripcion', 'Caso sintético contra un adulto'); fd.set('soloDece', 'true');
const denuncia = await fetch(B + '/api/denuncias', { method: 'POST', headers: cabSesion(alumno.j.token), body: fd });
igual(denuncia.status, 200);
const caso = await denuncia.json();
const panelDece = await get('/api/adulto/resumen', sesiones.dece);
igual(panelDece.status, 200);
igual(panelDece.j.denuncias.some(d => d.id === caso.id && d.soloDece), true);
const panelDocente = await get('/api/adulto/resumen', sesiones.docente);
igual(panelDocente.status, 200);
igual(panelDocente.j.denuncias.length, 0);
igual(panelDocente.j.alertas.length, 0);
igual((await post(`/api/adulto/denuncias/${caso.id}/nota`, { texto: 'No permitido' }, cabSesion(sesiones.docente))).status, 404);
const otraCuenta = cuenta('dece', 'otrocolegio');
igual((await post(`/api/colegios/${otro.j.id}/personal`, otraCuenta, master)).status, 200);
const otraSesion = await post('/api/adulto/login', otraCuenta);
igual(otraSesion.status, 200);
const otroPanel = await get('/api/adulto/resumen', otraSesion.j.token);
igual(otroPanel.status, 200);
igual(otroPanel.j.denuncias.length, 0);
igual((await post(`/api/adulto/denuncias/${caso.id}/nota`, { texto: 'No permitido' }, cabSesion(otraSesion.j.token))).status, 404);
console.log(`ROLES ADULTOS: ${comprobaciones} comprobaciones correctas`);
