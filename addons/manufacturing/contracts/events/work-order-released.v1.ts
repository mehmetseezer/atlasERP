/**
 * Integration event sözleşmesi: manufacturing.work-order-released.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface WorkOrderReleasedV1Payload {
  readonly workOrderId: string
  readonly number: string
  readonly variantId: string
  readonly qtyPlanned: string
  readonly warehouseId: string
}

export const WorkOrderReleasedV1 = defineEvent<WorkOrderReleasedV1Payload>('manufacturing.work-order-released.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseWorkOrderReleasedV1(payload: unknown): WorkOrderReleasedV1Payload {
  const v = (payload ?? {}) as Partial<WorkOrderReleasedV1Payload>
  if (typeof v.workOrderId !== 'string' || v.workOrderId.length === 0) throw new Error('workOrderId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (typeof v.variantId !== 'string' || v.variantId.length === 0) throw new Error('variantId boş olmayan metin olmalı')
  if (typeof v.qtyPlanned !== 'string') throw new Error('qtyPlanned metin olmalı')
  if (typeof v.warehouseId !== 'string' || v.warehouseId.length === 0) throw new Error('warehouseId boş olmayan metin olmalı')
  return {
    workOrderId: v.workOrderId!,
    number: v.number!,
    variantId: v.variantId!,
    qtyPlanned: v.qtyPlanned!,
    warehouseId: v.warehouseId!,
  }
}
