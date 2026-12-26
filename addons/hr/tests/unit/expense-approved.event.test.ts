/** hr.expense-approved.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseExpenseApprovedV1 } from '../../contracts/events/expense-approved.v1.ts'

describe('hr.expense-approved.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseExpenseApprovedV1({ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31', costCenter: '', amount: 'Örnek x', taxAmount: 'Örnek x' })).toEqual({ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31', costCenter: '', amount: 'Örnek x', taxAmount: 'Örnek x' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseExpenseApprovedV1({ ...{ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31', costCenter: '', amount: 'Örnek x', taxAmount: 'Örnek x' }, expenseId: undefined })).toThrow()
  })
})
