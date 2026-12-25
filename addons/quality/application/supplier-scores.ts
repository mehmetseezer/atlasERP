/** Tedarikçinin red oranı (iş kuralı 8): giriş muayeneleri karar tarihine göre toplanır, ayın güncel toplamı yayımlanır. */
import { InputReader, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { RunSupplierQuality, SupplierScoreUpdatedV1, type SupplierQualityDto } from '../contracts/index.ts'
import { QTY, divRound, format, parse } from '../domain/decimal.ts'
import type { QualityDeps } from './deps.ts'
import type { InspectionRow } from './rows.ts'

export interface SupplierTotal {
  readonly supplierId: string
  readonly count: number
  readonly inspected: bigint
  readonly rejected: bigint
}

/** Kararı iki gün arasında (dahil) verilen giriş muayeneleri */
export function supplierTotals(rows: readonly InspectionRow[], from: string, to: string): SupplierTotal[] {
  const totals = new Map<string, SupplierTotal>()
  for (const r of rows) {
    if (r.trigger !== 'receipt' || !r.supplier_id || !r.decided_on || r.decided_on < from || r.decided_on > to) continue
    const t = totals.get(r.supplier_id) ?? { supplierId: r.supplier_id, count: 0, inspected: 0n, rejected: 0n }
    totals.set(r.supplier_id, { ...t, count: t.count + 1, inspected: t.inspected + parse(r.qty_received, QTY), rejected: t.rejected + parse(r.qty_rejected ?? '0', QTY) })
  }
  return [...totals.values()]
}

const toQuality = (t: SupplierTotal): SupplierQualityDto => ({
  supplierId: t.supplierId,
  inspections: t.count,
  qtyInspected: format(t.inspected, QTY),
  qtyRejected: format(t.rejected, QTY),
  rejectRate: format(divRound(t.rejected * 10_000n, t.inspected), 2, true),
  ppm: Number(divRound(t.rejected * 1_000_000n, t.inspected)),
})

export function supplierQualityHandler(deps: QualityDeps): QueryHandlerRegistration<{ readonly from: string; readonly to: string }, SupplierQualityDto[]> {
  return {
    query: RunSupplierQuality,
    access: { permission: 'quality.inspection.report' },
    validate(input) {
      const r = new InputReader(input)
      const [from, to] = (['from', 'to'] as const).map((name) => r.text(name, { required: true, pattern: /^\d{4}-\d{2}-\d{2}$/ }) ?? '')
      r.done()
      return { from: from!, to: to! }
    },
    async handle({ from, to }) {
      return supplierTotals(await deps.t.inspections.find({ trigger: 'receipt' }), from, to)
        .map(toQuality)
        .sort((a, b) => b.ppm - a.ppm)
    },
  }
}

/** Yayımlanan miktar stoktaki gibi en çok üç ondalıktır. */
const published = (v: bigint) => format(divRound(v, 10n), QTY - 1)

/** Karar kaydedildikten sonra çağrılır. */
export async function publishSupplierScore(deps: QualityDeps, ctx: HandlerContext, decided: InspectionRow): Promise<void> {
  if (decided.trigger !== 'receipt' || !decided.supplier_id || !decided.decided_on) return
  const period = decided.decided_on.slice(0, 7)
  const total = supplierTotals(await deps.t.inspections.find({ supplier_id: decided.supplier_id, trigger: 'receipt' }), `${period}-01`, `${period}-31`)[0]
  if (total) ctx.publish(SupplierScoreUpdatedV1, { supplierId: total.supplierId, period, qtyInspected: published(total.inspected), qtyRejected: published(total.rejected) }, { aggregateId: total.supplierId })
}
