/**
 * Siparişe üretim (iş kuralı 10): onaylanan satış siparişinin üretilen ürünleri için planlanan iş emri açılır; sipariş
 * iptal olursa başlamamış iş emirleri de iptal edilir. Bu komutları yalnızca olay tüketicileri çağırır.
 */
import { AuthorizationError } from '@atlas/kernel'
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

export function assertEvent(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError('Bu işlem yalnızca stok ve satış olaylarına açıktır.')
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
        await ctx.activity.note(RESOURCE, row.id, `${input.number} numaralı satış siparişinden açıldı.`)
        opened++
      }
      return { opened }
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
          await ctx.activity.note(RESOURCE, wo.id, `${input.number} numaralı satış siparişi iptal edildi; iş emri başladığı için açık bırakıldı.`)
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
  return [open, cancel, arrived]
}
