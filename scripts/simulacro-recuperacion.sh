#!/usr/bin/env bash
# Simulacro de incidente: se pierden las ventas del local y se recuperan desde el respaldo.
# Deja la evidencia en respaldos/simulacro.txt. Solo para la demo (nunca en producción).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p respaldos
COMPOSE="docker compose -f docker-compose.demo.yml"
contar() { $COMPOSE exec -T db-edge psql -U pyme -d pyme_edge -tAc "SELECT count(*) FROM transacciones"; }
{
  echo "SIMULACRO DE RECUPERACIÓN — $(date '+%Y-%m-%d %H:%M') · commit $(git rev-parse --short HEAD 2>/dev/null || echo s/i)"
  ANTES=$(contar); echo "1. Transacciones antes del incidente: $ANTES"
  SALIDA=$(./scripts/respaldo.sh); RESPALDO=$(echo "$SALIDA" | sed -n 's/Respaldo listo en \([^ ]*\).*/\1/p'); echo "2. $SALIDA"
  $COMPOSE exec -T db-edge psql -U pyme -d pyme_edge -qc "SET client_min_messages = warning; TRUNCATE transacciones CASCADE" >/dev/null
  echo "3. Incidente: se borran las transacciones del local → quedan $(contar)"
  ./scripts/restaurar.sh "$RESPALDO" | sed 's/^/4. /'
  DESPUES=$(contar); echo "5. Transacciones después de restaurar: $DESPUES"
  [ "$ANTES" = "$DESPUES" ] && echo "RESULTADO: RECUPERADO (sin pérdida de datos)" || { echo "RESULTADO: FALLA ($ANTES ≠ $DESPUES)"; exit 1; }
} | tee respaldos/simulacro.txt
