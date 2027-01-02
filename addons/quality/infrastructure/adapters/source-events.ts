/** Olay tüketicileri (iş kuralları 2, 5, 6): mal kabul, sevk emri ve operasyon muayene açar. Modül kurulu değilse olay gelmez. */
import type { SubscriberRegistry } from '@atlas/sdk'
import { OperationDoneV1, parseOperationDoneV1 } from '@atlas/addon-manufacturing/contracts'
import { DeliveryRequestedV1, ReceiptDoneV1, TransferCancelledV1, parseDeliveryRequestedV1, parseTransferCancelledV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'
import { CloseSourceInspections, OpenInspections } from '../../application/inspection-open.ts'

const TRANSFER = 'stock.transfer'

export function registerSourceEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'quality.receipt-inspection',
    event: ReceiptDoneV1,
    async handle({ payload }, ctx) {
      const e = parseTransferDoneV1(payload)
      // Carinin emanet malı bizim kalite planımıza girmez.
      if (e.ownerId) return
      await ctx.commands.dispatch(OpenInspections, { trigger: 'receipt', sourceType: TRANSFER, sourceId: e.transferId, sourceNo: e.transferNo, supplierId: e.partnerId, warehouseId: e.warehouseId, lines: e.lines.map((l) => ({ variantId: l.variantId, qty: l.stockQty ?? l.qty, lots: l.lots, held: l.quarantined === true })) })
    },
  })
  subscribe.register({
    name: 'quality.delivery-inspection',
    event: DeliveryRequestedV1,
    async handle({ payload }, ctx) {
      const e = parseDeliveryRequestedV1(payload)
      if (e.ownerId) return
      await ctx.commands.dispatch(OpenInspections, { trigger: 'delivery', sourceType: TRANSFER, sourceId: e.transferId, sourceNo: e.transferNo, warehouseId: e.warehouseId, lines: e.lines.map((l) => ({ variantId: l.variantId, qty: l.stockQty ?? l.qty })) })
    },
  })
  subscribe.register({
    name: 'quality.transfer-cancelled',
    event: TransferCancelledV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(CloseSourceInspections, { sourceType: TRANSFER, sourceId: parseTransferCancelledV1(payload).transferId })
    },
  })
  subscribe.register({
    name: 'quality.operation-inspection',
    event: OperationDoneV1,
    async handle({ payload }, ctx) {
      const e = parseOperationDoneV1(payload)
      if (e.qualityCheck !== true || Number(e.qtyDone) <= 0) return
      await ctx.commands.dispatch(OpenInspections, { trigger: 'operation', sourceType: 'manufacturing.work-order', sourceId: e.workOrderId, sourceNo: e.number, workcenterId: e.workcenterId, lines: [{ variantId: e.variantId, qty: e.qtyDone }] })
    },
  })
}
