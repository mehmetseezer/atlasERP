/**
 * Stokun ihtiyaç planlamasına katkı (`stock.expected-supply`): mal kabul emri açılmamış talep ve siparişler ile
 * tedarikçi fiyatındaki teslim süreleri. Elle açılmış taslak talep yalnızca istek olduğu için sayılmaz.
 */
import { qty, qtyText } from '../domain/purchase.ts'
import type { PurchaseDeps } from './deps.ts'

export interface ExpectedLine {
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  readonly uomCode: string
  readonly date: string
  readonly source: { readonly type: string; readonly id: string; readonly no: string }
  readonly fromSuggestion: boolean
}

const REQUISITION_OPEN = ['submitted', 'approved', 'in_progress'] as const
const ORDER_OPEN = ['draft', 'pending_approval', 'confirmed'] as const

export async function expectedLines(deps: PurchaseDeps): Promise<ExpectedLine[]> {
  const suggested = new Set((await deps.t.reorderSuggestions.find({ status: 'open' })).map((s) => s.target_id))
  const requisitions = new Map(
    (await deps.t.requisitions.select({ where: { status: { in: ['draft', ...REQUISITION_OPEN] } } }))
      .filter((r) => r.status !== 'draft' || suggested.has(r.id))
      .map((r) => [r.id, r])
  )
  const orders = new Map((await deps.t.orders.select({ where: { status: { in: ORDER_OPEN } } })).map((o) => [o.id, o]))
  const out: ExpectedLine[] = []
  if (requisitions.size)
    for (const l of await deps.t.requisitionLines.select({ where: { requisition_id: { in: [...requisitions.keys()] } } })) {
      const r = requisitions.get(l.requisition_id)!
      // Siparişe dönen satır siparişten okunur.
      if (!l.variant_id || l.order_id) continue
      out.push({
        variantId: l.variant_id,
        warehouseId: r.warehouse_id ?? '',
        qty: l.qty,
        uomCode: l.uom_code,
        date: l.needed_by || r.needed_by,
        source: { type: 'purchase.requisition', id: r.id, no: r.number },
        fromSuggestion: r.status === 'draft',
      })
    }
  if (orders.size)
    for (const l of await deps.t.orderLines.select({ where: { order_id: { in: [...orders.keys()] } } })) {
      const o = orders.get(l.order_id)!
      const left = qty(l.qty_ordered).subtract(qty(l.qty_received))
      if (left.compare(qty('0')) <= 0) continue
      out.push({
        variantId: l.variant_id,
        warehouseId: o.warehouse_id ?? '',
        qty: qtyText(left),
        uomCode: l.uom_code,
        // Tedarikçi yeni bir gün verdiyse plan ona göre yapılır.
        date: o.promised_date || l.expected_date || o.expected_date,
        source: { type: 'purchase.order', id: o.id, no: o.number },
        fromSuggestion: o.status === 'draft' && suggested.has(o.id),
      })
    }
  return out
}

/** Ürün başına geçerli tedarikçi fiyatının teslim süresi: tercihli tedarikçi, yoksa en kısa süre. */
export async function supplierLeadDays(deps: PurchaseDeps, date: string): Promise<Array<{ variantId: string; days: number }>> {
  const best = new Map<string, { days: number; preferred: boolean }>()
  for (const p of await deps.t.supplierPrices.find()) {
    if (p.lead_days === null || (p.valid_from && p.valid_from > date) || (p.valid_to && p.valid_to < date)) continue
    const known = best.get(p.variant_id)
    const preferred = p.is_preferred === 1
    if (!known || (preferred && !known.preferred) || (preferred === known.preferred && p.lead_days < known.days)) best.set(p.variant_id, { days: p.lead_days, preferred })
  }
  return [...best].map(([variantId, { days }]) => ({ variantId, days }))
}
