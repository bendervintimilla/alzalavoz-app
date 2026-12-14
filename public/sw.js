// Service worker de AlzaLaVoz: instala la PWA, la mantiene usable sin señal y
// recibe las alertas push de los adultos.
const CACHE = 'alzalavoz-v26';
// Solo la app del alumno: el panel de adultos no tiene por qué quedar guardado
// en el teléfono de un niño.
const ESTATICOS = [
  '/', '/index.html', '/styles.css', '/app.js',
  '/manifest.json', '/icono-192.png', '/icono-512.png'
];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(ESTATICOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(
    caches.keys()
      .then(claves => Promise.all(claves.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // La API SIEMPRE va a la red: denuncias y alertas jamás se sirven de un cache.
  if (url.pathname.startsWith('/api/')) return;

  // El HTML va primero a la red. Servirlo desde el cache dejaba a los niños con
  // una versión antigua de la app —y con las cabeceras de seguridad que tenía
  // ese día— hasta vaciar el cache a mano. Un arreglo de seguridad tiene que
  // llegar en la siguiente apertura, no cuando el navegador quiera.
  if (req.mode === 'navigate' || req.destination === 'document') {
    ev.respondWith(
      fetch(req)
        .then(r => {
          // Solo se guarda una respuesta buena. Si Railway contesta con su
          // página de error durante un despliegue, cachearla dejaría al niño
          // viendo ese error cada vez que se quede sin señal, para siempre.
          if (r.ok) caches.open(CACHE).then(c => c.put(req, r.clone()));
          return r;
        })
        .catch(() => caches.match(req).then(c => c || caches.match('/index.html')))
    );
    return;
  }

  // El resto: se responde al instante desde el cache y se refresca por detrás,
  // así la próxima apertura ya trae la versión nueva aunque no toquemos CACHE.
  ev.respondWith(
    caches.match(req).then(enCache => {
      const desdeRed = fetch(req)
        .then(r => {
          if (r.ok) caches.open(CACHE).then(c => c.put(req, r.clone()));
          return r;
        })
        .catch(() => enCache);
      return enCache || desdeRed;
    })
  );
});

// Push de alertas para adultos
self.addEventListener('push', ev => {
  let datos = { titulo: 'AlzaLaVoz', cuerpo: 'Tienes una alerta pendiente.', url: '/adulto.html' };
  try { datos = { ...datos, ...ev.data.json() }; } catch { /* payload no-JSON */ }
  ev.waitUntil(self.registration.showNotification(datos.titulo, {
    body: datos.cuerpo,
    icon: '/icono-192.png',
    badge: '/icono-192.png',
    data: { url: datos.url }
  }));
});

self.addEventListener('notificationclick', ev => {
  ev.notification.close();
  const destino = ev.notification.data?.url || '/adulto.html';
  ev.waitUntil(clients.matchAll({ type: 'window' }).then(ventanas => {
    for (const v of ventanas) {
      if (v.url.includes('adulto') && 'focus' in v) return v.focus();
    }
    return clients.openWindow(destino);
  }));
});
