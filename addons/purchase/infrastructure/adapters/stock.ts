/** stock sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). stock opsiyoneldir. */
import { AuthorizationError, ValidationError } from '@atlas/kernel'
import { defineEvent, type CommandBus, type QueryBus } from '@atlas/sdk'
import {
  AdjustReceiptCost,
  CancelTransferBySource,
  CreateDeliveryOrder,
  CreateReceiptOrder,
  ListWarehouses,
} from '@atlas/addon-stock/contracts'
import type { Warehouses } from '../../application/ports/catalog.ts'
import type { InboundReorder } from '../../application/reorder.ts'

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
    async adjustCost(input) {
      try {
        return await commands().dispatch(AdjustReceiptCost, {
          source: { type: 'purchase.order', id: input.orderId, no: '' },
          sourceLineId: input.lineId,
          unitCost: input.unitCost,
          qty: input.qty,
          skipQty: input.skipQty,
          reason: input.reason,
        })
      } catch (error) {
        // Tamamlanmış kabul yoksa düzeltilecek stok değeri de yoktur.
        if (error instanceof ValidationError && error.issues.length === 0) return undefined
        throw explain(error)
      }
    },
  }
}

/** Mal kabul tamamlandı olayı (tüketici bu adaptör üzerinden dinler). */
export { ReceiptDoneV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'

/**
 * stock.reorder-suggested.v1 (Modül Kitapçığı 15.3 ve Bölüm 20: kritik stok ikmal önerisi). stock
 * yeniden sipariş kuralını v1.1 ile getirir: beklenen biçim burada tanımlıdır ve stock bu biçimde
 * yayımlamalıdır. Uygulama katmanı değişmez.
 */
export interface ReorderSuggestedV1Payload {
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  /** buy | manufacture; boşsa buy */
  readonly route?: string
  /** Kaynak referansı (ör. iş emri, kural kodu) */
  readonly originRef?: string
}
export const ReorderSuggestedV1 = defineEvent<ReorderSuggestedV1Payload>('stock.reorder-suggested.v1')

const REORDER_QTY = /^\d{1,12}(\.\d{1,3})?$/
export function toInboundReorder(payload: unknown): InboundReorder {
  if (typeof payload !== 'object' || payload === null) throw new Error('payload nesne olmalı')
  const v = payload as Record<string, unknown>
  const text = (key: string, required: boolean) => {
    const value = v[key]
    if (value === undefined || value === null || value === '') {
      if (required) throw new Error(`${key} boş olmayan metin olmalı`)
      return ''
    }
    if (typeof value !== 'string') throw new Error(`${key} metin olmalı`)
    return value
  }
  const qty = text('qty', true)
  if (!REORDER_QTY.test(qty) || /^0+(\.0+)?$/.test(qty)) throw new Error('qty en çok 3 ondalıklı pozitif miktar olmalı')
  return {
    variantId: text('variantId', true),
    warehouseId: text('warehouseId', false),
    qty,
    route: text('route', false),
    originRef: text('originRef', false),
  }
}
