/**
 * Integration event sözleşmesi: payroll.payroll-posted.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface PayrollPostedV1Payload {
  readonly periodId: string
  readonly number: string
  readonly month: string
}

export const PayrollPostedV1 = defineEvent<PayrollPostedV1Payload>('payroll.payroll-posted.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parsePayrollPostedV1(payload: unknown): PayrollPostedV1Payload {
  const v = (payload ?? {}) as Partial<PayrollPostedV1Payload>
  if (typeof v.periodId !== 'string' || v.periodId.length === 0) throw new Error('periodId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.month !== 'string' || v.month.length === 0) throw new Error('month boş olmayan metin olmalı')
  return {
    periodId: v.periodId!,
    number: v.number!,
    month: v.month!,
  }
}
