/**
 * Alış masrafının (navlun, gümrük, sigorta) mal kabulün maliyetine eklenmesi (ADR-0051). Tutar, payı alan kabul
 * hareketlerine miktarla bölünür. Eldeki kısım stok değerini, tüketilmiş kısım maliyet farkını artırır.
 */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration } from '@atlas/sdk'
import { AddReceiptCost, ValuationPostedV1, type AddReceiptCostInput, type AdjustReceiptCostResult, type ValuationPostedV1Payload } from '../contracts/index.ts'
import { COST, QTY, VALUE, format, isDecimal, parse } from '../domain/decimal.ts'
import { landed, split } from '../domain/landed-cost.ts'
import { ORDER_REQUEST, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { costKey } from './moves.ts'
import type { MoveRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { locationMap } from './stock-queries.ts'

const min = (a: bigint, b: bigint) => (a < b ? a : b)

export function landedCostCommandHandlers(deps: StockDeps) {
  const { t } = deps

  /** Satırın payı alan kabul hareketleri ve her birine düşen miktar (satırın biriminde) */
  async function covered(line: AddReceiptCostInput['lines'][number]) {
    const transfers = (await t.transfers.find({ source_type: line.source.type, source_id: line.source.id })).filter((x) => x.type === 'receipt' && x.status === 'done')
    transfers.sort((a, b) => `${a.done_date ?? ''} ${a.id}`.localeCompare(`${b.done_date ?? ''} ${b.id}`))
    let [skip, left] = [parse(line.skipQty, QTY), parse(line.qty, QTY)]
    const out: Array<{ move: MoveRow; transferNo: string; share: bigint }> = []
    for (const transfer of transfers)
      for (const row of (await t.transferLines.find({ transfer_id: transfer.id })).filter((l) => l.source_line_id === line.sourceLineId)) {
        const done = parse(row.qty_done, QTY)
        const skipped = min(skip, done)
        const take = min(left, done - skipped)
        skip -= skipped
        left -= take
        if (take <= 0n) continue
        const moves = await t.moves.find({ transfer_line_id: row.id })
        const moved = moves.map((m) => parse(m.qty, QTY))
        for (const [i, share] of split(take, moved).entries()) out.push({ move: moves[i]!, transferNo: transfer.number, share })
      }
    if (left > 0n || !out.length) throw new ValidationError(__('{no}: masraf payı alacak miktar stokta kabul edilmemiş.', { no: line.source.no || __('Kaynak belge') }), [])
    return out
  }

  const add: CommandHandlerRegistration<AddReceiptCostInput, AdjustReceiptCostResult> = {
    command: AddReceiptCost,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const documentNo = r.text('documentNo', { required: true, max: 60 }) ?? ''
      const raw = (input as { lines?: unknown } | null)?.lines
      if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'lines', message: __('en az bir satır olmalı') })
      const lines = (Array.isArray(raw) ? raw : []).map((item, i) => {
        const l = new InputReader(item)
        const s = new InputReader((item as { source?: unknown } | null)?.source ?? {})
        const source = { type: s.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? '', id: s.text('id', { required: true, max: 64 }) ?? '', no: s.text('no', { max: 60 }) ?? '' }
        l.absorb('source', s)
        const sourceLineId = l.text('sourceLineId', { required: true, pattern: ID }) ?? ''
        const [qty, skipQty, amount] = (['qty', 'skipQty', 'amount'] as const).map((name) => l.text(name, { required: true }) ?? '')
        for (const [path, value] of [['qty', qty!], ['skipQty', skipQty!]] as const) if (value && !isDecimal(value, QTY)) l.issues.push({ path, message: __('en çok 3 ondalıklı sayı') })
        if (amount && !/^-?\d{1,15}(\.\d{1,2})?$/.test(amount)) l.issues.push({ path: 'amount', message: __('en çok 2 ondalıklı sayı') })
        r.absorb(`lines.${i}`, l)
        return { source, sourceLineId, qty: qty!, skipQty: skipQty!, amount: amount! }
      })
      r.done()
      return { documentNo, lines }
    },
    async handle(input, ctx) {
      const [settings, locations] = [await loadSettings(deps), await locationMap(deps)]
      const now = ctx.now().toISOString()
      const entries: Array<ValuationPostedV1Payload['entries'][number]> = []
      const touched = new Map<string, string>()
      let [adjusted, inventory, variance] = [0, 0n, 0n]
      for (const line of input.lines) {
        const parts = await covered(line)
        const amounts = split(parse(line.amount, VALUE), parts.map((p) => p.share))
        for (const [i, { move }] of parts.entries()) {
          const amount = amounts[i]!
          if (amount === 0n) continue
          // Aynı hareket birden çok satırda geçebilir; güncel değeri okunur.
          const m = (await t.moves.findOne({ id: move.id }))!
          const q = parse(m.qty, QTY)
          const cost = await t.costs.findOne({ variant_id: m.variant_id, warehouse_id: costKey(settings, locations.get(m.to_location_id)?.warehouse_id ?? null) })
          const layer = cost?.method === 'fifo' ? await t.costLayers.findOne({ move_id: m.id }) : undefined
          const state = { qty: cost ? parse(cost.qty, QTY) : 0n, unitCost: cost ? parse(cost.avg_cost, COST) : 0n }
          const remaining = cost?.method === 'fifo' ? (layer ? parse(layer.qty_remaining, QTY) : 0n) : state.qty
          const result = landed(cost?.method ?? 'average', state, q, remaining, amount)
          if (layer) await t.costLayers.update({ id: layer.id }, { unit_cost: format(parse(layer.unit_cost, COST) + result.delta, COST) })
          if (cost && result.unitCost !== state.unitCost) await t.costs.update({ id: cost.id }, { avg_cost: format(result.unitCost, COST), updated_at: now })
          await t.moves.update({ id: m.id }, { unit_cost: format(parse(m.unit_cost, COST) + result.delta, COST), value: format(parse(m.value, VALUE) + amount, VALUE) })
          for (const [role, value] of [['inventory', result.inventory], ['variance', result.variance]] as const) {
            if (value === 0n) continue
            const row = { id: ctx.newId(), company_id: ctx.companyId!, move_id: m.id, variant_id: m.variant_id, qty: format(0n, QTY), value: format(value, VALUE), account_role: role, posted: 0, created_at: now }
            await t.valuations.insert(row)
            entries.push({ valuationId: row.id, moveId: m.id, variantId: m.variant_id, qty: row.qty, value: row.value, accountRole: role })
          }
          if (m.transfer_id) touched.set(m.transfer_id, m.id)
          inventory += result.inventory
          variance += result.variance
          adjusted++
        }
      }
      if (entries.length)
        ctx.publish(ValuationPostedV1, {
          transferId: touched.size === 1 ? [...touched.keys()][0]! : null,
          documentNo: input.documentNo,
          adjusts: 'landed',
          date: localDate(ctx.now()),
          currencyCode: await deps.catalog.currencyCode(),
          entries,
        })
      for (const id of touched.keys()) await ctx.activity.note(TRANSFER_RESOURCE, id, sourceText('{documentNo} alış masrafı maliyete işlendi.', { documentNo: input.documentNo }))
      return { adjusted, inventoryValue: format(inventory, VALUE), varianceValue: format(variance, VALUE) }
    },
  }
  return [add]
}
