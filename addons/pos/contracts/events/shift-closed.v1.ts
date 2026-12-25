/**
 * Integration event sözleşmesi: pos.shift-closed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ShiftClosedV1Payload {
  readonly shiftId: string
  readonly number: string
  readonly storeId: string
  readonly registerId: string
  readonly cashierId: string
  readonly closedOn: string
  readonly salesTotal: string
  readonly returnTotal: string
  readonly cashTotal: string
  readonly cardTotal: string
  readonly difference: string
}

export const ShiftClosedV1 = defineEvent<ShiftClosedV1Payload>('pos.shift-closed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseShiftClosedV1(payload: unknown): ShiftClosedV1Payload {
  const v = (payload ?? {}) as Partial<ShiftClosedV1Payload>
  if (typeof v.shiftId !== 'string' || v.shiftId.length === 0) throw new Error('shiftId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.storeId !== 'string' || v.storeId.length === 0) throw new Error('storeId boş olmayan metin olmalı')
  if (typeof v.registerId !== 'string' || v.registerId.length === 0) throw new Error('registerId boş olmayan metin olmalı')
  if (typeof v.cashierId !== 'string' || v.cashierId.length === 0) throw new Error('cashierId boş olmayan metin olmalı')
  if (typeof v.closedOn !== 'string') throw new Error('closedOn metin olmalı')
  if (typeof v.salesTotal !== 'string') throw new Error('salesTotal metin olmalı')
  if (typeof v.returnTotal !== 'string') throw new Error('returnTotal metin olmalı')
  if (typeof v.cashTotal !== 'string') throw new Error('cashTotal metin olmalı')
  if (typeof v.cardTotal !== 'string') throw new Error('cardTotal metin olmalı')
  if (typeof v.difference !== 'string') throw new Error('difference metin olmalı')
  return {
    shiftId: v.shiftId!,
    number: v.number!,
    storeId: v.storeId!,
    registerId: v.registerId!,
    cashierId: v.cashierId!,
    closedOn: v.closedOn!,
    salesTotal: v.salesTotal!,
    returnTotal: v.returnTotal!,
    cashTotal: v.cashTotal!,
    cardTotal: v.cardTotal!,
    difference: v.difference!,
  }
}
