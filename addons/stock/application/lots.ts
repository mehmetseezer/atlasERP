/** Lot ve seriler: liste, lot kaydı (eldeki miktar, hareketler) ve lotun özel alanları. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetLot, ListLotsOverview, SaveLotCustomFields, type LotDetailDto, type LotSummaryDto } from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { LOT_RESOURCE, READ, WAREHOUSE_MANAGE, type StockDeps } from './deps.ts'
import { isStock } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { LotRow } from './rows.ts'
import { locationMap } from './stock-queries.ts'

export function lotQueryHandlers(deps: StockDeps) {
  const summary = async (lots: readonly LotRow[]): Promise<LotSummaryDto[]> => {
    const all = await locationMap(deps)
    const onHand = new Map<string, bigint>()
    for (const q of await deps.t.quants.find()) {
      const l = all.get(q.location_id)
      if (q.lot_id && l && isStock(l)) onHand.set(q.lot_id, (onHand.get(q.lot_id) ?? 0n) + parse(q.qty, QTY))
    }
    const products = new Map<string, StockProduct | undefined>()
    const out: LotSummaryDto[] = []
    for (const lot of lots) {
      if (!products.has(lot.variant_id)) products.set(lot.variant_id, await deps.catalog.product(lot.variant_id))
      const p = products.get(lot.variant_id)
      out.push({
        id: lot.id,
        code: lot.code,
        variantId: lot.variant_id,
        variantCode: p?.code ?? '?',
        variantName: p?.name ?? __('Bilinmeyen ürün'),
        uomCode: p?.uomCode ?? '',
        isSerial: lot.is_serial === 1,
        expiryDate: lot.expiry_date,
        productionDate: lot.production_date,
        supplierLot: lot.supplier_lot,
        qty: format(onHand.get(lot.id) ?? 0n, QTY),
        createdAt: lot.created_at,
      })
    }
    return out
  }

  const list: QueryHandlerRegistration<{ search?: string; variantId?: string; inStock?: boolean }, LotSummaryDto[]> = {
    query: ListLotsOverview,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const search = r.text('search', { max: 100 })
      const variantId = r.text('variantId', { pattern: ID })
      const inStock = r.bool('inStock')
      r.done()
      return { ...(search ? { search } : {}), ...(variantId ? { variantId } : {}), ...(inStock !== undefined ? { inStock } : {}) }
    },
    async handle(input) {
      const needle = input.search?.toLocaleUpperCase('tr-TR')
      const lots = (await deps.t.lots.find(input.variantId ? { variant_id: input.variantId } : {}, { orderBy: [['created_at', 'desc']] }))
        .filter((l) => !needle || l.code.toLocaleUpperCase('tr-TR').includes(needle) || l.supplier_lot.toLocaleUpperCase('tr-TR').includes(needle))
        .slice(0, 500)
      const rows = await summary(lots)
      return input.inStock ? rows.filter((r) => parse(r.qty, QTY) > 0n) : rows
    },
  }

  return { list, summary }
}

async function detail(deps: StockDeps, ctx: Pick<HandlerContext, 'customFields'>, id: string, summary: (lots: readonly LotRow[]) => Promise<LotSummaryDto[]>): Promise<LotDetailDto> {
  const lot = await deps.t.lots.findOne({ id })
  if (!lot) throw new NotFoundError(__('Lot bulunamadı.'))
  const [head] = await summary([lot])
  const all = await locationMap(deps)
  const quants = (await deps.t.quants.find({ lot_id: lot.id }))
    .filter((q) => parse(q.qty, QTY) !== 0n && isStock(all.get(q.location_id)!))
    .map((q) => ({ warehouseId: all.get(q.location_id)!.warehouse_id!, locationPath: all.get(q.location_id)!.path, ownerId: q.owner_id, qty: q.qty, reservedQty: q.reserved_qty }))
    .sort((a, b) => a.locationPath.localeCompare(b.locationPath))
  const moves = (await deps.t.moves.find({ lot_id: lot.id }, { orderBy: [['date', 'desc'], ['created_at', 'desc']] })).map((m) => ({
    id: m.id,
    date: m.date,
    qty: m.qty,
    from: all.get(m.from_location_id)?.path ?? '',
    to: all.get(m.to_location_id)?.path ?? '',
    reason: m.reason,
    transferId: m.transfer_id,
  }))
  const custom = { definitions: await ctx.customFields.definitions(LOT_RESOURCE), values: await ctx.customFields.values(LOT_RESOURCE, lot.id) }
  return { ...head!, quants, moves, custom }
}

export function lotHandlers(deps: StockDeps) {
  const { list, summary } = lotQueryHandlers(deps)
  const get: QueryHandlerRegistration<{ id: string }, LotDetailDto> = {
    query: GetLot,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    handle: (input, ctx) => detail(deps, ctx, input.id, summary),
  }
  const save: CommandHandlerRegistration<{ id: string; custom: Record<string, unknown> }, LotDetailDto> = {
    command: SaveLotCustomFields,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const raw = (input as { custom?: unknown } | null)?.custom
      const custom = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
      r.done()
      return { id, custom }
    },
    async handle(input, ctx) {
      const lot = await deps.t.lots.findOne({ id: input.id })
      if (!lot) throw new NotFoundError(__('Lot bulunamadı.'))
      await ctx.customFields.set(LOT_RESOURCE, lot.id, input.custom, { complete: true })
      ctx.audit.resource(LOT_RESOURCE, lot.id)
      return detail(deps, ctx, lot.id, summary)
    },
  }
  return { queries: [list, get], commands: [save] }
}
