# Activar los avisos por WhatsApp

Meta app y portafolio ya creados. Falta un token y dos clics.

## Lo que ya está hecho

| Dato | Valor | Dónde |
|---|---|---|
| Meta App | **AlzaLaVoz** · ID `<META_APP_ID>` | developers.facebook.com |
| Portafolio de negocio | **Alzalavoz** (sin verificar) · ID `<BUSINESS_PORTFOLIO_ID>` | Business Manager |
| Número de prueba | **`<TEST_PHONE>`** | manda a 5 destinatarios registrados |
| Phone Number ID | `<WHATSAPP_PHONE_ID>` | variable `WHATSAPP_PHONE_ID` |
| WhatsApp Business Account | `<WHATSAPP_WABA_ID>` | variable `WHATSAPP_WABA_ID` |
| Plantilla | `alzalavoz_aviso` · **Utility** · Spanish (ECU) | ✅ **enviada a revisión** el 2026-08-01 |

## Lo que falta

### 1. El token — esto lo tienes que hacer tú (2 minutos)
El token no puede pasar por el chat: es una credencial. En
`developers.facebook.com` → app **AlzaLaVoz** → *Use cases* → *Connect on
WhatsApp* → **Step 1. Try it out**, copia el *Access token* y ponlo en Railway:

    railway variables --set WHATSAPP_TOKEN=EAAxxxxx -s alzalavoz

⚠️ El token de prueba **caduca en 24 horas**. Para producción hace falta un
token de sistema permanente: Business Settings → Users → System users → crear
uno, darle el rol sobre el app y generar token sin caducidad.

### 2. Esperar la aprobación de la plantilla
Ya está enviada a revisión en idioma **Spanish (ECU)** (`es_EC`, ya configurado
en Railway). Meta suele responder en minutos u horas. Si la rechaza, el motivo
aparece en WhatsApp Manager → Manage templates.

El texto es a propósito genérico:

> Hola. El canal AlzaLaVoz de {{1}} tiene casos sin atender. Entra al panel
> para revisarlos. Por seguridad, este mensaje no incluye ningún dato del caso
> ni del alumno.

La única variable `{{1}}` es el **nombre del colegio**. Nada del caso, ni el
alias del alumno, ni la severidad: un WhatsApp se lee en la pantalla de
bloqueo de un teléfono que puede estar compartido.

### 3. Registrar los números que van a recibir
Con el número de prueba solo llegan mensajes a 5 destinatarios dados de alta a
mano, en la misma pantalla *Step 1*. Añade ahí tu móvil para probar.

## Comprobar que quedó activo

    curl -s https://<APP_URL>/salud

Debe responder `"whatsapp": true`. Mientras sea `false`, el sistema no envía y
lo dice — nunca falla en silencio.

## Pendiente para producción
- Verificación del negocio (documentos de Alzalavoz) → Step 3
- Número propio en vez del de prueba → Step 2
- Token de sistema permanente
