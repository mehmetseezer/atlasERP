/** Dinlenen olaylar: stoka giren malzeme, üretim rotalı ikmal önerisi, onaylanan ve iptal edilen satış siparişi (sales isteğe bağlıdır). */
import type { SubscriberRegistry } from '@atlas/sdk'
import { OrderCancelledV1, OrderConfirmedV1, parseOrderConfirmedV1, parseOrderRefV1 } from '@atlas/addon-sales/contracts'
import { DeliveryDoneV1, ReceiptDoneV1, ReorderSuggestedV1, TransferCancelledV1, parseReorderSuggestedV1, parseTransferCancelledV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'
import { CancelSalesWorkOrders, OpenReorderWorkOrder, OpenSalesWorkOrders, ReserveArrivedMaterials } from '../../application/make-to-order.ts'
import { RefreshSubcontract } from '../../application/subcontract.ts'

const SUBCONTRACT = 'manufacturing.subcontract'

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
    name: 'manufacturing.reorder-suggested',
    event: ReorderSuggestedV1,
    async handle({ payload }, ctx) {
      const e = parseReorderSuggestedV1(payload)
      // İş emrinin kendi eksiğini (ReportShortage) ihtiyaç planlaması karşılar.
      if (e.route !== 'manufacture' || !e.ruleId) return
      await ctx.commands.dispatch(OpenReorderWorkOrder, { variantId: e.variantId, warehouseId: e.warehouseId, qty: e.qty, ruleId: e.ruleId, neededBy: e.neededBy ?? '' })
    },
  })
  subscribe.register({
    name: 'manufacturing.subcontract-shipped',
    event: DeliveryDoneV1,
    async handle({ payload }, ctx) {
      const e = parseTransferDoneV1(payload)
      if (e.sourceType === SUBCONTRACT) await ctx.commands.dispatch(RefreshSubcontract, { operationId: e.sourceId, note: `Fason malzemesi ${e.transferNo} ile sevk edildi.` })
    },
  })
  subscribe.register({
    name: 'manufacturing.subcontract-shipment-cancelled',
    event: TransferCancelledV1,
    async handle({ payload }, ctx) {
      const e = parseTransferCancelledV1(payload)
      if (e.sourceType === SUBCONTRACT) await ctx.commands.dispatch(RefreshSubcontract, { operationId: e.sourceId, note: `Fason sevk emri ${e.transferNo} iptal edildi.` })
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
