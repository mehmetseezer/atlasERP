/**
 * Integration event sözleşmesi: hr.expense-cancelled.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ExpenseCancelledV1Payload {
  readonly expenseId: string
  readonly number: string
  readonly employeeId: string
  /** Kararın günü, YYYY-AA-GG */
  readonly date: string
}

export const ExpenseCancelledV1 = defineEvent<ExpenseCancelledV1Payload>('hr.expense-cancelled.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseExpenseCancelledV1(payload: unknown): ExpenseCancelledV1Payload {
  const v = (payload ?? {}) as Partial<ExpenseCancelledV1Payload>
  if (typeof v.expenseId !== 'string' || v.expenseId.length === 0) throw new Error('expenseId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.date !== 'string' || v.date.length === 0) throw new Error('date boş olmayan metin olmalı')
  return {
    expenseId: v.expenseId!,
    number: v.number!,
    employeeId: v.employeeId!,
    date: v.date!,
  }
}
