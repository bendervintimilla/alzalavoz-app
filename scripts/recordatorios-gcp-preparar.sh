#!/usr/bin/env bash
# Preflight local: no instala ni modifica recursos. Órdenes en RECORDATORIOS-GCP.md.
# El Job no sirve HTTP: --no-traffic no existe para Cloud Run Jobs.
set -euo pipefail
: "${ALZALAVOZ_IMAGE_DIGEST:?Hace falta construir y verificar la imagen del commit BZA3b}"
PROJECT="${GCP_PROJECT_ID:?Define GCP_PROJECT_ID}"
[[ "$ALZALAVOZ_IMAGE_DIGEST" =~ ^us-east1-docker\.pkg\.dev/${PROJECT}/apps/alzalavoz@sha256:[a-f0-9]{64}$ ]] || exit 2
JOB=alzalavoz-recordatorios-bza3b
SCHEDULER=alzalavoz-recordatorios-bza3b
EVIDENCE="${BZA3B_EVIDENCE_DIR:?Directorio para capturas UTC antes de cada cambio}"
mkdir -p "$EVIDENCE"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
# Es solo para recursos nuevos: no sobrescribir una instalación existente.
if gcloud run jobs describe "$JOB" --project="$PROJECT" --region=us-east1 --format='value(metadata.name)' > "$EVIDENCE/antes-job-$stamp.txt" 2> "$EVIDENCE/antes-job-$stamp.err"; then
  echo 'El Job existe: revisar estado y rollback antes de continuar.' >&2; exit 3
fi
# El operador debe distinguir NOT_FOUND de PERMISSION_DENIED antes de ejecutar.
if ! rg -q 'NOT_FOUND|not found|does not exist' "$EVIDENCE/antes-job-$stamp.err"; then
  echo 'No se acreditó NOT_FOUND; revisar el error sin modificar recursos.' >&2; exit 4
fi
echo 'Job ausente; falta comprobar Scheduler y revisar las órdenes del runbook.'
