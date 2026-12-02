import { useEffect, useState } from 'react'
import { money } from '@/core/format'
import type { DiscountSuggestion } from '@/core/types'
import { services } from '@/services'
import { useQuery } from '@/core/query'
import type { PageProps } from '../nav'
import { DataTable, QueryError, Status } from '../components/ui'

const pct = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + '%'

/* Recomendador de descuento (APF3): el administrador elige un mes y el sistema sugiere el máximo descuento
   que mantiene el margen neto mínimo. El cálculo vive en el backend (regresión logística + fórmula contable). */
export function Discounts({ notify }: Pick<PageProps, 'notify'>) {
  const months = useQuery<string[]>('analytics:months', () => services.analytics!.months(), [])
  const [month, setMonth] = useState('')
  const [margin, setMargin] = useState(12)
  const [res, setRes] = useState<DiscountSuggestion | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => { if (!month && months.data.length) setMonth(months.data[0]) }, [months.data, month])

  const run = async () => {
    if (!month) return notify('Elige un mes')
    if (!(margin >= 1 && margin <= 60)) return notify('El margen mínimo debe estar entre 1 y 60')
    setLoading(true)
    try { setRes(await services.analytics!.suggestDiscount(month, margin)) }
    catch (e) { setRes(null); notify(e instanceof Error ? e.message : 'No se pudo calcular') }
    finally { setLoading(false) }
  }

  const viable = res?.estado === 'CAMPANA_VIABLE_SIN_SACRIFICAR_MARGEN'
  const suggested = res?.descuentoSugeridoCampanaPct ?? 0
  return <>
    <section className="panel">
      <QueryError error={months.error} retry={months.reload} />
      <div className="panel-head"><div><h3>Descuento máximo seguro</h3><p>Selecciona un mes de ventas; el sistema sugiere el mayor descuento que mantiene el margen neto mínimo.</p></div></div>
      <div style={{ display: 'flex', gap: 12, padding: 14, alignItems: 'end', flexWrap: 'wrap' }}>
        <label><span>Mes</span><br /><select value={month} onChange={e => setMonth(e.target.value)}>{months.data.map(m => <option key={m}>{m}</option>)}</select></label>
        <label><span>Margen neto mínimo (%)</span><br /><input type="number" min={1} max={60} step={0.5} value={margin} onChange={e => setMargin(Number(e.target.value))} /></label>
        <button className="btn" onClick={run} disabled={loading || !month}>{loading ? 'Calculando…' : 'Calcular descuento'}</button>
      </div>
    </section>

    {res && <>
      <div className="metric-grid">
        <div className="metric-card"><div className="metric-copy"><span>Descuento sugerido</span><strong>{pct(suggested)}</strong></div></div>
        <div className="metric-card"><div className="metric-copy"><span>Margen neto proyectado</span><strong>{pct(res.margenNetoGlobalProyectadoPct)}</strong></div></div>
        <div className="metric-card"><div className="metric-copy"><span>Utilidad sacrificada</span><strong>{money(res.utilidadSacrificadaSoles)}</strong></div></div>
        <div className="metric-card"><div className="metric-copy"><span>Operaciones analizadas</span><strong>{res.operacionesAnalizadas}</strong></div></div>
      </div>

      <section className="panel">
        <div className="panel-head"><div><h3>Resultado de {res.mesAnalizado}</h3>
          <p>{viable ? <Status green>Campaña viable sin bajar del margen mínimo</Status> : <Status>Sin margen suficiente para una campaña</Status>}</p></div></div>
        <div style={{ padding: 14, display: 'grid', gap: 6, fontSize: 12 }}>
          <span>Techo según regresión logística: <b>{pct(res.techoRegresionLogisticaPct)}</b> · Techo según fórmula contable: <b>{pct(res.techoFormulaContablePct)}</b>. Se aplica el menor de los dos.</span>
          <span>Descuento máximo si se mira el margen global del mes: <b>{pct(res.techoDescuentoMargenGlobalPct)}</b> (referencial: algunas operaciones quedarían bajo el mínimo).</span>
          <span>Utilidad sin descuento: <b>{money(res.utilidadSinDescuentoSoles)}</b> → con descuento sugerido: <b>{money(res.utilidadProyectadaSoles)}</b>.</span>
          {res.operacionesExcluidas > 0 && <span style={{ color: '#a15c00' }}>Se excluyeron {res.operacionesExcluidas} operación(es) con descuentos fuera de rango (datos inconsistentes).</span>}
          <span style={{ color: '#657189' }}>Nota: el historial real casi no tiene descuentos; el modelo se apoya en simulaciones what-if y la fórmula contable es la que garantiza el margen.</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><h3>Por tipo de cliente</h3></div></div>
        <DataTable><thead><tr><th>Tipo de cliente</th><th>Operaciones</th><th>Techo seguro (100% ops)</th><th>Techo por margen global</th></tr></thead>
          <tbody>{res.porTipoCliente.map(s => <tr key={s.tipoCliente}><td>{s.tipoCliente}</td><td>{s.operaciones}</td><td>{pct(s.techoSeguro100OpsPct)}</td><td>{pct(s.techoMargenGlobalPct)}</td></tr>)}</tbody></DataTable>
      </section>

      <section className="panel">
        <div className="panel-head"><div><h3>Simulación por descuento</h3><p>Resaltado: descuento sugerido</p></div></div>
        <DataTable><thead><tr><th>Descuento</th><th>Prob. rentable (modelo)</th><th>Ops. rentables (modelo)</th><th>Ops. sobre margen mín.</th><th>Margen neto global</th><th>Utilidad</th><th>Utilidad sacrificada</th></tr></thead>
          <tbody>{res.simulacion.map(r => <tr key={r.pctDescuento} style={Math.abs(r.pctDescuento - suggested) < 0.01 ? { background: '#eaf1ff', fontWeight: 600 } : undefined}>
            <td>{pct(r.pctDescuento)}</td><td>{pct(r.probRentableMediaModelo * 100)}</td><td>{pct(r.pctOpsRentablesModelo)}</td><td>{pct(r.pctOpsSobreMargenMin)}</td><td>{pct(r.margenNetoGlobalPct)}</td><td>{money(r.utilidadTotalSoles)}</td><td>{money(r.utilidadSacrificadaSoles)}</td></tr>)}</tbody></DataTable>
      </section>
    </>}
  </>
}
