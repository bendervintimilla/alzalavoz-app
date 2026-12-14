# AlzaLaVoz 🛡️

Canal seguro y anónimo para que niños y adolescentes denuncien bullying con
evidencias, y que esas denuncias lleguen a maestros y padres con un protocolo
de crisis claro. **Gratis para alumnos y padres. Siempre.**

Mercados: Ecuador → México → Estados Unidos.

## Correr en local

```bash
npm install
createdb alzalavoz_dev
npm run dev      # usa .env (no versionado)
```

El `.env` necesita:

```
DATABASE_URL=postgres://localhost/alzalavoz_dev
ALZALAVOZ_CLAVE_CIFRADO=<openssl rand -hex 32>
ALZALAVOZ_MASTER_KEY=<openssl rand -hex 24>
VAPID_PUBLIC_KEY=...      # npx web-push generate-vapid-keys
VAPID_PRIVATE_KEY=...
```

- App del alumno: http://localhost:4173
- Panel de adultos: http://localhost:4173/adulto.html

## Dar de alta un colegio

Los colegios se crean con la clave maestra (operación nuestra, no de usuarios):

```bash
curl -X POST $URL/api/colegios \
  -H "x-master-key: $ALZALAVOZ_MASTER_KEY" -H 'Content-Type: application/json' \
  -d '{"nombre":"Unidad Educativa X","pais":"ec"}'
```

Devuelve dos códigos de invitación:
- `ALZA-XXX-XXX` → se reparte a los **alumnos** (se registran anónimos con él)
- `GUIA-XXX-XXX` → se da a **docentes/DECE/padres** (crean cuenta con email)

Los códigos evitan 0/O y 1/I/L para poder dictarse por teléfono sin errores.

**Antes de repartirlos**, el colegio tiene que certificar que recogió el
consentimiento de las familias. Hasta entonces los menores de 15 no pueden
registrarse (los de 15 a 18 sí: consienten ellos mismos).

```bash
curl -X POST $URL/api/colegios/<ID>/consentimiento \
  -H "x-master-key: $ALZALAVOZ_MASTER_KEY" -H 'Content-Type: application/json' \
  -d '{"metodo":"Firma en la matrícula 2026-2027","por":"Rectorado"}'
```

## Qué hace

- **Identidad anónima**: alias + PIN con scrypt. Sin nombre real, correo ni teléfono.
- **PIN de emergencia (coacción)**: segundo PIN que abre una calculadora funcional
  y alerta en silencio al colegio. La sesión es **señuelo**: aunque alguien use la
  API directamente con ese token, ve una cuenta vacía. Es la protección real contra
  "alguien me obliga a abrir la app".
- **Botón de escape**: un toque o Esc → calculadora. Para volver, mantener presionada
  la pantalla de la calculadora 3 segundos.
- **Check-in emocional** con recursos de crisis inmediatos y alerta al panel.
- **Denuncias con evidencias**: texto, fotos/capturas/videos y nota de voz.
- **Triaje de severidad** (`server/triage.js`): baja/media/alta/crítica. Cubre las
  cinco formas de acoso más frecuentes en Ecuador según UNICEF — incluidas
  **rumores** y **robo de pertenencias**, que son la 2ª y 3ª y suelen pasarse por
  alto. La explotación sexual (grooming, sextorsión) entra siempre como crítica.
- **Recursos de crisis con horario**: la app sabe qué líneas están abiertas AHORA
  y las pone primero. La 171 de Ecuador cierra a las 20:00; a un niño de
  madrugada se le muestra el 911, no un número que no va a contestar.
- **Multi-colegio**: aislamiento total — un adulto solo ve datos de SU colegio,
  incluidas las evidencias (verificado con ataques cruzados).
- **PWA instalable** con nombre e ícono neutros ("Notas") y funcionamiento sin señal.
- **Web Push** a TODOS los adultos suscritos del colegio: una alerta crítica nunca
  depende de un solo adulto.
- **Cifrado en reposo** (AES-256-GCM) de descripciones, lugares, notas **y de las
  evidencias en disco**: quien vuelque la base o el volumen ve blobs, no lo que
  escribió ni lo que fotografió un niño.
- **CSP estricta** sin `unsafe-inline` ni `unsafe-eval`, y los archivos que suben
  los alumnos solo se sirven con tipos de una lista blanca.

## Decisiones que parecen detalles y no lo son

- **`CONFIAR_PROXY=1` solo va donde hay un proxy real delante** (Railway). Todos
  los frenos anti fuerza bruta dependen de identificar bien al cliente: sin proxy,
  confiar en `X-Forwarded-For` deja que cualquiera se los salte rotando el valor;
  con proxy, `req.ip` de Express da valores distintos en cada petición y los
  contadores no acumulan. Medido en producción: 4 IPs distintas en 6 peticiones
  del mismo equipo. `/salud` devuelve un hash de la IP atribuida y la batería
  comprueba que sea estable.
- **El límite de registros distingue código de colegio válido de inválido.** Un
  aula entera sale por UNA sola IP: un límite bajo no para bots, deja fuera a
  treinta niños el día del lanzamiento.

- **El bloqueo por intentos fallidos es por credencial + IP, no solo por alias.**
  Bloquear solo por alias dejaría que un acosador que conoce el alias de su
  víctima la encierre fuera de la app a base de PINs errados. Si una cuenta recibe
  muchos intentos desde varios sitios, el colegio recibe una alerta.
- **El HTML se pide siempre a la red** (con el cache como respaldo sin señal). Con
  cache primero, un teléfono que ya tenía la PWA instalada se quedaba con la
  versión vieja para siempre: los arreglos de seguridad no llegaban.
- **La calculadora del camuflaje no usa `eval` ni `Function`**: la CSP los bloquea
  y una calculadora que no suma delata al niño en el acto.
- **Al activar el camuflaje, la tapa se muestra ANTES de borrar los datos.** Si el
  borrado fallara a mitad, el niño ya está cubierto.

## Pruebas

```bash
MK=$(grep ALZALAVOZ_MASTER_KEY .env | cut -d= -f2) bash pruebas/bateria.sh
```

81 comprobaciones: flujo completo, aislamiento entre colegios, sesión señuelo del
PIN de coacción, roles (familias fuera de los casos), triaje, horarios de las
líneas de crisis, escalado, SSRF y cabeceras de seguridad. Correrla antes de
cada despliegue.

Dos pruebas unitarias aparte, para lo que decide si un niño recibe ayuda hoy:

```bash
node pruebas/triaje.mjs                      # severidad por categoría
node --env-file=.env pruebas/horarios.mjs    # qué línea está abierta a cada hora
```

## Estructura

```
server/index.js   API Express
server/db.js      Postgres + cifrado AES-256-GCM
server/tenants.js Colegios y códigos de invitación
server/auth.js    scrypt, sesiones (chico/adulto), rate limit
server/triage.js  Reglas de severidad — el corazón humano del sistema ⭐
server/push.js    Web Push + lista blanca anti-SSRF
server/whatsapp.js Avisos por WhatsApp (Cloud API) — sin contenido del caso
server/escalado.js Reavisa si nadie atiende ⭐
public/           App del alumno, panel de adultos, service worker
pruebas/          bateria.sh + unitarias de triaje y horarios
config/recursos/  Líneas de crisis por país, con horario y fecha de verificación
legal/            Privacidad, términos, protocolo del colegio, consentimiento
                  de familias y marco por país — BORRADORES, no asesoría legal
WHATSAPP.md       Cómo terminar de activar los avisos
```

## Infraestructura

Servicio web Node.js + Postgres + almacenamiento de evidencias (por ejemplo, Cloud Run + Cloud SQL o despliegue equivalente). Healthcheck en `/salud`.

## Lo que falta antes de operar con niños reales

1. ✅ ~~Verificar los números de crisis~~ — verificados el 2026-08-01 contra
   salud.gob.ec, gob.mx/conasama, 988lifeline.org y ministeriodegobierno.gob.ec.
   **Volver a verificarlos cada 6 meses**; la fecha está en cada JSON.
2. ✅ ~~Escalamiento de alertas~~ — `server/escalado.js`.
3. ✅ ~~Protocolo de respuesta~~ — borrador en `legal/protocolo-colegio.md`;
   **falta que lo revise un psicólogo infantil** y que cada colegio lo firme.
4. 🟡 **Consentimiento** — implementado según LOPDP: los menores de 15 no pueden
   registrarse hasta que el colegio certifique el consentimiento de las familias
   (`POST /api/colegios/:id/consentimiento`), y **de 15 en adelante consiente el
   propio adolescente** dentro de la app (ejercicio progresivo de derechos).
   Documentos en `legal/consentimiento-familias.md`. **Falta que un abogado los
   revise** y adaptarlos a México (LFPDPPP) y EE. UU. (COPPA/FERPA).
5. ⏳ **Auditoría de seguridad externa** antes de superar ~1.000 usuarios reales.
6. ⏳ Jerga local viva en `server/triage.js` (`TODO`): las listas actuales
   salen de datos publicados, no de cómo hablan los chicos hoy en Cuenca o
   Guayaquil. Sácala de las denuncias reales de los pilotos.
7. ⏳ WhatsApp: falta el token y aprobar la plantilla (ver `WHATSAPP.md`).

**Nunca prometemos** que la app previene suicidios. Prometemos: canal seguro,
adultos alertados en minutos, y ayuda a un toque.


### GCP: revisión aislada y publicación

`/health` y `/api/health` comprueban SQL; `/salud` conserva compatibilidad.
`ESCALADO_ACTIVO=0` apaga recordatorios en ensayos; no montar VAPID ni WhatsApp.
`MIGRACIONES_ACTIVAS=0` evita DDL al arrancar revisiones sobre esquemas preparados.
`DB_POOL_MAX` permite repartir conexiones de Cloud SQL (10 por defecto); conexión
limitada a 5 s e inactividad a 30 s. Escoger el presupuesto con el resto de apps.
No promover un ensayo: carece de notificaciones y usa otra base. Preparar una
revisión productiva independiente, con secretos numéricos y aprobación de tráfico.
Cloud Run con min=0 y CPU por petición no garantiza el temporizador de recordatorios.
Antes de producción, acordar un consumidor único con CPU permanente o job dedicado;
varias instancias pueden duplicar avisos. No activar otro consumidor sin coordinar
Railway. Los textos de legal/ son borradores y requieren la revisión indicada.
