/**
 * quality olayı (Modül Kitapçığı 28 iş kuralı 8: tedarikçi red oranı, dönem ve adet bazında
 * quality.supplier-score-updated.v1). quality henüz yazılmadı: beklenen biçim burada tanımlıdır ve
 * quality bu biçimde, dönemin güncel toplamıyla yayımlamalıdır. Uygulama katmanı değişmez.
 */
import { defineEvent } from '@atlas/sdk'
import type { InboundQualityScore } from '../../application/scores.ts'

export interface SupplierScoreUpdatedV1Payload {
  readonly supplierId: string
  /** YYYY-AA */
  readonly period: string
  readonly qtyInspected: string
  readonly qtyRejected: string
}
export const SupplierScoreUpdatedV1 = defineEvent<SupplierScoreUpdatedV1Payload>('quality.supplier-score-updated.v1')

const QTY = /^\d{1,12}(\.\d{1,3})?$/
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

export function toInboundQualityScore(payload: unknown): InboundQualityScore {
  if (typeof payload !== 'object' || payload === null) throw new Error('payload nesne olmalı')
  const v = payload as Record<string, unknown>
  const text = (key: string, pattern?: RegExp) => {
    const value = v[key]
    if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
    if (pattern && !pattern.test(value)) throw new Error(`${key} biçimi geçersiz`)
    return value
  }
  return {
    supplierId: text('supplierId'),
    period: text('period', PERIOD),
    qtyInspected: text('qtyInspected', QTY),
    qtyRejected: text('qtyRejected', QTY),
  }
}
