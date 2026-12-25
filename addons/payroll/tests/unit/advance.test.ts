/** Avanslar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAdvanceInput } from '../../application/advance.ts'

const VALID = { employeeId: 'kayit-1', paidOn: '2026-01-31', amount: '12,5', installments: 3, notes: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readAdvanceInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Avans girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'paidOn', 'amount', 'installments']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })
})
