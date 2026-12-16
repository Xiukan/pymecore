# Operación, recuperación y observabilidad

Aplica a la versión candidata desplegada con `docker-compose.demo.yml` (un local y la nube, cada uno con su base).

## 1. Salud y estado

| Qué mirar | Cómo | Resultado esperado |
|---|---|---|
| Salud del local | `curl http://localhost:3000/health` | `{"status":"ok"}`; si la base no responde, 503 |
| Salud de la nube | `curl http://localhost:3100/health` | `{"status":"ok"}` |
| Estado de los contenedores | `docker compose -f docker-compose.demo.yml ps` | `edge` en `healthy`; el resto `Up` |
| Conexión con la nube y cola pendiente | Pie del menú de la interfaz, o `GET /sync/estado` | "En línea" y 0 pendientes; sin nube: "Sin conexión" y la cantidad en cola |
| Licencia | Aviso en la parte superior de la interfaz | Sin aviso; en período de gracia, aviso ámbar; vencida, aviso rojo y venta bloqueada |

## 2. Registros

```bash
docker compose -f docker-compose.demo.yml logs -f edge      # local: ventas, sincronización, SII
docker compose -f docker-compose.demo.yml logs -f cloud     # nube: lotes recibidos, duplicados
docker compose -f docker-compose.demo.yml logs --since 10m edge | grep -i -E "error|sync"
```

Los registros no incluyen contraseñas, tokens ni el certificado del SII.

## 3. Respaldo y restauración

```bash
./scripts/respaldo.sh                          # crea respaldos/<fecha>/ con ambas bases y el commit
./scripts/restaurar.sh respaldos/<fecha>       # reemplaza los datos actuales por los del respaldo
./scripts/simulacro-recuperacion.sh            # incidente simulado + recuperación, evidencia en respaldos/simulacro.txt
```

- Las bases viven en volúmenes (`pg-edge`, `pg-cloud`): sobreviven a `down` y a reinicios. `down -v` las borra.
- Frecuencia recomendada: un respaldo diario al cierre de caja, y antes de cada actualización de versión.

## 4. Incidentes conocidos

| Incidente | Señal | Qué hacer | Efecto en el negocio |
|---|---|---|---|
| Sin internet / nube caída | "Sin conexión" y la cola crece | Nada: el local sigue vendiendo. Al volver, la cola se envía sola sin duplicar (AC-SYNC-01) | Ninguno; las boletas se informan al SII al reconectar |
| Se cae el proceso del local | `/health` no responde | Docker lo reinicia (`restart: unless-stopped`); si no, `docker compose ... restart edge` | Venta detenida hasta que vuelve |
| Base del local dañada o datos borrados | Errores 500 / datos faltantes | `./scripts/restaurar.sh` con el último respaldo | Se pierde lo ocurrido después del respaldo |
| Licencia vencida | Aviso rojo, ventas rechazadas | Reconectar con la nube para renovar; la gracia da 60 min | Venta bloqueada |
| Sin folios disponibles | Ventas sin folio en la cola | Cargar un nuevo CAF; la cola salta esas ventas y reintenta (D-07) | Las demás ventas siguen sincronizando |
| Venta desde lote vencido | Mensaje "Hay N unidades vencidas…" | Dar de baja el lote vencido (Lotes → Vencimientos) | Correcto: impide vender producto vencido (D-11) |

## 5. Actualización y vuelta atrás

```bash
./scripts/respaldo.sh                                    # 1. respaldar
git fetch --tags && git checkout <nuevo-tag>             # 2. cambiar de versión
docker compose -f docker-compose.demo.yml up --build -d  # 3. reconstruir; las migraciones corren al iniciar
./scripts/humo-demo.sh                                   # 4. verificar → "HUMO: OK"
```

Si la verificación falla: `git checkout <tag-anterior>`, `./scripts/restaurar.sh <respaldo del paso 1>` y `up --build -d`. Restaurar el respaldo es obligatorio al volver atrás, porque las migraciones nuevas no se deshacen solas.

## 6. Escenario de falla demostrado

| Escenario | Script | Evidencia |
|---|---|---|
| Corte de la nube durante la venta y reconexión | `scripts/humo-demo.sh` | "HUMO: OK": ventas en corte llegan a la nube sin duplicados |
| Pérdida de datos del local y recuperación | `scripts/simulacro-recuperacion.sh` | `respaldos/simulacro.txt`: mismas transacciones antes y después |

## 7. Limitaciones

- Respaldo manual (no programado); un respaldo cada noche se agenda con `cron` en la máquina del local.
- Sin métricas centralizadas ni alertas automáticas: la observabilidad es `/health`, el estado de sincronización en pantalla y los registros de Docker.
- No se ensayó un corte continuo de 30 minutos.
