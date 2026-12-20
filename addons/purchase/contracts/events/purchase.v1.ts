/** Satın almanın yayımladığı olaylar (Modül Kitapçığı 15.8). */
import { defineEvent } from '@atlas/sdk'

/** Sipariş onaylandı: sipariş, tedarikçi, satırlar, beklenen tarih. */
export interface OrderConfirmedV1Payload {
  readonly orderId: string
  readonly number: string
  readonly supplierId: string
  readonly currencyCode: string
  readonly total: string
  readonly expectedDate: string
  readonly warehouseId: string | null
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string
    readonly qty: string
    readonly uomCode: string
    readonly unitPrice: string
    readonly expectedDate: string
  }>
}
export interface OrderRefV1Payload {
  readonly orderId: string
  readonly number: string
  readonly supplierId: string
}

export const PurchaseOrderConfirmedV1 = defineEvent<OrderConfirmedV1Payload>('purchase.order-confirmed.v1')
export const PurchaseOrderCancelledV1 = defineEvent<OrderRefV1Payload>('purchase.order-cancelled.v1')

const obj = (p: unknown) => (p ?? {}) as Record<string, unknown>
const text = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`${name} boş olmayan metin olmalı`)
  return v
}
const anyText = (v: unknown): string => (typeof v === 'string' ? v : '')
const optText = (v: unknown, name: string): string | null => (v === null || v === undefined ? null : text(v, name))

export function parsePurchaseOrderConfirmedV1(payload: unknown): OrderConfirmedV1Payload {
  const v = obj(payload)
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  return {
    orderId: text(v.orderId, 'orderId'),
    number: text(v.number, 'number'),
    supplierId: text(v.supplierId, 'supplierId'),
    currencyCode: text(v.currencyCode, 'currencyCode'),
    total: text(v.total, 'total'),
    expectedDate: anyText(v.expectedDate),
    warehouseId: optText(v.warehouseId, 'warehouseId'),
    lines: v.lines.map((l) => {
      const x = obj(l)
      return {
        lineId: text(x.lineId, 'lineId'),
        variantId: text(x.variantId, 'variantId'),
        qty: text(x.qty, 'qty'),
        uomCode: text(x.uomCode, 'uomCode'),
        unitPrice: text(x.unitPrice, 'unitPrice'),
        expectedDate: anyText(x.expectedDate),
      }
    }),
  }
}
export function parsePurchaseOrderRefV1(payload: unknown): OrderRefV1Payload {
  const v = obj(payload)
  return {
    orderId: text(v.orderId, 'orderId'),
    number: text(v.number, 'number'),
    supplierId: text(v.supplierId, 'supplierId'),
  }
}

/** Talep onaylandı (Modül Kitapçığı 15.8). */
export interface RequisitionApprovedV1Payload {
  readonly requisitionId: string
  readonly number: string
  readonly requestedBy: string | null
  readonly source: string
  readonly originRef: string
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string | null
    readonly description: string
    readonly qty: string
    readonly uomCode: string
  }>
}
export const PurchaseRequisitionApprovedV1 = defineEvent<RequisitionApprovedV1Payload>('purchase.requisition-approved.v1')

export function parsePurchaseRequisitionApprovedV1(payload: unknown): RequisitionApprovedV1Payload {
  const v = obj(payload)
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  return {
    requisitionId: text(v.requisitionId, 'requisitionId'),
    number: text(v.number, 'number'),
    requestedBy: optText(v.requestedBy, 'requestedBy'),
    source: text(v.source, 'source'),
    originRef: anyText(v.originRef),
    lines: v.lines.map((l) => {
      const x = obj(l)
      return {
        lineId: text(x.lineId, 'lineId'),
        variantId: optText(x.variantId, 'variantId'),
        description: anyText(x.description),
        qty: text(x.qty, 'qty'),
        uomCode: text(x.uomCode, 'uomCode'),
      }
    }),
  }
}
