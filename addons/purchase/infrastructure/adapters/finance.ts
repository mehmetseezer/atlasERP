/**
 * finance olayları (Modül Kitapçığı 15.3: finance.invoice-posted.v1 satıcı faturası, faturalanan
 * miktar ve fiyat; finance.invoice-cancelled.v1). finance henüz yazılmadı: beklenen biçim burada
 * tanımlıdır (sales ile aynı satır biçimi, satıcı faturası satırında ek olarak birim fiyat ve satır
 * referansı) ve finance bu biçimde yayımlamalıdır. Uygulama katmanı değişmez.
 */
import { defineEvent } from '@atlas/sdk'
import type { InboundBill, InboundBillCancel } from '../../application/match.ts'

export interface InvoicePostedV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly type?: string
  /** Belge para biriminin fatura kuru (yerel para faturasında "1") */
  readonly rate?: string
  readonly lines: ReadonlyArray<{
    readonly sourceType: string
    readonly sourceId: string
    readonly sourceLineId: string
    readonly qty: string
    /** Satıcı faturasında birim fiyat (iskonto sonrası, fatura para biriminde) */
    readonly unitPrice?: string
    readonly lineRef?: string
  }>
}
export interface InvoiceCancelledV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
}

export const InvoicePostedV1 = defineEvent<InvoicePostedV1Payload>('finance.invoice-posted.v1')
export const InvoiceCancelledV1 = defineEvent<InvoiceCancelledV1Payload>('finance.invoice-cancelled.v1')

const QTY = /^\d{1,12}(\.\d{1,3})?$/
const RATE = /^\d{1,12}(\.\d{1,6})?$/
const PRICE = /^\d{1,15}(\.\d{1,4})?$/

function obj(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} nesne olmalı`)
  return value as Record<string, unknown>
}
function text(v: Record<string, unknown>, key: string): string {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}
const optional = (v: Record<string, unknown>, key: string) => (typeof v[key] === 'string' ? (v[key] as string) : '')

/**
 * Yalnızca satın alma siparişine bağlı satırlar alınır; satış faturası satırları atlanır. İade faturası
 * faturalanan miktarı değiştirmez, iade faturası kesilen miktar olarak izlenir.
 */
export function toInboundBill(payload: unknown): InboundBill {
  const v = obj(payload, 'payload')
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  const lines = v.lines
    .map((l, i) => obj(l, `lines[${i}]`))
    .filter((l) => l.sourceType === 'purchase.order')
    .map((l) => {
      const qty = text(l, 'qty')
      if (!QTY.test(qty)) throw new Error('qty en çok 3 ondalıklı pozitif miktar olmalı')
      const unitPrice = optional(l, 'unitPrice')
      if (unitPrice && !PRICE.test(unitPrice)) throw new Error('unitPrice en çok 4 ondalıklı sayı olmalı')
      return {
        orderId: text(l, 'sourceId'),
        lineId: text(l, 'sourceLineId'),
        qty,
        unitPrice,
        lineRef: optional(l, 'lineRef'),
      }
    })
  return {
    documentId: text(v, 'invoiceId'),
    documentNo: text(v, 'invoiceNo'),
    isReturn: v.type === 'purchase_return',
    rate: RATE.test(optional(v, 'rate')) ? optional(v, 'rate') : '',
    lines,
  }
}

export function toInboundBillCancel(payload: unknown): InboundBillCancel {
  const v = obj(payload, 'payload')
  return { documentId: text(v, 'invoiceId'), documentNo: text(v, 'invoiceNo') }
}
