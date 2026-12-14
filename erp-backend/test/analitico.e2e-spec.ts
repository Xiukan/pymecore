import { abrirCaja, auth, CASA_MATRIZ, cerrar, Contexto, iniciar } from './helpers'

// Dashboard analítico: datos reales de ventas y lotes, comparación, horas y dinero en riesgo por vencimiento.
describe('dashboard analítico', () => {
  let ctx: Contexto
  let item: string
  const hoy = (() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()
  const enDias = (n: number) => new Date(Date.parse(`${hoy}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const post = (url: string, body: object) => ctx.http().post(url).set(auth(ctx.admin)).send(body)
  const analitico = async (token = ctx.admin) =>
    (await ctx.http().get(`/reportes/analitico?desde=${hoy}&hasta=${hoy}`).set(auth(token)).expect(200)).body

  beforeAll(async () => {
    ctx = await iniciar()
    item = await ctx.item('ITEM-002')
    await abrirCaja(ctx, ctx.admin)
    await ctx.db.lote.updateMany({ where: { sucursalId: CASA_MATRIZ, itemId: item }, data: { cantidadActual: 0 } })
    await ctx.db.stockLocal.update({ where: { sucursalId_itemId: { sucursalId: CASA_MATRIZ, itemId: item } }, data: { stockActual: 20 } })
    await ctx.db.item.update({ where: { id: item }, data: { costoPromedio: 1000, diasAlertaVencimiento: null } })
  })
  afterAll(async () => {
    await ctx.db.lote.updateMany({ where: { sucursalId: CASA_MATRIZ, itemId: item }, data: { cantidadActual: 0 } })
    await cerrar(ctx)
  })

  it('una venta de hoy suma al período actual y a su hora', async () => {
    const antes = await analitico()
    await post('/transactions', { sucursalId: CASA_MATRIZ, tipoTransaccion: 'VENTA', medioPago: 'Efectivo', detalles: [{ itemId: item, cantidad: 1 }] }).expect(201)
    const despues = await analitico()
    expect(despues.comparacion.numVentas.actual - antes.comparacion.numVentas.actual).toBe(1)
    const precio = Number((await ctx.db.item.findUniqueOrThrow({ where: { id: item } })).precioVenta)
    expect(despues.comparacion.ventasTotales.actual - antes.comparacion.ventasTotales.actual).toBeCloseTo(precio, 0)
    expect(despues.anterior).toEqual({ desde: enDias(-1), hasta: enDias(-1) })
    const horaChile = Number(new Intl.DateTimeFormat('es-CL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Santiago' }).format(new Date()))
    const ventasEnHora = (r: any) => r.porHora.find((h: any) => h.hora === horaChile).ventas
    expect(ventasEnHora(despues) - ventasEnHora(antes)).toBe(1)
    expect(despues.porHora).toHaveLength(24)
  })

  it('valoriza a costo lo vencido sin dar de baja y lo próximo a vencer', async () => {
    const antes = (await analitico()).vencimientos
    await post('/lotes', { itemId: item, sucursalId: CASA_MATRIZ, cantidad: 2, fechaVencimiento: enDias(-1) }).expect(201)
    await post('/lotes', { itemId: item, sucursalId: CASA_MATRIZ, cantidad: 3, fechaVencimiento: enDias(1) }).expect(201)
    const despues = (await analitico()).vencimientos
    expect(despues.valorVencidoSinBaja - antes.valorVencidoSinBaja).toBe(2000)
    expect(despues.valorProximoAVencer - antes.valorProximoAVencer).toBe(3000)
    expect(despues.lotesEnRiesgo - antes.lotesEnRiesgo).toBe(2)
  })

  it('dar de baja lo vencido lo saca del riesgo y lo suma a lo perdido', async () => {
    const antes = (await analitico()).vencimientos
    const vencido = antes.lotes.find((l: any) => l.estado === 'VENCIDO' && l.producto && l.valor === 2000)
    await post(`/lotes/${vencido.loteId}/baja`, { motivo: 'VENCIDO' }).expect(201)
    const despues = (await analitico()).vencimientos
    expect(antes.valorVencidoSinBaja - despues.valorVencidoSinBaja).toBe(2000)
    expect(despues.perdido - antes.perdido).toBe(2000)
  })

  it('el vendedor no ve el analítico (incluye costos) y un rango inválido da 400', async () => {
    await ctx.http().get(`/reportes/analitico?desde=${hoy}&hasta=${hoy}`).set(auth(ctx.vendedor)).expect(403)
    await ctx.http().get(`/reportes/analitico?desde=${hoy}&hasta=${enDias(-3)}`).set(auth(ctx.admin)).expect(400)
    await ctx.http().get('/reportes/analitico?desde=ayer&hasta=hoy').set(auth(ctx.admin)).expect(400)
  })
})
