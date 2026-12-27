/**
 * Siparişe üretim (iş kuralı 10): onaylanan satış siparişinin üretilen ürünleri için planlanan iş emri açılır; sipariş
 * iptal olursa başlamamış iş emirleri de iptal edilir. Bu komutları yalnızca olay tüketicileri çağırır.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { QTY, format, parse } from '../domain/decimal.ts'
import type { ProductionDeps } from './ports.ts'
import { defaultBom, reserveWaiting } from './production.ts'
import { loadSettings } from './settings.ts'
import { openWorkOrder, writeWorkOrder } from './work-order.ts'

const CREATE = { permission: 'manufacturing.work-order.create' } as const
const CANCEL = { permission: 'manufacturing.work-order.cancel' } as const
const OPERATE = { permission: 'manufacturing.shopfloor.operate' } as const
const RESOURCE = 'manufacturing.work-order'

export interface ConfirmedOrder {
  readonly orderId: string
  readonly number: string
  /** Sipariş satırı → istenen teslim tarihi ('' olabilir) */
  readonly requested: Readonly<Record<string, string>>
}
export const OpenSalesWorkOrders = defineCommand<ConfirmedOrder, { readonly opened: number }>('manufacturing.open-sales-work-orders.v1')
export const CancelSalesWorkOrders = defineCommand<{ readonly orderId: string; readonly number: string }, { readonly cancelled: number }>(
  'manufacturing.cancel-sales-work-orders.v1'
)
export const ReserveArrivedMaterials = defineCommand<{ readonly warehouseId: string; readonly variantIds: readonly string[] }, { readonly reserved: number }>(
  'manufacturing.reserve-arrived-materials.v1'
)

export interface ReorderRequest {
  readonly variantId: string
  readonly warehouseId: string
  /** Stoğu en çok miktara tamamlayan toplam eksik; açık iş emirleri düşülmemiştir */
  readonly qty: string
  readonly ruleId: string
  readonly neededBy: string
}
export const OpenReorderWorkOrder = defineCommand<ReorderRequest, { readonly number: string | null }>('manufacturing.open-reorder-work-order.v1')

export function assertEvent(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca stok ve satış olaylarına açıktır.'))
}

export function makeToOrderCommandHandlers(deps: ProductionDeps) {
  const open: CommandHandlerRegistration<ConfirmedOrder, { readonly opened: number }> = {
    command: OpenSalesWorkOrders,
    access: CREATE,
    async handle(input, ctx) {
      assertEvent(ctx)
      const mode = (await loadSettings(deps.t.settings)).makeToOrder
      if (mode === 'off') return { opened: 0 }
      let opened = 0
      const today = localDate(ctx.now())
      for (const line of await deps.stock.demand({ type: 'sales.order', id: input.orderId, no: input.number })) {
        const qty = parse(line.qty, QTY) - (mode === 'shortage' ? parse(line.reserved, QTY) : 0n)
        if (qty <= 0n) continue
        const product = await deps.products.find(line.variantId)
        if (!product?.canBeManufactured || !(await defaultBom(deps, ctx, line.variantId))) continue
        // Olay yinelenirse aynı satıra ikinci iş emri açılmaz.
        if ((await deps.t.workOrders.find({ source: 'sales', source_id: input.orderId, source_line_id: line.lineId })).some((o) => o.status !== 'cancelled')) continue
        const requested = input.requested[line.lineId]
        const row = await openWorkOrder(
          deps,
          ctx,
          {
            variantId: line.variantId,
            qtyPlanned: format(qty, QTY),
            warehouseId: line.warehouseId,
            plannedStart: requested && requested < today ? requested : today,
            ...(requested ? { plannedEnd: requested } : {}),
          },
          { source: 'sales', sourceId: input.orderId, sourceLineId: line.lineId, sourceNo: input.number }
        )
        await ctx.activity.note(RESOURCE, row.id, sourceText('{number} numaralı satış siparişinden açıldı.', { number: input.number }))
        opened++
      }
      return { opened }
    },
  }

  /** Yeniden sipariş kuralı: aynı kuralın planlanan iş emri varsa miktarı güncellenir, yoksa yenisi açılır. */
  const reorder: CommandHandlerRegistration<ReorderRequest, { readonly number: string | null }> = {
    command: OpenReorderWorkOrder,
    access: CREATE,
    async handle(input, ctx) {
      assertEvent(ctx)
      const product = await deps.products.find(input.variantId)
      if (!product?.canBeManufactured || !(await defaultBom(deps, ctx, input.variantId))) return { number: null }
      const open = (await deps.t.workOrders.find({ variant_id: input.variantId, warehouse_id: input.warehouseId })).filter((o) => o.status !== 'done' && o.status !== 'cancelled')
      const draft = open.find((o) => o.source === 'reorder' && o.source_id === input.ruleId && o.status === 'planned')
      // Satış siparişine açılan iş emrinin çıktısı o siparişindir; stoğu tamamlamaz.
      const underway = open.filter((o) => o !== draft && o.source !== 'sales').reduce((sum, o) => sum + parse(o.qty_planned, QTY) - parse(o.qty_produced ?? '0', QTY), 0n)
      const qty = parse(input.qty, QTY) - underway
      if (qty <= 0n) return { number: null }
      if (draft) {
        if (parse(draft.qty_planned, QTY) !== qty) await writeWorkOrder(deps, ctx, draft, draft.version, { qty_planned: format(qty, QTY) })
        return { number: draft.number }
      }
      const today = localDate(ctx.now())
      const row = await openWorkOrder(
        deps,
        ctx,
        { variantId: input.variantId, qtyPlanned: format(qty, QTY), warehouseId: input.warehouseId, plannedStart: today, ...(input.neededBy > today ? { plannedEnd: input.neededBy } : {}) },
        { source: 'reorder', sourceId: input.ruleId, sourceLineId: '', sourceNo: '' }
      )
      await ctx.activity.note(RESOURCE, row.id, sourceText('Yeniden sipariş kuralından açıldı.'))
      return { number: row.number }
    },
  }

  const cancel: CommandHandlerRegistration<{ orderId: string; number: string }, { readonly cancelled: number }> = {
    command: CancelSalesWorkOrders,
    access: CANCEL,
    async handle(input, ctx) {
      assertEvent(ctx)
      let cancelled = 0
      for (const wo of await deps.t.workOrders.find({ source: 'sales', source_id: input.orderId })) {
        if (wo.status === 'planned') {
          await writeWorkOrder(deps, ctx, wo, wo.version, { status: 'cancelled' }, 'cancel')
          cancelled++
        } else if (wo.status !== 'done' && wo.status !== 'cancelled')
          await ctx.activity.note(RESOURCE, wo.id, sourceText('{number} numaralı satış siparişi iptal edildi; iş emri başladığı için açık bırakıldı.', { number: input.number }))
      }
      return { cancelled }
    },
  }

  const arrived: CommandHandlerRegistration<{ warehouseId: string; variantIds: readonly string[] }, { readonly reserved: number }> = {
    command: ReserveArrivedMaterials,
    access: OPERATE,
    async handle(input, ctx) {
      assertEvent(ctx)
      return { reserved: await reserveWaiting(deps, ctx, input.warehouseId, input.variantIds) }
    },
  }
  return [open, reorder, cancel, arrived]
}
