#!/usr/bin/env bash
# Respalda las bases del local y de la nube de la demo en respaldos/<fecha>/.
# Uso: ./scripts/respaldo.sh   (con docker-compose.demo.yml levantado)
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.demo.yml"
DESTINO="respaldos/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DESTINO"
$COMPOSE exec -T db-edge pg_dump -U pyme -Fc pyme_edge > "$DESTINO/pyme_edge.dump"
$COMPOSE exec -T db-cloud pg_dump -U pyme -Fc pyme_cloud > "$DESTINO/pyme_cloud.dump"
git rev-parse --short HEAD > "$DESTINO/commit.txt" 2>/dev/null || true
echo "Respaldo listo en $DESTINO ($(du -sh "$DESTINO" | cut -f1))"
