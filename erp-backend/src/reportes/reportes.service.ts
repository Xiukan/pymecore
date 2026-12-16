import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LotesService } from '../lotes/lotes.service';
import { sucursalDe, UsuarioSesion } from '../auth/sucursal-scope';

export type Granularidad = 'dia' | 'semana' | 'mes';

interface Acumulado {
  monto: number;
  ventas: number;
  unidades: number;
  margen: number;
}

const nuevo = (): Acumulado => ({ monto: 0, ventas: 0, unidades: 0, margen: 0 });

const pad = (n: number) => String(n).padStart(2, '0');
const fechaLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function periodo(fecha: Date, gran: Granularidad): string {
  if (gran === 'mes') return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}`;
  if (gran === 'semana') {
    const lunes = new Date(fecha);
    lunes.setDate(fecha.getDate() - ((fecha.getDay() + 6) % 7));
    return fechaLocal(lunes);
  }
  return fechaLocal(fecha);
}

const redondear = (n: number) => Math.round(n * 100) / 100;
const horaChile = new Intl.DateTimeFormat('es-CL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Santiago' });
const DIA_MS = 86_400_000;
const isoDia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Variación porcentual frente al período anterior; null si el anterior no tuvo movimiento. */
export function variacion(actual: number, anterior: number): number | null {
  return anterior ? Math.round(((actual - anterior) / Math.abs(anterior)) * 1000) / 10 : null;
}

/** Período inmediatamente anterior y de igual largo que [desde, hasta]. */
export function periodoAnterior(desde: string, hasta: string) {
  const ini = Date.parse(`${desde}T00:00:00Z`);
  const dias = Math.round((Date.parse(`${hasta}T00:00:00Z`) - ini) / DIA_MS) + 1;
  return { desde: isoDia(ini - dias * DIA_MS), hasta: isoDia(ini - DIA_MS) };
}

@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lotes: LotesService,
  ) {}

  /** Dashboard analítico: comparación con el período anterior, horas de venta y dinero en riesgo por vencimiento. */
  async analitico(user: UsuarioSesion, desde: string, hasta: string, sucursalId?: string) {
    const sucursal = sucursalDe(user, sucursalId);
    const previo = periodoAnterior(desde, hasta);
    const [actual, anterior, alertas, mermas] = await Promise.all([
      this.dashboard(desde, hasta, 'dia', sucursal),
      this.dashboard(previo.desde, previo.hasta, 'dia', sucursal),
      this.lotes.alertasInventario(user, sucursal),
      this.lotes.reporteMermas(user, desde, hasta, sucursal),
    ]);

    const enRiesgo = alertas.filter((a) => a.loteId && (a.estadoVencimiento === 'VENCIDO' || a.estadoVencimiento === 'PROXIMO_A_VENCER'));
    const costos = new Map(
      (await this.prisma.item.findMany({ where: { id: { in: [...new Set(enRiesgo.map((a) => a.productoId))] } }, select: { id: true, costoPromedio: true } }))
        .map((i) => [i.id, Number(i.costoPromedio)]),
    );
    const lotes = enRiesgo
      .map((a) => ({
        loteId: a.loteId,
        lote: a.lote,
        producto: a.nombre,
        sucursal: a.sucursal,
        estado: a.estadoVencimiento,
        diasRestantes: a.diasRestantes,
        cantidad: Number(a.cantidad),
        valor: redondear(Number(a.cantidad) * (costos.get(a.productoId) ?? 0)),
      }))
      .sort((a, b) => b.valor - a.valor);
    const sumar = (estado: string) => redondear(lotes.filter((l) => l.estado === estado).reduce((t, l) => t + l.valor, 0));

    const k = actual.kpis, p = anterior.kpis;
    return {
      desde,
      hasta,
      anterior: previo,
      comparacion: {
        ventasTotales: { actual: k.ventasTotales, anterior: p.ventasTotales, variacion: variacion(k.ventasTotales, p.ventasTotales) },
        numVentas: { actual: k.numVentas, anterior: p.numVentas, variacion: variacion(k.numVentas, p.numVentas) },
        ticketPromedio: { actual: k.ticketPromedio, anterior: p.ticketPromedio, variacion: variacion(k.ticketPromedio, p.ticketPromedio) },
        margenBruto: { actual: k.margenBruto, anterior: p.margenBruto, variacion: variacion(k.margenBruto, p.margenBruto) },
        resultado: { actual: k.resultado, anterior: p.resultado, variacion: variacion(k.resultado, p.resultado) },
      },
      porHora: actual.porHora,
      vencimientos: {
        valorVencidoSinBaja: sumar('VENCIDO'),
        valorProximoAVencer: sumar('PROXIMO_A_VENCER'),
        lotesEnRiesgo: lotes.length,
        perdido: mermas.perdido,
        salvado: mermas.salvado,
        tasaPerdida: mermas.tasaPerdida,
        lotes: lotes.slice(0, 10),
      },
    };
  }

  async dashboard(desde: string, hasta: string, gran: Granularidad, sucursalId?: string) {
    const inicio = new Date(`${desde}T00:00:00`);
    const fin = new Date(`${hasta}T23:59:59.999`);
    if (isNaN(inicio.getTime()) || isNaN(fin.getTime()) || inicio > fin) {
      throw new BadRequestException('Rango de fechas inválido');
    }

    const filtroSucursal = sucursalId ? { sucursalId } : {};

    // Gastos del período (días calendario en UTC). Con filtro de sucursal solo cuentan los de
    // esa sucursal; sin filtro, todos, incluidos los de la empresa en general.
    const gastos = await this.prisma.gastoOperacional.aggregate({
      where: {
        estado: 'VIGENTE',
        ...(sucursalId && { sucursalId }),
        fechaRegistro: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T23:59:59.999Z`) },
      },
      _sum: { monto: true },
    });
    const totalGastos = Number(gastos._sum.monto ?? 0);

    const [transacciones, stock] = await Promise.all([
      this.prisma.transaccion.findMany({
        where: {
          ...filtroSucursal,
          estado: 'Activa',
          fechaRegistro: { gte: inicio, lte: fin },
        },
        include: {
          detalles: { include: { item: { select: { nombre: true, codigoSku: true } } } },
          sucursal: { select: { nombre: true } },
          usuario: { select: { nombreCompleto: true } },
        },
      }),
      this.prisma.stockLocal.findMany({
        where: filtroSucursal,
        include: {
          item: { select: { costoPromedio: true, estado: true } },
          sucursal: { select: { nombre: true } },
        },
      }),
    ]);

    const total = nuevo();
    let netoSinIva = 0;
    const clientes = new Set<string>();
    const serie = new Map<string, Acumulado>();
    const medios = new Map<string, number>();
    const productos = new Map<string, Acumulado & { nombre: string; sku: string }>();
    const sucursales = new Map<string, Acumulado>();
    const vendedores = new Map<string, Acumulado>();
    let devoluciones = 0;
    let numDevoluciones = 0;
    let costoMermas = 0;
    const horas = Array.from({ length: 24 }, (_, hora) => ({ hora, ventas: 0, monto: 0 }));

    for (const t of transacciones) {
      const monto = Number(t.montoTotal);

      if (t.tipoTransaccion === 'DEVOLUCION' || t.tipoTransaccion === 'NOTA_CREDITO') {
        devoluciones += monto;
        numDevoluciones++;
        continue;
      }
      if (t.tipoTransaccion === 'MERMA') {
        costoMermas += t.detalles.reduce((s, d) => s + Number(d.cantidad) * Number(d.costoUnitario), 0);
        continue;
      }
      if (t.tipoTransaccion !== 'VENTA') continue;

      let unidades = 0;
      let margen = 0;
      for (const d of t.detalles) {
        const cantidad = Number(d.cantidad);
        const neto = Number(d.subtotal) - Number(d.montoIva);
        const margenLinea = neto - Number(d.costoUnitario) * cantidad;
        unidades += cantidad;
        margen += margenLinea;
        netoSinIva += neto;

        const p = productos.get(d.itemId) ?? { ...nuevo(), nombre: d.item.nombre, sku: d.item.codigoSku };
        p.monto += Number(d.subtotal);
        p.unidades += cantidad;
        p.margen += margenLinea;
        p.ventas++;
        productos.set(d.itemId, p);
      }

      const sumar = (map: Map<string, Acumulado>, clave: string) => {
        const a = map.get(clave) ?? nuevo();
        a.monto += monto;
        a.ventas++;
        a.unidades += unidades;
        a.margen += margen;
        map.set(clave, a);
      };

      sumar(serie, periodo(t.fechaRegistro, gran));
      sumar(sucursales, t.sucursal.nombre);
      sumar(vendedores, t.usuario.nombreCompleto);
      medios.set(t.medioPago, (medios.get(t.medioPago) ?? 0) + monto);
      const h = horas[Number(horaChile.format(t.fechaRegistro))];
      h.ventas++;
      h.monto += monto;
      if (t.entidadId) clientes.add(t.entidadId);

      total.monto += monto;
      total.ventas++;
      total.unidades += unidades;
      total.margen += margen;
    }

    const inventario = new Map<string, { valor: number; productos: number; alertas: number }>();
    for (const s of stock) {
      if (s.item.estado !== 'Activo') continue;
      const inv = inventario.get(s.sucursal.nombre) ?? { valor: 0, productos: 0, alertas: 0 };
      inv.valor += Number(s.stockActual) * Number(s.item.costoPromedio);
      inv.productos++;
      if (Number(s.stockActual) <= Number(s.stockMinimo)) inv.alertas++;
      inventario.set(s.sucursal.nombre, inv);
    }

    const ranking = (map: Map<string, Acumulado>) =>
      [...map.entries()]
        .map(([nombre, a]) => ({
          nombre,
          monto: redondear(a.monto),
          ventas: a.ventas,
          unidades: a.unidades,
          margen: redondear(a.margen),
        }))
        .sort((a, b) => b.monto - a.monto);

    return {
      kpis: {
        ventasTotales: redondear(total.monto),
        numVentas: total.ventas,
        ticketPromedio: total.ventas ? redondear(total.monto / total.ventas) : 0,
        unidadesVendidas: total.unidades,
        margenBruto: redondear(total.margen),
        margenPct: netoSinIva ? redondear((total.margen / netoSinIva) * 100) : 0,
        clientesUnicos: clientes.size,
        devoluciones: redondear(devoluciones),
        numDevoluciones,
        costoMermas: redondear(costoMermas),
        gastos: redondear(totalGastos),
        // Resultado operacional simple: margen bruto de ventas − mermas − gastos del período.
        resultado: redondear(total.margen - costoMermas - totalGastos),
      },
      porHora: horas.map((h) => ({ ...h, monto: redondear(h.monto) })),
      serie: [...serie.entries()]
        .map(([p, a]) => ({ periodo: p, monto: redondear(a.monto), ventas: a.ventas, margen: redondear(a.margen) }))
        .sort((a, b) => a.periodo.localeCompare(b.periodo)),
      mediosPago: [...medios.entries()]
        .map(([medio, monto]) => ({ medio, monto: redondear(monto) }))
        .sort((a, b) => b.monto - a.monto),
      productos: [...productos.entries()]
        .map(([itemId, p]) => ({
          itemId,
          nombre: p.nombre,
          sku: p.sku,
          monto: redondear(p.monto),
          unidades: p.unidades,
          margen: redondear(p.margen),
          lineas: p.ventas,
        }))
        .sort((a, b) => b.monto - a.monto),
      sucursales: ranking(sucursales),
      vendedores: ranking(vendedores),
      inventario: [...inventario.entries()]
        .map(([sucursal, i]) => ({ sucursal, valor: redondear(i.valor), productos: i.productos, alertas: i.alertas }))
        .sort((a, b) => b.valor - a.valor),
    };
  }
}
