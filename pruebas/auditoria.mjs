// Regresiones de la auditoría del 2026-08-01. Cada una de estas fue un fallo
// real y confirmado; si alguna vuelve a fallar, se ha reabierto un agujero.
const B = process.env.B || 'http://localhost:4173';
const MK = process.env.MK;
// Esta prueba crea cuentas y denuncias: jamás debe ejecutarse contra producción.
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(B).hostname)) {
  throw new Error('La auditoría solo se permite contra un servidor local con datos sintéticos.');
}
if (!MK) throw new Error('Falta MK de pruebas locales.');
let fallos = 0;
const ok = (nombre, cond, detalle = '') => {
  if (!cond) fallos++;
  console.log(`  ${cond ? '✓' : '✗'} ${nombre}${cond ? '' : ` — ${detalle}`}`);
};
const post = (ruta, datos, cab = {}) => fetch(B + ruta, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...cab }, body: JSON.stringify(datos)
}).then(r => r.json().then(j => ({ status: r.status, j })));
const form = (ruta, campos, cab = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return fetch(B + ruta, { method: 'POST', body: fd, headers: cab }).then(r => r.json().then(j => ({ status: r.status, j })));
};

const suf = Date.now();
const { j: col } = await post('/api/colegios', { nombre: 'Auditoria', pais: 'ec' }, { 'x-master-key': MK });
await post(`/api/colegios/${col.id}/consentimiento`, { metodo: 'p', por: 'p' }, { 'x-master-key': MK });
const { j: nino } = await post('/api/registro', { codigoColegio: col.codigoAlumnos, alias: `vic${suf}`, pin: '1234', pinCoaccion: '9999' });
const A = { Authorization: `Bearer ${nino.token}` };
await form('/api/denuncias', { tipo: 'verbal', descripcion: 'el profe Ramirez me toco y dijo que no contara', soloDece: 'true' }, A);

const altaDoc = await post(`/api/colegios/${col.id}/personal`, { email: `d${suf}@x.ec`, password: 'clave-larga-1', nombre: 'Ramirez', rol: 'docente' }, { 'x-master-key': MK });
if (altaDoc.status !== 200) throw new Error(`Falló el alta local de docente: ${altaDoc.status}`);
const { j: doc } = await post('/api/adulto/login', { email: `d${suf}@x.ec`, password: 'clave-larga-1' });
const { j: pad } = await post('/api/adulto/registro', { codigoColegio: col.codigoAdultos, email: `p${suf}@x.ec`, password: 'clave-larga-2', nombre: 'Familiar', rol: 'padre' });
const D = { Authorization: `Bearer ${doc.token}` };
const P = { Authorization: `Bearer ${pad.token}` };

// 1. El docente señalado NO puede leer el caso, tampoco por la alerta
const { j: panel } = await fetch(B + '/api/adulto/resumen', { headers: D }).then(r => r.json().then(j => ({ j })));
ok('el docente no ve la denuncia que lo señala', panel.denuncias.every(d => !d.soloDece));
ok('ni la lee en el detalle de la alerta',
   !panel.alertas.some(a => (a.detalle || '').includes('Ramirez')),
   'la alerta filtra el texto del caso');

// 2. Una familia no puede suscribirse al push del colegio
const wa = await post('/api/adulto/push-sub',
  { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/X', keys: {} } }, P);
ok('una familia NO se suscribe al push', wa.status === 403, `dio ${wa.status}`);
const vk = await fetch(B + '/api/adulto/vapid-key', { headers: P });
ok('una familia NO obtiene la clave VAPID', vk.status === 403, `dio ${vk.status}`);

// 3. La sesión señuelo responde igual que la real
const { j: real } = await post('/api/login', { alias: `vic${suf}`, pin: '1234' });
const { j: senuelo } = await post('/api/login', { alias: `vic${suf}`, pin: '9999' });
ok('el login señuelo trae los mismos campos',
   ['alias', 'franja', 'compa', 'token'].every(k => k in senuelo),
   `faltan: ${['alias','franja','compa','token'].filter(k => !(k in senuelo)).join(', ')}`);
const sev = async tok => (await form('/api/denuncias',
  { tipo: 'fisico', descripcion: 'me amenazaron con un cuchillo' }, { Authorization: `Bearer ${tok}` })).j.severidad;
const sReal = await sev(real.token), sFake = await sev(senuelo.token);
ok('el señuelo clasifica igual que la sesión real', sReal === sFake, `real=${sReal} señuelo=${sFake}`);
const ckReal = (await post('/api/checkin', { nivel: 1, nota: 'ya no quiero vivir' }, { Authorization: `Bearer ${real.token}` })).j;
const ckFake = (await post('/api/checkin', { nivel: 1, nota: 'ya no quiero vivir' }, { Authorization: `Bearer ${senuelo.token}` })).j;
ok('el check-in señuelo también', ckReal.crisis === ckFake.crisis && Boolean(ckReal.recursos) === Boolean(ckFake.recursos));

// 4. El reloj no dice si un alias existe ni si tiene PIN de emergencia
await post('/api/registro', { codigoColegio: col.codigoAlumnos, alias: `sin${suf}`, pin: '1234' });
const medir = async alias => {
  const t = [];
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    await post('/api/login', { alias, pin: '0000' });
    t.push(performance.now() - t0);
  }
  return t.sort((a, b) => a - b)[3];
};
const tNo = await medir(`fantasma${suf}`), tCon = await medir(`vic${suf}`), tSin = await medir(`sin${suf}`);
const ratio = Math.max(tNo, tCon, tSin) / Math.min(tNo, tCon, tSin);
ok('el tiempo de login no distingue nada', ratio < 1.4,
   `ratio ${ratio.toFixed(2)}x (no existe ${tNo.toFixed(0)}ms · con SOS ${tCon.toFixed(0)}ms · sin SOS ${tSin.toFixed(0)}ms)`);

console.log(fallos === 0 ? '\nAUDITORIA: todo correcto' : `\nAUDITORIA: ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
