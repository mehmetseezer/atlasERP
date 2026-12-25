/**
 * Integration event sözleşmesi: payroll.payroll-reversed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface PayrollReversedV1Payload {
  readonly periodId: string
  readonly number: string
  readonly month: string
  /** Kesinleşen bordronun muhasebe tarihi; ters kayıt aynı aya yazılır */
  readonly date?: string
  readonly reason: string
}

export const PayrollReversedV1 = defineEvent<PayrollReversedV1Payload>('payroll.payroll-reversed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parsePayrollReversedV1(payload: unknown): PayrollReversedV1Payload {
  const v = (payload ?? {}) as Partial<PayrollReversedV1Payload>
  if (typeof v.periodId !== 'string' || v.periodId.length === 0) throw new Error('periodId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.month !== 'string' || v.month.length === 0) throw new Error('month boş olmayan metin olmalı')
  if (typeof v.reason !== 'string' || v.reason.length === 0) throw new Error('reason boş olmayan metin olmalı')
  if (v.date !== undefined && (typeof v.date !== 'string' || v.date.length === 0)) throw new Error('date boş olmayan metin olmalı')
  return {
    periodId: v.periodId!,
    number: v.number!,
    month: v.month!,
    ...(v.date ? { date: v.date } : {}),
    reason: v.reason!,
  }
}
