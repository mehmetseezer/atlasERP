/**
 * İş emrinin yürütülmesi (iş kuralları 3-6 ve 9): serbest bırakma ve rezervasyon, tüketim, üretim bildirimi,
 * kapanış ve maliyet. Durum düğmeleri (work-order.ts) ve atölye komutları (shopfloor.ts) buradaki adımları çağırır;
 * hepsi iş emri satırı kilitliyken çalışır.
 */
import { DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { OperationDoneV1 } from '../contracts/index.ts'
import { COST, MINUTES, QTY, VALUE, format, max, min, parse } from '../domain/decimal.ts'
import { amountOf, backflushQty, costParts, elapsedMinutes, maxOutput, operationCost, standardMinutes, unitCostOf } from '../domain/planning.ts'
import { explode, findBom } from './explode.ts'
import type { ProductionDeps, SourceDocument } from './ports.ts'
import type { WoMaterialRow, WoOperationRow } from './production-rows.ts'
import { loadSettings } from './settings.ts'
import { assertReturned, clearVendor, isSubcontract, reportService, settleServices } from './subcontract-rules.ts'
import type { WorkOrderRow } from './rows.ts'

export type WorkOrderPatch = Partial<WorkOrderRow>
/** Malzemesi ve operasyonu olan, kapanmamış durumlar */
export const OPEN = ['released', 'in_progress', 'on_hold'] as const

const qty = (v: string | null) => parse(v ?? '0', QTY)
export const orderRef = (wo: WorkOrderRow): SourceDocument => ({ type: 'manufacturing.work-order', id: wo.id, no: wo.number })
const today = (ctx: HandlerContext) => localDate(ctx.now())

export const materialsOf = (deps: ProductionDeps, id: string) => deps.t.woMaterials.find({ work_order_id: id }, { orderBy: [['sequence', 'asc']] })
export const operationsOf = (deps: ProductionDeps, id: string) => deps.t.woOperations.find({ work_order_id: id }, { orderBy: [['sequence', 'asc']] })

/** Hiçbir yerde karşılığı olmayan miktar: rezerve edilen, fasona yolda olan ve fasoncuda duran düşülür */
export const missingOf = (m: WoMaterialRow): bigint => (m.is_stocked === 1 ? max(qty(m.qty_required) - qty(m.qty_consumed) - qty(m.qty_reserved) - qty(m.qty_shipping) - qty(m.qty_at_vendor), 0n) : 0n)

export const planOf = (op: Pick<WoOperationRow, 'setup_minutes' | 'run_minutes' | 'efficiency'>, output: bigint) => standardMinutes({ setup: op.setup_minutes, run: op.run_minutes, efficiency: op.efficiency }, output)

/** Eksik malzemeyi rezerve etmeyi dener; yeni rezerve edilen miktar varsa true */
export async function reserveMissing(deps: ProductionDeps, wo: WorkOrderRow): Promise<boolean> {
  const wanted = (await materialsOf(deps, wo.id)).filter((m) => missingOf(m) > 0n)
  if (!wanted.length) return false
  const got = await deps.stock.reserve(
    orderRef(wo),
    wo.warehouse_id,
    wanted.map((m) => ({ lineId: m.id, variantId: m.variant_id, qty: format(missingOf(m), QTY) }))
  )
  let any = false
  for (const m of wanted) {
    const reserved = parse(got.get(m.id) ?? '0', QTY)
    if (reserved <= 0n) continue
    any = true
    await deps.t.woMaterials.update({ id: m.id }, { qty_reserved: format(qty(m.qty_reserved) + reserved, QTY) })
  }
  return any
}

/** Eksik kalan malzemeler stoka bildirilir; miktar deponun açık iş emirlerindeki toplam eksiktir. */
async function reportShortage(deps: ProductionDeps, wo: WorkOrderRow): Promise<void> {
  const variants = [...new Set((await materialsOf(deps, wo.id)).filter((m) => missingOf(m) > 0n).map((m) => m.variant_id))]
  if (!variants.length) return
  const open = new Set((await deps.t.workOrders.select({ where: { warehouse_id: wo.warehouse_id, status: { in: OPEN } } })).map((o) => o.id)).add(wo.id)
  const rows = (await deps.t.woMaterials.select({ where: { variant_id: { in: variants } } })).filter((m) => open.has(m.work_order_id))
  await deps.stock.shortage(
    orderRef(wo),
    wo.warehouse_id,
    variants.map((variantId) => ({ variantId, qty: format(rows.filter((m) => m.variant_id === variantId).reduce((sum, m) => sum + missingOf(m), 0n), QTY) }))
  )
}

/** Serbest bırakma: malzeme ve operasyonlar iş emrine kopyalanır, standart maliyet hesaplanır, malzeme rezerve edilir. */
export async function release(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow): Promise<WorkOrderPatch> {
  const bom = await deps.t.boms.findOne({ id: wo.bom_id })
  if (!bom || bom.status !== 'active') throw new ValidationError(__('Reçete kullanımda değil; önce reçeteyi kullanıma alın.'), [])
  const planned = qty(wo.qty_planned)
  const needs = await explode(deps, bom, planned, today(ctx))
  const base = { company_id: ctx.companyId!, work_order_id: wo.id }
  for (const [i, need] of needs.entries())
    await deps.t.woMaterials.insert({
      id: ctx.newId(),
      ...base,
      sequence: i + 1,
      variant_id: need.product.variantId,
      uom_code: need.product.uomCode,
      operation_no: need.operationNo,
      is_stocked: need.product.type === 'stockable' ? 1 : 0,
      qty_required: format(need.qty, QTY),
      qty_reserved: format(0n, QTY),
      qty_consumed: format(0n, QTY),
      value_consumed: format(0n, VALUE),
      qty_shipping: format(0n, QTY),
      qty_at_vendor: format(0n, QTY),
    })

  const steps = wo.routing_id ? await deps.t.routingLines.find({ routing_id: wo.routing_id }, { orderBy: [['sequence', 'asc']] }) : []
  const centers = new Map((await deps.t.workcenters.find({})).map((w) => [w.id, w]))
  // Planlama tahtasında seçilen iş merkezi rotadakinin yerine geçer.
  const chosen = new Map((await deps.t.opPlans.find({ work_order_id: wo.id })).map((p) => [p.sequence, p.workcenter_id]))
  let operation = 0n
  let service = 0n
  for (const step of steps) {
    const center = centers.get(chosen.get(step.sequence) ?? step.workcenter_id)!
    const unitCost = center.supplier_id ? await serviceRate(deps, step, center.supplier_id, wo.qty_planned) : 0n
    const row: WoOperationRow = {
      id: ctx.newId(),
      ...base,
      sequence: step.sequence,
      name: step.name,
      workcenter_id: center.id,
      setup_minutes: step.setup_minutes,
      run_minutes: step.run_minutes,
      efficiency: center.efficiency,
      // Fasonun maliyeti süreden değil, hizmet siparişindendir.
      cost_per_hour: center.supplier_id ? '0' : center.cost_per_hour,
      quality_check: step.quality_check,
      status: step === steps[0] ? 'ready' : 'pending',
      qty_done: format(0n, QTY),
      qty_scrap: format(0n, QTY),
      duration_minutes: format(0n, MINUTES),
      running_since: null,
      started_at: null,
      finished_at: null,
      operator_user_id: null,
      operator_id: null,
      supplier_id: center.supplier_id,
      service_variant_id: center.supplier_id ? step.service_variant_id : null,
      service_unit_cost: format(unitCost, COST),
    }
    operation += operationCost(planOf(row, planned), row.cost_per_hour)
    service += amountOf(planned, unitCost)
    await deps.t.woOperations.insert(row)
    if (isSubcontract(row)) await reportService(deps, wo, row, 0n)
  }

  const { overheadRate } = await loadSettings(deps.t.settings)
  const costs = await deps.stock.costs(wo.warehouse_id, [...new Set(needs.map((n) => n.product.variantId))])
  const material = needs.reduce((sum, n) => sum + amountOf(n.qty, parse(costs.get(n.product.variantId) ?? '0', COST)), 0n)
  const standard = costParts(material, operation, overheadRate, service)

  await reserveMissing(deps, wo)
  await reportShortage(deps, wo)
  return { overhead_rate: overheadRate, standard_unit_cost: format(unitCostOf(standard.total, planned), COST) }
}

/** Fason hizmetin liste fiyatı (ölçek 4); satın alma ya da fiyat yoksa sıfır, sipariş açılınca güncellenir. */
async function serviceRate(deps: ProductionDeps, step: { readonly name: string; readonly service_variant_id: string | null }, partnerId: string, planned: string): Promise<bigint> {
  const service = step.service_variant_id ? await deps.products.find(step.service_variant_id) : undefined
  if (service?.type !== 'service') throw new ValidationError(__('"{name}" fason operasyonu için rotada türü hizmet olan bir "Fason hizmeti" ürünü seçin.', { name: step.name }), [])
  const { rates } = await deps.stock.services([], [{ partnerId, variantId: service.variantId, qty: planned }])
  return parse(rates[0]?.unitCost || '0', COST)
}

export interface Consumption {
  readonly row: WoMaterialRow
  readonly qty: bigint
}

/** Malzemeyi stoktan çıkarır; önce iş emrinin rezervasyonu kullanılır. */
export async function consume(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow, items: readonly Consumption[], date = today(ctx)): Promise<void> {
  const used = items.filter((i) => i.qty > 0n)
  if (!used.length) return
  // Fason operasyonun malzemesi fasoncudan, diğerleri depodan düşer.
  const vendors = new Map((await operationsOf(deps, wo.id)).filter(isSubcontract).map((o) => [o.sequence, o.supplier_id]))
  const vendorOf = (row: WoMaterialRow) => (row.is_stocked === 1 && row.operation_no !== null ? vendors.get(row.operation_no) : undefined)
  for (const { row, qty: q } of used)
    if (vendorOf(row) && q > qty(row.qty_at_vendor))
      throw new ValidationError(__('Fasoncuda yeterli malzeme yok ({name}: {qty_at_vendor} var, {show} gerekli). Önce sevk emrini depoda doğrulayın.', { name: (await deps.products.find(row.variant_id))?.name ?? '', qty_at_vendor: show(qty(row.qty_at_vendor)), show: show(q) }), [])
  const values = new Map<string, string>()
  for (const vendor of new Set(used.map((i) => vendorOf(i.row)))) {
    const lines = used.filter((i) => vendorOf(i.row) === vendor).map(({ row, qty: q }) => ({ lineId: row.id, variantId: row.variant_id, qty: format(q, QTY) }))
    for (const [id, value] of await deps.stock.consume(orderRef(wo), wo.warehouse_id, date, lines, vendor)) values.set(id, value)
  }
  for (const { row, qty: q } of used)
    await deps.t.woMaterials.update(
      { id: row.id },
      {
        qty_consumed: format(qty(row.qty_consumed) + q, QTY),
        ...(vendorOf(row) ? { qty_at_vendor: format(qty(row.qty_at_vendor) - q, QTY) } : { qty_reserved: format(qty(row.qty_reserved) - min(qty(row.qty_reserved), q), QTY) }),
        value_consumed: format(parse(row.value_consumed, VALUE) + parse(values.get(row.id) ?? '0', VALUE), VALUE),
      }
    )
}

/** Reçeteye göre otomatik tüketim; elle tüketim ayarında yalnızca `always` ile (fason) çalışır. */
export async function backflush(
  deps: ProductionDeps,
  ctx: HandlerContext,
  wo: WorkOrderRow,
  progress: bigint,
  applies: (m: WoMaterialRow) => boolean,
  date?: string,
  always = false
): Promise<void> {
  if (!always && (await loadSettings(deps.t.settings)).consumption !== 'backflush') return
  const items: Consumption[] = []
  for (const row of (await materialsOf(deps, wo.id)).filter(applies)) {
    const decimals = await deps.products.decimals(row.uom_code)
    items.push({ row, qty: backflushQty(qty(row.qty_required), qty(row.qty_consumed), progress, qty(wo.qty_planned), decimals) })
  }
  await consume(deps, ctx, wo, items, date)
}

/** Operasyonu kapatır, olayını yayımlar ve sıradakini hazır yapar. */
export async function closeOperation(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow, op: WoOperationRow, done: bigint, scrap: bigint, minutes: bigint, operatorId = op.operator_id): Promise<void> {
  const now = ctx.now().toISOString()
  await deps.t.woOperations.update(
    { id: op.id },
    {
      status: 'done',
      qty_done: format(done, QTY),
      qty_scrap: format(scrap, QTY),
      duration_minutes: format(minutes, MINUTES),
      running_since: null,
      started_at: op.started_at ?? now,
      finished_at: now,
      operator_user_id: ctx.principal?.userId ?? null,
      operator_id: operatorId,
    }
  )
  const next = (await operationsOf(deps, wo.id)).find((o) => o.status !== 'done')
  if (next?.status === 'pending') await deps.t.woOperations.update({ id: next.id }, { status: 'ready' })
  ctx.publish(
    OperationDoneV1,
    {
      workOrderId: wo.id,
      number: wo.number,
      operationId: op.id,
      sequence: op.sequence,
      workcenterId: op.workcenter_id,
      variantId: wo.variant_id,
      qtyDone: format(done, QTY),
      qtyScrap: format(scrap, QTY),
      qualityCheck: op.quality_check === 1,
    },
    { aggregateId: wo.id }
  )
}

/** O ana kadar çalışılan süre */
export const workedMinutes = (op: Pick<WoOperationRow, 'duration_minutes' | 'running_since'>, now: string): bigint =>
  parse(op.duration_minutes, MINUTES) + (op.running_since ? elapsedMinutes(op.running_since, now) : 0n)

/** Süren operasyonları durdurur (iş emri bekletilince). */
export async function pauseRunning(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow): Promise<WorkOrderPatch> {
  const now = ctx.now().toISOString()
  for (const op of (await operationsOf(deps, wo.id)).filter((o) => o.status === 'in_progress' && !isSubcontract(o)))
    await deps.t.woOperations.update({ id: op.id }, { status: 'paused', duration_minutes: format(workedMinutes(op, now), MINUTES), running_since: null })
  return {}
}

export const start = async (_deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow): Promise<WorkOrderPatch> => ({ actual_start: wo.actual_start ?? today(ctx) })

/** Kapanış: açık operasyonlar ve kalan otomatik tüketim tamamlanır, gerçekleşen maliyet hesaplanıp stoka yansıtılır. */
export async function complete(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow, date = today(ctx)): Promise<WorkOrderPatch> {
  const produced = qty(wo.qty_produced)
  const output = produced + qty(wo.qty_scrapped)
  if (output === 0n) throw new ValidationError(__('Önce üretim ya da fire bildirin; hiç üretim yoksa iş emrini iptal edin.'), [])
  const now = ctx.now().toISOString()
  const open = (await operationsOf(deps, wo.id)).filter((o) => o.status !== 'done')
  const outside = open.find(isSubcontract)
  if (outside) throw new ValidationError(__('"{name}" fasondan teslim alınmadı; kalan gelmeyecekse "Son teslimat" ile kapatın.', { name: outside.name }), [])
  for (const op of open) {
    // Atölyede hiç başlatılmamış operasyonun süresi standart süredir.
    const minutes = op.started_at ? workedMinutes(op, now) : planOf(op, output)
    await closeOperation(deps, ctx, wo, op, produced, qty(wo.qty_scrapped), minutes)
  }
  await backflush(deps, ctx, wo, output, () => true, date)

  const materials = await materialsOf(deps, wo.id)
  const operations = await operationsOf(deps, wo.id)
  await clearVendor(deps, wo, operations, materials)
  await freeReservation(deps, wo, materials)
  const operation = operations.reduce((sum, o) => sum + operationCost(parse(o.duration_minutes, MINUTES), o.cost_per_hour), 0n)
  const cost = costParts(
    materials.reduce((sum, m) => sum + parse(m.value_consumed, VALUE), 0n),
    operation,
    wo.overhead_rate,
    await settleServices(deps, operations)
  )
  const actual = format(unitCostOf(cost.total, produced), COST)
  if (produced > 0n && actual !== wo.standard_unit_cost) await deps.stock.adjust(orderRef(wo), actual)
  return {
    actual_start: wo.actual_start ?? date,
    actual_end: date,
    material_cost: format(cost.material, VALUE),
    operation_cost: format(cost.operation, VALUE),
    overhead_cost: format(cost.overhead, VALUE),
    subcontract_cost: format(cost.subcontract, VALUE),
  }
}

async function freeReservation(deps: ProductionDeps, wo: WorkOrderRow, materials: readonly WoMaterialRow[]): Promise<void> {
  const held = materials.filter((m) => qty(m.qty_reserved) > 0n)
  if (!held.length) return
  await deps.stock.release(orderRef(wo))
  for (const m of held) await deps.t.woMaterials.update({ id: m.id }, { qty_reserved: format(0n, QTY) })
}

export async function cancel(deps: ProductionDeps, _ctx: HandlerContext, wo: WorkOrderRow): Promise<WorkOrderPatch> {
  const materials = await materialsOf(deps, wo.id)
  if (materials.some((m) => qty(m.qty_consumed) > 0n) || qty(wo.qty_produced) + qty(wo.qty_scrapped) > 0n)
    throw new ValidationError(__('Malzeme tüketilmiş ya da üretim bildirilmiş iş emri iptal edilemez; "Tamamla" ile kapatın.'), [])
  const operations = await operationsOf(deps, wo.id)
  if (operations.some((o) => qty(o.qty_done) + qty(o.qty_scrap) > 0n && isSubcontract(o))) throw new ValidationError(__('Fasondan iş teslim alınmış iş emri iptal edilemez; "Tamamla" ile kapatın.'), [])
  await clearVendor(deps, wo, operations, materials)
  for (const op of operations.filter(isSubcontract)) await reportService(deps, wo, op, 0n, true)
  await freeReservation(deps, wo, materials)
  return {}
}

export interface ProductionReport {
  readonly qty: bigint
  readonly scrap: bigint
  readonly date: string
  readonly lotNo: string
  readonly serials: readonly string[]
  readonly note: string
  readonly operatorId: string | null
}

/** Üretim bildirimi (iş kuralı 5): malzeme düşülür, mamul standart maliyetle stoka girer. */
export async function report(deps: ProductionDeps, ctx: HandlerContext, wo: WorkOrderRow, input: ProductionReport): Promise<WorkOrderPatch> {
  const { overTolerance } = await loadSettings(deps.t.settings)
  const planned = qty(wo.qty_planned)
  const produced = qty(wo.qty_produced) + input.qty
  const scrapped = qty(wo.qty_scrapped) + input.scrap
  const limit = maxOutput(planned, overTolerance)
  if (produced > limit)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'qty', message: __('en çok {qty_produced} bildirilebilir (planlanan {planned}, tolerans %{QTY})', { qty_produced: show(limit - qty(wo.qty_produced)), planned: show(planned), QTY: show(parse(overTolerance, QTY)) }) }])

  assertReturned(await operationsOf(deps, wo.id), produced + scrapped, show)
  // Operasyona bağlı malzeme operasyon bitince düşer; bağlı olmayan burada.
  await backflush(deps, ctx, wo, produced + scrapped, (m) => m.operation_no === null, input.date)
  let transferNo = ''
  let lotNo = ''
  if (input.qty > 0n) {
    const product = await deps.products.find(wo.variant_id)
    if (!product) throw new NotFoundError(__('Mamul ürün bulunamadı.'))
    if (product.tracking === 'serial' && BigInt(new Set(input.serials).size) * 1000n !== input.qty)
      throw new ValidationError(__('Geçersiz girdi'), [{ path: 'serials', message: __('her adet için farklı bir seri numarası girin') }])
    if (product.tracking === 'lot') lotNo = input.lotNo || wo.lot_no || wo.number
    transferNo = await deps.stock.receive({
      order: orderRef(wo),
      warehouseId: wo.warehouse_id,
      date: input.date,
      variantId: wo.variant_id,
      qty: format(input.qty, QTY),
      unitCost: wo.standard_unit_cost ?? '0',
      lots: product.tracking === 'serial' ? input.serials.map((code) => ({ code, qty: '1' })) : lotNo ? [{ code: lotNo, qty: format(input.qty, QTY) }] : [],
      ...(wo.source === 'sales' && wo.source_id ? { reserveFor: { type: 'sales.order', id: wo.source_id, no: wo.source_no } } : {}),
    })
  }
  await deps.t.woReports.insert({
    id: ctx.newId(),
    company_id: ctx.companyId!,
    work_order_id: wo.id,
    date: input.date,
    qty: format(input.qty, QTY),
    scrap: format(input.scrap, QTY),
    lot_no: lotNo,
    transfer_no: transferNo,
    note: input.note,
    user_id: ctx.principal?.userId ?? null,
    operator_id: input.operatorId,
    created_at: ctx.now().toISOString(),
  })
  return { qty_produced: format(produced, QTY), qty_scrapped: format(scrapped, QTY) }
}

/** Mesajda görünen miktar: gereksiz sıfırlar atılır, ondalık ayırıcı virgüldür. */
export const show = (v: bigint) => format(v, QTY).replace(/\.?0+$/, '').replace('.', ',')

/** Planlanan miktara ulaşan iş emri kendiliğinden kapanır; elle tüketimde eksik tüketim varsa açık kalır. */
export async function isFinished(deps: ProductionDeps, wo: WorkOrderRow): Promise<boolean> {
  if (qty(wo.qty_produced) < qty(wo.qty_planned)) return false
  if ((await loadSettings(deps.t.settings)).consumption === 'backflush') return true
  return (await materialsOf(deps, wo.id)).every((m) => qty(m.qty_consumed) >= qty(m.qty_required))
}

/** Depoya giren malzeme, bekleyen açık iş emirlerine termin sırasıyla rezerve edilir. */
export async function reserveWaiting(deps: ProductionDeps, ctx: HandlerContext, warehouseId: string, variantIds: readonly string[], exceptId?: string): Promise<number> {
  if (!variantIds.length) return 0
  const waiting = new Set((await deps.t.woMaterials.select({ where: { variant_id: { in: variantIds } } })).filter((m) => missingOf(m) > 0n).map((m) => m.work_order_id))
  const open = (await deps.t.workOrders.select({ where: { warehouse_id: warehouseId, status: { in: OPEN } } })).filter((o) => waiting.has(o.id) && o.id !== exceptId)
  open.sort((a, b) => (a.planned_end ?? '9999').localeCompare(b.planned_end ?? '9999') || a.number.localeCompare(b.number))
  let count = 0
  for (const wo of open) {
    if (!(await reserveMissing(deps, wo))) continue
    count++
    await ctx.activity.note('manufacturing.work-order', wo.id, sourceText('Gelen malzeme iş emrine rezerve edildi.'))
  }
  return count
}

/** Kısa yol: iş emrinin geçerli reçetesi (boş bırakılan reçete ve rota için) */
export async function defaultBom(deps: ProductionDeps, ctx: HandlerContext, variantId: string) {
  return findBom(deps, variantId, today(ctx), 'normal')
}

export function assertWorking(wo: WorkOrderRow): void {
  if (wo.status !== 'released' && wo.status !== 'in_progress') throw new DomainError(__('Bu işlem yalnızca serbest ya da üretimdeki iş emrinde yapılır.'))
}

