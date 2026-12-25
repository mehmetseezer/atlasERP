/**
 * Integration event sözleşmesi: pos.receipt-paid.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ReceiptPaidV1Payload {
  readonly receiptId: string
  readonly number: string
  readonly kind: string
  readonly storeId: string
  readonly registerId: string
  readonly shiftId: string
  readonly partnerId?: string
  readonly soldOn: string
  readonly total: string
}

export const ReceiptPaidV1 = defineEvent<ReceiptPaidV1Payload>('pos.receipt-paid.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseReceiptPaidV1(payload: unknown): ReceiptPaidV1Payload {
  const v = (payload ?? {}) as Partial<ReceiptPaidV1Payload>
  if (typeof v.receiptId !== 'string' || v.receiptId.length === 0) throw new Error('receiptId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.kind !== 'string' || v.kind.length === 0) throw new Error('kind boş olmayan metin olmalı')
  if (typeof v.storeId !== 'string' || v.storeId.length === 0) throw new Error('storeId boş olmayan metin olmalı')
  if (typeof v.registerId !== 'string' || v.registerId.length === 0) throw new Error('registerId boş olmayan metin olmalı')
  if (typeof v.shiftId !== 'string' || v.shiftId.length === 0) throw new Error('shiftId boş olmayan metin olmalı')
  if (v.partnerId !== undefined && typeof v.partnerId !== 'string') throw new Error('partnerId metin olmalı')
  if (typeof v.soldOn !== 'string') throw new Error('soldOn metin olmalı')
  if (typeof v.total !== 'string') throw new Error('total metin olmalı')
  return {
    receiptId: v.receiptId!,
    number: v.number!,
    kind: v.kind!,
    storeId: v.storeId!,
    registerId: v.registerId!,
    shiftId: v.shiftId!,
    ...(v.partnerId !== undefined ? { partnerId: v.partnerId } : {}),
    soldOn: v.soldOn!,
    total: v.total!,
  }
}
