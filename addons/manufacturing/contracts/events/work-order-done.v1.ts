/**
 * Integration event sözleşmesi: manufacturing.work-order-done.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface WorkOrderDoneV1Payload {
  readonly workOrderId: string
  readonly number: string
  readonly variantId: string
  readonly qtyPlanned: string
  readonly qtyProduced?: string
  readonly qtyScrapped?: string
  readonly warehouseId: string
}

export const WorkOrderDoneV1 = defineEvent<WorkOrderDoneV1Payload>('manufacturing.work-order-done.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseWorkOrderDoneV1(payload: unknown): WorkOrderDoneV1Payload {
  const v = (payload ?? {}) as Partial<WorkOrderDoneV1Payload>
  if (typeof v.workOrderId !== 'string' || v.workOrderId.length === 0) throw new Error('workOrderId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (typeof v.variantId !== 'string' || v.variantId.length === 0) throw new Error('variantId boş olmayan metin olmalı')
  if (typeof v.qtyPlanned !== 'string') throw new Error('qtyPlanned metin olmalı')
  if (v.qtyProduced !== undefined && typeof v.qtyProduced !== 'string') throw new Error('qtyProduced metin olmalı')
  if (v.qtyScrapped !== undefined && typeof v.qtyScrapped !== 'string') throw new Error('qtyScrapped metin olmalı')
  if (typeof v.warehouseId !== 'string' || v.warehouseId.length === 0) throw new Error('warehouseId boş olmayan metin olmalı')
  return {
    workOrderId: v.workOrderId!,
    number: v.number!,
    variantId: v.variantId!,
    qtyPlanned: v.qtyPlanned!,
    ...(v.qtyProduced !== undefined ? { qtyProduced: v.qtyProduced } : {}),
    ...(v.qtyScrapped !== undefined ? { qtyScrapped: v.qtyScrapped } : {}),
    warehouseId: v.warehouseId!,
  }
}
