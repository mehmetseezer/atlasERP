/**
 * İhtiyaç planlamasının girdisi: stokun tarihli talep ve arzı, açık iş emirleri ve malzemeleri, satış tahmini ile
 * ürünün planlama kuralı, süresi ve reçetesi. Hesap domain/mrp.ts içindedir.
 */
import { shiftMonth, type ScopedTable, type TableRow } from '@atlas/sdk'
import type { ManufacturingSettingsDto, MrpWarningKind } from '../contracts/index.ts'
import { QTY, max, parse } from '../domain/decimal.ts'
import { forecastLeft, fromDay, lowLevels, toDay, type Demand, type ItemInput, type ItemPolicy, type LotMethod, type OpenSupply, type PlanPorts } from '../domain/mrp.ts'
import { standardMinutes } from '../domain/planning.ts'
import { explode, findBom, type ExplodeDeps } from './explode.ts'
import type { PlanningFlow, ProductInfo, ProductionDeps, Products } from './ports.ts'
import { OPEN } from './production.ts'
import type { BomRow } from './rows.ts'

export const WORK_ORDER = 'manufacturing.work-order'
const qty = (v: string | null) => parse(v ?? '0', QTY)

function memo<A extends readonly unknown[], T>(load: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
  const known = new Map<string, Promise<T>>()
  return (...args) => {
    const key = JSON.stringify(args)
    let found = known.get(key)
    if (!found) known.set(key, (found = load(...args)))
    return found
  }
}

/** Bellekteki satırlarda eşitlik süzgeci; satırlar istenen sırada verilir. */
function inMemory<R extends TableRow>(rows: readonly R[], index: keyof R & string): Pick<ScopedTable<R>, 'find'> {
  const groups = new Map<unknown, R[]>()
  for (const r of rows) {
    const group = groups.get(r[index])
    if (group) group.push(r)
    else groups.set(r[index], [r])
  }
  return {
    find: (where = {}) => Promise.resolve((groups.get(where[index]) ?? []).filter((r) => Object.entries(where).every(([column, value]) => r[column] === value))),
  }
}

export interface PlanningInput {
  readonly items: ItemInput[]
  readonly ports: Omit<PlanPorts, 'newId'>
  readonly products: Products
  /** Azaltılabilecek (henüz serbest bırakılmamış) iş emirleri */
  readonly plannedOrders: ReadonlySet<string>
  /** Öneri üretilemeyen ürünün nedeni */
  readonly blocked: ReadonlyMap<string, Exclude<MrpWarningKind, 'late' | 'overdue'>>
}

const demandKind = (f: PlanningFlow): Demand['kind'] => (f.kind === 'reservation' ? 'reservation' : f.source.type.startsWith('sales.') ? 'sales' : 'transfer')

export async function loadPlanning(deps: ProductionDeps, settings: ManufacturingSettingsDto, today: number): Promise<PlanningInput> {
  const { t } = deps
  const products: Products = { ...deps.products, find: memo((id) => deps.products.find(id)), decimals: memo((code) => deps.products.decimals(code)), convert: memo((...a) => deps.products.convert(...a)) }
  const [data, boms, bomLines, routingLines, centers, rules, orders] = [
    await deps.stock.planning(),
    await t.boms.find({}, { orderBy: [['is_default', 'desc'], ['updated_at', 'desc']] }),
    await t.bomLines.find({}, { orderBy: [['sequence', 'asc']] }),
    await t.routingLines.find({}, { orderBy: [['sequence', 'asc']] }),
    new Map((await t.workcenters.find({})).map((w) => [w.id, w])),
    await t.planningRules.find({ active: 1 }),
    await t.workOrders.select({ where: { status: { in: ['planned', ...OPEN] } } }),
  ]
  const boxed: ExplodeDeps = { t: { boms: inMemory(boms, 'variant_id'), bomLines: inMemory(bomLines, 'bom_id') }, products }
  const todayText = fromDay(today)
  const horizon = today + settings.mrpHorizonDays

  const items = new Map<string, { variantId: string; warehouseId: string; demands: Demand[]; supplies: OpenSupply[] }>()
  const item = async (variantId: string, warehouseId: string) => {
    const key = `${variantId}|${warehouseId}`
    const known = items.get(key)
    if (known) return known
    // Stok tutulmayan malzeme ve hizmet planlanmaz.
    if ((await products.find(variantId))?.type !== 'stockable') return undefined
    const made = { variantId, warehouseId, demands: [], supplies: [] }
    items.set(key, made)
    return made
  }

  for (const h of data.onHand) {
    const amount = qty(h.qty)
    const to = await item(h.variantId, h.warehouseId)
    const ref = { type: 'stock.on-hand', id: '', no: '' }
    if (amount > 0n) to?.supplies.push({ kind: 'on_hand', ref, date: today, qty: amount, reducible: false })
    else if (amount < 0n) to?.demands.push({ kind: 'shortfall', ref, date: today, qty: -amount })
  }
  for (const f of data.flows) {
    // İş emrinin rezervasyonu, malzeme talebinin içindedir.
    if (f.kind === 'reservation' && f.source.type === WORK_ORDER) continue
    // Fasona doğrulanmamış sevk de öyle.
    if (f.kind === 'transfer' && f.source.type === 'manufacturing.subcontract') continue
    const to = await item(f.variantId, f.warehouseId)
    const date = f.date ? toDay(f.date) : today
    if (f.direction === 'out') to?.demands.push({ kind: demandKind(f), ref: f.source, date, qty: qty(f.qty) })
    else {
      const purchase = f.source.type.startsWith('purchase.')
      to?.supplies.push({
        kind: purchase ? 'purchase' : 'transfer',
        ref: f.source,
        date: f.date ? date : today + settings.mrpBuyLeadDays,
        qty: qty(f.qty),
        reducible: purchase,
        ...(f.date ? {} : { undated: true }),
      })
    }
  }

  const materials = new Map<string, Array<{ variantId: string; qty: bigint }>>()
  const released = orders.filter((o) => o.status !== 'planned').map((o) => o.id)
  if (released.length)
    for (const m of await t.woMaterials.select({ where: { work_order_id: { in: released } } })) {
      if (m.is_stocked !== 1) continue
      const list = materials.get(m.work_order_id) ?? []
      // Fasoncudaki malzeme eldekinde sayılmaz, talebi de karşılanmıştır.
      list.push({ variantId: m.variant_id, qty: qty(m.qty_required) - qty(m.qty_consumed) - qty(m.qty_at_vendor) })
      materials.set(m.work_order_id, list)
    }
  const bomById = new Map<string, BomRow>(boms.map((b) => [b.id, b]))
  for (const o of orders) {
    const ref = { type: WORK_ORDER, id: o.id, no: o.number }
    const end = toDay(o.planned_end ?? o.planned_start ?? todayText)
    const start = Math.min(end, toDay(o.planned_start ?? o.planned_end ?? todayText))
    const produced = qty(o.qty_produced)
    const left = max(qty(o.qty_planned) - produced, 0n)
    if (left > 0n)
      (await item(o.variant_id, o.warehouse_id))?.supplies.push({
        kind: 'work_order',
        ref,
        date: end,
        start,
        qty: left,
        reducible: produced === 0n && (o.status === 'planned' || o.status === 'released'),
        ...(o.planned_end ? {} : { undated: true }),
      })
    const bom = bomById.get(o.bom_id)
    const needs = o.status === 'planned' ? (bom ? await explode(boxed, bom, qty(o.qty_planned), fromDay(Math.max(start, today))) : []).map((n) => ({ variantId: n.product.variantId, qty: n.qty })) : (materials.get(o.id) ?? [])
    for (const n of needs) if (n.qty > 0n) (await item(n.variantId, o.warehouse_id))?.demands.push({ kind: 'work_order', ref, date: start, qty: n.qty })
  }

  await addForecasts()
  /** Tahmin ayın ilk gününde istenir; içinde bulunulan ayın kalanı ay sonuna yazılır. */
  async function addForecasts(): Promise<void> {
    const forecasts = new Map((await t.forecasts.find({ active: 1 })).map((f) => [f.id, f]))
    const month = todayText.slice(0, 7)
    for (const line of await t.forecastLines.find({}, { orderBy: [['period', 'asc']] })) {
      const f = forecasts.get(line.forecast_id)
      if (!f || line.period < month) continue
      const [first, next] = [toDay(`${line.period}-01`), toDay(`${shiftMonth(line.period, 1)}-01`)]
      const date = line.period === month ? next - 1 : first
      if (date > horizon) continue
      const to = await item(f.variant_id, f.warehouse_id)
      if (!to) continue
      // Gecikmiş siparişler bu ayın satışıdır.
      const ordered = to.demands
        .filter((d) => d.kind === 'sales' && Math.max(d.date, today) >= first && Math.max(d.date, today) < next)
        .reduce((sum, d) => sum + d.qty, 0n)
      const shipped = line.period === month ? qty(data.shippedThisMonth.find((s) => s.variantId === f.variant_id && s.warehouseId === f.warehouse_id)?.qty ?? '0') : 0n
      const left = forecastLeft(qty(line.qty), ordered, shipped)
      if (left > 0n) to.demands.push({ kind: 'forecast', ref: { type: 'manufacturing.forecast', id: f.id, no: line.period }, date, qty: left })
    }
  }

  // Emniyet stoğu istenen ürün hareketsiz de olsa planlanır; depo verilmemiş kural ürünün göründüğü depolarda geçerlidir.
  for (const r of rules) if (r.warehouse_id && qty(r.safety_stock) > 0n) await item(r.variant_id, r.warehouse_id)

  const active = new Map(boms.filter((b) => b.status === 'active').map((b) => [b.id, b.variant_id]))
  const levels = lowLevels(bomLines.flatMap((l) => (active.has(l.bom_id) ? [{ parent: active.get(l.bom_id)!, child: l.variant_id }] : [])))
  const supplierDays = new Map(data.leadDays.map((l) => [l.variantId, l.days]))
  const blocked = new Map<string, Exclude<MrpWarningKind, 'late' | 'overdue'>>()

  /** Rotadaki standart süre, her iş merkezinin günlük kapasitesine bölünür; fasonda fason süresi sayılır. */
  const productionDays = (bom: BomRow | undefined) => {
    const steps = bom?.routing_id ? routingLines.filter((l) => l.routing_id === bom.routing_id) : []
    return (amount: bigint): number => {
      const days = steps.reduce((sum, step) => {
        const center = centers.get(step.workcenter_id)
        if (center?.supplier_id) return sum + (center.lead_days ?? 0)
        const minutes = standardMinutes({ setup: step.setup_minutes, run: step.run_minutes, efficiency: center?.efficiency ?? '100' }, amount)
        return sum + Number(minutes) / 100 / 60 / (Number(center?.capacity_hours) || 8)
      }, 0)
      return days > 0 ? Math.ceil(days) : settings.mrpProduceLeadDays
    }
  }
  const step = async (p: ProductInfo) => 10n ** BigInt(Math.max(0, QTY - (await products.decimals(p.uomCode))))

  return {
    items: [...items.values()],
    products,
    blocked,
    plannedOrders: new Set(orders.filter((o) => o.status === 'planned').map((o) => o.id)),
    ports: {
      level: (id) => levels.get(id) ?? 0,
      async explode(variantId, amount, date) {
        const day = fromDay(date)
        const bom = (await findBom(boxed, variantId, day, 'normal')) ?? (await findBom(boxed, variantId, todayText, 'normal'))
        if (!bom) return []
        return (await explode(boxed, bom, amount, day)).filter((n) => n.product.type === 'stockable').map((n) => ({ variantId: n.product.variantId, qty: n.qty }))
      },
      async policy(variantId, warehouseId): Promise<ItemPolicy | undefined> {
        const product = (await products.find(variantId))!
        const rule = rules.find((r) => r.variant_id === variantId && r.warehouse_id === warehouseId) ?? rules.find((r) => r.variant_id === variantId && !r.warehouse_id)
        const bom = await findBom(boxed, variantId, todayText, 'normal')
        const wanted = rule?.procurement ?? 'auto'
        const makes = wanted === 'produce' || (wanted === 'auto' && product.canBeManufactured && !!bom)
        const method = (rule?.method ?? 'lot_for_lot') as LotMethod
        const key = `${variantId}|${warehouseId}`
        if (method === 'manual') blocked.set(key, 'manual')
        else if (makes && !bom) blocked.set(key, 'no_bom')
        else if (!makes && !product.canBePurchased) blocked.set(key, product.canBeManufactured ? 'no_bom' : 'not_purchasable')
        if (blocked.has(key) && method !== 'manual') return undefined
        const fixedDays = rule?.lead_days ?? undefined
        const madeIn = productionDays(bom)
        const boughtIn = supplierDays.get(variantId) ?? settings.mrpBuyLeadDays
        return {
          kind: makes ? 'produce' : 'buy',
          method,
          fixedQty: qty(rule?.fixed_qty ?? null),
          periodDays: rule?.period_days ?? 0,
          minQty: qty(rule?.min_qty ?? null),
          multipleQty: qty(rule?.multiple_qty ?? null),
          maxQty: qty(rule?.max_qty ?? null),
          // En az / en çok yönteminde en az seviye yöntemin parçasıdır; ayarla kapanmaz.
          safetyStock: settings.mrpSafetyStock || method === 'min_max' ? qty(rule?.safety_stock ?? null) : 0n,
          maxStock: qty(rule?.max_stock ?? null),
          step: await step(product),
          marginDays: rule?.margin_days ?? 0,
          leadDays: (amount) => fixedDays ?? (makes ? madeIn(amount) : boughtIn),
        }
      },
    },
  }
}

