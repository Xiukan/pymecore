# Arquitectura técnica — PYMECORE v2.0

## 1. Vista general

```
 Tienda (sin internet garantizado)                       Nube
┌──────────────────────────────────────┐          ┌──────────────────────┐
│ Navegador (React + Vite, puerto 8001)│          │ API NestJS MODO=cloud│
│              │ HTTP + JWT            │  HTTPS   │  /sync/lote (idemp.) │
│ API NestJS MODO=edge (puerto 3000) ──┼─outbox──▶│  licencia (lease)    │
│   ventas · caja · lotes · SII        │◀─lease───┤                      │
│ PostgreSQL 16 (pyme_edge)            │          │ PostgreSQL 16        │
└──────────────────────────────────────┘          └──────────────────────┘
```

- **Local primero:** toda operación del día (venta, caja, lotes, bajas) se resuelve contra la base del local. Internet solo se usa para sincronizar, informar al SII y renovar la licencia.
- **Outbox (ADR-02, DEC-07):** cada venta crea, en la misma transacción, su fila en `outbox_sync`. Un proceso periódico (`SYNC_INTERVALO_MS`) envía los pendientes en orden de secuencia local; la nube descarta duplicados por UUID. Las ventas sin folio se saltan y reintentan (D-07).
- **Licencia (lease):** JWT firmado por la nube con vigencia de 24 h más `LEASE_GRACIA_MIN` minutos; se valida sin conexión. Vencida, el local rechaza ventas.
- **Credenciales del SII (ADR-03, DEC-06, DEC-08):** certificado y CAF por rutas en `.env`, nunca versionados. Las pruebas y la demo usan material sintético generado al vuelo.

## 2. Componentes

| Componente | Tecnología | Ubicación |
|---|---|---|
| Interfaz | React 19, Vite, Tailwind | `erp-frontend/` |
| API (local y nube, mismo código) | NestJS 11, Prisma 7, Node 20 | `erp-backend/` (`MODO=edge` o `cloud`) |
| Base de datos | PostgreSQL 16 | Un contenedor por rol |
| Pruebas | Jest, supertest, Vitest, Playwright | `erp-backend/test`, `erp-frontend/e2e` |
| CI | GitHub Actions | `.github/workflows/ci.yml` |
| Despliegue de demostración | Docker Compose | `docker-compose.demo.yml` |

## 3. Módulos del backend relevantes para la versión

| Módulo | Responsabilidad | Invariantes protegidos |
|---|---|---|
| `transactions` | Ventas, devoluciones, mermas | Stock nunca negativo (actualización condicionada); idempotencia por clave |
| `lotes` | Lotes, FEFO, baja, reporte de pérdidas | Una sola baja por saldo (AC-10, AC-15); no se vende de lotes vencidos (D-11) |
| `caja` | Apertura, cierre, arqueo | Una caja abierta por usuario |
| `sync`, `nube`, `lease` | Outbox, recepción en la nube, licencia | Sin duplicados al reenviar (AC-SYNC-01) |
| `sii` | Emisión y estado del DTE (simulado) | Glosa de rechazo sin anular la venta (AC-04) |
| `auth` | JWT, roles, alcance por sucursal | Encargado solo opera su sucursal (AC-16) |

## 4. Dependencias principales

| Dependencia | Uso | Riesgo |
|---|---|---|
| `@prisma/client` 7 | Acceso a datos y migraciones | Migraciones no reversibles: volver atrás exige restaurar respaldo |
| `node-forge`, `@xmldom/xmldom` | Firma y verificación de DTE | Actualizadas por D-10; auditoría en el CI |
| `@nestjs/throttler` | Freno al login | — |
| `@nestjs/jwt` | Sesión y licencia | Secretos por variable de entorno |

Versiones exactas: `erp-backend/package.json`, `erp-frontend/package.json` y sus `pnpm-lock.yaml`.

## 5. Configuración

| Variable | Dónde | Para qué |
|---|---|---|
| `DATABASE_URL` | local y nube | Conexión a PostgreSQL |
| `JWT_SECRET`, `LEASE_SECRET` | local y nube | Firmas de sesión y licencia (mínimo 32 caracteres) |
| `MODO` | local y nube | `edge`, `cloud` o `local` (sin nube) |
| `CLOUD_URL`, `INSTALACION_ID`, `INSTALACION_SECRETO` | local | Conexión con la nube |
| `SYNC_INTERVALO_MS` | local | Frecuencia de envío de la cola |
| `SII_P12_PATH`, `SII_P12_PASSWORD`, `SII_CAF_PATH` | local | Certificado y CAF (no versionados) |
| `CORS_ORIGIN` | local | Origen permitido de la interfaz |

Plantilla: `erp-backend/.env.example`. La demo trae valores propios en `docker-compose.demo.yml`, válidos solo para demostración.

## 6. Decisiones vigentes

| ID | Decisión | Estado |
|---|---|---|
| ADR-02 / DEC-07 | Outbox con secuencia local + idempotencia por UUID | Vigente, confirmada por SPIKE-03 |
| ADR-03 / DEC-06 | Credenciales del SII por rutas en `.env` | Vigente, confirmada por SPIKE-02 |
| DEC-08 | No reescribir el historial; el certificado de pruebas expuesto se da por comprometido | Vigente (modifica ADR-03) |
| DEC-09 | Módulos heredados apagados por defecto, con sus pruebas | Vigente |

El Incremento 2 y la versión final no introducen drivers arquitectónicos nuevos: la baja de lotes, el reporte de pérdidas y D-11 viven en el módulo `lotes` y usan el mismo outbox.
