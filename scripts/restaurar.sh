#!/usr/bin/env bash
# Restaura un respaldo hecho con respaldo.sh. Reemplaza los datos actuales de la demo.
# Uso: ./scripts/restaurar.sh respaldos/<fecha>
set -euo pipefail
cd "$(dirname "$0")/.."
ORIGEN="${1:?Indique la carpeta del respaldo, por ejemplo respaldos/20261213-101500}"
COMPOSE="docker compose -f docker-compose.demo.yml"
[ -f "$ORIGEN/pyme_edge.dump" ] && [ -f "$ORIGEN/pyme_cloud.dump" ] || { echo "No hay respaldo completo en $ORIGEN"; exit 1; }

$COMPOSE stop edge cloud >/dev/null 2>&1
$COMPOSE exec -T db-edge pg_restore -U pyme -d pyme_edge --clean --if-exists --no-owner < "$ORIGEN/pyme_edge.dump"
$COMPOSE exec -T db-cloud pg_restore -U pyme -d pyme_cloud --clean --if-exists --no-owner < "$ORIGEN/pyme_cloud.dump"
$COMPOSE start cloud edge >/dev/null 2>&1
for _ in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000/health && break; sleep 2; done
curl -sf http://localhost:3000/health >/dev/null && echo "Restaurado desde $ORIGEN; el local responde /health" || { echo "El local no respondió tras restaurar"; exit 1; }
