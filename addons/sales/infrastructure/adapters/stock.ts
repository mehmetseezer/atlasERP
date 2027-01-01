/** stock komutları (Bölüm 4.4: yalnızca adapters/ içinden). Komut, çağıranın transaction'ına katılır. */
import { AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { ConvertProductQuantity, GetProduct } from '@atlas/addon-product/contracts'
import {
  CancelTransferBySource,
  CreateDeliveryOrder,
  CreateReceiptOrder,
  GetAvailability,
  ListTransfersBySource,
  ListWarehouses,
  RescheduleTransferBySource,
} from '@atlas/addon-stock/contracts'
import type { StockOrders } from '../../application/ports/catalog.ts'

const explain = (error: unknown) => {
  if (error instanceof AuthorizationError)
    return new AuthorizationError(
      __('Stok modülü kurulu: siparişin sevk emrini açmak için rolünüzde "Satış ve satın alma belgesinden sevk/kabul emri ve rezervasyon iste" (stock.order.request) izni de olmalı.'),
      { cause: error }
    )
  return error
}

export function stockOrders(bus: () => CommandBus, queries: () => QueryBus): StockOrders {
  return {
    async warehouses() {
      try {
        const rows = await queries().ask(ListWarehouses, { activeOnly: true })
        return rows.map((w) => ({ id: w.id, code: w.code, name: w.name }))
      } catch (error) {
        if (error instanceof AuthorizationError) return undefined
        throw error
      }
    },
    async deliver(input) {
      try {
        const r = await bus().dispatch(CreateDeliveryOrder, {
          source: { type: 'sales.order', id: input.orderId, no: input.orderNo },
          partnerId: input.customerId,
          date: input.date,
          ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
          ...(input.remainder ? { remainder: true } : {}),
          lines: input.lines.map((l) => ({
            sourceLineId: l.lineId,
            variantId: l.variantId,
            qty: l.qty,
            ...(l.uomCode ? { uomCode: l.uomCode } : {}),
          })),
        })
        return { transferNo: r.transfer?.number ?? null, skippedLineIds: r.skippedLineIds, existing: r.existing }
      } catch (error) {
        throw explain(error)
      }
    },
    async hasOpenDelivery(orderId) {
      try {
        const rows = await queries().ask(ListTransfersBySource, { type: 'sales.order', id: orderId })
        return rows.some((t) => t.type === 'delivery' && t.status !== 'done' && t.status !== 'cancelled')
      } catch (error) {
        if (error instanceof AuthorizationError) return undefined
        throw error
      }
    },
    async deliveries(orderId) {
      try {
        const rows = await queries().ask(ListTransfersBySource, { type: 'sales.order', id: orderId })
        return rows.map((t) => ({
          id: t.id,
          number: t.number,
          status: t.status,
          isReturn: t.type !== 'delivery',
          scheduledDate: t.scheduledDate,
          doneDate: t.doneDate,
        }))
      } catch (error) {
        if (error instanceof AuthorizationError) return undefined
        throw error
      }
    },
    async reschedule(orderId, date) {
      try {
        return (await bus().dispatch(RescheduleTransferBySource, { source: { type: 'sales.order', id: orderId }, date })).updated
      } catch (error) {
        throw explain(error)
      }
    },
    async availability({ variantId, uomCode, warehouseId }) {
      try {
        const product = await queries().ask(GetProduct, { variantId })
        if (product.type !== 'stockable') return undefined
        const a = await queries().ask(GetAvailability, { variantId, ...(warehouseId ? { warehouseId } : {}) })
        const convert = async (quantity: string) =>
          !uomCode || uomCode === product.uomCode || Number(quantity) === 0
            ? quantity
            : (await queries().ask(ConvertProductQuantity, { variantId, quantity, from: product.uomCode, to: uomCode })).quantity
        return { available: await convert(a.available), incoming: await convert(a.incoming) }
      } catch (error) {
        if (error instanceof AuthorizationError || error instanceof NotFoundError || error instanceof ValidationError) return undefined
        throw error
      }
    },
    async cancel(orderId) {
      try {
        return (await bus().dispatch(CancelTransferBySource, { source: { type: 'sales.order', id: orderId } }))
          .cancelled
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
          ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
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
