/** Çıkış emrinin satırında toplayanın ve sorumlunun bilmesi gerekenler: mal hangi rafta, ne eksik, nereden tamamlanır (ADR-0079). */
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTransferInsights, type TransferLineInsightDto } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { READ, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import { planningData } from './planning.ts'
import { isPicked, isStaged } from './staging.ts'
import { availableAt, locationMap } from './stock-queries.ts'
import { load, toStock } from './transfers.ts'

const SHOWN = 3

export function insightQueryHandlers(deps: StockDeps) {
  const insights: QueryHandlerRegistration<{ id: string }, TransferLineInsightDto[]> = {
    query: GetTransferInsights,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.id)
      const all = await locationMap(deps)
      const from = all.get(t.from_location_id)
      if ((t.status !== 'ready' && t.status !== 'waiting') || !from || !isStock(from)) return []
      const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l.code]))
      const warehouses = (await deps.t.warehouses.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })).filter((w) => w.id !== t.warehouse_id)
      const out: TransferLineInsightDto[] = []
      let supplies: Awaited<ReturnType<typeof planningData>>['flows'] | undefined
      for (const l of await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })) {
        const product = await deps.catalog.product(l.variant_id)
        const held = await deps.t.reservations.find({ transfer_line_id: l.id, status: 'active' })
        const need = product ? await toStock(deps, l, parse(l.qty_demand, QTY) - parse(l.qty_done, QTY), product.uomCode) : 0n
        const missing = isPicked(t) || isStaged(t) ? 0n : need - held.reduce((sum, r) => sum + parse(r.qty, QTY), 0n)
        const elsewhere: Array<{ warehouseId: string; warehouseName: string; qty: string }> = []
        if (missing > 0n) {
          supplies ??= (await planningData(deps, ctx)).flows.filter((f) => f.direction === 'in' && f.warehouseId === t.warehouse_id)
          for (const w of warehouses) {
            const qty = await availableAt(deps, all, l.variant_id, all.get(w.stock_location_id)!, t.owner_id)
            if (qty > 0n) elsewhere.push({ warehouseId: w.id, warehouseName: w.name, qty: format(qty, QTY) })
          }
        }
        out.push({
          lineId: l.id,
          shelves: held.map((r) => ({ path: all.get(r.location_id)?.path ?? '', lotCode: r.lot_id ? (lots.get(r.lot_id) ?? null) : null, qty: r.qty })).sort((a, b) => a.path.localeCompare(b.path)),
          missing: format(missing > 0n ? missing : 0n, QTY),
          elsewhere: elsewhere.slice(0, SHOWN),
          // Başkasının malında beklenen giriş bilinmez; planlama yalnızca şirketin malını görür.
          incoming:
            missing > 0n && !t.owner_id
              ? supplies!
                  .filter((f) => f.variantId === l.variant_id)
                  .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
                  .slice(0, SHOWN)
                  .map((f) => ({ date: f.date, qty: f.qty, no: f.source.no }))
              : [],
        })
      }
      return out
    },
  }
  return [insights]
}
