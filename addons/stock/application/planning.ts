/**
 * İhtiyaç planlaması için stok verisi: eldeki miktar, açık emirlerdeki tarihli giriş ve çıkışlar, satın almanın henüz mal
 * kabul emri açılmamış belgeleri (ExpectedSupply katkısı) ve kabul edilen satın alma ihtiyacının yayımlanması.
 */
import { __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ExpectedSupply,
  GetPlanningData,
  ReorderSuggestedV1,
  RequestReplenishment,
  type ExpectedSupplyDto,
  type PlanningDataDto,
  type PlanningFlowDto,
  type RequestReplenishmentInput,
} from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { ORDER_REQUEST, READ, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import type { TransferLineRow } from './rows.ts'
import { OWN, inTransit, isHeld, locationMap } from './stock-queries.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const OPEN = ['draft', 'waiting', 'ready'] as const
const PURCHASE_ORDER = 'purchase.order'

/** Miktarı ürünün stok birimine çevirir. */
async function toStockUnit(deps: StockDeps, variantId: string, qty: bigint, uomCode: string): Promise<bigint> {
  const product = uomCode ? await deps.catalog.product(variantId) : undefined
  if (!product || product.uomCode === uomCode || qty === 0n) return qty
  return parse(await deps.catalog.convert(variantId, format(qty, QTY), uomCode, product.uomCode), QTY)
}

/** Satın alma belgelerindeki, mal kabul emri açılmamış girişler ve teslim süreleri */
export async function expectedSupplies(
  deps: StockDeps,
  ctx: Pick<HandlerContext, 'extensions'>
): Promise<{ readonly supplies: ReadonlyArray<ExpectedSupplyDto & { readonly stockQty: bigint }>; readonly leadDays: PlanningDataDto['leadDays'] }> {
  const found = await ctx.extensions.collect(ExpectedSupply, {})
  const supplies: Array<ExpectedSupplyDto & { stockQty: bigint }> = []
  // Mal kabul emri açılmış sipariş stok emirlerinden okunur; ikinci kez sayılmaz.
  const received = new Set((await deps.t.transfers.select({ where: { source_type: PURCHASE_ORDER, type: 'receipt', status: { not: 'cancelled' } } })).map((t) => t.source_id))
  const warehouses = await deps.t.warehouses.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })
  const fallback = (warehouses.find((w) => w.type === 'main') ?? warehouses[0])?.id ?? ''
  for (const s of found.flatMap((f) => f.supplies)) {
    if (s.source.type === PURCHASE_ORDER && received.has(s.source.id)) continue
    const stockQty = await toStockUnit(deps, s.variantId, parse(s.qty, QTY), s.uomCode)
    if (stockQty > 0n) supplies.push({ ...s, warehouseId: s.warehouseId || fallback, stockQty })
  }
  return { supplies, leadDays: found.flatMap((f) => f.leadDays) }
}

/** Eldeki miktar ve tarihli akışlar; ihtiyaç planlaması ile yeniden sipariş kuralları aynı hesabı kullanır. */
export async function planningData(deps: StockDeps, ctx: Pick<HandlerContext, 'now' | 'extensions'>, only?: string): Promise<PlanningDataDto> {
  const all = await locationMap(deps)
  const wanted = (id: string | null | undefined): id is string => !!id && (!only || id === only)

  const onHand = new Map<string, { variantId: string; warehouseId: string; qty: bigint }>()
  for (const q of await deps.t.quants.find(OWN)) {
    const l = all.get(q.location_id)
    if (!l || !isStock(l) || isHeld(l) || !wanted(l.warehouse_id)) continue
    const key = `${q.variant_id}|${l.warehouse_id}`
    const row = onHand.get(key) ?? { variantId: q.variant_id, warehouseId: l.warehouse_id, qty: 0n }
    row.qty += parse(q.qty, QTY)
    onHand.set(key, row)
  }

  const flows: PlanningFlowDto[] = []
  const linesOf = async (ids: readonly string[]) => (ids.length ? deps.t.transferLines.select({ where: { transfer_id: { in: ids } } }) : [])
  const open = new Map((await deps.t.transfers.select({ where: { status: { in: OPEN }, ...OWN } })).map((t) => [t.id, t]))
  for (const line of await linesOf([...open.keys()])) {
    const t = open.get(line.transfer_id)!
    const qty = await toStockUnit(deps, line.variant_id, parse(line.qty_demand, QTY) - parse(line.qty_done, QTY), line.uom_code)
    if (qty <= 0n) continue
    const [from, to] = [all.get(line.from_location_id), all.get(line.to_location_id)]
    // Yoldaki mal kendi deposunda eldeki sayılmaz; teslim alma emri depoya giriştir.
    const arriving = !!from && inTransit(from)
    if (from?.warehouse_id === to?.warehouse_id && !arriving) continue
    const flow = {
      variantId: line.variant_id,
      qty: format(qty, QTY),
      date: t.scheduled_date,
      kind: 'transfer' as const,
      source: t.source_type && t.source_id ? { type: t.source_type, id: t.source_id, no: t.source_no || t.number } : { type: 'stock.transfer', id: t.id, no: t.number },
    }
    // Karantina ve bloke stok eldekinde sayılmadığı için oradan çıkış da talep değildir.
    if (from && isStock(from) && !isHeld(from) && wanted(from.warehouse_id)) flows.push({ ...flow, warehouseId: from.warehouse_id, direction: 'out' })
    if (to && isStock(to) && wanted(to.warehouse_id)) flows.push({ ...flow, warehouseId: to.warehouse_id, direction: 'in' })
  }
  for (const r of await deps.t.reservations.find({ status: 'active', ...OWN })) {
    if (r.transfer_line_id || !wanted(r.warehouse_id)) continue
    flows.push({
      variantId: r.variant_id,
      warehouseId: r.warehouse_id,
      direction: 'out',
      qty: r.qty,
      date: '',
      kind: 'reservation',
      source: { type: r.source_type, id: r.source_id, no: '' },
    })
  }
  const expected = await expectedSupplies(deps, ctx)
  for (const s of expected.supplies)
    if (wanted(s.warehouseId))
      flows.push({ variantId: s.variantId, warehouseId: s.warehouseId, direction: 'in', qty: format(s.stockQty, QTY), date: s.date, kind: 'expected', source: s.source })

  const month = localDate(ctx.now()).slice(0, 7)
  const shippedIds = new Map(
    (await deps.t.transfers.select({ where: { type: 'delivery', status: 'done', ...OWN, done_date: { from: `${month}-01` } } }))
      // Fasoncuya giden malzeme satış değildir.
      .filter((t) => !all.get(t.to_location_id)?.partner_id)
      .map((t) => [t.id, t.warehouse_id])
  )
  const shipped = new Map<string, { variantId: string; warehouseId: string; qty: bigint }>()
  const add = async (line: TransferLineRow) => {
    const warehouseId = shippedIds.get(line.transfer_id)
    if (!wanted(warehouseId)) return
    const key = `${line.variant_id}|${warehouseId}`
    const row = shipped.get(key) ?? { variantId: line.variant_id, warehouseId, qty: 0n }
    row.qty += await toStockUnit(deps, line.variant_id, parse(line.qty_done, QTY), line.uom_code)
    shipped.set(key, row)
  }
  for (const line of await linesOf([...shippedIds.keys()])) await add(line)

  const text = (rows: Iterable<{ variantId: string; warehouseId: string; qty: bigint }>) => [...rows].map((x) => ({ ...x, qty: format(x.qty, QTY) }))
  return { onHand: text(onHand.values()), flows, shippedThisMonth: text(shipped.values()), leadDays: expected.leadDays }
}

export function planningQueryHandlers(deps: StockDeps) {
  const data: QueryHandlerRegistration<{ warehouseId?: string }, PlanningDataDto> = {
    query: GetPlanningData,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return warehouseId ? { warehouseId } : {}
    },
    handle: (input, ctx) => planningData(deps, ctx, input.warehouseId),
  }
  return [data]
}

export function planningCommandHandlers() {
  const request: CommandHandlerRegistration<RequestReplenishmentInput, { readonly requested: number }> = {
    command: RequestReplenishment,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const raw = (input ?? {}) as { source?: unknown; lines?: unknown }
      const s = new InputReader(raw.source ?? {})
      const source = { type: s.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? '', id: s.text('id', { required: true, max: 64 }) ?? '', no: s.text('no', { max: 60 }) ?? '' }
      for (const i of s.issues) r.issues.push({ path: `source.${i.path}`, message: i.message })
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      if (!Array.isArray(raw.lines) || !raw.lines.length) r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
      const lines = (Array.isArray(raw.lines) ? raw.lines : []).map((x: unknown, i) => {
        const l = new InputReader(x ?? {})
        const variantId = l.text('variantId', { required: true, pattern: ID }) ?? ''
        const qty = l.text('qty', { required: true }) ?? ''
        if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) l.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
        const neededBy = l.text('neededBy', { pattern: DATE })
        for (const issue of l.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
        return { variantId, qty, ...(neededBy ? { neededBy } : {}) }
      })
      r.done()
      return { source, warehouseId, lines }
    },
    handle(input, ctx) {
      for (const l of input.lines)
        ctx.publish(ReorderSuggestedV1, {
          variantId: l.variantId,
          warehouseId: input.warehouseId,
          qty: format(parse(l.qty, QTY), QTY),
          route: 'buy',
          additional: true,
          ...(l.neededBy ? { neededBy: l.neededBy } : {}),
          ...(input.source.no ? { originRef: input.source.no } : {}),
        })
      return { requested: input.lines.length }
    },
  }
  return [request]
}
