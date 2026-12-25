/**
 * Integration event sözleşmesi: quality.inspection-failed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface InspectionFailedV1Payload {
  readonly inspectionId: string
  readonly number: string
  readonly variantId: string
  readonly supplierId?: string
  readonly sourceType?: string
  readonly sourceId?: string
  readonly qtyAccepted?: string
  readonly qtyRejected?: string
}

export const InspectionFailedV1 = defineEvent<InspectionFailedV1Payload>('quality.inspection-failed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseInspectionFailedV1(payload: unknown): InspectionFailedV1Payload {
  const v = (payload ?? {}) as Partial<InspectionFailedV1Payload>
  if (typeof v.inspectionId !== 'string' || v.inspectionId.length === 0) throw new Error('inspectionId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (typeof v.variantId !== 'string' || v.variantId.length === 0) throw new Error('variantId boş olmayan metin olmalı')
  if (v.supplierId !== undefined && typeof v.supplierId !== 'string') throw new Error('supplierId metin olmalı')
  if (v.sourceType !== undefined && typeof v.sourceType !== 'string') throw new Error('sourceType metin olmalı')
  if (v.sourceId !== undefined && typeof v.sourceId !== 'string') throw new Error('sourceId metin olmalı')
  if (v.qtyAccepted !== undefined && typeof v.qtyAccepted !== 'string') throw new Error('qtyAccepted metin olmalı')
  if (v.qtyRejected !== undefined && typeof v.qtyRejected !== 'string') throw new Error('qtyRejected metin olmalı')
  return {
    inspectionId: v.inspectionId!,
    number: v.number!,
    variantId: v.variantId!,
    ...(v.supplierId !== undefined ? { supplierId: v.supplierId } : {}),
    ...(v.sourceType !== undefined ? { sourceType: v.sourceType } : {}),
    ...(v.sourceId !== undefined ? { sourceId: v.sourceId } : {}),
    ...(v.qtyAccepted !== undefined ? { qtyAccepted: v.qtyAccepted } : {}),
    ...(v.qtyRejected !== undefined ? { qtyRejected: v.qtyRejected } : {}),
  }
}
