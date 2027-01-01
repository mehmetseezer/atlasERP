/**
 * Mal kabul maliyet düzeltmesi (Modül Kitapçığı purchase 15.3, 15.6 iş kuralı 6): satın almada
 * fiyat farkı kabul edilince tamamlanmış kabulün giriş hareketleri yeni maliyete çekilir. Eldeki
 * kısım stok değerine (ortalama yeniden hesaplanır, FIFO'da katman maliyeti değişir), tüketilmiş
 * kısım maliyet farkına yazılır. Hareketin birim maliyeti ve değeri güncellenir; fark değerleme
 * kaydı olarak kalır.
 */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration } from '@atlas/sdk'
import { AdjustReceiptCost, ValuationPostedV1, type AdjustReceiptCostInput, type AdjustReceiptCostResult, type ValuationPostedV1Payload } from '../contracts/index.ts'
import { revalue } from '../domain/costing.ts'
import { COST, QTY, VALUE, divRound, format, isDecimal, parse, valueOf } from '../domain/decimal.ts'
import { ORDER_REQUEST, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { costKey } from './moves.ts'
import { loadSettings } from './settings.ts'
import { locationMap } from './stock-queries.ts'

const min = (a: bigint, b: bigint) => (a < b ? a : b)

export function costAdjustCommandHandlers(deps: StockDeps) {
  const adjust: CommandHandlerRegistration<AdjustReceiptCostInput, AdjustReceiptCostResult> = {
    command: AdjustReceiptCost,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const sr = new InputReader((input as { source?: unknown })?.source ?? {})
      const type = sr.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? ''
      const id = sr.text('id', { required: true, max: 64 }) ?? ''
      for (const i of sr.issues) r.issues.push({ path: `source.${i.path}`, message: i.message })
      const sourceLineId = r.text('sourceLineId', { required: true, pattern: ID }) ?? ''
      const unitCost = r.text('unitCost', { required: true }) ?? ''
      if (unitCost && !isDecimal(unitCost, COST)) r.issues.push({ path: 'unitCost', message: __('en çok 4 ondalıklı sayı') })
      const fromCost = r.text('fromCost')
      if (fromCost && !isDecimal(fromCost, COST)) r.issues.push({ path: 'fromCost', message: __('en çok 4 ondalıklı sayı') })
      const qty = r.text('qty')
      const skipQty = r.text('skipQty')
      for (const [path, value] of [['qty', qty], ['skipQty', skipQty]] as const)
        if (value && !isDecimal(value, QTY)) r.issues.push({ path, message: __('en çok 3 ondalıklı sayı') })
      const reason = r.text('reason', { max: 200 })
      r.done()
      return { source: { type, id, no: '' }, sourceLineId, unitCost, ...(fromCost ? { fromCost } : {}), ...(qty ? { qty } : {}), ...(skipQty ? { skipQty } : {}), ...(reason ? { reason } : {}) }
    },
    async handle(input, ctx) {
      const s = await loadSettings(deps)
      const transfers = (await deps.t.transfers.find({ source_type: input.source.type, source_id: input.source.id })).filter(
        (t) => (t.type === 'receipt' || t.type === 'production_in') && t.status === 'done'
      )
      if (!transfers.length) throw new ValidationError(__('Kaynağın tamamlanmış mal kabulü ya da üretim girişi yok; maliyet düzeltilemez.'), [])
      const locations = await locationMap(deps)
      const target = parse(input.unitCost, COST)
      const entries: Array<ValuationPostedV1Payload['entries'][number]> = []
      let adjusted = 0
      let inventory = 0n
      let variance = 0n
      const now = ctx.now().toISOString()
      transfers.sort((a, b) => `${a.done_date ?? ''} ${a.id}`.localeCompare(`${b.done_date ?? ''} ${b.id}`))
      let skip = input.skipQty ? parse(input.skipQty, QTY) : 0n
      let left = input.qty ? parse(input.qty, QTY) : undefined
      for (const t of transfers) {
        const lines = (await deps.t.transferLines.find({ transfer_id: t.id })).filter((l) => l.source_line_id === input.sourceLineId)
        for (const line of lines) {
          const lineCost = input.fromCost ? parse(input.fromCost, COST) : line.unit_cost ? parse(line.unit_cost, COST) : 0n
          // Satırın faturanın kapsadığı kısmı; faturadan önceki faturaların malı atlanır.
          const doneQty = parse(line.qty_done, QTY)
          const skipped = min(skip, doneQty)
          skip -= skipped
          const covered = left === undefined ? doneQty - skipped : min(left, doneQty - skipped)
          if (left !== undefined) left -= covered
          if (covered <= 0n) continue
          const whole = covered === doneQty
          const lineMoves = await deps.t.moves.find({ transfer_line_id: line.id })
          const movedQty = lineMoves.reduce((sum, m) => sum + parse(m.qty, QTY), 0n)
          for (const m of lineMoves) {
            const moveCost = parse(m.unit_cost, COST)
            // Fark, satırın kabul maliyetine göre bulunup hareketin tamamına yayılır: birim dönüşümü ve
            // sonradan eklenen masraf payı (landed-cost.ts) korunur.
            const next = whole && lineCost === 0n ? target : moveCost + divRound((target - lineCost) * covered, movedQty)
            const delta = next - moveCost
            if (delta === 0n) continue
            const q = parse(m.qty, QTY)
            const key = costKey(s, locations.get(m.to_location_id)?.warehouse_id ?? null)
            const cost = await deps.t.costs.findOne({ variant_id: m.variant_id, warehouse_id: key })
            if (!cost) continue
            const state = { qty: parse(cost.qty, QTY), unitCost: parse(cost.avg_cost, COST) }
            let remaining: bigint
            if (cost.method === 'fifo') {
              const layer = await deps.t.costLayers.findOne({ move_id: m.id })
              remaining = layer ? parse(layer.qty_remaining, QTY) : 0n
              if (layer) await deps.t.costLayers.update({ id: layer.id }, { unit_cost: format(next, COST) })
            } else remaining = state.qty
            const r = revalue(cost.method, state, q, remaining, delta)
            if (r.state.unitCost !== state.unitCost)
              await deps.t.costs.update({ id: cost.id }, { avg_cost: format(r.state.unitCost, COST), updated_at: now })
            await deps.t.moves.update({ id: m.id }, { unit_cost: format(next, COST), value: format(valueOf(q, next), VALUE) })
            if (whole && line.unit_cost !== null) await deps.t.transferLines.update({ id: line.id }, { unit_cost: format(target, COST) })
            for (const [role, value] of [['inventory', r.inventory], ['variance', r.variance]] as const)
              if (value !== 0n) {
                const id = ctx.newId()
                entries.push({ valuationId: id, moveId: m.id, variantId: m.variant_id, qty: format(0n, QTY), value: format(value, VALUE), accountRole: role })
                await deps.t.valuations.insert({
                  id,
                  company_id: ctx.companyId!,
                  move_id: m.id,
                  variant_id: m.variant_id,
                  qty: format(0n, QTY),
                  value: format(value, VALUE),
                  account_role: role,
                  posted: 0,
                  created_at: now,
                })
              }
            inventory += r.inventory
            variance += r.variance
            adjusted++
          }
        }
      }
      if (entries.length)
        ctx.publish(ValuationPostedV1, {
          transferId: transfers.length === 1 ? transfers[0]!.id : null,
          documentNo: transfers[0]!.number,
          adjusts: transfers[0]!.type === 'production_in' ? 'production' : 'receipt',
          date: localDate(ctx.now()),
          currencyCode: await deps.catalog.currencyCode(),
          entries,
        })
      if (adjusted)
        for (const t of transfers)
          await ctx.activity.note(TRANSFER_RESOURCE, t.id, sourceText('Maliyet düzeltmesi: {reason} (birim maliyet {unitCost}).', { reason: input.reason ?? sourceText('kaynak belge fiyat farkı'), unitCost: input.unitCost }))
      return { adjusted, inventoryValue: format(inventory, VALUE), varianceValue: format(variance, VALUE) }
    },
  }
  return [adjust]
}
