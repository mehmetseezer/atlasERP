/**
 * Rezervasyon (Modül Kitapçığı stock, iş kuralları 4 ve 6). Rezerve miktar quants üzerinde
 * tutulur; kullanılabilir = eldeki − rezerve − karantina/bloke. FEFO açıksa rezervasyon en yakın
 * son kullanma tarihli lottan başlar ve SKT'si geçmiş lot rezerve edilmez.
 */
import { localDate, type HandlerContext } from '@atlas/sdk'
import { QTY, format, min, parse } from '../domain/decimal.ts'
import type { StockDeps } from './deps.ts'
import type { LocationRow, LotRow, QuantRow, ReservationRow } from './rows.ts'
import type { StockSettings } from './settings.ts'
import { pickable } from './stock-queries.ts'

type Ctx = Pick<HandlerContext, 'now' | 'newId' | 'companyId'>

export interface ReserveRequest {
  readonly variantId: string
  readonly from: LocationRow
  /** Yalnızca bu sahibin malından ayrılır; null ise şirketin malı */
  readonly ownerId: string | null
  /** Stok biriminde, > 0 */
  readonly qty: bigint
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceLineId: string
  readonly transferLineId: string | null
}

const free = (q: QuantRow) => parse(q.qty, QTY) - parse(q.reserved_qty, QTY)

/** Rezervasyon ve (lot verilmemiş) çıkış için quants sırası: SKT, lot yaşı, lokasyon yolu. */
export function sortForPicking(quants: QuantRow[], lots: ReadonlyMap<string, LotRow>, paths: ReadonlyMap<string, LocationRow>) {
  return quants.sort((a, b) => {
    const la = a.lot_id ? lots.get(a.lot_id) : undefined
    const lb = b.lot_id ? lots.get(b.lot_id) : undefined
    return (
      (la?.expiry_date ?? '9999').localeCompare(lb?.expiry_date ?? '9999') ||
      (la?.created_at ?? '').localeCompare(lb?.created_at ?? '') ||
      (paths.get(a.location_id)?.path ?? '').localeCompare(paths.get(b.location_id)?.path ?? '')
    )
  })
}

/** SKT'si geçmiş lot FEFO'da rezerve edilmez ve otomatik seçilmez. */
export const expired = (lot: LotRow | undefined, today: string) => !!lot?.expiry_date && lot.expiry_date < today

/** Tek quant'tan rezerve eder; miktarın serbest olduğunu çağıran bilir. */
export async function reserveQuant(deps: StockDeps, ctx: Ctx, q: QuantRow, qty: bigint, warehouseId: string, req: Omit<ReserveRequest, 'from' | 'qty' | 'ownerId'>): Promise<void> {
  const now = ctx.now().toISOString()
  await deps.t.quants.update({ id: q.id }, { reserved_qty: format(parse(q.reserved_qty, QTY) + qty, QTY), updated_at: now })
  const row: ReservationRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    variant_id: req.variantId,
    warehouse_id: warehouseId,
    location_id: q.location_id,
    lot_id: q.lot_id,
    owner_id: q.owner_id,
    qty: format(qty, QTY),
    source_type: req.sourceType,
    source_id: req.sourceId,
    source_line_id: req.sourceLineId,
    transfer_line_id: req.transferLineId,
    status: 'active',
    created_at: now,
    updated_at: now,
  }
  await deps.t.reservations.insert(row)
}

/** Serbest quants'tan rezerve eder; rezerve edilen miktarı döner (yetmezse daha az). */
export async function reserve(deps: StockDeps, ctx: Ctx, s: StockSettings, all: Map<string, LocationRow>, req: ReserveRequest): Promise<bigint> {
  if (req.qty <= 0n) return 0n
  const lots = new Map((await deps.t.lots.find({ variant_id: req.variantId })).map((l) => [l.id, l]))
  const today = localDate(ctx.now())
  const quants = sortForPicking(await pickable(deps, all, req.variantId, req.from, req.ownerId), lots, all).filter(
    (q) => free(q) > 0n && !(s.fefo === 1 && q.lot_id && expired(lots.get(q.lot_id), today))
  )
  let left = req.qty
  for (const q of quants) {
    if (left === 0n) break
    const take = min(left, free(q))
    await reserveQuant(deps, ctx, q, take, all.get(q.location_id)!.warehouse_id!, req)
    left -= take
  }
  return req.qty - left
}

/** Etkin rezervasyonları kapatır (iptal: released, doğrulama: consumed); quants'tan düşer. */
export async function release(
  deps: StockDeps,
  ctx: Ctx,
  where: { transfer_line_id: string } | { source_type: string; source_id: string },
  status: 'released' | 'consumed' = 'released'
): Promise<ReservationRow[]> {
  const rows = await deps.t.reservations.find({ ...where, status: 'active' })
  const now = ctx.now().toISOString()
  for (const r of rows) {
    const q = await deps.t.quants.findOne({ variant_id: r.variant_id, location_id: r.location_id, lot_id: r.lot_id, owner_id: r.owner_id })
    if (q) {
      const reserved = parse(q.reserved_qty, QTY) - parse(r.qty, QTY)
      await deps.t.quants.update({ id: q.id }, { reserved_qty: format(reserved < 0n ? 0n : reserved, QTY), updated_at: now })
    }
    await deps.t.reservations.update({ id: r.id }, { status, updated_at: now })
  }
  return rows
}

/** Bir transfer satırının etkin rezervasyon toplamı (stok birimi). */
export async function reservedFor(deps: StockDeps, transferLineId: string): Promise<bigint> {
  return (await deps.t.reservations.find({ transfer_line_id: transferLineId, status: 'active' })).reduce((s, r) => s + parse(r.qty, QTY), 0n)
}
