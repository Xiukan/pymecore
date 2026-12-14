// Carga un día de uso normal de una tienda de insumos agrícolas en la demo.
// Uso: node scripts/datos-demo.mjs [http://localhost:3000]   (solo con docker-compose.demo.yml)
const API = process.argv[2] || 'http://localhost:3000';
const CASA = '00000000-0000-0000-0000-000000000001';
let token;

async function api(method, path, body, ok = true) {
  const r = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  if (ok && !r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return { status: r.status, data };
}
const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const hoy = dia(0);

token = (await api('POST', '/auth/login', { username: 'admin', password: 'admin1234' })).data.accessToken;
await api('PATCH', '/empresa', { diasAlertaVencimiento: 7 });

// nombre, precio, costo, aviso propio (días), lotes [cantidad, días al vencimiento]
const productos = [
  ['Semilla tomate híbrido 1000 sem.', 18990, 12500, 30, [[12, -5], [20, 12], [25, 90]]],
  ['Semilla lechuga 25 g', 4990, 2900, 30, [[30, 20], [40, 150]]],
  ['Fungicida cúprico 1 kg', 11990, 7800, null, [[8, -12], [15, 4], [30, 200]]],
  ['Insecticida piretroide 1 L', 15990, 10200, null, [[10, 2], [20, 180]]],
  ['Herbicida glifosato 5 L', 32990, 22500, null, [[6, -30], [18, 365]]],
  ['Fertilizante NPK 25 kg', 24990, 17900, null, [[60, 400]]],
  ['Urea granulada 25 kg', 21990, 15800, null, [[50, 300]]],
  ['Inoculante leguminosas 200 g', 6990, 3900, 15, [[15, -2], [25, 10], [20, 60]]],
];

const existentes = (await api('GET', '/items')).data;
const lista = Array.isArray(existentes) ? existentes : existentes.data;
if (lista.some((i) => i.codigoSku === 'AGRO-001')) {
  console.log('La demo ya tiene los datos simulados (AGRO-001). Nada que hacer.');
  process.exit(0);
}

const items = [];
for (const [i, [nombre, precio, costo, aviso, lotes]] of productos.entries()) {
  const sku = `AGRO-${String(i + 1).padStart(3, '0')}`;
  const item = (await api('POST', '/items', { codigoSku: sku, nombre, unidadMedida: 'UN', precioVenta: precio, costoPromedio: costo, ...(aviso && { diasAlertaVencimiento: aviso }) })).data;
  const total = lotes.reduce((a, [c]) => a + c, 0);
  await api('POST', '/stock', { sucursalId: CASA, itemId: item.id, stockActual: total, stockMinimo: Math.ceil(total / 5) });
  const creados = [];
  for (const [cantidad, dias] of lotes) {
    creados.push({ dias, ...(await api('POST', '/lotes', { itemId: item.id, sucursalId: CASA, cantidad, fechaVencimiento: dia(dias) })).data });
  }
  items.push({ ...item, precio, lotes: creados });
  console.log(`✓ ${sku} ${nombre}: ${total} unidades en ${lotes.length} lotes`);
}

// En la mañana el encargado retira lo vencido.
let bajas = 0;
for (const it of items) for (const l of it.lotes.filter((l) => l.dias < 0)) {
  if ((await api('POST', `/lotes/${l.id}/baja`, { motivo: 'VENCIDO' }, false)).status === 201) bajas++;
}
const npk = items.find((p) => p.codigoSku === 'AGRO-006');
await api('POST', `/lotes/${npk.lotes[0].id}/baja`, { motivo: 'DANADO', cantidad: 1, observacion: 'Saco roto en bodega' });
console.log(`✓ ${bajas} lotes vencidos dados de baja y 1 saco dañado`);

// Recién levantado, el local obtiene la licencia de la nube en su primer ciclo de sincronización.
for (let i = 0; i < 30; i++) {
  const e = (await api('GET', '/sync/estado', null, false)).data;
  if (!e?.licencia || e.licencia.vigente) break;
  await new Promise((r) => setTimeout(r, 2000));
}

// Caja y ventas del día.
const actual = (await api('GET', '/caja/actual', null, false)).data;
if (!actual?.id) await api('POST', '/caja/abrir', { sucursalId: CASA, montoApertura: 50000 });
let ventas = 0;
let motivo;
for (let v = 0; v < 30; v++) {
  const elegidos = [...items].sort(() => Math.random() - 0.5).slice(0, rnd(1, 3));
  const detalles = elegidos.map((p) => ({ itemId: p.id, cantidad: rnd(1, 3), precioUnitario: p.precio }));
  const medioPago = ['Efectivo', 'Tarjeta', 'Transferencia'][rnd(0, 2)];
  const r = await api('POST', '/transactions', { sucursalId: CASA, tipoTransaccion: 'VENTA', medioPago, detalles }, false);
  if (r.status === 201) ventas++;
  else motivo ??= r.data?.message;
}
console.log(`✓ ${ventas} ventas registradas${motivo ? ` (rechazos, por ejemplo: ${motivo})` : ''}`);

const m = (await api('GET', `/lotes/mermas?desde=${hoy}&hasta=${hoy}`)).data;
console.log(`\nPérdidas por vencimiento hoy: perdido $${m.perdido} · salvado $${m.salvado} · tasa ${m.tasaPerdida ?? '-'} %`);
console.log('Interfaz: http://localhost:8001 (admin / admin1234)');
