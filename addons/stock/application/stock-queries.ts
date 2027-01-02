/**
 * Stok durumu sorguları (Modül Kitapçığı stock, iş kuralı 4 ve "Sözleşmeler"): kullanılabilir
 * miktar, lokasyon bazında stok, hareketler, lotlar ve birim maliyet.
 */
import { __ } from '@atlas/kernel'
import { InputReader, ID, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetAvailability,
  GetLots,
  GetUnitCost,
  ListGoodsOwners,
  ListMoves,
  ListQuants,
  ListStockProducts,
  type StockProductDto,
  type AvailabilityDto,
  type GoodsOwnerDto,
  type LotDto,
  type MoveDto,
  type QuantDto,
} from '../contracts/index.ts'
import { COST, QTY, format, parse } from '../domain/decimal.ts'
import { READ, TRANSFER, VALUATION_READ, type StockDeps } from './deps.ts'
import { currentCost, isStock } from './moves.ts'
import type { LocationRow, QuantRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export async function locationMap(deps: StockDeps): Promise<Map<string, LocationRow>> {
  return new Map((await deps.t.locations.find()).map((l) => [l.id, l]))
}

/** Lokasyon ve altındakiler (yol önekiyle). */
export function subtree(all: Iterable<LocationRow>, root: LocationRow): LocationRow[] {
  return [...all].filter((l) => l.id === root.id || l.path.startsWith(`${root.path}/`))
}

/** Rezerve edilemez/satılamaz: karantina ya da bloke lokasyon (kural 4). */
export const isHeld = (l: LocationRow) => l.usage === 'quarantine' || l.is_blocked === 1 || l.partner_id !== null || inTransit(l)

/** Başka depodan yola çıkmış mal: değeri bu depodadır, ama eldeki değil gelecek miktar sayılır (ADR-0079). */
export const inTransit = (l: Pick<LocationRow, 'system_key'>) => l.system_key === 'in_transit'

/** Şirketin kendi malı. Carinin malı (`owner_id` dolu) depoda durur ama satılamaz, değerlenmez, planlamaya girmez (ADR-0074). */
export const OWN = { owner_id: null } as const

/** Bir kaynak lokasyondan çekilebilecek quants: alt ağaçta, artı miktarlı; kaynak karantina değilse karantina/bloke hariç. */
export async function pickable(deps: StockDeps, all: Map<string, LocationRow>, variantId: string, from: LocationRow, ownerId: string | null): Promise<QuantRow[]> {
  const ids = new Set(subtree(all.values(), from).filter((l) => isStock(l) && (isHeld(from) || !isHeld(l))).map((l) => l.id))
  return (await deps.t.quants.find({ variant_id: variantId, owner_id: ownerId })).filter((q) => ids.has(q.location_id) && parse(q.qty, QTY) > 0n)
}

/** Kaynakta kullanılabilir miktar (rezerve düşülmüş). */
export async function availableAt(deps: StockDeps, all: Map<string, LocationRow>, variantId: string, from: LocationRow, ownerId: string | null): Promise<bigint> {
  return (await pickable(deps, all, variantId, from, ownerId)).reduce((s, q) => s + parse(q.qty, QTY) - parse(q.reserved_qty, QTY), 0n)
}

/** Açık mal kabul ve müşteri iadesi emirlerindeki miktar. */
export async function incomingQty(deps: StockDeps, variantId: string, warehouseId?: string): Promise<bigint> {
  const lines = await deps.t.transferLines.find({ variant_id: variantId })
  const open = new Set(
    (await deps.t.transfers.select({ where: { id: { in: [...new Set(lines.map((l) => l.transfer_id))] }, ...(warehouseId ? { warehouse_id: warehouseId } : {}) } }))
      .filter((t) => !t.owner_id && (t.type === 'receipt' || t.type === 'return_in') && t.status !== 'done' && t.status !== 'cancelled')
      .map((t) => t.id)
  )
  return lines.filter((l) => open.has(l.transfer_id)).reduce((sum, l) => sum + parse(l.qty_demand, QTY) - parse(l.qty_done, QTY), 0n)
}

export function stockQueryHandlers(deps: StockDeps) {
  const availability: QueryHandlerRegistration<{ variantId: string; warehouseId?: string }, AvailabilityDto> = {
    query: GetAvailability,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { variantId, ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input) {
      const all = await locationMap(deps)
      let onHand = 0n
      let reserved = 0n
      let blocked = 0n
      let moving = 0n
      for (const q of await deps.t.quants.find({ variant_id: input.variantId, ...OWN })) {
        const l = all.get(q.location_id)
        if (!l || !isStock(l) || (input.warehouseId && l.warehouse_id !== input.warehouseId)) continue
        const qty = parse(q.qty, QTY)
        if (inTransit(l)) {
          moving += qty
          continue
        }
        onHand += qty
        reserved += parse(q.reserved_qty, QTY)
        if (isHeld(l)) blocked += qty
      }
      const incoming = moving + (await incomingQty(deps, input.variantId, input.warehouseId))
      return {
        variantId: input.variantId,
        onHand: format(onHand, QTY),
        reserved: format(reserved, QTY),
        blocked: format(blocked, QTY),
        available: format(onHand - reserved - blocked, QTY),
        incoming: format(incoming, QTY),
      }
    },
  }

  const quants: QueryHandlerRegistration<{ owner?: string; variantId?: string; warehouseId?: string; locationId?: string }, QuantDto[]> = {
    query: ListQuants,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const out = {
        owner: r.text('owner', { pattern: /^(own|partners|[0-9A-Za-z_-]{10,40})$/ }),
        variantId: r.text('variantId', { pattern: ID }),
        warehouseId: r.text('warehouseId', { pattern: ID }),
        locationId: r.text('locationId', { pattern: ID }),
      }
      r.done()
      return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as { variantId?: string }
    },
    async handle(input) {
      const all = await locationMap(deps)
      const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
      const root = input.locationId ? all.get(input.locationId) : undefined
      const inRoot = root ? new Set(subtree(all.values(), root).map((l) => l.id)) : undefined
      const owner = input.owner === undefined ? {} : input.owner === 'own' ? OWN : input.owner === 'partners' ? { owner_id: { not: null } } : { owner_id: input.owner }
      const rows = await deps.t.quants.select({ where: { ...(input.variantId ? { variant_id: input.variantId } : {}), ...owner } })
      const out: QuantDto[] = []
      const names = new Map<string, { code: string; name: string }>()
      for (const q of rows) {
        const l = all.get(q.location_id)
        if (!l || !isStock(l) || parse(q.qty, QTY) === 0n) continue
        if (input.warehouseId && l.warehouse_id !== input.warehouseId) continue
        if (inRoot && !inRoot.has(l.id)) continue
        if (!names.has(q.variant_id)) {
          const p = await deps.catalog.product(q.variant_id)
          names.set(q.variant_id, { code: p?.code ?? '?', name: p?.name ?? __('Bilinmeyen ürün') })
        }
        const lot = q.lot_id ? lots.get(q.lot_id) : undefined
        out.push({
          variantId: q.variant_id,
          variantCode: names.get(q.variant_id)!.code,
          variantName: names.get(q.variant_id)!.name,
          warehouseId: l.warehouse_id!,
          locationId: l.id,
          locationPath: l.path,
          lotCode: lot?.code ?? null,
          expiryDate: lot?.expiry_date ?? null,
          ownerId: q.owner_id,
          qty: q.qty,
          reservedQty: q.reserved_qty,
        })
      }
      return out.sort((a, b) => a.variantCode.localeCompare(b.variantCode) || a.locationPath.localeCompare(b.locationPath))
    },
  }

  const moves: QueryHandlerRegistration<{ variantId?: string; transferId?: string; limit?: number }, MoveDto[]> = {
    query: ListMoves,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const variantId = r.text('variantId', { pattern: ID })
      const transferId = r.text('transferId', { pattern: ID })
      const limit = r.int('limit', { min: 1, max: 1000 }) ?? 200
      r.done()
      return { ...(variantId ? { variantId } : {}), ...(transferId ? { transferId } : {}), limit }
    },
    async handle(input) {
      const where = { ...(input.variantId ? { variant_id: input.variantId } : {}), ...(input.transferId ? { transfer_id: input.transferId } : {}) }
      const rows = await deps.t.moves.find(where, { orderBy: [['date', 'desc'], ['created_at', 'desc']], limit: input.limit ?? 200 })
      const all = await locationMap(deps)
      const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
      const transfers = new Map((await deps.t.transfers.find()).map((t) => [t.id, t.number]))
      const names = new Map<string, { code: string; name: string }>()
      const out: MoveDto[] = []
      for (const m of rows) {
        if (!names.has(m.variant_id)) {
          const p = await deps.catalog.product(m.variant_id)
          names.set(m.variant_id, { code: p?.code ?? '?', name: p?.name ?? __('Bilinmeyen ürün') })
        }
        out.push({
          id: m.id,
          date: m.date,
          variantId: m.variant_id,
          variantCode: names.get(m.variant_id)!.code,
          variantName: names.get(m.variant_id)!.name,
          qty: m.qty,
          fromLocationPath: all.get(m.from_location_id)?.path ?? '',
          toLocationPath: all.get(m.to_location_id)?.path ?? '',
          lotCode: m.lot_id ? (lots.get(m.lot_id)?.code ?? null) : null,
          ownerId: m.owner_id,
          unitCost: m.unit_cost,
          value: m.value,
          reason: m.reason,
          transferId: m.transfer_id,
          transferNumber: m.transfer_id ? (transfers.get(m.transfer_id) ?? null) : null,
        })
      }
      return out
    },
  }

  const lots: QueryHandlerRegistration<{ variantId: string; warehouseId?: string }, LotDto[]> = {
    query: GetLots,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return { variantId, ...(warehouseId ? { warehouseId } : {}) }
    },
    async handle(input) {
      const all = await locationMap(deps)
      const totals = new Map<string, bigint>()
      for (const q of await deps.t.quants.find({ variant_id: input.variantId, ...OWN })) {
        const l = all.get(q.location_id)
        if (!q.lot_id || !l || !isStock(l) || (input.warehouseId && l.warehouse_id !== input.warehouseId)) continue
        totals.set(q.lot_id, (totals.get(q.lot_id) ?? 0n) + parse(q.qty, QTY))
      }
      return (await deps.t.lots.find({ variant_id: input.variantId }))
        .filter((l) => (totals.get(l.id) ?? 0n) > 0n)
        .map((l) => ({ id: l.id, code: l.code, isSerial: l.is_serial === 1, expiryDate: l.expiry_date, qty: format(totals.get(l.id)!, QTY) }))
        .sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999') || a.code.localeCompare(b.code))
    },
  }

  const unitCost: QueryHandlerRegistration<{ variantId: string; warehouseId?: string }, { unitCost: string; method: 'average' | 'fifo' }> = {
    query: GetUnitCost,
    access: VALUATION_READ,
    validate: lots.validate!,
    async handle(input) {
      const s = await loadSettings(deps)
      return {
        unitCost: format(await currentCost(deps, s, input.variantId, input.warehouseId ?? null), COST),
        method: s.default_cost_method === 'fifo' ? 'fifo' : 'average',
      }
    },
  }

  const products: QueryHandlerRegistration<{ search?: string }, StockProductDto[]> = {
    query: ListStockProducts,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input ?? {})
      const search = r.text('search', { max: 60 })
      r.done()
      return search ? { search } : {}
    },
    handle: async (input) =>
      (await deps.catalog.find(input.search)).map((p) => ({ variantId: p.variantId, code: p.code, name: p.name, uomCode: p.uomCode, tracking: p.tracking })),
  }

  const owners: QueryHandlerRegistration<{ ids?: readonly string[] }, GoodsOwnerDto[]> = {
    query: ListGoodsOwners,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const given = (input as { ids?: unknown } | undefined)?.ids !== undefined
      const ids = r.list('ids', { pattern: ID, max: 1000 })
      r.done()
      return given ? { ids } : {}
    },
    handle: async ({ ids }) => (ids?.length === 0 ? [] : [...((await deps.partners.list(ids)) ?? [])]),
  }

  return [availability, quants, moves, lots, unitCost, products, owners]
}
