/** Tedarikçinin dönem red oranı (iş kuralı 8): giriş muayeneleri karar ayına göre toplanır, güncel toplam yayımlanır. */
import type { HandlerContext } from '@atlas/sdk'
import { SupplierScoreUpdatedV1 } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import type { QualityDeps } from './deps.ts'
import type { InspectionRow } from './rows.ts'

export interface SupplierTotal {
  readonly supplierId: string
  readonly inspected: bigint
  readonly rejected: bigint
}

/** `period` YYYY-AA; kararı bu ayda verilen giriş muayeneleri */
export function supplierTotals(rows: readonly InspectionRow[], period: string): SupplierTotal[] {
  const totals = new Map<string, { inspected: bigint; rejected: bigint }>()
  for (const r of rows) {
    if (r.trigger !== 'receipt' || !r.supplier_id || !r.decided_on?.startsWith(period)) continue
    const t = totals.get(r.supplier_id) ?? { inspected: 0n, rejected: 0n }
    totals.set(r.supplier_id, { inspected: t.inspected + parse(r.qty_received, QTY), rejected: t.rejected + parse(r.qty_rejected ?? '0', QTY) })
  }
  return [...totals].map(([supplierId, t]) => ({ supplierId, ...t }))
}

/** Karar kaydedildikten sonra çağrılır. */
export async function publishSupplierScore(deps: QualityDeps, ctx: HandlerContext, decided: InspectionRow): Promise<void> {
  if (decided.trigger !== 'receipt' || !decided.supplier_id || !decided.decided_on) return
  const period = decided.decided_on.slice(0, 7)
  const total = supplierTotals(await deps.t.inspections.find({ supplier_id: decided.supplier_id, trigger: 'receipt' }), period)[0]
  if (total) ctx.publish(SupplierScoreUpdatedV1, { supplierId: total.supplierId, period, qtyInspected: format(total.inspected, QTY), qtyRejected: format(total.rejected, QTY) }, { aggregateId: total.supplierId })
}
