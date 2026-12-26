/**
 * Integration event sözleşmesi: hr.expense-approved.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ExpenseApprovedV1Payload {
  readonly expenseId: string
  readonly number: string
  readonly employeeId: string
  /** Kararın günü, YYYY-AA-GG */
  readonly date: string
  /** Personelin departmanının masraf merkezi; yoksa boş */
  readonly costCenter: string
  readonly amount: string
  readonly taxAmount: string
}

export const ExpenseApprovedV1 = defineEvent<ExpenseApprovedV1Payload>('hr.expense-approved.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseExpenseApprovedV1(payload: unknown): ExpenseApprovedV1Payload {
  const v = (payload ?? {}) as Partial<ExpenseApprovedV1Payload>
  if (typeof v.expenseId !== 'string' || v.expenseId.length === 0) throw new Error('expenseId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.amount !== 'string' || v.amount.length === 0) throw new Error('amount boş olmayan metin olmalı')
  if (typeof v.taxAmount !== 'string' || v.taxAmount.length === 0) throw new Error('taxAmount boş olmayan metin olmalı')
  if (typeof v.date !== 'string' || v.date.length === 0) throw new Error('date boş olmayan metin olmalı')
  if (typeof v.costCenter !== 'string') throw new Error('costCenter metin olmalı')
  return {
    expenseId: v.expenseId!,
    number: v.number!,
    employeeId: v.employeeId!,
    date: v.date!,
    costCenter: v.costCenter!,
    amount: v.amount!,
    taxAmount: v.taxAmount!,
  }
}
