import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import CajaPos from '@/components/CajaPos'
import { rutSinPuntos, useEmpresa } from '@/hooks/useEmpresa'
import { nuevoUuid } from '@/utils/uuid'
import { repartirPago } from '@/utils/pagos'
import { esPorPeso, leerPeso } from '@/utils/peso'
import { getPreciosVigentes, getItems, getStock, getSucursales, createTransaccion, getEntidadByRut, createEntidad, getOfertas, ejecutarSync } from '@/api'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { calcularDv, interpretarRut, rutConDv } from '@/utils/rut'
import { generarPdfBoleta } from '@/utils/pdfBoleta'
import type { Entidad, Item, Oferta, StockLocal, Sucursal } from '@/types'

interface LineaVenta {
  itemId: string; nombre: string; precioUnitario: number; cantidad: number; stockMax: number; porPeso: boolean
}

const EMOJIS: [RegExp, string][] = [
  [/(monitor|pc|computa|notebook)/i, '🖥️'],
  [/(teclado)/i, '⌨️'],
  [/(mouse|raton)/i, '🖱️'],
  [/(cable|hdmi)/i, '🔌'],
  [/(memoria|ram|disco|ssd|nvme)/i, '💾'],
  [/(licencia|software|erp)/i, '💿'],
  [/(servic|instal|config)/i, '🛠️'],
  [/(carne|lomo|posta|asado|filete)/i, '🥩'],
  [/(pollo|ave)/i, '🐔'],
  [/(cerdo|chuleta|tocino)/i, '🥓'],
  [/(pescado|atun|salmon)/i, '🐟'],
  [/(pan|harina)/i, '🍞'],
  [/(leche|yogur|queso)/i, '🥛'],
  [/(agua|bebida|refresco)/i, '🥤'],
  [/(azucar|arroz|fideos|aceite)/i, '🌾'],
]

function emojiProducto(nombre: string) {
  for (const [re, emoji] of EMOJIS) if (re.test(nombre)) return emoji
  return '📦'
}

type PasoCliente = 'inicio' | 'buscar' | 'registrar' | 'ok'

export default function VentasPage() {
  const { user } = useAuth()
  const empresa = useEmpresa()
  const online = useOnlineStatus()
  const [sucursales, setSucursales] = useState<Sucursal[]>([])
  const [sucursalId, setSucursalId] = useState(user?.sucursalId ?? '')
  const [medioPago, setMedioPago] = useState<'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Credito' | 'Mixto'>('Efectivo')
  const [efectivoMixto, setEfectivoMixto] = useState('')
  const [otroMixto, setOtroMixto] = useState<'Tarjeta' | 'Transferencia'>('Tarjeta')
  const [cajaAbierta, setCajaAbierta] = useState(false)
  const [versionCaja, setVersionCaja] = useState(0)
  const [items, setItems] = useState<Item[]>([])
  const [ofertaMap, setOfertaMap] = useState<Map<string, number>>(new Map())
  const [stockMap, setStockMap] = useState<Map<string, number>>(new Map())
  const [lineas, setLineas] = useState<LineaVenta[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [tipoDoc, setTipoDoc] = useState<39 | 33>(39)
  const [loading, setLoading] = useState(false)
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null)
  const [ultimaVenta, setUltimaVenta] = useState<any>(null)
  const busquedaRef = useRef<HTMLInputElement>(null)

  // Estado cliente/RUT
  const [pasoCliente, setPasoCliente] = useState<PasoCliente>('inicio')
  const [rutInput, setRutInput] = useState('')
  const [rutError, setRutError] = useState('')
  const [, setClienteBuscado] = useState<Entidad | null>(null)
  const [buscandoRut, setBuscandoRut] = useState(false)
  const [regNombre, setRegNombre] = useState('')
  const [regApellido, setRegApellido] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regDireccion, setRegDireccion] = useState('')
  const [registrando, setRegistrando] = useState(false)
  const [entidadId, setEntidadId] = useState<string | undefined>()
  // Precio que cobrará el servidor a este cliente (su lista u oferta, el menor).
  const [preciosCliente, setPreciosCliente] = useState<Record<string, string>>({})
  // Vacío = consumidor final: el backend completa RUT y nombre desde la configuración de la empresa.
  const [rutFinal, setRutFinal] = useState('')
  const [razonSocial, setRazonSocial] = useState('')

  useEffect(() => {
    if (user?.rol === 'Administrador') {
      getSucursales().then((r) => {
        setSucursales(r.data)
        if (!user.sucursalId && r.data.length > 0) setSucursalId(r.data[0].id)
      })
    }
    getItems().then((r) => setItems(r.data.filter((i) => i.estado === 'Activo')))
    getOfertas(true).then((r) => {
      const map = new Map<string, number>()
      // Misma regla que el backend: si hay varias ofertas vigentes, rige la más baja.
      r.data.forEach((o: Oferta) => {
        const precio = Number(o.precioOferta)
        if (!map.has(o.itemId) || precio < map.get(o.itemId)!) map.set(o.itemId, precio)
      })
      setOfertaMap(map)
    })
  }, [user])

  useEffect(() => {
    if (!sucursalId) return
    getStock(sucursalId).then((r) => {
      const map = new Map<string, number>()
      r.data.forEach((s: StockLocal) => map.set(s.itemId, parseFloat(s.stockActual)))
      setStockMap(map)
    })
  }, [sucursalId])

  // F3 cobra con el estado actual (medio de pago, documento, cliente), no con el de cuando cambió el carrito.
  const cobrarRef = useRef<() => void>(() => {})
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); busquedaRef.current?.focus(); busquedaRef.current?.select() }
      if (e.key === 'F3') { e.preventDefault(); cobrarRef.current() }
      if (e.key === 'Escape') { e.preventDefault(); if (window.confirm('¿Vaciar la venta?')) setLineas([]) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Calcular DV mientras escribe
  const handleRutChange = (valor: string) => {
    const limpio = valor.replace(/[^0-9kK.\-]/g, '')
    setRutInput(limpio)
    setRutError('')
  }

  const buscarCliente = async () => {
    const { rut: rutFormateado, valido, dvEsperado } = interpretarRut(rutInput)
    if (!rutFormateado) { setRutError('Ingresa un RUT'); return }
    if (!valido) {
      setRutError(`RUT inválido. Dígito verificador correcto: ${dvEsperado}`)
      return
    }

    setBuscandoRut(true)
    setRutError('')
    try {
      const { data } = await getEntidadByRut(rutFormateado)
      if (data) {
        setClienteBuscado(data)
        setEntidadId(data.id)
        setRutFinal(rutFormateado)
        setRazonSocial(data.nombreRazonSocial)
        setPasoCliente('ok')
      } else {
        setPasoCliente('registrar')
        setRutFinal(rutFormateado)
      }
    } catch {
      setPasoCliente('registrar')
      setRutFinal(rutFormateado)
    } finally {
      setBuscandoRut(false)
    }
  }

  const usarSinRut = () => {
    setRutFinal('')
    setRazonSocial('')
    setEntidadId(undefined)
    setPasoCliente('ok')
  }

  const registrarCliente = async () => {
    if (!regNombre.trim()) { setRutError('El nombre es obligatorio'); return }
    setRegistrando(true)
    try {
      const { data } = await createEntidad({
        tipoEntidad: 'CLIENTE',
        rut: rutFinal,
        nombreRazonSocial: `${regNombre.trim()} ${regApellido.trim()}`.trim(),
        email: regEmail || undefined,
        direccion: regDireccion || undefined,
      })
      setClienteBuscado(data)
      setEntidadId(data.id)
      setRazonSocial(data.nombreRazonSocial)
      setPasoCliente('ok')
    } catch (e: any) {
      setRutError(e?.response?.data?.message ?? 'Error al registrar')
    } finally {
      setRegistrando(false)
    }
  }

  const resetCliente = () => {
    setPasoCliente('inicio')
    setRutInput('')
    setRutError('')
    setClienteBuscado(null)
    setEntidadId(undefined)
    setRegNombre(''); setRegApellido(''); setRegEmail(''); setRegDireccion('')
    setRutFinal('')
    setRazonSocial('')
  }

  const precioEfectivo = (item: Item) =>
    preciosCliente[item.id] ? Number(preciosCliente[item.id]) : ofertaMap.has(item.id) ? ofertaMap.get(item.id)! : parseFloat(item.precioVenta)

  useEffect(() => {
    getPreciosVigentes(entidadId).then((r) => {
      setPreciosCliente(r.data)
      setLineas((prev) => prev.map((l) => (r.data[l.itemId] ? { ...l, precioUnitario: Number(r.data[l.itemId]) } : l)))
    }).catch(() => setPreciosCliente({}))
  }, [entidadId])

  const agregarItem = (item: Item) => {
    const stock = stockMap.get(item.id) ?? 0
    if (stock <= 0) return
    const precio = precioEfectivo(item)
    setLineas((prev) => {
      const existe = prev.find((l) => l.itemId === item.id)
      if (existe) {
        if (existe.cantidad >= stock) { alert(`Stock máximo: ${stock}`); return prev }
        return prev.map((l) => l.itemId === item.id ? { ...l, cantidad: l.cantidad + 1 } : l)
      }
      return [...prev, { itemId: item.id, nombre: item.nombre, precioUnitario: precio, cantidad: 1, stockMax: stock, porPeso: esPorPeso(item.unidadMedida) }]
    })
  }

  const cambiarCantidad = (itemId: string, delta: number) => {
    setLineas((prev) => prev.flatMap((l) => {
      if (l.itemId !== itemId) return [l]
      const nueva = l.cantidad + delta
      if (nueva <= 0) return []
      if (nueva > l.stockMax) { alert(`Stock máximo: ${l.stockMax}`); return [l] }
      return [{ ...l, cantidad: nueva }]
    }))
  }

  const fijarPeso = (itemId: string, valor: string) => {
    const kilos = leerPeso(valor)
    setLineas((prev) => prev.map((l) => (l.itemId === itemId && kilos !== null ? { ...l, cantidad: Math.min(kilos, l.stockMax) } : l)))
  }

  const eliminarLinea = (itemId: string) => setLineas((p) => p.filter((l) => l.itemId !== itemId))
  const total = lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0)

  // Una clave por intento de cobro: si la respuesta se pierde, reintentar no cobra dos veces.
  // Cambiar el carrito es otra intención y necesita otra clave.
  const claveCobro = useRef<string | null>(null)
  useEffect(() => {
    claveCobro.current = null
  }, [lineas, entidadId, tipoDoc])

  const handleCobrar = async () => {
    if (!sucursalId || lineas.length === 0) return
    // Boleta sin cliente: producto → Cobrar → confirmar (AC-08). La factura exige identificar al receptor.
    if (tipoDoc === 33 && !rutFinal) {
      setPasoCliente('buscar')
      setMensaje({ tipo: 'err', texto: 'Para emitir factura, busca o registra al cliente por su RUT.' })
      return
    }
    const pagos = medioPago === 'Mixto' ? repartirPago(total, Number(efectivoMixto), otroMixto) : null
    if (medioPago === 'Mixto' && !pagos) {
      setMensaje({ tipo: 'err', texto: 'Indica cuánto paga en efectivo (menos que el total); el resto se cobra con el otro medio.' })
      return
    }
    if (!window.confirm(`¿Confirmar cobro de $${Math.round(total).toLocaleString('es-CL')}?`)) return
    setLoading(true)
    setMensaje(null)
    claveCobro.current ??= nuevoUuid()
    try {
      const res = await createTransaccion({
        sucursalId,
        entidadId,
        tipoTransaccion: 'VENTA',
        medioPago: pagos ? 'Efectivo' : medioPago,
        pagos: pagos ?? undefined,
        rutReceptor: rutFinal || undefined,
        razonSocialReceptor: razonSocial || undefined,
        tipoDocumento: tipoDoc,
        detalles: lineas.map((l) => ({ itemId: l.itemId, cantidad: l.cantidad, precioUnitario: l.precioUnitario })),
      }, claveCobro.current)
      claveCobro.current = null
      const dte = (res.data as any)?.dte
      const folio = dte?.folio ?? (res.data as any)?.numeroFactura ?? '?'
      setUltimaVenta({ dte, transaccion: res.data, lineas: [...lineas], rutFinal, razonSocial, tipoDoc })
      setVersionCaja((v) => v + 1)
      setLineas([])
      setBusqueda('')
      const estadoSii = online ? 'enviada al SII' : 'pendiente de envío (sin conexión)'
      setMensaje({ tipo: 'ok', texto: `${tipoDoc === 39 ? 'Boleta' : 'Factura'} N° ${folio} emitida — ${estadoSii}` })
      if (online) ejecutarSync(sucursalId).catch(() => {})
      resetCliente()
      getStock(sucursalId).then((r) => {
        const map = new Map<string, number>()
        r.data.forEach((s: StockLocal) => map.set(s.itemId, parseFloat(s.stockActual)))
        setStockMap(map)
      })
    } catch (err: unknown) {
      // Un 4xx confirma que no se registró nada; sin respuesta o con 5xx la venta pudo quedar creada.
      const status = (err as any).response?.status
      if (status && status < 500) claveCobro.current = null
      const msg = (err as any).response?.data?.message ?? 'Error al procesar'
      setMensaje({ tipo: 'err', texto: Array.isArray(msg) ? msg.join(', ') : msg })
    } finally {
      setLoading(false)
    }
  }
  cobrarRef.current = () => { if (!loading) handleCobrar() }

  const descargarUltimoPdf = () => {
    if (!ultimaVenta) return
    const { dte, transaccion, lineas: ls, rutFinal: rut, razonSocial: rs, tipoDoc: td } = ultimaVenta
    if (!empresa) return
    generarPdfBoleta({
      folio: dte?.folio ?? parseInt(transaccion.numeroFactura ?? '0'),
      tipoDoc: td,
      fecha: new Date().toLocaleDateString('es-CL'),
      emisor: empresa,
      rutReceptor: rut || empresa.rutConsumidorFinal,
      razonSocialReceptor: rs || empresa.nombreConsumidorFinal,
      medioPago: transaccion.medioPago ?? 'Efectivo',
      sucursal: '',
      detalles: ls.map((l: LineaVenta) => ({ nombre: l.nombre, cantidad: l.cantidad, precio: l.precioUnitario, subtotal: l.precioUnitario * l.cantidad })),
      montoTotal: Math.round(ls.reduce((s: number, l: LineaVenta) => s + l.precioUnitario * l.cantidad, 0)),
      metadatosSii: dte ?? transaccion.metadatosSii,
    })
  }

  const itemsFiltrados = items.filter((i) => {
    if (!busqueda) return true
    const b = busqueda.toLowerCase()
    return i.nombre.toLowerCase().includes(b) || i.codigoSku.toLowerCase().includes(b)
  })

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: 16, minHeight: 'calc(100vh - 48px)' }}>

      {/* PANEL IZQUIERDO */}
      <div style={{ background: 'white', borderRadius: 16, padding: 18, boxShadow: '0 4px 12px rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#1a202c' }}>Vender</h1>
          {user?.rol === 'Administrador' && sucursales.length > 0 && (
            <select aria-label="Sucursal" value={sucursalId} onChange={(e) => setSucursalId(e.target.value)}
              style={{ marginLeft: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 10px', fontSize: 13 }}>
              {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>🔍</span>
          <input
            ref={busquedaRef}
            type="text"
            placeholder="Buscar producto... (F2)"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            style={{ width: '100%', padding: '13px 16px 13px 44px', border: '2px solid #e2e8f0', borderRadius: 12, fontSize: '1rem', outline: 'none', boxSizing: 'border-box' }}
            onFocus={(e) => (e.target.style.borderColor = '#2b6cb0')}
            onBlur={(e) => (e.target.style.borderColor = '#e2e8f0')}
          />
        </div>

        <div tabIndex={0} role="region" aria-label="Productos" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, overflowY: 'auto', maxHeight: '62vh', padding: 2 }}>
          {itemsFiltrados.map((item) => {
            const stock = stockMap.get(item.id) ?? 0
            const sinStock = stock <= 0
            const stockBajo = !sinStock && stock <= 5
            return (
              <div
                key={item.id}
                onClick={() => !sinStock && agregarItem(item)}
                style={{ background: sinStock ? '#f7fafc' : 'white', border: '2px solid #e2e8f0', borderRadius: 14, padding: '14px 10px', cursor: sinStock ? 'not-allowed' : 'pointer', textAlign: 'center', position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, transition: 'all .15s', userSelect: 'none' }}
                onMouseEnter={(e) => { if (!sinStock) { (e.currentTarget as HTMLDivElement).style.borderColor = '#48bb78'; (e.currentTarget as HTMLDivElement).style.boxShadow = '0 4px 12px rgba(72,187,120,0.2)' } }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = '#e2e8f0'; (e.currentTarget as HTMLDivElement).style.boxShadow = 'none' }}
              >
                {sinStock && <span style={{ position: 'absolute', top: 5, right: 5, background: '#c53030', color: 'white', fontSize: 9, padding: '2px 6px', borderRadius: 8, fontWeight: 700 }}>SIN STOCK</span>}
                {stockBajo && <span style={{ position: 'absolute', top: 5, right: 5, background: '#d69e2e', color: 'white', fontSize: 9, padding: '2px 6px', borderRadius: 8, fontWeight: 700 }}>POCO: {stock}</span>}
                <span style={{ fontSize: '2.2rem' }}>{emojiProducto(item.nombre)}</span>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#2d3748', lineHeight: 1.2 }}>{item.nombre}</span>
                {ofertaMap.has(item.id) ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                    <span style={{ color: '#c53030', fontWeight: 800, fontSize: '0.95rem' }}>${ofertaMap.get(item.id)!.toLocaleString('es-CL')}</span>
                    <span style={{ color: '#4a5568', fontSize: '0.75rem', textDecoration: 'line-through' }}>${parseFloat(item.precioVenta).toLocaleString('es-CL')}</span>
                    <span style={{ background: '#c53030', color: 'white', fontSize: 8, padding: '1px 5px', borderRadius: 6, fontWeight: 700 }}>OFERTA</span>
                  </div>
                ) : (
                  <span style={{ color: '#276749', fontWeight: 800, fontSize: '0.95rem' }}>${parseFloat(item.precioVenta).toLocaleString('es-CL')}</span>
                )}
                {!sinStock && !stockBajo && <span style={{ fontSize: 10, color: '#4a5568' }}>Stock: {stock}</span>}
              </div>
            )
          })}
          {itemsFiltrados.length === 0 && (
            <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 40, color: '#4a5568' }}>
              <div style={{ fontSize: '2.5rem', opacity: 0.5 }}>📦</div>
              <p style={{ margin: '8px 0 0' }}>Sin resultados</p>
            </div>
          )}
        </div>

        <p style={{ margin: 0, fontSize: 11, color: '#4a5568', textAlign: 'center' }}>
          <kbd style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', fontSize: 10 }}>F2</kbd> buscar ·&nbsp;
          <kbd style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', fontSize: 10 }}>F3</kbd> cobrar ·&nbsp;
          <kbd style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', fontSize: 10 }}>Esc</kbd> vaciar
        </p>
      </div>

      {/* PANEL DERECHO */}
      <div style={{ background: 'white', borderRadius: 16, padding: 20, boxShadow: '0 4px 12px rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column', gap: 12, position: 'sticky', top: 16, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto' }}>

        <div style={{ borderBottom: '2px solid #f7fafc', paddingBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem', color: '#2d3748' }}>🛒 Venta actual</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#4a5568' }}>
            {lineas.length === 0 ? 'Sin productos' : `${lineas.length} productos · ${lineas.reduce((s, l) => s + l.cantidad, 0)} unidades`}
          </p>
        </div>

        {/* Carrito */}
        <div tabIndex={0} role="region" aria-label="Detalle de la venta" style={{ flex: 1, overflowY: 'auto', maxHeight: '28vh', display: 'flex', flexDirection: 'column' }}>
          {lineas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px 0', color: '#4a5568' }}>
              <div style={{ fontSize: '2rem', opacity: 0.4 }}>🛒</div>
              <p style={{ margin: '8px 0 0', fontSize: 13 }}>Toca un producto para empezar</p>
            </div>
          ) : lineas.map((l) => (
            <div key={l.itemId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid #f7fafc' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#2d3748', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.nombre}</div>
                <div style={{ fontSize: 11, color: '#4a5568' }}>${l.precioUnitario.toLocaleString('es-CL')} c/u</div>
              </div>
              {l.porPeso ? (
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                  <input aria-label={`Kilos de ${l.nombre}`} inputMode="decimal" defaultValue={String(l.cantidad).replace('.', ',')} onBlur={(e) => fijarPeso(l.itemId, e.target.value)}
                    style={{ width: 64, padding: '4px 6px', border: '1px solid #cbd5e0', borderRadius: 8, textAlign: 'right' }} /> kg
                </label>
              ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#f7fafc', padding: '2px 6px', borderRadius: 20 }}>
                <button onClick={() => cambiarCantidad(l.itemId, -1)} style={{ border: 'none', background: 'white', width: 24, height: 24, borderRadius: '50%', cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>−</button>
                <span style={{ fontWeight: 700, minWidth: 18, textAlign: 'center', fontSize: 13 }}>{l.cantidad}</span>
                <button onClick={() => cambiarCantidad(l.itemId, 1)} style={{ border: 'none', background: 'white', width: 24, height: 24, borderRadius: '50%', cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>+</button>
              </div>
              )}
              <span style={{ fontWeight: 700, color: '#276749', fontSize: 12, minWidth: 65, textAlign: 'right' }}>${Math.round(l.precioUnitario * l.cantidad).toLocaleString('es-CL')}</span>
              <button aria-label="Quitar" onClick={() => eliminarLinea(l.itemId)} style={{ border: 'none', background: 'none', color: '#c53030', cursor: 'pointer', fontSize: '0.9rem', padding: 2 }}>✕</button>
            </div>
          ))}
        </div>

        {/* Total */}
        <div style={{ background: '#f7fafc', borderRadius: 12, padding: '10px 14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, fontSize: '1rem', color: '#2d3748' }}>TOTAL</span>
            <span style={{ fontWeight: 800, fontSize: '1.5rem', color: '#276749' }}>${Math.round(total).toLocaleString('es-CL')}</span>
          </div>
        </div>

        <CajaPos sucursalId={sucursalId} version={versionCaja} onCambio={setCajaAbierta} />

        {/* Medio de pago */}
        <div style={{ display: 'grid', gridTemplateColumns: entidadId ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)', gap: 8 }}>
          {/* Crédito solo con cliente identificado; el servidor valida su cupo. */}
          {(entidadId ? (['Efectivo', 'Tarjeta', 'Transferencia', 'Credito', 'Mixto'] as const) : (['Efectivo', 'Tarjeta', 'Transferencia', 'Mixto'] as const)).map((m) => (
            <div key={m} onClick={() => setMedioPago(m)}
              style={{ padding: '8px', border: `2px solid ${medioPago === m ? '#2b6cb0' : '#e2e8f0'}`, borderRadius: 10, textAlign: 'center', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: medioPago === m ? '#ebf8ff' : 'white', color: medioPago === m ? '#2b6cb0' : '#4a5568' }}>
              {m === 'Credito' ? 'Crédito' : m === 'Mixto' ? 'Dos medios' : m}
            </div>
          ))}
        </div>
        {medioPago === 'Mixto' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <span>Paga en efectivo $</span>
            <input aria-label="Monto en efectivo" inputMode="numeric" value={efectivoMixto} onChange={(e) => setEfectivoMixto(e.target.value.replace(/\D/g, ''))}
              style={{ width: 90, padding: '6px 8px', border: '1px solid #cbd5e0', borderRadius: 8 }} />
            <span>y el resto (${Math.max(0, Math.round(total) - Number(efectivoMixto || 0)).toLocaleString('es-CL')}) con</span>
            <select aria-label="Segundo medio de pago" value={otroMixto} onChange={(e) => setOtroMixto(e.target.value as 'Tarjeta' | 'Transferencia')} style={{ padding: '6px', borderRadius: 8 }}>
              <option>Tarjeta</option>
              <option>Transferencia</option>
            </select>
          </div>
        )}

        {/* Tipo documento */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {([39, 33] as const).map((t) => (
            <div key={t} onClick={() => setTipoDoc(t)}
              style={{ padding: '8px', border: `2px solid ${tipoDoc === t ? '#276749' : '#e2e8f0'}`, borderRadius: 10, textAlign: 'center', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: tipoDoc === t ? '#f0fff4' : 'white', color: tipoDoc === t ? '#276749' : '#4a5568', transition: 'all .15s' }}>
              {t === 39 ? '📄 Boleta' : '🧾 Factura'}
            </div>
          ))}
        </div>

        {/* Sección cliente */}
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 12 }}>
          {pasoCliente === 'inicio' && (
            <div>
              <p style={{ margin: 0, fontSize: 12, color: '#4a5568', fontWeight: 600 }}>Cliente</p>
              <p style={{ margin: '4px 0 8px', fontSize: 12, color: '#4a5568' }}>Sin cliente asignado (se usará RUT por defecto)</p>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => setPasoCliente('buscar')} style={{ flex: 1, padding: '7px 10px', border: '1px solid #2b6cb0', borderRadius: 8, background: 'white', color: '#2b6cb0', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  Buscar por RUT
                </button>
                <button onClick={usarSinRut} style={{ flex: 1, padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, background: 'white', color: '#4a5568', fontSize: 12, cursor: 'pointer' }}>
                  Sin RUT
                </button>
              </div>
            </div>
          )}

          {pasoCliente === 'buscar' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: '#2d3748' }}>Ingresa el RUT</p>
              <p style={{ margin: 0, fontSize: 11, color: '#4a5568' }}>El dígito verificador se calcula automáticamente</p>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  value={rutInput}
                  onChange={(e) => handleRutChange(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && buscarCliente()}
                  placeholder="12345678 o 12345678-9"
                  autoFocus
                  style={{ flex: 1, padding: '8px 10px', border: '2px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none' }}
                />
                <button onClick={buscarCliente} disabled={buscandoRut}
                  style={{ padding: '8px 12px', background: '#2b6cb0', color: 'white', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  {buscandoRut ? '...' : 'Buscar'}
                </button>
              </div>
              {rutInput.replace(/[.\-kK]/g, '').length >= 7 && (
                <p style={{ margin: 0, fontSize: 11, color: '#4a5568' }}>
                  DV calculado: <strong>{calcularDv(rutInput.replace(/[.\-kK]/g, '')).toUpperCase()}</strong>
                  {' · '}RUT completo: <strong>{rutConDv(rutInput.replace(/[.\-kK]/g, ''))}</strong>
                </p>
              )}
              {rutError && <p style={{ margin: 0, fontSize: 11, color: '#c53030' }}>{rutError}</p>}
              <button onClick={usarSinRut} style={{ marginTop: 2, background: 'none', border: 'none', color: '#4a5568', fontSize: 11, cursor: 'pointer', textAlign: 'left' }}>
                → Continuar sin RUT ({empresa ? rutSinPuntos(empresa.rutConsumidorFinal) : '…'})
              </button>
            </div>
          )}

          {pasoCliente === 'registrar' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: '#2d3748' }}>
                RUT {rutFinal} no registrado. Registrar cliente:
              </p>
              <input type="text" value={regNombre} onChange={(e) => setRegNombre(e.target.value)} placeholder="Nombre *" style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
              <input type="text" value={regApellido} onChange={(e) => setRegApellido(e.target.value)} placeholder="Apellido" style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
              {tipoDoc === 33 && (
                <>
                  <input type="text" value={regDireccion} onChange={(e) => setRegDireccion(e.target.value)} placeholder="Dirección empresa *" style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
                  <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="Email empresa" style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
                </>
              )}
              {!tipoDoc || tipoDoc === 39 ? (
                <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="Email (opcional)" style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
              ) : null}
              {rutError && <p style={{ margin: 0, fontSize: 11, color: '#c53030' }}>{rutError}</p>}
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={registrarCliente} disabled={registrando}
                  style={{ flex: 1, padding: '7px', background: '#276749', color: 'white', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  {registrando ? 'Registrando...' : 'Registrar y continuar'}
                </button>
                <button onClick={usarSinRut}
                  style={{ flex: 1, padding: '7px', border: '1px solid #e2e8f0', borderRadius: 8, background: 'white', color: '#4a5568', fontSize: 12, cursor: 'pointer' }}>
                  Sin datos
                </button>
              </div>
            </div>
          )}

          {pasoCliente === 'ok' && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: '#276749' }}>✓ {razonSocial || empresa?.nombreConsumidorFinal}</p>
                <p style={{ margin: 0, fontSize: 11, color: '#4a5568' }}>{rutFinal || (empresa && rutSinPuntos(empresa.rutConsumidorFinal))}</p>
              </div>
              <button onClick={resetCliente} style={{ background: 'none', border: 'none', color: '#4a5568', fontSize: 11, cursor: 'pointer' }}>Cambiar</button>
            </div>
          )}
        </div>

        {mensaje && (
          <div style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, fontWeight: 500, background: mensaje.tipo === 'ok' ? '#f0fff4' : '#fff5f5', color: mensaje.tipo === 'ok' ? '#276749' : '#c53030', border: `1px solid ${mensaje.tipo === 'ok' ? '#c6f6d5' : '#fed7d7'}` }}>
            {mensaje.texto}
            {mensaje.tipo === 'ok' && ultimaVenta && (
              <button onClick={descargarUltimoPdf} style={{ marginLeft: 10, background: 'none', border: 'none', color: '#276749', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>
                Descargar PDF
              </button>
            )}
          </div>
        )}

        <button
          onClick={handleCobrar}
          disabled={loading || lineas.length === 0 || !sucursalId || !cajaAbierta}
          style={{
            width: '100%', padding: '18px',
            background: lineas.length === 0 || loading ? '#e2e8f0' : 'linear-gradient(135deg, #38a169, #48bb78)',
            color: lineas.length === 0 || loading ? '#4a5568' : 'white',
            border: 'none', borderRadius: 14, fontSize: '1.2rem', fontWeight: 800,
            cursor: lineas.length === 0 || loading ? 'not-allowed' : 'pointer',
            boxShadow: lineas.length > 0 ? '0 6px 16px rgba(56,161,105,0.3)' : 'none',
            transition: 'all .2s', letterSpacing: 1, textTransform: 'uppercase',
          }}
        >
          {loading ? 'Procesando...' : '💰 Cobrar (F3)'}
        </button>

        {lineas.length > 0 && (
          <button
            onClick={() => { if (window.confirm('¿Vaciar la venta?')) { setLineas([]); resetCliente() } }}
            style={{ width: '100%', padding: 8, background: 'white', color: '#4a5568', border: '1px dashed #e2e8f0', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}
          >
            🗑️ Vaciar venta
          </button>
        )}
      </div>
    </div>
  )
}
