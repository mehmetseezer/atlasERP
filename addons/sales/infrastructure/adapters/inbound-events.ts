/**
 * Satışın dinlediği stock ve finance olayları (Modül Kitapçığı sales, "Bağımlılıklar").
 *
 * stock olayları stock modülünün sözleşmesinden gelir; bu dosya yalnızca satışın iç biçimine
 * eşler. finance olayları finance sözleşmesindeki biçimdedir; kaynak bağı olmayan satırlar (elle
 * eklenen fatura satırları) satışı ilgilendirmez ve atlanır.
 */
import { defineEvent } from '@atlas/sdk'
import { DeliveryDoneV1, ReturnReceivedV1, parseTransferDoneV1 } from '@atlas/addon-stock/contracts'
import type { InboundDelivery, InboundInvoice, InboundInvoiceCancel } from '../../application/ports/inbound.ts'

export { DeliveryDoneV1, ReturnReceivedV1 }

export interface InvoicePostedV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly type?: string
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

/** stock.delivery-done.v1 → satış sevk hareketi (satır miktarı sipariş satırının biriminde). */
export function toInboundDelivery(payload: unknown): InboundDelivery {
  const e = parseTransferDoneV1(payload)
  return {
    sourceType: e.sourceType,
    orderId: e.sourceId,
    documentId: e.transferId,
    documentNo: e.transferNo,
    date: e.doneDate,
    lines: e.lines.filter((l) => l.sourceLineId).map((l) => ({ lineId: l.sourceLineId, qty: l.qty })),
  }
}

/** İade faturası siparişin faturalanan miktarını değiştirmez: iade faturası kesilen miktar ayrı izlenir. */
export function toInboundInvoice(payload: unknown): InboundInvoice {
  const v = obj(payload, 'payload')
  // Alış faturaları satışı ilgilendirmez (kaynak türü zaten satın almadır).
  const isReturn = v.type === 'sale_return'
  return {
    documentId: text(v, 'invoiceId'),
    documentNo: text(v, 'invoiceNo'),
    isReturn,
    lines: (v.type === 'purchase_return' ? [] : lines(v))
      .filter((l) => typeof l.sourceType === 'string' && l.sourceType !== '')
      .map((l) => ({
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
