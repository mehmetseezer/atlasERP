/** Atölye ekranının okuması: açık operasyonlar, operatör ve okutulan kodun ne olduğu (ADR-0018). */
import { AuthorizationError } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetShopfloor,
  GetShopfloorOperator,
  ResolveShopfloorScan,
  type OperationStatus,
  type ShopfloorDto,
  type ShopfloorOperatorDto,
  type ShopfloorScanDto,
} from '../contracts/index.ts'
import type { OperatorRow } from './operator.ts'
import type { ProductInfo, ProductionDeps } from './ports.ts'
import { materialsOf } from './production.ts'
import { loadSettings } from './settings.ts'

const OPERATE = { permission: 'manufacturing.shopfloor.operate' } as const
const ACTIVE = ['released', 'in_progress'] as const
const ORDER: Readonly<Record<string, number>> = { in_progress: 0, paused: 1, ready: 2, pending: 3 }
const toOperator = (o: OperatorRow): ShopfloorOperatorDto => ({ id: o.id, code: o.code, name: o.name })

export function shopfloorQueryHandlers(deps: ProductionDeps) {
  const { t } = deps
  /** Ürünü görme izni olmayan kullanıcıda ad boş kalır; ekran yine açılır. */
  async function visible(load: () => Promise<ProductInfo | undefined>): Promise<ProductInfo | undefined> {
    try {
      return await load()
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined
      throw error
    }
  }

  const list: QueryHandlerRegistration<{ workcenterId?: string }, ShopfloorDto> = {
    query: GetShopfloor,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input ?? {})
      const workcenterId = r.text('workcenterId', { pattern: ID })
      r.done()
      return workcenterId ? { workcenterId } : {}
    },
    async handle(input) {
      const [settings, all, orders] = await Promise.all([
        loadSettings(t.settings),
        t.workcenters.find({}, { orderBy: [['name', 'asc']] }),
        t.workOrders.select({ where: { status: { in: ACTIVE } } }),
      ])
      const centers = new Map(all.filter((w) => !w.supplier_id && w.status !== 'closed').map((w) => [w.id, w]))
      const byId = new Map(orders.map((o) => [o.id, o]))
      const open = orders.length ? await t.woOperations.select({ where: { work_order_id: { in: [...byId.keys()] }, status: { not: 'done' } } }) : []
      const operations = open
        .filter((o) => centers.has(o.workcenter_id) && (!input.workcenterId || o.workcenter_id === input.workcenterId))
        // Sıra zorunluysa sırası gelmeyen operasyon başlatılamaz, listede de durmaz.
        .filter((o) => o.status !== 'pending' || !settings.enforceSequence)
        .sort((a, b) => {
          const due = (id: string) => byId.get(id)!.planned_end ?? '9999'
          return ORDER[a.status]! - ORDER[b.status]! || due(a.work_order_id).localeCompare(due(b.work_order_id)) || a.sequence - b.sequence
        })
      const variants = [...new Set(operations.map((o) => byId.get(o.work_order_id)!.variant_id))]
      const products = new Map(await Promise.all(variants.map(async (id) => [id, await visible(() => deps.products.find(id))] as const)))
      const people = new Map((await t.operators.find({})).map((o) => [o.id, o.name]))
      return {
        signIn: settings.shopfloorSignIn,
        workcenters: [...centers.values()].map((w) => ({ id: w.id, name: w.name })),
        jobs: operations.map((o) => {
          const wo = byId.get(o.work_order_id)!
          const center = centers.get(o.workcenter_id)!
          return {
            workOrderId: wo.id,
            number: wo.number,
            productName: products.get(wo.variant_id)?.name ?? '',
            qtyPlanned: wo.qty_planned,
            uomCode: products.get(wo.variant_id)?.uomCode ?? '',
            plannedEnd: wo.planned_end,
            sequence: o.sequence,
            operationName: o.name,
            workcenterName: center.name,
            workcenterStopped: center.status === 'down' || center.status === 'maintenance',
            status: o.status as OperationStatus,
            operatorName: people.get(o.operator_id ?? '') ?? '',
          }
        }),
      }
    },
  }

  const operator: QueryHandlerRegistration<{ id: string }, ShopfloorOperatorDto | null> = {
    query: GetShopfloorOperator,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const row = await t.operators.findOne({ id })
      return row?.active === 1 ? toOperator(row) : null
    },
  }

  const scan: QueryHandlerRegistration<{ code: string; workOrderId?: string }, ShopfloorScanDto | null> = {
    query: ResolveShopfloorScan,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, max: 200 }) ?? ''
      const workOrderId = r.text('workOrderId', { pattern: ID })
      r.done()
      return { code, ...(workOrderId ? { workOrderId } : {}) }
    },
    async handle({ code, workOrderId }) {
      const person = await t.operators.findOne({ badge: code, active: 1 })
      if (person) return { kind: 'operator', operator: toOperator(person) }
      const wo = await t.workOrders.findOne({ number: code })
      if (wo) return { kind: 'work-order', workOrderId: wo.id }
      if (!workOrderId) return null
      const materials = await materialsOf(deps, workOrderId)
      const scanned = (await visible(() => deps.products.findByBarcode(code)))?.variantId
      for (const m of materials) {
        if (m.variant_id === scanned || (await visible(() => deps.products.find(m.variant_id)))?.code === code) return { kind: 'material', materialId: m.id }
      }
      return null
    },
  }
  return [list, operator, scan]
}
