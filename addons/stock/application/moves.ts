/**
 * Stok hareketi (Modül Kitapçığı stock, iş kuralları 1, 2, 3, 5, 7). Stok miktarı yalnızca
 * buradan değişir: hareket yazılır, quants güncellenir, maliyet ve değerleme kaydı oluşur.
 * Hareket değiştirilemez ve silinemez; düzeltme ters hareketle yapılır.
 */
import { ConflictError, __ } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { CanMoveStockOnDate } from '../contracts/index.ts'
import { issue, receive, type CostMethod } from '../domain/costing.ts'
import { COST, QTY, VALUE, format, parse, valueOf } from '../domain/decimal.ts'
import type { StockDeps } from './deps.ts'
import type { CostRow, LocationRow, LotRow, MoveRow, QuantRow, ValuationRow } from './rows.ts'
import type { StockSettings } from './settings.ts'

type Ctx = Pick<HandlerContext, 'now' | 'newId' | 'companyId' | 'extensions'>
type Role = ValuationRow['account_role']

/** Depoya ait (değerlenen) lokasyon: iç, karantina, depo transit. Sanal lokasyonların deposu yoktur. */
export const isStock = (l: LocationRow) => l.warehouse_id !== null

export interface MoveRequest {
  readonly variantId: string
  readonly productLabel: string
  /** Ölçek 3, > 0 */
  readonly qty: bigint
  readonly from: LocationRow
  readonly to: LocationRow
  readonly lot: LotRow | null
  /** Malın sahibi cari; null ise şirketin malı. Başkasının malı değerlenmez ve eksiye düşmez. */
  readonly ownerId: string | null
  readonly date: string
  readonly transferId: string | null
  readonly transferLineId: string | null
  /** Girişte maliyet (ölçek 4); verilmezse güncel maliyet */
  readonly unitCost?: bigint
  readonly reason: string
  /** Sayım farkı hareketi: kendi sayımının freeze engeline takılmaz */
  readonly countId?: string
}

export interface PostedMove {
  readonly move: MoveRow
  readonly valuations: readonly ValuationRow[]
}

const roleFrom = (l: LocationRow): Role =>
  l.usage === 'customer' ? 'cogs' : l.usage === 'inventory_loss' ? 'variance' : l.usage === 'scrap' ? 'scrap' : l.usage === 'production' ? 'production' : 'inventory'

async function quantOf(deps: StockDeps, variantId: string, locationId: string, lotId: string | null, ownerId: string | null) {
  return deps.t.quants.findOne({ variant_id: variantId, location_id: locationId, lot_id: lotId, owner_id: ownerId })
}

async function changeQuant(deps: StockDeps, ctx: Ctx, variantId: string, locationId: string, lotId: string | null, ownerId: string | null, delta: bigint) {
  const q = await quantOf(deps, variantId, locationId, lotId, ownerId)
  const now = ctx.now().toISOString()
  if (!q) {
    const row: QuantRow = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      variant_id: variantId,
      location_id: locationId,
      lot_id: lotId,
      owner_id: ownerId,
      qty: format(delta, QTY),
      reserved_qty: format(0n, QTY),
      updated_at: now,
    }
    await deps.t.quants.insert(row)
    return
  }
  const qty = parse(q.qty, QTY) + delta
  if (qty === 0n && parse(q.reserved_qty, QTY) === 0n) await deps.t.quants.delete({ id: q.id })
  else await deps.t.quants.update({ id: q.id }, { qty: format(qty, QTY), updated_at: now })
}

/** Maliyet satırı: maliyet bazı şirketse depo anahtarı boş metindir. */
export const costKey = (settings: StockSettings, warehouseId: string | null) =>
  settings.cost_basis === 'warehouse' ? (warehouseId ?? '') : ''

async function costRow(deps: StockDeps, ctx: Ctx, variantId: string, key: string, method: CostMethod): Promise<CostRow> {
  const row = await deps.t.costs.findOne({ variant_id: variantId, warehouse_id: key })
  if (row) return row
  const fresh: CostRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    variant_id: variantId,
    warehouse_id: key,
    method,
    qty: format(0n, QTY),
    avg_cost: format(0n, COST),
    updated_at: ctx.now().toISOString(),
  }
  await deps.t.costs.insert(fresh)
  return fresh
}

/** Güncel birim maliyet (ölçek 4): ortalama ya da son bilinen. */
export async function currentCost(deps: StockDeps, settings: StockSettings, variantId: string, warehouseId: string | null) {
  const row = await deps.t.costs.findOne({ variant_id: variantId, warehouse_id: costKey(settings, warehouseId) })
  return row ? parse(row.avg_cost, COST) : 0n
}

async function layersOf(deps: StockDeps, variantId: string, key: string) {
  const rows = await deps.t.costLayers.find({ variant_id: variantId, warehouse_id: key }, { orderBy: [['created_at', 'asc'], ['id', 'asc']] })
  return rows
    .map((r) => ({ id: r.id, qtyRemaining: parse(r.qty_remaining, QTY), unitCost: parse(r.unit_cost, COST) }))
    .filter((l) => l.qtyRemaining > 0n)
}

interface Costed {
  unitCost: bigint
  value: bigint
  correction: bigint
}

async function costIn(deps: StockDeps, ctx: Ctx, s: StockSettings, req: MoveRequest, key: string, moveId: string, given?: bigint): Promise<Costed> {
  const method = s.default_cost_method === 'fifo' ? 'fifo' : 'average'
  const row = await costRow(deps, ctx, req.variantId, key, method)
  const state = { qty: parse(row.qty, QTY), unitCost: parse(row.avg_cost, COST) }
  const c = given ?? state.unitCost
  const r = receive(row.method, state, req.qty, c)
  await deps.t.costs.update({ id: row.id }, { qty: format(r.state.qty, QTY), avg_cost: format(r.state.unitCost, COST), updated_at: ctx.now().toISOString() })
  if (row.method === 'fifo' && r.layerQty > 0n)
    await deps.t.costLayers.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      variant_id: req.variantId,
      warehouse_id: key,
      move_id: moveId,
      qty_remaining: format(r.layerQty, QTY),
      unit_cost: format(c, COST),
      created_at: ctx.now().toISOString(),
    })
  return { unitCost: c, value: r.value, correction: r.correction }
}

async function costOut(deps: StockDeps, ctx: Ctx, s: StockSettings, req: MoveRequest, key: string): Promise<Costed> {
  const method = s.default_cost_method === 'fifo' ? 'fifo' : 'average'
  const row = await costRow(deps, ctx, req.variantId, key, method)
  const state = { qty: parse(row.qty, QTY), unitCost: parse(row.avg_cost, COST) }
  const layers = row.method === 'fifo' ? await layersOf(deps, req.variantId, key) : []
  const r = issue(row.method, state, req.qty, layers)
  await deps.t.costs.update({ id: row.id }, { qty: format(r.state.qty, QTY), avg_cost: format(r.state.unitCost, COST), updated_at: ctx.now().toISOString() })
  for (const c of r.consumed) {
    const l = layers.find((x) => x.id === c.id)!
    await deps.t.costLayers.update({ id: c.id }, { qty_remaining: format(l.qtyRemaining - c.qty, QTY) })
  }
  return { unitCost: r.unitCost, value: r.value, correction: 0n }
}

/** Kaynak lokasyonda (lot bazında) eldeki miktar. */
export async function onHandAt(deps: StockDeps, variantId: string, locationId: string, lotId: string | null, ownerId: string | null) {
  const q = await quantOf(deps, variantId, locationId, lotId, ownerId)
  return q ? parse(q.qty, QTY) : 0n
}

/**
 * Freeze ile süren sayımın lokasyonlarında hareket engellenir (iş kuralı 11). Ürün sayımında
 * yalnızca sayılan ürünler durur.
 */
async function assertNotFrozen(deps: StockDeps, req: MoveRequest) {
  const running = [...(await deps.t.counts.find({ status: 'in_progress', freeze: 1 })), ...(await deps.t.counts.find({ status: 'review', freeze: 1 }))]
  for (const c of running) {
    if (c.id === req.countId) continue
    const ids = JSON.parse(c.variant_ids) as string[]
    if (c.type === 'product' && !ids.includes(req.variantId)) continue
    const root = await deps.t.locations.findOne({ id: c.location_id })
    if (!root) continue
    for (const l of [req.from, req.to])
      // Yoldaki mal sayılan depoda değildir; sayım sürerken de yola çıkabilir.
      if (l.system_key !== 'in_transit' && (l.id === root.id || l.path.startsWith(`${root.path}/`)))
        throw new ConflictError(__('{productLabel}: {path} lokasyonunda {number} sayımı sürüyor; sayım bitene kadar hareket yapılamaz.', { productLabel: req.productLabel, path: l.path, number: c.number }))
  }
}

/** Kilitli ya da maliyeti kapanmış aya hareket yazılamaz (iş kuralı 9): kapanıştaki stok değeri sonradan değişmez. */
async function assertPeriodOpen(deps: StockDeps, req: MoveRequest) {
  const locked = (await deps.t.periodLocks.find({}, { orderBy: [['period', 'desc']], limit: 1 }))[0]
  if (locked && req.date.slice(0, 7) <= locked.period)
    throw new ConflictError(__('{period} stok dönemi kilitli; {date} tarihli hareket yapılamaz. Sonraki aydan bir tarih seçin ya da kilidi açın.', { period: locked.period, date: req.date }))
  const last = (await deps.t.costClosings.find({}, { orderBy: [['period', 'desc']], limit: 1 }))[0]
  if (last && req.date.slice(0, 7) <= last.period)
    throw new ConflictError(__('{period} stok maliyet dönemi kapalı; {date} tarihli hareket yapılamaz. Sonraki aydan bir tarih seçin.', { period: last.period, date: req.date }))
}

/** Hareketi yazar; quants, maliyet ve değerleme kaydını aynı transaction'da günceller. */
export async function postMove(deps: StockDeps, ctx: Ctx, s: StockSettings, req: MoveRequest): Promise<PostedMove> {
  if (req.qty <= 0n) throw new ConflictError(__('Hareket miktarı sıfırdan büyük olmalı.'))
  await ctx.extensions.require(CanMoveStockOnDate, { date: req.date })
  await assertPeriodOpen(deps, req)
  await assertNotFrozen(deps, req)
  const outOf = isStock(req.from)
  const into = isStock(req.to)
  if (outOf && (s.negative_stock !== 1 || req.ownerId)) {
    const have = await onHandAt(deps, req.variantId, req.from.id, req.lot?.id ?? null, req.ownerId)
    if (have < req.qty && req.ownerId)
      throw new ConflictError(__('{productLabel}: müşterinin {path} lokasyonunda {have} malı var, çıkış {qty}.', { productLabel: req.productLabel, path: req.from.path, have: format(have, QTY), qty: format(req.qty, QTY) }))
    if (have < req.qty)
      throw new ConflictError(
        __('{productLabel}: {path} lokasyonunda{lot} eldeki miktar {QTY}, çıkış {QTY2}. Negatif stok kapalı.', { productLabel: req.productLabel, path: req.from.path, lot: req.lot ? ` ${req.lot.code} lotundan` : '', QTY: format(have, QTY), QTY2: format(req.qty, QTY) })
      )
  }
  if (into && req.lot?.is_serial === 1) {
    const inStock = (await deps.t.quants.find({ variant_id: req.variantId, lot_id: req.lot.id })).filter((q) => parse(q.qty, QTY) > 0n)
    const elsewhere = inStock.filter((q) => q.location_id !== req.from.id)
    if (elsewhere.length || (!outOf && inStock.length))
      throw new ConflictError(__('{productLabel}: {code} seri numarası zaten stokta.', { productLabel: req.productLabel, code: req.lot.code }))
  }

  const moveId = ctx.newId()
  const fromKey = costKey(s, req.from.warehouse_id)
  const toKey = costKey(s, req.to.warehouse_id)
  let costed: Costed
  const valuations: Array<{ role: Role; value: bigint }> = []
  if (!outOf && !into) throw new ConflictError(__('Hareketin en az bir tarafı depo lokasyonu olmalı.'))
  if (req.ownerId) costed = { unitCost: 0n, value: 0n, correction: 0n }
  else if (outOf && into) {
    if (fromKey === toKey) {
      const c = await currentCost(deps, s, req.variantId, req.from.warehouse_id)
      costed = { unitCost: c, value: valueOf(req.qty, c), correction: 0n }
    } else {
      // Depo bazlı maliyette depolar arası: çıkış maliyetiyle hedef depoya giriş; stok değeri değişmez.
      costed = await costOut(deps, ctx, s, req, fromKey)
      await costIn(deps, ctx, s, req, toKey, moveId, costed.unitCost)
    }
  } else if (into) {
    costed = await costIn(deps, ctx, s, req, toKey, moveId, req.unitCost)
    valuations.push({ role: roleFrom(req.from), value: costed.value })
    // Eksideyken çıkan malın maliyeti arttıysa stok değeri o kadar azalır.
    if (costed.correction !== 0n) valuations.push({ role: 'cogs', value: -costed.correction })
  } else {
    costed = await costOut(deps, ctx, s, req, fromKey)
    valuations.push({ role: roleFrom(req.to), value: -costed.value })
  }

  if (outOf) await changeQuant(deps, ctx, req.variantId, req.from.id, req.lot?.id ?? null, req.ownerId, -req.qty)
  if (into) await changeQuant(deps, ctx, req.variantId, req.to.id, req.lot?.id ?? null, req.ownerId, req.qty)

  const now = ctx.now().toISOString()
  const move: MoveRow = {
    id: moveId,
    company_id: ctx.companyId!,
    variant_id: req.variantId,
    qty: format(req.qty, QTY),
    from_location_id: req.from.id,
    to_location_id: req.to.id,
    lot_id: req.lot?.id ?? null,
    owner_id: req.ownerId,
    date: req.date,
    transfer_id: req.transferId,
    transfer_line_id: req.transferLineId,
    unit_cost: format(costed.unitCost, COST),
    value: format(costed.value, VALUE),
    reason: req.reason,
    created_at: now,
  }
  await deps.t.moves.insert(move)
  const rows: ValuationRow[] = []
  for (const v of valuations) {
    const row: ValuationRow = {
      id: ctx.newId(),
      company_id: ctx.companyId!,
      move_id: moveId,
      variant_id: req.variantId,
      qty: move.qty,
      value: format(v.value, VALUE),
      account_role: v.role,
      posted: 0,
      created_at: now,
    }
    await deps.t.valuations.insert(row)
    rows.push(row)
  }
  return { move, valuations: rows }
}

/** Lotu bulur ya da açar (girişte). */
export async function lotFor(
  deps: StockDeps,
  ctx: Ctx,
  variantId: string,
  code: string,
  serial: boolean,
  expiryDate?: string
): Promise<LotRow> {
  const found = await deps.t.lots.findOne({ variant_id: variantId, code })
  if (found) return found
  const row: LotRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    variant_id: variantId,
    code,
    is_serial: serial ? 1 : 0,
    expiry_date: expiryDate ?? null,
    production_date: null,
    supplier_lot: '',
    created_at: ctx.now().toISOString(),
  }
  await deps.t.lots.insert(row)
  return row
}
