/**
 * Integration event sözleşmesi: quality.supplier-score-updated.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface SupplierScoreUpdatedV1Payload {
  readonly supplierId: string
  readonly period: string
  readonly qtyInspected: string
  readonly qtyRejected: string
}

export const SupplierScoreUpdatedV1 = defineEvent<SupplierScoreUpdatedV1Payload>('quality.supplier-score-updated.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseSupplierScoreUpdatedV1(payload: unknown): SupplierScoreUpdatedV1Payload {
  const v = (payload ?? {}) as Partial<SupplierScoreUpdatedV1Payload>
  if (typeof v.supplierId !== 'string' || v.supplierId.length === 0) throw new Error('supplierId boş olmayan metin olmalı')
  if (typeof v.period !== 'string' || v.period.length === 0) throw new Error('period boş olmayan metin olmalı')
  if (typeof v.qtyInspected !== 'string' || v.qtyInspected.length === 0) throw new Error('qtyInspected boş olmayan metin olmalı')
  if (typeof v.qtyRejected !== 'string' || v.qtyRejected.length === 0) throw new Error('qtyRejected boş olmayan metin olmalı')
  return {
    supplierId: v.supplierId!,
    period: v.period!,
    qtyInspected: v.qtyInspected!,
    qtyRejected: v.qtyRejected!,
  }
}
