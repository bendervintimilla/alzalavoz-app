# BZA3b · recordatorios, preparación sin publicación

El código está probado localmente y en simulación SQL de solo lectura en GCP.
No hay Job ni Scheduler creados por BZA3b. No habilitar envíos ahora.

`server/recordatorios-job.js` simula por defecto: fuerza read_only, no importa
notificadores, no arranca HTTP, no migra ni inicia intervalos. Solo emite conteos.
El modo de escritura exige RECORDATORIOS_APLICAR=1, RELEVO_RAILWAY_CONFIRMADO=1
y ESCALADO_ACTIVO=0. Esas variables no prueban por sí mismas el relevo.

`barrerConExclusion` usa una conexión dedicada y un advisory lock de PostgreSQL.
Cubre el Job y todas las entradas web que usen este código, incluidas llamadas
manuales y setInterval. No cubre las revisiones históricas ni el código antiguo
de Railway ni otra base de datos. Tras habilitar GCP hay que impedir el tráfico
a tags antiguos capaces de arrancar temporizadores y esperar sus instancias.
No promete entrega exactamente una vez: el código histórico absorbe fallos de
proveedores y un proceso puede morir entre el envío y el incremento. La aceptación
de entrega real sigue pendiente; no dar por resuelto ese problema con el lock.

Antes de cada mutación: describe/get-iam-policy, captura redactada y hora UTC.
Ninguna orden de este documento se ejecutó en BZA3b.

## Preparación del Job de simulación

Construir la imagen del commit local BZA3b, comprobar SUCCESS y digest. No usar
la imagen PA3: no incluye recordatorios-job.js. Exportar ALZALAVOZ_IMAGE_DIGEST
con ese digest; no es un secreto. Comprobar ausencia de recursos propios; abortar
ante errores de permisos, nunca interpretar cualquier error como NOT_FOUND.

```sh
gcloud run jobs describe alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --region=us-east1 --format=json
gcloud scheduler jobs describe alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --location=us-east1 --format=json
# Solo si ambos devuelven NOT_FOUND y después de guardar las capturas:
gcloud run jobs deploy alzalavoz-recordatorios-bza3b \
  --project=<GCP_PROJECT_ID> --region=us-east1 \
  --image="$ALZALAVOZ_IMAGE_DIGEST" --command=node --args=server/recordatorios-job.js \
  --service-account=<RUN_SERVICE_ACCOUNT> \
  --set-cloudsql-instances=<GCP_PROJECT_ID>:us-east1:<CLOUDSQL_INSTANCE> \
  --network=vpc-run --subnet=run-us-east1 --vpc-egress=all-traffic \
  --set-secrets=DATABASE_URL=<DATABASE_URL_SECRET>:1 \
  --set-env-vars=RECORDATORIOS_APLICAR=0,ESCALADO_ACTIVO=0 \
  --tasks=1 --parallelism=1 --max-retries=0 --task-timeout=60s --cpu=1 --memory=512Mi
gcloud run jobs execute alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --region=us-east1 --wait
```

Cloud Run Jobs no recibe tráfico HTTP y no admite --no-traffic. Cualquier
candidata web sí se debe desplegar con --no-traffic y su rollback escrito.
No se monta VAPID, WhatsApp ni clave de cifrado en el Job simulador.

## Scheduler autenticado, inicialmente pausado

Capturar IAM del Job antes de conceder invoker al scheduler existente. Usar
OAuth para jobs:run (no OIDC). El calendario inicial queda en febrero de 2028,
con el Job aún en modo simulación; después se pausa y se configura cada 5 min.
No modificar otros Scheduler, cuentas de servicio ni permisos de proyecto.

```sh
gcloud run jobs get-iam-policy alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --region=us-east1 --format=json
gcloud run jobs add-iam-policy-binding alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --region=us-east1 \
  --member=serviceAccount:<SCHEDULER_SERVICE_ACCOUNT> --role=roles/run.invoker
gcloud scheduler jobs create http alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --location=us-east1 \
  --schedule='0 0 29 2 *' --time-zone=Etc/UTC --http-method=POST --message-body='{}' \
  --uri=https://run.googleapis.com/v2/projects/<GCP_PROJECT_ID>/locations/us-east1/jobs/alzalavoz-recordatorios-bza3b:run \
  --oauth-service-account-email=<SCHEDULER_SERVICE_ACCOUNT>
gcloud scheduler jobs pause alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --location=us-east1
gcloud scheduler jobs update http alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --location=us-east1 --schedule='*/5 * * * *'
```

No ejecutar resume ni activar RECORDATORIOS_APLICAR mientras exista el consumidor
Railway, haya diferencias de datos pendientes o falte aceptación de entrega.
Para configurar el Job real habrá que montar claves existentes desde Secret
Manager por versiones numéricas. Meta no está autorizado en este trabajo.

## Rollback sin borrados

Del ensayo local: detener el proceso; no escribió datos productivos.
De una instalación futura del Scheduler: `gcloud scheduler jobs pause
alzalavoz-recordatorios-bza3b --project=<GCP_PROJECT_ID> --location=us-east1`.
Del Job futuro: `gcloud run jobs update alzalavoz-recordatorios-bza3b
--project=<GCP_PROJECT_ID> --region=us-east1
--update-env-vars=RECORDATORIOS_APLICAR=0,ESCALADO_ACTIVO=0`.
Pausar no cancela una ejecución ya iniciada ni revierte envíos; comprobar
finalización de ejecuciones antes de declarar relevo/reversión completados.
La reversión de IAM usa set-iam-policy con el archivo previo íntegro revisado;
no reemplazar políticas con una captura parcial. No borrar recursos.
