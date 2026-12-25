/** Dinlenen olaylar: stoka giren malzeme, onaylanan ve iptal edilen satış siparişi (sales isteğe bağlıdır). */
import type { SubscriberRegistry } from '@atlas/sdk'
import { OrderCancelledV1, OrderConfirmedV1, parseOrderConfirmedV1, parseOrderRefV1 } from '@atlas/addon-sales/contracts'
import { ReceiptDoneV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'
import { CancelSalesWorkOrders, OpenSalesWorkOrders, ReserveArrivedMaterials } from '../../application/make-to-order.ts'

export function registerEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'manufacturing.material-arrived',
    event: ReceiptDoneV1,
    async handle({ payload }, ctx) {
      const e = parseTransferDoneV1(payload)
      await ctx.commands.dispatch(ReserveArrivedMaterials, { warehouseId: e.warehouseId, variantIds: [...new Set(e.lines.map((l) => l.variantId))] })
    },
  })
  subscribe.register({
    name: 'manufacturing.sales-order-confirmed',
    event: OrderConfirmedV1,
    async handle({ payload }, ctx) {
      const e = parseOrderConfirmedV1(payload)
      await ctx.commands.dispatch(OpenSalesWorkOrders, { orderId: e.orderId, number: e.number, requested: Object.fromEntries(e.lines.map((l) => [l.lineId, l.requestedDate])) })
    },
  })
  subscribe.register({
    name: 'manufacturing.sales-order-cancelled',
    event: OrderCancelledV1,
    async handle({ payload }, ctx) {
      const e = parseOrderRefV1(payload)
      await ctx.commands.dispatch(CancelSalesWorkOrders, { orderId: e.orderId, number: e.number })
    },
  })
}
