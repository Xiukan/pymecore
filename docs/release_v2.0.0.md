# PYMECORE v2.0.0 — Notas de la versión

Versión de entrega del Taller. Control de vencimientos y pérdidas para tiendas de insumos agrícolas, con venta sin internet. SII simulado: no emite documentos tributarios reales.

## Procedencia

| Dato | Valor |
|---|---|
| Tag | `v2.0.0` |
| Commit | El que apunta el tag (`git rev-list -n 1 v2.0.0`) |
| Rama | `main` |
| Verificación | `resumen_pruebas.txt` regenerado sobre ese commit y CI en verde en el PR de liberación |
| Decisión | Go/No-Go en [`trazabilidad.md`](trazabilidad.md) §10 |

## Qué incluye

**Incremento 1:** venta en 3 pasos sin internet, caja, boleta con folio local, sincronización local → nube sin duplicados, licencia de 24 h, estado del DTE (aceptado o rechazado), alertas de vencimiento.

**Incremento 2:** dar de baja lotes vencidos o dañados, "Pérdidas por vencimiento" (perdido frente a salvado), aviso de vencimiento por producto.

**Panel del negocio (PBI-10):** comparación con el período anterior, ventas por hora y dinero en riesgo por vencimiento.

**Estabilización desde `v2.0-rc3`:**
- D-11: la venta ya no sale de lotes vencidos.
- D-12: accesibilidad del flujo comprometido (WCAG 2.1 AA, axe-core).
- D-14: una baja y una venta simultáneas del mismo lote ya no pueden responder 500 por bloqueo cruzado.
- D-13: el README y estas notas declaran que la prueba de humo necesita Node 20.
- Operación: volúmenes persistentes, reinicio automático, chequeo de salud, respaldo, restauración y simulacro de recuperación.
- Documentación: manual de usuario, arquitectura y operación.

## Instalar y ejecutar

Requisitos: Docker, y Node 20 para la prueba de humo y los datos de demostración.

```bash
git clone https://github.com/Xiukan/pymecore.git && cd pymecore
git checkout v2.0.0
docker compose -f docker-compose.demo.yml up --build -d
./scripts/humo-demo.sh            # → "HUMO: OK"
node scripts/datos-demo.mjs       # opcional: un día de uso de una tienda agrícola
```

Interfaz: http://localhost:8001 (`admin` / `admin1234`). Operación y recuperación: [`operacion.md`](operacion.md).

## Verificación

| Suite | Resultado |
|---|---|
| Escaneo de secretos | 0 hallazgos en la versión |
| Backend unitarias | 139 / 139 |
| Backend integración (PostgreSQL) | 129 / 129 |
| Frontend unitarias | 43 / 43 |
| Navegador (Playwright, incluye 6 de accesibilidad) | 33 / 33 |
| p95 de venta (meta ≤ 2 s) | Ver `resumen_pruebas.txt`; con la nube detenida, peor p95 312 ms (16-12-2026) |
| Recuperación | `simulacro-recuperacion.sh` → RECUPERADO |

## Limitaciones conocidas

- SII simulado, sin certificación (R-04).
- Un solo local por PYME (R-03).
- H-01 y H-02 no validadas (R-02).
- El historial de git conserva un certificado de pruebas sin validez tributaria (R-01, DEC-08).
- Dependencias de producción con vulnerabilidades conocidas, auditoría del 16-12-2026: servidor 1 crítica (`cross-spawn`, indirecta y solo en Windows) y 20 altas; interfaz 10 altas (R-10).
- Respaldo manual; sin ensayo de corte continuo de 30 minutos.

## Actualizar desde una versión anterior

Respaldar, cambiar de tag, reconstruir y verificar: [`operacion.md`](operacion.md) §5. Las migraciones no se deshacen solas: para volver atrás se restaura el respaldo.
