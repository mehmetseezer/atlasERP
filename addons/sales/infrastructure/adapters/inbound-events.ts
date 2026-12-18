/**
 * Satışın dinlediği stock ve finance olayları (Modül Kitapçığı sales, "Bağımlılıklar").
 *
 * stock ve finance henüz yazılmadı; olay sözleşmeleri o modüllerin `contracts/` paketine ait
 * olacak. O zamana kadar satışın beklediği biçim burada tanımlıdır ve o modüller bu biçimde
 * yayımlamalıdır. Modüller yazılınca bu dosya onların sözleşmelerini içe aktaran ince bir
 * eşleyiciye dönüşür; uygulama katmanı değişmez.
 */
import { defineEvent } from '@atlas/sdk'
import type { InboundDelivery, InboundInvoice, InboundInvoiceCancel } from '../../application/ports/inbound.ts'

export interface DeliveryDoneV1Payload {
  readonly deliveryId: string
  readonly deliveryNo: string
  /** Kaynak belge: satış siparişi için `sales.order` */
  readonly sourceType: string
  readonly sourceId: string
  readonly lines: ReadonlyArray<{ readonly sourceLineId: string; readonly qty: string }>
}
export interface InvoicePostedV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly lines: ReadonlyArray<{
    readonly sourceType: string
    readonly sourceId: string
    readonly sourceLineId: string
    readonly qty: string
  }>
}
export interface InvoiceCancelledV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
}

export const DeliveryDoneV1 = defineEvent<DeliveryDoneV1Payload>('stock.delivery-done.v1')
export const InvoicePostedV1 = defineEvent<InvoicePostedV1Payload>('finance.invoice-posted.v1')
export const InvoiceCancelledV1 = defineEvent<InvoiceCancelledV1Payload>('finance.invoice-cancelled.v1')

const QTY = /^\d{1,12}(\.\d{1,3})?$/

function text(v: Record<string, unknown>, key: string): string {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}
function obj(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} nesne olmalı`)
  return value as Record<string, unknown>
}
function qty(v: Record<string, unknown>): string {
  const q = text(v, 'qty')
  if (!QTY.test(q)) throw new Error('qty en çok 3 ondalıklı pozitif miktar olmalı')
  return q
}
function lines(v: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  return v.lines.map((l, i) => obj(l, `lines[${i}]`))
}

export function toInboundDelivery(payload: unknown): InboundDelivery {
  const v = obj(payload, 'payload')
  return {
    sourceType: text(v, 'sourceType'),
    orderId: text(v, 'sourceId'),
    documentId: text(v, 'deliveryId'),
    documentNo: text(v, 'deliveryNo'),
    lines: lines(v).map((l) => ({ lineId: text(l, 'sourceLineId'), qty: qty(l) })),
  }
}

export function toInboundInvoice(payload: unknown): InboundInvoice {
  const v = obj(payload, 'payload')
  return {
    documentId: text(v, 'invoiceId'),
    documentNo: text(v, 'invoiceNo'),
    lines: lines(v).map((l) => ({
      sourceType: text(l, 'sourceType'),
      orderId: text(l, 'sourceId'),
      lineId: text(l, 'sourceLineId'),
      qty: qty(l),
    })),
  }
}

export function toInboundInvoiceCancel(payload: unknown): InboundInvoiceCancel {
  const v = obj(payload, 'payload')
  return { documentId: text(v, 'invoiceId'), documentNo: text(v, 'invoiceNo') }
}
