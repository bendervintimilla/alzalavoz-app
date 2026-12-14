#!/usr/bin/env bash
set -euo pipefail
# El destino se recibe por entorno; no imprimirlo ni usar set -x.
: "${PGDATABASE:?Indica solo el nombre de una base terminada en _ensayo}"
[[ "$PGDATABASE" =~ ^[a-z][a-z0-9_]*_ensayo$ ]] || { echo 'RECHAZADO: destino fuera de ensayo' >&2; exit 2; }
[[ $# == 1 && -f "$1" ]] || { echo 'Uso: restaurar-ensayo.sh archivo.dump' >&2; exit 2; }
# PGHOST, PGPORT, PGUSER y PGPASSFILE se suministran por canal privado.
# Exigir destino vacío: nunca limpiar ni sobrescribir una base poblada.
tablas=$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")
[[ "$tablas" == 0 ]] || { echo 'RECHAZADO: public contiene tablas; usar otra base vacía de ensayo' >&2; exit 3; }
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$PGDATABASE" "$1"
psql -XAt -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L AS tabla, count(*) AS filas FROM %I.%I;', tablename, schemaname, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename \gexec
SQL
