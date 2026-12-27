/** İş emrinin üretim ayrıntısı ve çalışma alanının özeti. */
import { AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, openStates, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetProductionOverview,
  GetWorkOrderProduction,
  WorkOrderMachine,
  type OperationStatus,
  type ProductionOverviewDto,
  type WorkOrderCostDto,
  type WorkOrderMaterialDto,
  type WorkOrderProductionDto,
} from '../contracts/index.ts'
import { COST, MINUTES, QTY, VALUE, divRound, format, parse } from '../domain/decimal.ts'
import { costParts, operationCost, unitCostOf } from '../domain/planning.ts'
import { explode } from './explode.ts'
import type { ProductInfo, ProductionDeps } from './ports.ts'
import type { WoMaterialRow, WoOperationRow } from './production-rows.ts'
import { OPEN, materialsOf, missingOf, operationsOf, planOf, workedMinutes } from './production.ts'
import { loadSettings } from './settings.ts'
import { isSubcontract, serviceCost } from './subcontract-rules.ts'
import { toWorkOrder, type WorkOrderRow } from './work-order.ts'

const READ = { permission: 'manufacturing.work-order.read' } as const

function costOf(wo: WorkOrderRow, materials: readonly WoMaterialRow[], operations: readonly WoOperationRow[], now: string): WorkOrderCostDto {
  const final = wo.material_cost !== null
  const cost = final
    ? { material: parse(wo.material_cost ?? '0', VALUE), operation: parse(wo.operation_cost ?? '0', VALUE), overhead: parse(wo.overhead_cost ?? '0', VALUE), subcontract: parse(wo.subcontract_cost ?? '0', VALUE) }
    : costParts(
        materials.reduce((sum, m) => sum + parse(m.value_consumed, VALUE), 0n),
        operations.reduce((sum, o) => sum + operationCost(workedMinutes(o, now), o.cost_per_hour), 0n),
        wo.overhead_rate,
        operations.reduce((sum, o) => sum + serviceCost(o.qty_done, o.service_unit_cost), 0n)
      )
  const total = cost.material + cost.operation + cost.overhead + cost.subcontract
  const produced = parse(wo.qty_produced ?? '0', QTY)
  return {
    standardUnitCost: wo.standard_unit_cost ?? '0.0000',
    materialCost: format(cost.material, VALUE),
    operationCost: format(cost.operation, VALUE),
    overheadCost: format(cost.overhead, VALUE),
    subcontractCost: format(cost.subcontract, VALUE),
    totalCost: format(total, VALUE),
    actualUnitCost: final && produced > 0n ? format(unitCostOf(total, produced), COST) : null,
    final,
  }
}

export function productionQueryHandlers(deps: ProductionDeps) {
  /** Ürünü görme izni olmayan kullanıcıda ad boş kalır; ekran yine açılır. */
  async function named(id: string): Promise<ProductInfo | undefined> {
    try {
      return await deps.products.find(id)
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined
      throw error
    }
  }

  async function preview(wo: WorkOrderRow, date: string): Promise<WorkOrderMaterialDto[]> {
    const bom = await deps.t.boms.findOne({ id: wo.bom_id })
    if (!bom) return []
    try {
      return (await explode(deps, bom, parse(wo.qty_planned, QTY), date)).map((n) => ({
        id: '',
        variantId: n.product.variantId,
        variantCode: n.product.code,
        variantName: n.product.name,
        uomCode: n.product.uomCode,
        operationNo: n.operationNo,
        required: format(n.qty, QTY),
        reserved: format(0n, QTY),
        consumed: format(0n, QTY),
        missing: format(0n, QTY),
        shipping: format(0n, QTY),
        atVendor: format(0n, QTY),
      }))
    } catch (error) {
      // Reçetenin sorunu serbest bırakırken bildirilir; kayıt yine açılmalı.
      if (error instanceof ValidationError || error instanceof AuthorizationError || error instanceof NotFoundError) return []
      throw error
    }
  }

  const production: QueryHandlerRegistration<{ id: string }, WorkOrderProductionDto> = {
    query: GetWorkOrderProduction,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const wo = await deps.t.workOrders.findOne({ id: input.id })
      if (!wo) throw new NotFoundError(__('İş emri bulunamadı.'))
      const now = ctx.now().toISOString()
      const [rows, operations, reports, centers, operators, settings, product] = await Promise.all([
        materialsOf(deps, wo.id),
        operationsOf(deps, wo.id),
        deps.t.woReports.find({ work_order_id: wo.id }, { orderBy: [['created_at', 'desc']] }),
        deps.t.workcenters.find({}),
        deps.t.operators.find({}),
        loadSettings(deps.t.settings),
        named(wo.variant_id),
      ])
      const planned = wo.status === 'planned'
      const outside = operations.filter(isSubcontract).map((o) => o.id)
      // Sipariş numarası ek bilgidir; stok izni olmayan kullanıcıda boş kalır.
      const serviceOrders = new Map(outside.length && (await ctx.can('stock.production.post')) ? (await deps.stock.services(outside, [])).orders.map((o) => [o.sourceId, o.orderNo]) : [])
      const names = new Map(await Promise.all([...new Set(rows.map((m) => m.variant_id))].map(async (id) => [id, await named(id)] as const)))
      const closed = wo.status === 'done' || wo.status === 'cancelled'
      return {
        productName: product?.name ?? '',
        uomCode: product?.uomCode ?? '',
        tracking: product?.tracking ?? 'none',
        consumption: settings.consumption,
        preview: planned,
        materials: planned
          ? await preview(wo, localDate(ctx.now()))
          : rows.map((m) => ({
              id: m.id,
              variantId: m.variant_id,
              variantCode: names.get(m.variant_id)?.code ?? '',
              variantName: names.get(m.variant_id)?.name ?? __('Görme izniniz olmayan ürün'),
              uomCode: m.uom_code,
              operationNo: m.operation_no,
              required: m.qty_required,
              reserved: m.qty_reserved,
              consumed: m.qty_consumed,
              missing: format(closed ? 0n : missingOf(m), QTY),
              shipping: m.qty_shipping,
              atVendor: m.qty_at_vendor,
            })),
        operations: operations.map((o) => {
          const center = centers.find((w) => w.id === o.workcenter_id)
          return {
            id: o.id,
            sequence: o.sequence,
            name: o.name,
            workcenterId: o.workcenter_id,
            workcenterName: center?.name ?? '',
            workcenterStopped: center?.status === 'down' || center?.status === 'maintenance',
            qualityCheck: o.quality_check === 1,
            status: o.status as OperationStatus,
            standardMinutes: format(planOf(o, parse(wo.qty_planned, QTY)), MINUTES),
            actualMinutes: format(workedMinutes(o, now), MINUTES),
            qtyDone: o.qty_done,
            qtyScrap: o.qty_scrap,
            subcontract: isSubcontract(o) ? { sent: o.started_at !== null, serviceOrderNo: serviceOrders.get(o.id) ?? '' } : null,
            operatorName: operators.find((x) => x.id === o.operator_id)?.name ?? '',
          }
        }),
        reports: reports.map((e) => ({ date: e.date, qty: e.qty, scrap: e.scrap, lotNo: e.lot_no, transferNo: e.transfer_no, note: e.note })),
        cost: !planned && wo.standard_unit_cost !== null && (await ctx.can('manufacturing.cost.read')) ? costOf(wo, rows, operations, now) : null,
      }
    },
  }

  const overview: QueryHandlerRegistration<Record<string, never>, ProductionOverviewDto> = {
    query: GetProductionOverview,
    access: READ,
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const open = await deps.t.workOrders.select({ where: { status: { in: openStates(WorkOrderMachine) } }, orderBy: [['planned_end', 'asc']] })
      const started = open.filter((o) => (OPEN as readonly string[]).includes(o.status)).map((o) => o.id)
      const [materials, operations, centers] = await Promise.all([
        started.length ? deps.t.woMaterials.select({ where: { work_order_id: { in: started } } }) : [],
        started.length ? deps.t.woOperations.select({ where: { work_order_id: { in: started }, status: { not: 'done' } } }) : [],
        deps.t.workcenters.find({}, { orderBy: [['code', 'asc']] }),
      ])
      const missing = new Set(materials.filter((m) => missingOf(m) > 0n).map((m) => m.work_order_id))
      const planned = new Map(open.map((o) => [o.id, parse(o.qty_planned, QTY)]))
      return {
        today: open.filter((o) => o.status === 'in_progress' || ((o.planned_start ?? '') !== '' && o.planned_start! <= today && !(o.planned_end && o.planned_end < today))).map(toWorkOrder),
        late: open.filter((o) => o.planned_end && o.planned_end < today).map(toWorkOrder),
        missing: open.filter((o) => missing.has(o.id)).map(toWorkOrder),
        load: centers
          .filter((w) => w.status !== 'closed')
          .map((w) => {
            const minutes = operations
              .filter((o) => o.workcenter_id === w.id)
              .reduce((sum, o) => {
                const left = planOf(o, planned.get(o.work_order_id) ?? 0n) - workedMinutes(o, ctx.now().toISOString())
                return left > 0n ? sum + left : sum
              }, 0n)
            const hours = divRound(minutes, 60n)
            const capacity = parse(w.capacity_hours, VALUE)
            return { id: w.id, name: w.name, status: w.status, hours: format(hours, VALUE), days: capacity > 0n ? format(divRound(hours * 10n, capacity), 1) : null }
          }),
      }
    },
  }
  return [production, overview]
}
