/**
 * Stok raporları (Modül Kitapçığı stock, "Raporlar"): tarihe göre stok durumu ve değer (envanter),
 * SKT raporu ve sayım farkları. Envanter quants'tan değil hareketlerden hesaplanır; böylece geçmiş
 * bir tarih için de aynı sonucu verir.
 */
import { __ } from '@atlas/kernel'
import { localDate, ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCountDifferences,
  GetExpiryReport,
  GetInventoryReport,
  type CountDifferenceRowDto,
  type ExpiryRowDto,
  type InventoryReportDto,
  type InventoryRowDto,
} from '../contracts/index.ts'
import { COST, QTY, VALUE, divRound, format, parse, rescale } from '../domain/decimal.ts'
import { COUNT, READ, VALUATION_READ, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import { OWN, locationMap } from './stock-queries.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY = 86_400_000

async function names(deps: StockDeps, ids: Iterable<string>) {
  const out = new Map<string, StockProduct | undefined>()
  for (const id of ids) if (!out.has(id)) out.set(id, await deps.catalog.product(id))
  return out
}

export function reportQueryHandlers(deps: StockDeps) {
  const inventory: QueryHandlerRegistration<{ asOf?: string; warehouseId?: string }, InventoryReportDto> = {
    query: GetInventoryReport,
    access: VALUATION_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const asOf = r.text('asOf', { pattern: DATE })
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { ...(asOf ? { asOf } : {}), ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const asOf = input.asOf ?? localDate(ctx.now())
      const all = await locationMap(deps)
      const warehouses = new Map((await deps.t.warehouses.find()).map((w) => [w.id, w]))
      // Anahtar: ürün|depo. Depo içi hareketler iki tarafta da aynı depoda olduğundan net sıfırdır.
      const sums = new Map<string, { qty: bigint; value: bigint }>()
      const add = (variantId: string, warehouseId: string, qty: bigint, value: bigint) => {
        if (input.warehouseId && warehouseId !== input.warehouseId) return
        const k = `${variantId}|${warehouseId}`
        const s = sums.get(k) ?? { qty: 0n, value: 0n }
        sums.set(k, { qty: s.qty + qty, value: s.value + value })
      }
      for (const m of await deps.t.moves.find(OWN, { orderBy: [['date', 'asc']] })) {
        if (m.date > asOf) continue
        const from = all.get(m.from_location_id)
        const to = all.get(m.to_location_id)
        const qty = parse(m.qty, QTY)
        const value = parse(m.value, VALUE)
        if (from && isStock(from)) add(m.variant_id, from.warehouse_id!, -qty, -value)
        if (to && isStock(to)) add(m.variant_id, to.warehouse_id!, qty, value)
      }
      const products = await names(deps, [...sums.keys()].map((k) => k.split('|')[0]!))
      const rows: InventoryRowDto[] = []
      const totals = new Map<string, bigint>()
      for (const [k, s] of sums) {
        if (s.qty === 0n && s.value === 0n) continue
        const [variantId, warehouseId] = k.split('|') as [string, string]
        const p = products.get(variantId)
        rows.push({
          variantId,
          variantCode: p?.code ?? '?',
          variantName: p?.name ?? __('Bilinmeyen ürün'),
          uomCode: p?.uomCode ?? '',
          warehouseId,
          warehouseCode: warehouses.get(warehouseId)?.code ?? '',
          qty: format(s.qty, QTY),
          value: format(s.value, VALUE),
          unitCost: s.qty > 0n ? format(divRound(rescale(s.value, VALUE, COST + QTY), s.qty), COST) : format(0n, COST),
        })
        totals.set(warehouseId, (totals.get(warehouseId) ?? 0n) + s.value)
      }
      rows.sort((a, b) => a.warehouseCode.localeCompare(b.warehouseCode) || a.variantCode.localeCompare(b.variantCode))
      return {
        asOf,
        currencyCode: await deps.catalog.currencyCode(),
        rows,
        totals: [...totals].map(([warehouseId, v]) => ({ warehouseId, warehouseCode: warehouses.get(warehouseId)?.code ?? '', value: format(v, VALUE) })),
        totalValue: format([...totals.values()].reduce((a, b) => a + b, 0n), VALUE),
      }
    },
  }

  const expiry: QueryHandlerRegistration<{ withinDays?: number; warehouseId?: string }, ExpiryRowDto[]> = {
    query: GetExpiryReport,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const withinDays = r.int('withinDays', { min: 0, max: 3650 })
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { ...(withinDays !== undefined ? { withinDays } : {}), ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input, ctx) {
      const today = localDate(ctx.now())
      const limit = new Date(Date.parse(today) + (input.withinDays ?? 30) * DAY).toISOString().slice(0, 10)
      const all = await locationMap(deps)
      const lots = new Map((await deps.t.lots.find()).filter((l) => l.expiry_date && l.expiry_date <= limit).map((l) => [l.id, l]))
      const quants = (await deps.t.quants.find()).filter((q) => {
        const l = all.get(q.location_id)
        return q.lot_id && lots.has(q.lot_id) && l && isStock(l) && parse(q.qty, QTY) > 0n && (!input.warehouseId || l.warehouse_id === input.warehouseId)
      })
      const products = await names(deps, quants.map((q) => q.variant_id))
      return quants
        .map((q) => {
          const lot = lots.get(q.lot_id!)!
          const p = products.get(q.variant_id)
          return {
            variantId: q.variant_id,
            variantCode: p?.code ?? '?',
            variantName: p?.name ?? __('Bilinmeyen ürün'),
            lotCode: lot.code,
            expiryDate: lot.expiry_date!,
            daysLeft: Math.round((Date.parse(lot.expiry_date!) - Date.parse(today)) / DAY),
            locationPath: all.get(q.location_id)!.path,
            ownerId: q.owner_id,
            qty: q.qty,
          }
        })
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.variantCode.localeCompare(b.variantCode))
    },
  }

  const differences: QueryHandlerRegistration<{ from?: string; to?: string }, CountDifferenceRowDto[]> = {
    query: GetCountDifferences,
    access: COUNT.read,
    validate(input) {
      const r = new InputReader(input ?? {})
      const from = r.text('from', { pattern: DATE })
      const to = r.text('to', { pattern: DATE })
      r.done()
      return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
    },
    async handle(input) {
      const all = await locationMap(deps)
      const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
      const counts = (await deps.t.counts.find({ status: 'done' }, { orderBy: [['count_date', 'desc']] })).filter(
        (c) => (!input.from || c.count_date >= input.from) && (!input.to || c.count_date <= input.to)
      )
      const out: CountDifferenceRowDto[] = []
      const products = new Map<string, StockProduct | undefined>()
      for (const c of counts)
        for (const l of await deps.t.countLines.find({ count_id: c.id })) {
          if (!l.move_id || l.qty_counted === null) continue
          const m = await deps.t.moves.findOne({ id: l.move_id })
          if (!products.has(l.variant_id)) products.set(l.variant_id, await deps.catalog.product(l.variant_id))
          const p = products.get(l.variant_id)
          const diff = parse(l.qty_counted, QTY) - parse(l.qty_expected, QTY)
          const value = m ? parse(m.value, VALUE) : 0n
          out.push({
            countId: c.id,
            countNumber: c.number,
            countDate: c.count_date,
            variantId: l.variant_id,
            variantCode: p?.code ?? '?',
            variantName: p?.name ?? __('Bilinmeyen ürün'),
            locationPath: all.get(l.location_id)?.path ?? '',
            lotCode: l.lot_id ? (lots.get(l.lot_id)?.code ?? null) : null,
            ownerId: l.owner_id,
            qtyExpected: l.qty_expected,
            qtyCounted: l.qty_counted,
            difference: format(diff, QTY),
            value: format(diff < 0n ? -value : value, VALUE),
          })
        }
      return out
    },
  }

  return [inventory, expiry, differences]
}
