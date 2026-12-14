#!/bin/bash
# Batería completa de AlzaLaVoz: funcionalidad + los ataques ya conocidos.
# Repetible sobre la misma base: cada corrida usa identidades nuevas. Una
# batería que solo pasa con la base recién creada esconde regresiones.
set -u
B=${B:-http://localhost:4173}
MK=${MK:?falta MK}
# Crea datos: esta batería solo se ejecuta sobre una instancia local sintética.
node -e 'if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.argv[1]).hostname)) process.exit(1)' "$B" || exit 1
TMP_PRUEBAS=$(mktemp -d "${TMPDIR:-/tmp}/alzalavoz-bateria.XXXXXX") || exit 1
trap 'rm -rf "$TMP_PRUEBAS"' EXIT
SUF=$(date +%s)$RANDOM
NINO="halcon$SUF"
MAIL_A="dece$SUF@a.ec"
MAIL_B="prof$SUF@b.mx"
ok=0; fallo=0
comprueba() { # comprueba "nombre" "esperado" "obtenido"
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; ok=$((ok+1));
  else echo "  ✗ $1 — esperaba [$2], obtuve [$3]"; fallo=$((fallo+1)); fi
}
jq_() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
# El alta del personal exige master; el token se obtiene por login normal.
alta_personal() { # colegio email password nombre rol (datos sintéticos)
  curl -fsS -X POST "$B/api/colegios/$1/personal" -H "x-master-key: $MK" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$2\",\"password\":\"$3\",\"nombre\":\"$4\",\"rol\":\"$5\"}" > /dev/null || return 1
  curl -fsS -X POST "$B/api/adulto/login" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$2\",\"password\":\"$3\"}" | jq_ 'd["token"]'
}

echo "== Colegios =="
A=$(curl -s -X POST $B/api/colegios -H "x-master-key: $MK" -H 'Content-Type: application/json' -d '{"nombre":"Colegio A","pais":"ec"}')
Bc=$(curl -s -X POST $B/api/colegios -H "x-master-key: $MK" -H 'Content-Type: application/json' -d '{"nombre":"Colegio B","pais":"mx"}')
A_AL=$(echo "$A" | jq_ 'd["codigoAlumnos"]'); A_AD=$(echo "$A" | jq_ 'd["codigoAdultos"]')
A_ID=$(echo "$A" | jq_ 'd["id"]'); B_ID=$(echo "$Bc" | jq_ 'd["id"]')
B_AD=$(echo "$Bc" | jq_ 'd["codigoAdultos"]')

echo "== Regresiones de la auditoría =="
MK="$MK" B="$B" node "$(dirname "$0")/auditoria.mjs" > "$TMP_PRUEBAS/audit.out" 2>&1
comprueba "los 6 agujeros de la auditoría siguen cerrados" "si" "$(grep -q 'AUDITORIA: todo correcto' "$TMP_PRUEBAS/audit.out" && echo si || echo no)"

echo "== Sesiones =="
# En memoria, cada despliegue cerraba la sesion de todos: un nino a mitad de
# escribir su denuncia veia "sesion invalida". Ahora viven en Postgres.
comprueba "el token no viaja en claro a la base" "si" \
  "$(grep -q 'token_hash' "$(dirname "$0")/../server/auth.js" && ! grep -q 'INSERT INTO sesiones (token,' "$(dirname "$0")/../server/auth.js" && echo si || echo no)"
comprueba "token inventado no abre sesión" 401 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/mis-denuncias -H 'Authorization: Bearer inventado123')"
comprueba "sin cabecera tampoco" 401 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/mis-denuncias)"

echo "== Consentimiento (LOPDP) =="
# Menores de 15 no pueden registrarse hasta que el colegio certifique el
# consentimiento de las familias. De 15 en adelante consiente el propio chico.
SIN=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"menor$SUF\",\"pin\":\"1234\",\"franja\":\"medianos\"}")
comprueba "menor de 15 bloqueado sin consentimiento" "sin-consentimiento" "$(echo "$SIN" | jq_ 'd.get("motivo")')"
TEEN15=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"auto$SUF\",\"pin\":\"1234\",\"franja\":\"grandes\"}")
comprueba "de 15 en adelante consiente el propio chico" "si" "$(echo "$TEEN15" | jq_ '"si" if d.get("token") else "no"')"
comprueba "certificar sin master key = 401" 401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/colegios/$A_ID/consentimiento -H 'Content-Type: application/json' -d '{"metodo":"x","por":"y"}')"
comprueba "certificar sin método se rechaza" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/colegios/$A_ID/consentimiento -H "x-master-key: $MK" -H 'Content-Type: application/json' -d '{"metodo":"","por":""}')"
curl -s -X POST $B/api/colegios/$A_ID/consentimiento -H "x-master-key: $MK" -H 'Content-Type: application/json' -d '{"metodo":"Firma en matricula","por":"Rectorado"}' > /dev/null
curl -s -X POST $B/api/colegios/$B_ID/consentimiento -H "x-master-key: $MK" -H 'Content-Type: application/json' -d '{"metodo":"Firma en matricula","por":"Rectorado"}' > /dev/null
# Ojo: curl con comillas escapadas dentro de "$( ... )" llega vacío. Se asigna
# a una variable primero, como en el resto de la batería.
TRAS=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"menor2$SUF\",\"pin\":\"1234\",\"franja\":\"medianos\"}")
comprueba "tras certificar, el menor sí entra" "si" "$(echo "$TRAS" | jq_ '"si" if d.get("token") else "no"')"

comprueba "crear colegio sin master key = 401" 401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/colegios -H 'Content-Type: application/json' -d '{"nombre":"X"}')"

echo "== Alumno =="
T=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"$NINO\",\"pin\":\"1234\",\"pinCoaccion\":\"9999\"}" | jq_ 'd["token"]')
comprueba "registro devuelve token" "si" "$([ -n "$T" ] && echo si || echo no)"
# Lo que importa es que un código falso NO cree cuenta. Vale 400 (rechazado) o
# 429 (además bloqueado por insistir): el contador de códigos falsos dura una
# hora, así que en corridas seguidas sale 429 y también es correcto.
COD_MALO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/registro -H 'Content-Type: application/json' -d '{"codigoColegio":"ALZA-FAL-SO1","alias":"x9","pin":"1234"}')
comprueba "código de colegio inválido no crea cuenta" "si" "$([ "$COD_MALO" = 400 ] || [ "$COD_MALO" = 429 ] && echo si || echo no)"
SUG=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"$NINO\",\"pin\":\"5555\"}" | jq_ 'len(d.get("sugerencias",[]))')
comprueba "alias repetido ofrece sugerencias" 3 "$SUG"

echo "== Franja de edad =="
# El registro visual debe sobrevivir al cierre de sesión: si se pierde, un chico
# de 16 se reencuentra con la luciérnaga y abandona la app.
# Se crea UN solo usuario extra: el límite de registros por IP es real y con
# varias corridas seguidas en la misma hora se agota (y es correcto que se agote).
TG=$(curl -s -X POST $B/api/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"teen$SUF\",\"pin\":\"1234\",\"franja\":\"grandes\",\"compa\":\"pulso\"}")
comprueba "el registro devuelve la franja" "grandes" "$(echo "$TG" | jq_ 'd.get("franja")')"
comprueba "el registro devuelve el compañero" "pulso" "$(echo "$TG" | jq_ 'd.get("compa")')"
# Ojo: el cuerpo JSON se asigna a una variable antes de comparar. Meter un curl
# con comillas escapadas dentro de "$( ... )" rompe el escapado y llega vacío.
LOGIN_TEEN=$(curl -s -X POST $B/api/login -H 'Content-Type: application/json' -d "{\"alias\":\"teen$SUF\",\"pin\":\"1234\"}")
comprueba "la franja sobrevive al login" "grandes" "$(echo "$LOGIN_TEEN" | jq_ 'd.get("franja")')"
comprueba "el compañero sobrevive al login" "pulso" "$(echo "$LOGIN_TEEN" | jq_ 'd.get("compa")')"
# El alumno principal se registró sin franja: debe caer al valor por defecto.
LOGIN_NINO=$(curl -s -X POST $B/api/login -H 'Content-Type: application/json' -d "{\"alias\":\"$NINO\",\"pin\":\"1234\"}")
comprueba "sin franja cae a medianos" "medianos" "$(echo "$LOGIN_NINO" | jq_ 'd.get("franja")')"

echo "== Check-in y denuncias =="
CK=$(curl -s -X POST $B/api/checkin -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"nivel":1,"nota":"ya no quiero vivir"}')
comprueba "check-in nivel 1 marca crisis" "True" "$(echo "$CK" | jq_ 'd["crisis"]')"
echo "evidencia" > "$TMP_PRUEBAS/ev_bat.txt"
D=$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=fisico -F 'descripcion=me amenazaron con un cuchillo a la salida' -F lugar=recreo -F evidencias=@"$TMP_PRUEBAS/ev_bat.txt")
DID=$(echo "$D" | jq_ 'd["id"]')
comprueba "denuncia con arma = severidad alta" "alta" "$(echo "$D" | jq_ 'd["severidad"]')"
comprueba "denuncia leve = severidad baja" "baja" "$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=exclusion -F 'descripcion=no me dejan jugar' | jq_ 'd["severidad"]')"
comprueba "el alumno ve sus 2 denuncias" 2 "$(curl -s $B/api/mis-denuncias -H "Authorization: Bearer $T" | jq_ 'len(d)')"

echo "== PIN de coacción (señuelo) =="
TS=$(curl -s -X POST $B/api/login -H 'Content-Type: application/json' -d '{"alias":"'$NINO'","pin":"9999"}' | jq_ 'd["token"]')
comprueba "sesión de coacción ve cuenta vacía" "[]" "$(curl -s $B/api/mis-denuncias -H "Authorization: Bearer $TS")"
comprueba "coacción finge aceptar check-in" "True" "$(curl -s -X POST $B/api/checkin -H "Authorization: Bearer $TS" -H 'Content-Type: application/json' -d '{"nivel":3}' | jq_ 'd["ok"]')"
ANTES=$(curl -s $B/api/mis-denuncias -H "Authorization: Bearer $T" | jq_ 'len(d)')
curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $TS" -F tipo=fisico -F 'descripcion=señuelo' > /dev/null
comprueba "denuncia en coacción NO se guarda" "$ANTES" "$(curl -s $B/api/mis-denuncias -H "Authorization: Bearer $T" | jq_ 'len(d)')"

echo "== Adultos y aislamiento entre colegios =="
AD_A=$(alta_personal "$A_ID" "$MAIL_A" "clave-segura-1" "Marta" "dece")
AD_B=$(alta_personal "$B_ID" "$MAIL_B" "clave-segura-2" "Luis" "docente")
RES=$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_A")
comprueba "adulto A ve 2 denuncias" 2 "$(echo "$RES" | jq_ 'len(d["denuncias"])')"
comprueba "adulto A las ve descifradas" "me amenazaron con un cuchillo a la salida" "$(echo "$RES" | jq_ '[x for x in d["denuncias"] if x["tipo"]=="fisico"][0]["descripcion"]')"
comprueba "resumen informa totales" "2" "$(echo "$RES" | jq_ 'd["totales"]["denuncias"]')"
FID=$(echo "$RES" | jq_ '[x for x in d["denuncias"] if x["archivos"]][0]["archivos"][0]["id"]')
comprueba "adulto A abre la evidencia" 200 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/adulto/archivo/$FID -H "Authorization: Bearer $AD_A")"
comprueba "evidencia se sirve con mime neutro" "application/octet-stream" "$(curl -s -o /dev/null -D - $B/api/adulto/archivo/$FID -H "Authorization: Bearer $AD_A" | grep -i '^content-type' | tr -d '\r' | cut -d' ' -f2)"
comprueba "adulto B NO ve nada de A" 0 "$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_B" | jq_ 'len(d["denuncias"])')"
comprueba "adulto B NO baja evidencia de A" 404 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/adulto/archivo/$FID -H "Authorization: Bearer $AD_B")"
comprueba "adulto B NO cambia estado de A" 404 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID/estado -H "Authorization: Bearer $AD_B" -H 'Content-Type: application/json' -d '{"estado":"cerrada"}')"
comprueba "adulto A sí cambia estado" 200 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID/estado -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"estado":"en-revision"}')"
comprueba "token de adulto NO sirve de alumno" 401 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/mis-denuncias -H "Authorization: Bearer $AD_A")"
comprueba "token de alumno NO sirve de adulto" 401 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/adulto/resumen -H "Authorization: Bearer $T")"

echo "== Denuncia rápida, testigos y roles =="
echo "audio de prueba" > "$TMP_PRUEBAS/voz_bat.webm"
# Una nota de voz sola ya es una denuncia: obligar a escribir hace que un niño
# abandone a mitad.
VOZ=$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=otro -F descripcion= -F sobre=otro -F 'senalados=un chico de octavo' -F vozNota=@"$TMP_PRUEBAS/voz_bat.webm")
comprueba "denuncia SOLO con voz se acepta" "media" "$(echo "$VOZ" | jq_ 'd.get("severidad")')"
comprueba "sin texto ni voz se rechaza" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=otro -F descripcion=)"
# Señalar a un adulto del colegio nunca puede quedar en "baja": hay relación de
# poder y el niño no puede alejarse de esa persona.
ADU=$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=verbal -F 'descripcion=un profe me humilla' -F soloDece=true)
comprueba "denuncia contra adulto escala a alta" "alta" "$(echo "$ADU" | jq_ 'd.get("severidad")')"

DOC=$(alta_personal "$A_ID" "doc$SUF@a.ec" "clave-segura-3" "Docente" "docente")
DID_SD=$(echo "$ADU" | jq_ 'd["id"]')
comprueba "docente NO escribe nota en caso solo-DECE" 404 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID_SD/nota -H "Authorization: Bearer $DOC" -H 'Content-Type: application/json' -d '{"texto":"x"}')"
PAD=$(curl -s -X POST $B/api/adulto/registro -H 'Content-Type: application/json' -d "{\"codigoColegio\":\"$A_AD\",\"email\":\"pad$SUF@a.ec\",\"password\":\"clave-segura-4\",\"nombre\":\"Familia\",\"rol\":\"padre\"}" | jq_ 'd["token"]')
RES_DECE=$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_A")
RES_DOC=$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $DOC")
comprueba "el DECE sí ve la denuncia contra el adulto" "si" "$(echo "$RES_DECE" | jq_ '"si" if any(x["soloDece"] for x in d["denuncias"]) else "no"')"
comprueba "un docente NO la ve" "no" "$(echo "$RES_DOC" | jq_ '"si" if any(x["soloDece"] for x in d["denuncias"]) else "no"')"
comprueba "el panel marca quién es testigo" "si" "$(echo "$RES_DECE" | jq_ '"si" if any(x["sobre"]=="otro" for x in d["denuncias"]) else "no"')"
comprueba "el panel descifra a quién señalan" "un chico de octavo" "$(echo "$RES_DECE" | jq_ '[x["senalados"] for x in d["denuncias"] if x["senalados"]][0]')"
# ⚠️ Un padre podía leer lo que había contado CADA niño del colegio.
comprueba "una familia NO entra al panel de casos" 403 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/adulto/resumen -H "Authorization: Bearer $PAD")"
comprueba "una familia NO baja evidencias" 403 "$(curl -s -o /dev/null -w '%{http_code}' $B/api/adulto/archivo/$FID -H "Authorization: Bearer $PAD")"
comprueba "una familia NO cambia estados" 403 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID/estado -H "Authorization: Bearer $PAD" -H 'Content-Type: application/json' -d '{"estado":"cerrada"}')"
FAM=$(curl -s $B/api/familia/resumen -H "Authorization: Bearer $PAD")
comprueba "la familia sí ve el pulso del colegio" "si" "$(echo "$FAM" | jq_ '"si" if "ultimos30dias" in d else "no"')"
comprueba "el resumen de familia no trae casos" "no" "$(echo "$FAM" | jq_ '"si" if "denuncias" in d else "no"')"

echo "== Triaje =="
node "$(dirname "$0")/triaje.mjs" > "$TMP_PRUEBAS/triaje.out" 2>&1
comprueba "triaje correcto en todas las categorías" "si" "$(grep -q 'TRIAJE: todo correcto' "$TMP_PRUEBAS/triaje.out" && echo si || echo no)"
comprueba "sextorsión entra como crítica" "critica" "$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=ciberacoso -F 'descripcion=un senor me pide fotos y me amenaza con publicarlas' | jq_ 'd.get("severidad")')"
comprueba "rumores ya no quedan en baja" "media" "$(curl -s -X POST $B/api/denuncias -H "Authorization: Bearer $T" -F tipo=rumores -F 'descripcion=inventaron algo de mi' | jq_ 'd.get("severidad")')"

echo "== Recursos de crisis =="
REC=$(curl -s $B/api/recursos)
comprueba "cada recurso dice si está abierto" "si" "$(echo "$REC" | jq_ '"si" if all("abierto" in r for r in d["recursos"]) else "no"')"
comprueba "lo abierto va primero" "si" "$(echo "$REC" | jq_ '"si" if [r["abierto"] for r in d["recursos"]] == sorted([r["abierto"] for r in d["recursos"]], reverse=True) else "no"')"
comprueba "el 911 nunca aparece cerrado" "True" "$(echo "$REC" | jq_ '[r["abierto"] for r in d["recursos"] if "911" in r["contacto"]][0]')"
comprueba "los números están verificados y fechados" "si" "$(echo "$REC" | jq_ '"si" if d.get("_verificado") else "no"')"
# Prueba unitaria de horarios (la línea 171 cierra a las 20:00)
ENV_HORARIOS=()
[ ! -f "$(dirname "$0")/../.env" ] || ENV_HORARIOS=(--env-file="$(dirname "$0")/../.env")
node "${ENV_HORARIOS[@]}" "$(dirname "$0")/horarios.mjs" > "$TMP_PRUEBAS/horarios.out" 2>&1
comprueba "horarios correctos a lo largo del día" "si" "$(grep -q 'HORARIOS: todo correcto' "$TMP_PRUEBAS/horarios.out" && echo si || echo no)"

echo "== Backoffice: filtros y seguimiento =="
comprueba "filtrar por severidad alta" "si" "$(curl -s "$B/api/adulto/resumen?severidad=alta" -H "Authorization: Bearer $AD_A" | jq_ '"si" if all(x["severidad"]=="alta" for x in d["denuncias"]) and d["denuncias"] else "no"')"
comprueba "filtrar solo testigos" "si" "$(curl -s "$B/api/adulto/resumen?testigos=1" -H "Authorization: Bearer $AD_A" | jq_ '"si" if all(x["sobre"]=="otro" for x in d["denuncias"]) else "no"')"
comprueba "filtro inválido se ignora, no rompe" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/adulto/resumen?estado=borrame;DROP" -H "Authorization: Bearer $AD_A")"
comprueba "el orden pone lo grave primero" "si" "$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_A" | jq_ '"si" if [{"critica":0,"alta":1,"media":2,"baja":3}[x["severidad"]] for x in d["denuncias"]] == sorted([{"critica":0,"alta":1,"media":2,"baja":3}[x["severidad"]] for x in d["denuncias"]]) else "no"')"
comprueba "guardar nota interna" "True" "$(curl -s -X POST $B/api/adulto/denuncias/$DID/nota -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"texto":"Hablé con el tutor del curso"}' | jq_ 'd.get("ok")')"
comprueba "la nota vuelve descifrada y con autor" "Hablé con el tutor del curso" "$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_A" | jq_ '[n["texto"] for x in d["denuncias"] for n in x["notas"]][0]')"
comprueba "nota vacía se rechaza" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID/nota -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"texto":"   "}')"
comprueba "una familia NO escribe notas" 403 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/denuncias/$DID/nota -H "Authorization: Bearer $PAD" -H 'Content-Type: application/json' -d '{"texto":"x"}')"
comprueba "el historial viaja al panel" "si" "$(curl -s $B/api/adulto/resumen -H "Authorization: Bearer $AD_A" | jq_ '"si" if all("historial" in x for x in d["denuncias"]) else "no"')"

echo "== Alerta automática y escalado =="
# Una denuncia que no deja alerta es una denuncia que se pierde: antes, solo las
# críticas dejaban rastro y una "baja" solo disparaba un push.
ALE=$(echo "$RES_DECE" | jq_ 'len([a for a in d["alertas"] if a["tipo"] in ("denuncia","crisis")])')
comprueba "toda denuncia deja alerta rastreable" "si" "$([ "$ALE" -ge 2 ] && echo si || echo no)"
comprueba "la alerta trae cuánto lleva esperando" "si" "$(echo "$RES_DECE" | jq_ '"si" if all("minutosEsperando" in a for a in d["alertas"]) else "no"')"
comprueba "barrer escalado requiere clave maestra" 401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/escalado/barrer)"
comprueba "el barrido corre con clave maestra" "si" "$(curl -s -X POST $B/api/escalado/barrer -H "x-master-key: $MK" | jq_ '"si" if "colegios" in d else "no"')"

echo "== Avisos por WhatsApp =="
comprueba "el personal registra su número" "True" "$(curl -s -X POST $B/api/adulto/whatsapp -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"telefono":"+593 99 123 4567"}' | jq_ 'd.get("ok")')"
comprueba "número inválido se rechaza" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/whatsapp -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"telefono":"123"}')"
comprueba "una familia NO configura WhatsApp" 403 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/whatsapp -H "Authorization: Bearer $PAD" -H 'Content-Type: application/json' -d '{"telefono":"593991234567"}')"
comprueba "darse de baja funciona" "False" "$(curl -s -X POST $B/api/adulto/whatsapp -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"telefono":""}' | jq_ 'd.get("activo")')"
# El mensaje no puede llevar el caso: se comprueba en el código, no en la red.
comprueba "la plantilla de WhatsApp no manda el caso" "si" \
  "$(grep -A3 'parameters:' "$(dirname "$0")/../server/whatsapp.js" | grep -qE 'descripcion|alias|severidad|senalados' && echo no || echo si)"

echo "== SSRF en push =="
comprueba "endpoint interno rechazado" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/push-sub -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"subscription":{"endpoint":"http://postgres.railway.internal:5432/x"}}')"
comprueba "dominio disfrazado rechazado" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/push-sub -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"subscription":{"endpoint":"https://fcm.googleapis.com.evil.io/x"}}')"
comprueba "endpoint FCM real aceptado" 200 "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/adulto/push-sub -H "Authorization: Bearer $AD_A" -H 'Content-Type: application/json' -d '{"subscription":{"endpoint":"https://fcm.googleapis.com/fcm/send/abc","keys":{}}}')"

echo "== Aula entera desde una sola IP (día del lanzamiento) =="
# Un colegio sale a internet por UNA IP. Si el límite por IP es bajo, el día de
# la charla la mitad del curso no logra registrarse. 30 alumnos seguidos.
aula_ok=0
for i in $(seq 1 30); do
  cod=$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/registro -H 'Content-Type: application/json' \
    -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"aula$SUF-$i\",\"pin\":\"1234\"}")
  [ "$cod" = "200" ] && aula_ok=$((aula_ok+1))
done
comprueba "30 alumnos del aula se registran" 30 "$aula_ok"
# Y quien prueba códigos a ciegas sí se corta
inv=0
for i in $(seq 1 15); do
  cod=$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/registro -H 'Content-Type: application/json' \
    -d "{\"codigoColegio\":\"ALZA-NO-EXISTE\",\"alias\":\"bot$SUF-$i\",\"pin\":\"1234\"}")
  [ "$cod" = "429" ] && inv=$((inv+1))
done
comprueba "probar códigos a ciegas se bloquea" "si" "$([ "$inv" -gt 0 ] && echo si || echo no)"

echo "== La IP del cliente es estable y no falsificable =="
# Medido en producción: req.ip de Express daba CUATRO valores distintos en seis
# peticiones del mismo equipo, y con eso los frenos por IP no acumulaban nada.
H1=$(curl -s $B/salud | jq_ 'd["huellaCliente"]')
H2=$(curl -s $B/salud | jq_ 'd["huellaCliente"]')
H3=$(curl -s $B/salud | jq_ 'd["huellaCliente"]')
comprueba "misma IP en 3 peticiones seguidas" "si" "$([ "$H1" = "$H2" ] && [ "$H2" = "$H3" ] && echo si || echo no)"
HF=$(curl -s -H 'X-Forwarded-For: 9.9.9.9' $B/salud | jq_ 'd["huellaCliente"]')
comprueba "X-Forwarded-For falsificado no cambia la IP" "si" "$([ "$H1" = "$HF" ] && echo si || echo no)"

echo "== La lista blanca de mimes no ha crecido =="
# Si alguien añade text/html o image/svg+xml "para aceptar más formatos", vuelve
# el XSS de mismo origen con robo del token del DECE. Que falle aquí.
comprueba "sin text/html ni svg en mimes servibles" "si" \
  "$(grep -A6 'const MIMES_SEGUROS' "$(dirname "$0")/../server/index.js" | grep -qE "text/html|image/svg" && echo no || echo si)"
comprueba "evidencias se sirven como adjunto" "si" \
  "$(grep -q "Content-Disposition', 'attachment'" "$(dirname "$0")/../server/index.js" && echo si || echo no)"

echo "== Cabeceras de seguridad =="
H=$(curl -s -o /dev/null -D - $B/)
comprueba "CSP presente sin unsafe-inline" "si" "$(echo "$H" | grep -qi "content-security-policy" && ! echo "$H" | grep -qi "unsafe-inline" && echo si || echo no)"
comprueba "nosniff presente" "si" "$(echo "$H" | grep -qi 'x-content-type-options: nosniff' && echo si || echo no)"

echo
if [ "$fallo" -gt 0 ]; then
  # El límite de registros por IP es real: varias corridas seguidas en la misma
  # hora lo agotan y los fallos son de la batería, no de la app.
  CODIGO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/registro -H 'Content-Type: application/json' \
    -d "{\"codigoColegio\":\"$A_AL\",\"alias\":\"probe$SUF\",\"pin\":\"1234\"}")
  [ "$CODIGO" = "429" ] && echo "⚠️  Límite de registros por IP alcanzado: reinicia el servidor o espera una hora antes de fiarte de estos fallos."
fi
echo "RESULTADO: $ok correctas, $fallo fallidas"
[ "$fallo" -eq 0 ]
