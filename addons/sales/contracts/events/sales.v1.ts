import { defineEvent } from '@atlas/sdk'

/** Teklif müşteriye gönderildi. */
export interface QuotationSentV1Payload {
  readonly quotationId: string
  readonly number: string
  readonly customerId: string
  readonly total: string
  readonly currencyCode: string
  readonly opportunityRef: string | null
}
/** Geçerli teklif değişti: yeni revizyon açıldı ya da taslak revizyon silinip önceki sürüme dönüldü. */
export interface QuotationRevisedV1Payload {
  /** Artık geçerli olan sürüm */
  readonly quotationId: string
  readonly previousId: string
  readonly revision: number
  readonly opportunityRef: string | null
}
/** Teklif kazanıldı (siparişe çevrildi ya da elle işaretlendi). */
export interface QuotationWonV1Payload {
  readonly quotationId: string
  readonly customerId: string
  readonly orderId: string | null
  readonly opportunityRef: string | null
}
/** Teklif kaybedildi. */
export interface QuotationLostV1Payload {
  readonly quotationId: string
  readonly customerId: string
  readonly reasonId: string
  readonly opportunityRef: string | null
}
/** Sipariş onaylandı (Mimari Kitapçık Şekil 8): stok sevk emri, finans risk kullanımı dinler. */
export interface OrderConfirmedV1Payload {
  readonly orderId: string
  readonly number: string
  readonly customerId: string
  readonly currencyCode: string
  readonly total: string
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string
    readonly qty: string
    readonly uomCode: string
    readonly route: 'stock'
    readonly requestedDate: string
  }>
}
export interface OrderRefV1Payload {
  readonly orderId: string
  readonly number: string
  readonly customerId: string
}

export const QuotationSentV1 = defineEvent<QuotationSentV1Payload>('sales.quotation-sent.v1')
export const QuotationRevisedV1 = defineEvent<QuotationRevisedV1Payload>('sales.quotation-revised.v1')
export const QuotationWonV1 = defineEvent<QuotationWonV1Payload>('sales.quotation-won.v1')
export const QuotationLostV1 = defineEvent<QuotationLostV1Payload>('sales.quotation-lost.v1')
export const OrderConfirmedV1 = defineEvent<OrderConfirmedV1Payload>('sales.order-confirmed.v1')
export const OrderCancelledV1 = defineEvent<OrderRefV1Payload>('sales.order-cancelled.v1')
export const OrderDoneV1 = defineEvent<OrderRefV1Payload>('sales.order-done.v1')

const obj = (p: unknown) => (p ?? {}) as Record<string, unknown>
const text = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`${name} boş olmayan metin olmalı`)
  return v
}
const optText = (v: unknown, name: string): string | null => (v === null || v === undefined ? null : text(v, name))

export function parseQuotationSentV1(payload: unknown): QuotationSentV1Payload {
  const v = obj(payload)
  return {
    quotationId: text(v.quotationId, 'quotationId'),
    number: text(v.number, 'number'),
    customerId: text(v.customerId, 'customerId'),
    total: text(v.total, 'total'),
    currencyCode: text(v.currencyCode, 'currencyCode'),
    opportunityRef: optText(v.opportunityRef, 'opportunityRef'),
  }
}
export function parseQuotationRevisedV1(payload: unknown): QuotationRevisedV1Payload {
  const v = obj(payload)
  if (!Number.isInteger(v.revision)) throw new Error('revision tam sayı olmalı')
  return {
    quotationId: text(v.quotationId, 'quotationId'),
    previousId: text(v.previousId, 'previousId'),
    revision: v.revision as number,
    opportunityRef: optText(v.opportunityRef, 'opportunityRef'),
  }
}
export function parseQuotationWonV1(payload: unknown): QuotationWonV1Payload {
  const v = obj(payload)
  return {
    quotationId: text(v.quotationId, 'quotationId'),
    customerId: text(v.customerId, 'customerId'),
    orderId: optText(v.orderId, 'orderId'),
    opportunityRef: optText(v.opportunityRef, 'opportunityRef'),
  }
}
export function parseQuotationLostV1(payload: unknown): QuotationLostV1Payload {
  const v = obj(payload)
  return {
    quotationId: text(v.quotationId, 'quotationId'),
    customerId: text(v.customerId, 'customerId'),
    reasonId: text(v.reasonId, 'reasonId'),
    opportunityRef: optText(v.opportunityRef, 'opportunityRef'),
  }
}
export function parseOrderConfirmedV1(payload: unknown): OrderConfirmedV1Payload {
  const v = obj(payload)
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  return {
    orderId: text(v.orderId, 'orderId'),
    number: text(v.number, 'number'),
    customerId: text(v.customerId, 'customerId'),
    currencyCode: text(v.currencyCode, 'currencyCode'),
    total: text(v.total, 'total'),
    lines: v.lines.map((l) => {
      const x = obj(l)
      return {
        lineId: text(x.lineId, 'lineId'),
        variantId: text(x.variantId, 'variantId'),
        qty: text(x.qty, 'qty'),
        uomCode: text(x.uomCode, 'uomCode'),
        route: 'stock' as const,
        requestedDate: typeof x.requestedDate === 'string' ? x.requestedDate : '',
      }
    }),
  }
}
export function parseOrderRefV1(payload: unknown): OrderRefV1Payload {
  const v = obj(payload)
  return {
    orderId: text(v.orderId, 'orderId'),
    number: text(v.number, 'number'),
    customerId: text(v.customerId, 'customerId'),
  }
}

/** İade onaylandı (iş kuralı 10): stock iade girişini, finance iade faturasını açar. */
export interface ReturnConfirmedV1Payload {
  readonly returnId: string
  readonly number: string
  readonly orderId: string
  readonly customerId: string
  readonly refundMethod: 'credit_note' | 'replacement'
  readonly lines: ReadonlyArray<{
    readonly orderLineId: string
    readonly variantId: string
    readonly qty: string
    readonly uomCode: string
    readonly condition: 'resellable' | 'damaged'
  }>
}
export const ReturnConfirmedV1 = defineEvent<ReturnConfirmedV1Payload>('sales.return-confirmed.v1')

export function parseReturnConfirmedV1(payload: unknown): ReturnConfirmedV1Payload {
  const v = obj(payload)
  const method = text(v.refundMethod, 'refundMethod')
  if (method !== 'credit_note' && method !== 'replacement') throw new Error('refundMethod geçersiz')
  if (!Array.isArray(v.lines) || v.lines.length === 0) throw new Error('lines boş olmayan dizi olmalı')
  return {
    returnId: text(v.returnId, 'returnId'),
    number: text(v.number, 'number'),
    orderId: text(v.orderId, 'orderId'),
    customerId: text(v.customerId, 'customerId'),
    refundMethod: method,
    lines: v.lines.map((raw, i) => {
      const l = obj(raw)
      const condition = text(l.condition, `lines[${i}].condition`)
      if (condition !== 'resellable' && condition !== 'damaged') throw new Error(`lines[${i}].condition geçersiz`)
      return {
        orderLineId: text(l.orderLineId, `lines[${i}].orderLineId`),
        variantId: text(l.variantId, `lines[${i}].variantId`),
        qty: text(l.qty, `lines[${i}].qty`),
        uomCode: typeof l.uomCode === 'string' ? l.uomCode : '',
        condition,
      }
    }),
  }
}
