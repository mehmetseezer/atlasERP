/** Ürün bazında stok özeti, stok kartı ve ekstre (ADR-0079). Carinin emanet malı hesaba girmez. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetStockCard, ListStockSummary, type StockCardDto, type StockDemandDto, type StockLedgerRowDto, type StockState, type StockSummaryDto } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { READ, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import { planningData } from './planning.ts'
import { ruleQty } from './replenishment.ts'
import type { LocationRow } from './rows.ts'
import { OWN, inTransit, isHeld, locationMap } from './stock-queries.ts'
import { toStock } from './transfers.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Totals {
  onHand: bigint
  reserved: bigint
  blocked: bigint
  moving: bigint
  min: bigint | null
}
const empty = (): Totals => ({ onHand: 0n, reserved: 0n, blocked: 0n, moving: 0n, min: null })

/** Ürün → depo → miktarlar */
async function totals(deps: StockDeps, all: ReadonlyMap<string, LocationRow>, variantId?: string): Promise<Map<string, Map<string, Totals>>> {
  const out = new Map<string, Map<string, Totals>>()
  const at = (variant: string, warehouse: string) => {
    const row = out.get(variant) ?? new Map<string, Totals>()
    out.set(variant, row)
    const t = row.get(warehouse) ?? empty()
    row.set(warehouse, t)
    return t
  }
  for (const q of await deps.t.quants.find({ ...OWN, ...(variantId ? { variant_id: variantId } : {}) })) {
    const l = all.get(q.location_id)
    const qty = parse(q.qty, QTY)
    if (!l?.warehouse_id || qty === 0n) continue
    const t = at(q.variant_id, l.warehouse_id)
    if (inTransit(l)) t.moving += qty
    else {
      t.onHand += qty
      if (isHeld(l)) t.blocked += qty
      else t.reserved += parse(q.reserved_qty, QTY)
    }
  }
  for (const r of await deps.t.reorderRules.find({ active: 1, ...(variantId ? { variant_id: variantId } : {}) })) {
    const t = at(r.variant_id, r.warehouse_id)
    t.min = (t.min ?? 0n) + ruleQty(r.min_qty)
  }
  return out
}

const sum = (rows: Iterable<Totals>): Totals => {
  const t = empty()
  for (const r of rows) {
    t.onHand += r.onHand
    t.reserved += r.reserved
    t.blocked += r.blocked
    t.moving += r.moving
    if (r.min !== null) t.min = (t.min ?? 0n) + r.min
  }
  return t
}

const stateOf = (t: Totals): StockState => {
  const free = t.onHand - t.reserved - t.blocked
  return t.onHand < 0n ? 'negative' : free <= 0n ? 'out' : t.min !== null && free < t.min ? 'low' : 'ok'
}

const summary = (p: { variantId: string; code: string; name: string; uomCode: string }, t: Totals): StockSummaryDto => ({
  variantId: p.variantId,
  variantCode: p.code,
  variantName: p.name,
  uomCode: p.uomCode,
  onHand: format(t.onHand, QTY),
  reserved: format(t.reserved, QTY),
  blocked: format(t.blocked, QTY),
  available: format(t.onHand - t.reserved - t.blocked, QTY),
  inTransit: format(t.moving, QTY),
  minQty: t.min === null ? null : format(t.min, QTY),
  state: stateOf(t),
})

/** Malı bekleyen ya da ayıran açık emirler: depodan çıkan her tür */
async function demandsOf(deps: StockDeps, all: ReadonlyMap<string, LocationRow>, variantId: string): Promise<StockDemandDto[]> {
  const lines = await deps.t.transferLines.find({ variant_id: variantId })
  const open = new Map(
    (await deps.t.transfers.select({ where: { id: { in: [...new Set(lines.map((l) => l.transfer_id))] }, status: { in: ['draft', 'waiting', 'ready'] }, ...OWN } })).map((t) => [t.id, t])
  )
  const product = await deps.catalog.product(variantId)
  const out: StockDemandDto[] = []
  for (const l of lines) {
    const t = open.get(l.transfer_id)
    const [from, to] = [all.get(l.from_location_id), all.get(l.to_location_id)]
    if (!t || !from || !isStock(from) || from.warehouse_id === to?.warehouse_id) continue
    const held = await deps.t.reservations.find({ transfer_line_id: l.id, status: 'active' })
    out.push({
      transferId: t.id,
      number: t.number,
      sourceNo: t.source_no,
      partnerId: t.partner_id,
      warehouseId: from.warehouse_id!,
      date: t.scheduled_date,
      qty: format(await toStock(deps, l, parse(l.qty_demand, QTY) - parse(l.qty_done, QTY), product?.uomCode ?? l.uom_code), QTY),
      reserved: format(held.reduce((a, r) => a + parse(r.qty, QTY), 0n), QTY),
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
}

async function ledgerOf(deps: StockDeps, all: ReadonlyMap<string, LocationRow>, input: { variantId: string; warehouseId?: string; from: string; to: string }): Promise<StockCardDto['ledger']> {
  const inside = (id: string) => {
    const l = all.get(id)
    return !!l && isStock(l) && (!input.warehouseId || l.warehouse_id === input.warehouseId)
  }
  const moves = (await deps.t.moves.select({ where: { variant_id: input.variantId, ...OWN }, orderBy: [['date', 'asc'], ['created_at', 'asc']] })).filter((m) => m.date <= input.to && inside(m.from_location_id) !== inside(m.to_location_id))
  const numbers = new Map((await deps.t.transfers.select({ where: { id: { in: [...new Set(moves.flatMap((m) => (m.transfer_id ? [m.transfer_id] : [])))] } } })).map((t) => [t.id, t.number]))
  const lots = new Map((await deps.t.lots.find({ variant_id: input.variantId })).map((l) => [l.id, l.code]))
  let balance = 0n
  let opening = 0n
  let totalIn = 0n
  let totalOut = 0n
  const rows: StockLedgerRowDto[] = []
  for (const m of moves) {
    const entering = inside(m.to_location_id)
    const qty = parse(m.qty, QTY)
    balance += entering ? qty : -qty
    if (m.date < input.from) {
      opening = balance
      continue
    }
    if (entering) totalIn += qty
    else totalOut += qty
    rows.push({
      id: m.id,
      date: m.date,
      transferId: m.transfer_id,
      document: (m.transfer_id && numbers.get(m.transfer_id)) || m.reason,
      from: all.get(m.from_location_id)?.path ?? '',
      to: all.get(m.to_location_id)?.path ?? '',
      lotCode: m.lot_id ? (lots.get(m.lot_id) ?? null) : null,
      in: entering ? format(qty, QTY) : '',
      out: entering ? '' : format(qty, QTY),
      balance: format(balance, QTY),
    })
  }
  return { opening: format(opening, QTY), totalIn: format(totalIn, QTY), totalOut: format(totalOut, QTY), closing: format(balance, QTY), rows }
}

async function suppliesOf(deps: StockDeps, ctx: Pick<HandlerContext, 'now' | 'extensions'>, variantId: string): Promise<StockCardDto['supplies']> {
  const flows = (await planningData(deps, ctx)).flows.filter((f) => f.direction === 'in' && f.variantId === variantId)
  return flows
    .map((f) => ({ date: f.date, warehouseId: f.warehouseId, qty: f.qty, no: f.source.no, transferId: f.source.type === 'stock.transfer' ? f.source.id : null }))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
}

export function cardQueryHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<{ warehouseId?: string; variantId?: string }, StockSummaryDto[]> = {
    query: ListStockSummary,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const warehouseId = r.text('warehouseId', { pattern: ID })
      const variantId = r.text('variantId', { pattern: ID })
      r.done()
      return { ...(warehouseId ? { warehouseId } : {}), ...(variantId ? { variantId } : {}) }
    },
    async handle(input) {
      const out: StockSummaryDto[] = []
      for (const [variantId, warehouses] of await totals(deps, await locationMap(deps), input.variantId)) {
        const rows = input.warehouseId ? (warehouses.has(input.warehouseId) ? [warehouses.get(input.warehouseId)!] : []) : [...warehouses.values()]
        if (!rows.length) continue
        const p = await deps.catalog.product(variantId)
        out.push(summary({ variantId, code: p?.code ?? '?', name: p?.name ?? __('Bilinmeyen ürün'), uomCode: p?.uomCode ?? '' }, sum(rows)))
      }
      return out.sort((a, b) => a.variantCode.localeCompare(b.variantCode, 'tr'))
    },
  }
  const card: QueryHandlerRegistration<{ variantId: string; warehouseId?: string; from: string; to: string }, StockCardDto> = {
    query: GetStockCard,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const warehouseId = r.text('warehouseId', { pattern: ID })
      const from = r.text('from', { required: true, pattern: DATE }) ?? ''
      const to = r.text('to', { required: true, pattern: DATE }) ?? ''
      if (from && to && from > to) r.issues.push({ path: 'to', message: __('bitiş başlangıçtan önce olamaz') })
      r.done()
      return { variantId, ...(warehouseId ? { warehouseId } : {}), from, to }
    },
    async handle(input, ctx) {
      const p = await deps.catalog.product(input.variantId)
      if (!p) throw new NotFoundError(__('Ürün bulunamadı.'))
      const all = await locationMap(deps)
      const own = (await totals(deps, all, input.variantId)).get(input.variantId) ?? new Map<string, Totals>()
      const warehouses = await deps.t.warehouses.find({}, { orderBy: [['code', 'asc']] })
      return {
        variantId: p.variantId,
        variantCode: p.code,
        variantName: p.name,
        uomCode: p.uomCode,
        total: summary(p, sum(own.values())),
        warehouses: warehouses.filter((w) => own.has(w.id)).map((w) => ({ ...summary(p, own.get(w.id)!), warehouseId: w.id, warehouseName: w.name })),
        demands: await demandsOf(deps, all, input.variantId),
        supplies: await suppliesOf(deps, ctx, input.variantId),
        ledger: await ledgerOf(deps, all, input),
      }
    },
  }
  return [list, card]
}
