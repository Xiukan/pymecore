# Manual de usuario — PYMECORE v2.0

Para el encargado o dueño de una tienda de insumos agrícolas, y para sus vendedores. Cada pantalla tiene además el botón **¿Cómo se usa?** con ayuda breve.

## Quién puede hacer qué

| Acción | Administrador | Encargado | Vendedor |
|---|---|---|---|
| Vender y abrir/cerrar caja | Sí | Sí | Sí |
| Ver vencimientos | Sí | Sí (su local) | Sí |
| Dar de baja lotes y ver "Pérdidas" | Sí | Sí (su local) | No |
| Cambiar el aviso de vencimiento por producto | Sí | Sí | No |
| Cambiar el aviso de toda la empresa | Sí | No | No |
| Crear usuarios y cambiar datos de la empresa | Sí | No | No |

## 1. Entrar

Abrir la dirección del local (en la demo, `http://localhost:8001`), escribir usuario y contraseña y pulsar **Ingresar**. Tras 5 intentos fallidos en un minuto, el acceso se frena un minuto.

## 2. Abrir la caja

**Caja → Abrir caja**, indicar el efectivo inicial. Sin caja abierta no se puede vender.

## 3. Vender (3 pasos)

1. **Buscar** el producto por nombre o código (atajo **F2**) y elegir la cantidad.
2. **Revisar** el detalle y el total; elegir boleta o factura (la factura pide RUT del cliente).
3. **Cobrar** con efectivo, tarjeta o transferencia (atajo **F3**).

La venta funciona **sin internet**: queda guardada en el local y se envía sola a la nube y al SII al volver la conexión. El pie del menú muestra "En línea" o "Sin conexión" y cuántas ventas esperan envío.

Si un producto solo tiene unidades de un lote vencido, la venta se rechaza con el aviso *"Hay N unidades vencidas…"*: primero hay que darlas de baja (paso 5).

## 4. Revisar vencimientos

**Vencimientos** muestra cada lote con su estado:

| Estado | Significa | Qué hacer |
|---|---|---|
| Vencido (rojo) | Ya pasó la fecha | Darlo de baja |
| Próximo a vencer (ámbar) | Vence dentro del aviso | Venderlo primero, rebajarlo o devolverlo al proveedor |
| OK | Vence más adelante | Nada |
| Sin dato | El producto no tiene fecha registrada | Registrar la fecha al recibir |

Las ventas sacan automáticamente primero el lote que vence antes.

## 5. Dar de baja un lote

En **Vencimientos**, botón **Dar de baja** del lote:
- **Vencido:** solo para lotes cuya fecha ya pasó.
- **Dañado:** para cualquier lote (saco roto, envase abierto); se puede indicar cantidad y observación.

La baja descuenta el lote y el stock y registra la pérdida a costo en la contabilidad. No se puede deshacer.

## 6. Ver pérdidas

**Pérdidas** muestra, para el período elegido, cuánto dinero se **perdió** (bajas por vencimiento) y cuánto se **salvó** (ventas de lotes que estaban próximos a vencer), por producto y en total. Sirve para saber si el aviso está ayudando.

## 7. Ajustar el aviso de vencimiento

- Para toda la empresa: **Datos de la empresa → Días de aviso de vencimiento** (por defecto 3).
- Para un producto: **Productos y stock → editar → Días de aviso** (por ejemplo, 30 para semillas). Dejarlo vacío vuelve al valor de la empresa.

## 8. Ver cómo va el negocio

**Cómo va el negocio** (menú Informes) muestra, para el período elegido:
- ventas, ticket promedio, margen y resultado, **comparados con el período anterior** del mismo largo (▲ sube, ▼ baja);
- **dinero en riesgo por vencimiento**: a costo, lo vencido que aún no se da de baja y lo que vence pronto, con la lista de lotes; el enlace **Ir a vencimientos** lleva a darlos de baja;
- **ventas por hora**, para saber cuándo reforzar la atención;
- productos más vendidos, medios de pago e inventario valorizado.

El vendedor ve las ventas, pero no los costos ni el dinero en riesgo.

## 9. Cerrar la caja

**Caja → Cerrar caja**, contar el efectivo e ingresarlo. El sistema muestra la diferencia con lo esperado.

## Problemas frecuentes

| Veo… | Hacer |
|---|---|
| "Sin conexión" | Seguir vendiendo; las ventas se envían solas al volver internet |
| Aviso ámbar de licencia | Conectar a internet en la próxima hora para renovarla |
| Aviso rojo "No se puede vender" | La licencia venció: conectar a internet y esperar la renovación |
| "Stock insuficiente" | Revisar el stock en **Productos y stock** o registrar la compra |
