# Consentimiento informado para familias

**Documento que el colegio entrega a los representantes legales antes de repartir
los códigos a los alumnos.**

> ⚠️ Borrador. Debe revisarlo un abogado especializado en protección de datos
> antes de usarlo con familias reales.

---

## Por qué te pedimos esto

La Ley Orgánica de Protección de Datos Personales del Ecuador exige el
consentimiento del representante legal para tratar datos de menores de 15 años.
**Desde los 15, el propio adolescente consiente por sí mismo** — la ley reconoce
el ejercicio progresivo de sus derechos, y la app se lo pide directamente a él.

## Qué es AlzaLaVoz

Un canal para que tu hijo o hija pueda contar, **de forma anónima**, si está
sufriendo acoso o si ve que se lo hacen a otro. Lo que cuenta llega al equipo
del colegio (DECE y docentes), que lo atiende según un protocolo escrito.

## Qué datos se guardan

| Se guarda | NO se guarda |
|---|---|
| Un alias que él mismo inventa | Su nombre real |
| Su colegio | Su cédula, correo o teléfono |
| Lo que cuenta y lo que sube | Su ubicación |
| Cómo dice que se siente | Identificadores de su celular |

Todo lo que escribe, y también las fotos que sube, se guardan **cifrados**. Quien
abriera la base de datos vería códigos, no lo que contó tu hijo.

## Quién lo puede leer

Solo el personal del colegio con rol asignado: DECE y docentes. **Las familias
no tienen acceso a los casos** — ni a los de otros alumnos ni al de su propio
hijo. Esto no es un descuido, es el punto central: si un chico supiera que sus
papás van a leer lo que escribe, muchos no escribirían. A veces el problema está
en casa. A veces solo temen la reacción.

Como representante sí puedes ver el pulso del colegio: cuántos casos llegaron,
cuántos se atendieron y cuántas alertas siguen sin atender. Si ese último número
no baja, tienes con qué preguntarle al colegio.

## Qué NO promete esta app

**No previene suicidios y no sustituye a una emergencia.** Lo que hace es acercar
ayuda antes y más rápido: un canal seguro, adultos avisados en minutos y los
números de crisis siempre a un toque. Ante peligro inmediato, se llama al 911.

## Tus derechos

Puedes pedir en cualquier momento acceso, rectificación o eliminación de los
datos, y retirar este consentimiento. Escribe a: ____________________

Si retiras el consentimiento, la cuenta de tu hijo deja de funcionar. Los casos
ya abiertos que impliquen riesgo para él o para otro menor pueden conservarse:
la ley pone el **interés superior del menor** por encima del consentimiento, y
un consentimiento que perjudique al niño se considera inválido.

---

**Nombre del representante legal:** ____________________

**Nombre del estudiante:** ____________________  **Curso:** __________

☐ **Autorizo** que mi representado use AlzaLaVoz en los términos descritos.

☐ **No autorizo.**

**Firma:** ____________________  **Cédula:** ____________  **Fecha:** __________

---

### Para el colegio

Una vez recogidas las autorizaciones, certifícalo en el sistema antes de repartir
los códigos. Hasta entonces, los menores de 15 no podrán registrarse:

```bash
curl -X POST $URL/api/colegios/<ID_COLEGIO>/consentimiento \
  -H "x-master-key: $ALZALAVOZ_MASTER_KEY" -H 'Content-Type: application/json' \
  -d '{"metodo":"Firma física en la matrícula 2026-2027","por":"Rectorado"}'
```

No se registra qué familia autorizó a qué alumno: eso ataría cada alias a una
familia y destruiría el anonimato del que depende todo lo demás.
