/** hr.expense-cancelled.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseExpenseCancelledV1 } from '../../contracts/events/expense-cancelled.v1.ts'

describe('hr.expense-cancelled.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseExpenseCancelledV1({ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31' })).toEqual({ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseExpenseCancelledV1({ ...{ expenseId: 'Örnek x', number: 'Örnek x', employeeId: 'Örnek x', date: '2026-01-31' }, expenseId: undefined })).toThrow()
  })
})
