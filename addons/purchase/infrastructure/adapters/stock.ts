/** stock sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). stock opsiyoneldir. */
import { AuthorizationError } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import {
  CancelTransferBySource,
  CreateDeliveryOrder,
  CreateReceiptOrder,
  ListWarehouses,
} from '@atlas/addon-stock/contracts'
import type { Warehouses } from '../../application/ports/catalog.ts'

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      'Stok modülü kurulu: mal kabul ve iade emri için rolünüzde "Satış ve satın alma belgesinden sevk/kabul emri ve rezervasyon iste" (stock.order.request) izni de olmalı.',
      { cause: error }
    )
  return error
}

export function stockWarehouses(bus: () => QueryBus, commands: () => CommandBus): Warehouses {
  return {
    list: async () =>
      (await bus().ask(ListWarehouses, { activeOnly: true })).map((w) => ({ id: w.id, code: w.code, name: w.name })),
    async receive(input) {
      try {
        const r = await commands().dispatch(CreateReceiptOrder, {
          source: { type: 'purchase.order', id: input.orderId, no: input.orderNo },
          partnerId: input.supplierId,
          ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
          date: input.date,
          lines: input.lines.map((l) => ({
            sourceLineId: l.lineId,
            variantId: l.variantId,
            qty: l.qty,
            ...(l.uomCode ? { uomCode: l.uomCode } : {}),
            unitCost: l.unitCost,
          })),
        })
        return { transferNo: r.transfer?.number ?? null, skippedLineIds: r.skippedLineIds }
      } catch (error) {
        throw explain(error)
      }
    },
    async cancel(sourceType, sourceId) {
      try {
        return (await commands().dispatch(CancelTransferBySource, { source: { type: sourceType, id: sourceId } }))
          .cancelled
      } catch (error) {
        throw explain(error)
      }
    },
    async returnToSupplier(input) {
      try {
        const r = await commands().dispatch(CreateDeliveryOrder, {
          source: { type: 'purchase.return', id: input.returnId, no: input.returnNo },
          partnerId: input.supplierId,
          ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
          date: input.date,
          lines: input.lines.map((l) => ({
            sourceLineId: l.lineId,
            variantId: l.variantId,
            qty: l.qty,
            ...(l.uomCode ? { uomCode: l.uomCode } : {}),
          })),
        })
        return r.transfer?.number ?? null
      } catch (error) {
        throw explain(error)
      }
    },
  }
}

/** Mal kabul tamamlandı olayı (tüketici bu adaptör üzerinden dinler). */
export { ReceiptDoneV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'
