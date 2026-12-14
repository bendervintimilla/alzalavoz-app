# Marco legal por país

> ⚠️ **Esto NO es asesoría legal.** Lo escribió un asistente de IA a partir de
> fuentes públicas para que un abogado tenga de dónde partir, no para
> sustituirlo. Antes de operar con un solo niño real en cualquiera de estos
> países, un abogado con firma tiene que revisarlo.

---

## 🇪🇨 Ecuador — LOPDP · **implementado**

| Requisito | Cómo lo cumple AlzaLaVoz |
|---|---|
| Consentimiento del representante legal para menores | El colegio lo recoge y lo certifica en el sistema; hasta entonces los menores de 15 no pueden registrarse |
| Desde los 15, consiente el propio adolescente | Pantalla de consentimiento explícita en la app para la franja 15-18 |
| Interés superior del menor por encima del consentimiento | Los casos con riesgo para el menor se conservan aunque se retire el consentimiento |
| Minimización de datos | No se pide nombre, cédula, correo, teléfono ni ubicación |
| Seguridad del tratamiento | AES-256-GCM en textos y en archivos; aislamiento por colegio |

**Pendiente**: registrar el tratamiento ante la Superintendencia de Protección de
Datos si el volumen lo exige, y designar responsable de protección de datos.

---

## 🇲🇽 México — LFPDPPP · **pendiente de adaptar**

Diferencias que hay que resolver antes de entrar:

1. **Aviso de privacidad obligatorio y con contenido tasado.** La ley mexicana
   exige un aviso de privacidad con elementos concretos (identidad del
   responsable, finalidades, medios para ejercer derechos ARCO, transferencias).
   El documento de `privacidad.md` no tiene ese formato.
2. **Derechos ARCO** (Acceso, Rectificación, Cancelación, Oposición) con
   procedimiento y plazos definidos. Hoy la app no tiene un flujo de ejercicio
   de derechos; hay que construirlo o definir el canal por escrito.
3. **Consentimiento de menores**: verificar si México reconoce una edad de
   consentimiento digital propio como los 15 de Ecuador. **Si no la reconoce,
   la franja 15-18 también necesitará consentimiento del tutor en México** — el
   código ya soporta bloquear por franja, solo habría que ampliarlo.
4. Designar responsable y domicilio en México.

---

## 🇺🇸 Estados Unidos — COPPA + FERPA · **pendiente, y es el más duro**

1. **COPPA** aplica a menores de 13 y exige **consentimiento parental
   verificable** — no basta con que el colegio diga que lo recogió. Los métodos
   aceptados incluyen firma con documento, tarjeta de crédito, videollamada o
   verificación de identidad. Esto es más estricto que lo que hoy implementamos.
2. **Excepción escolar**: en contexto educativo, un colegio puede consentir en
   nombre de los padres si el uso es exclusivamente educativo y el proveedor no
   usa los datos para otra cosa. AlzaLaVoz encaja, pero hay que documentarlo
   y contratarlo así con cada distrito.
3. **FERPA**: si los casos se consideran registros educativos, aparecen
   obligaciones de acceso de los padres — que **chocan de frente con el
   anonimato** que sostiene esta app. Esta es la tensión que hay que resolver
   con abogado ANTES de vender a un distrito, no después.
4. Leyes estatales de notificación de brechas, distintas en cada estado.

---

## Lo que NO cambia en ningún país

- Nunca se guarda el nombre real de un niño.
- Las familias no acceden a los casos.
- Ante riesgo vital, se actúa primero y se documenta después.
- No se promete que la app previene suicidios.
