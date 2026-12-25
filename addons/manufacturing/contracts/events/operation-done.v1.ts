/**
 * Integration event sözleşmesi: manufacturing.operation-done.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface OperationDoneV1Payload {
  readonly workOrderId: string
  readonly number: string
  readonly operationId: string
  readonly sequence: number
  readonly workcenterId: string
  readonly variantId: string
  readonly qtyDone: string
  readonly qtyScrap: string
  readonly qualityCheck?: boolean
}

export const OperationDoneV1 = defineEvent<OperationDoneV1Payload>('manufacturing.operation-done.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseOperationDoneV1(payload: unknown): OperationDoneV1Payload {
  const v = (payload ?? {}) as Partial<OperationDoneV1Payload>
  if (typeof v.workOrderId !== 'string' || v.workOrderId.length === 0) throw new Error('workOrderId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.operationId !== 'string' || v.operationId.length === 0) throw new Error('operationId boş olmayan metin olmalı')
  if (typeof v.sequence !== 'number') throw new Error('sequence sayı olmalı')
  if (typeof v.workcenterId !== 'string' || v.workcenterId.length === 0) throw new Error('workcenterId boş olmayan metin olmalı')
  if (typeof v.variantId !== 'string' || v.variantId.length === 0) throw new Error('variantId boş olmayan metin olmalı')
  if (typeof v.qtyDone !== 'string') throw new Error('qtyDone metin olmalı')
  if (typeof v.qtyScrap !== 'string') throw new Error('qtyScrap metin olmalı')
  if (v.qualityCheck !== undefined && typeof v.qualityCheck !== 'boolean') throw new Error('qualityCheck mantıksal değer olmalı')
  return {
    workOrderId: v.workOrderId!,
    number: v.number!,
    operationId: v.operationId!,
    sequence: v.sequence!,
    workcenterId: v.workcenterId!,
    variantId: v.variantId!,
    qtyDone: v.qtyDone!,
    qtyScrap: v.qtyScrap!,
    ...(v.qualityCheck !== undefined ? { qualityCheck: v.qualityCheck } : {}),
  }
}
