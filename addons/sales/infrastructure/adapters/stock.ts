/** stock komutları (Bölüm 4.4: yalnızca adapters/ içinden). Komut, çağıranın transaction'ına katılır. */
import { AuthorizationError } from '@atlas/kernel'
import type { CommandBus } from '@atlas/sdk'
import { CancelTransferBySource, CreateDeliveryOrder, CreateReceiptOrder } from '@atlas/addon-stock/contracts'
import type { StockOrders } from '../../application/ports/catalog.ts'

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      'Stok modülü kurulu: siparişin sevk emrini açmak için rolünüzde "Satış ve satın alma belgesinden sevk/kabul emri ve rezervasyon iste" (stock.order.request) izni de olmalı.',
      { cause: error }
    )
  return error
}

export function stockOrders(bus: () => CommandBus): StockOrders {
  return {
    async deliver(input) {
      try {
        const r = await bus().dispatch(CreateDeliveryOrder, {
          source: { type: 'sales.order', id: input.orderId, no: input.orderNo },
          partnerId: input.customerId,
          date: input.date,
          lines: input.lines.map((l) => ({ sourceLineId: l.lineId, variantId: l.variantId, qty: l.qty, ...(l.uomCode ? { uomCode: l.uomCode } : {}) })),
        })
        return { transferNo: r.transfer?.number ?? null, skippedLineIds: r.skippedLineIds }
      } catch (error) {
        throw explain(error)
      }
    },
    async cancel(orderId) {
      try {
        return (await bus().dispatch(CancelTransferBySource, { source: { type: 'sales.order', id: orderId } })).cancelled
      } catch (error) {
        throw explain(error)
      }
    },
    async receiveReturn(input) {
      try {
        const r = await bus().dispatch(CreateReceiptOrder, {
          kind: 'return_in',
          source: { type: 'sales.return', id: input.returnId, no: input.returnNo },
          partnerId: input.customerId,
          date: input.date,
          lines: input.lines.map((l) => ({
            sourceLineId: l.lineId,
            variantId: l.variantId,
            qty: l.qty,
            ...(l.uomCode ? { uomCode: l.uomCode } : {}),
            ...(l.damaged ? { quarantine: true } : {}),
          })),
        })
        return r.transfer?.number ?? null
      } catch (error) {
        throw explain(error)
      }
    },
  }
}
