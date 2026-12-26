/** Masraf talepleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readExpenseInput } from '../../application/expense.ts'
import { ExpenseMachine } from '../../contracts/index.ts'

const VALID = { employeeId: 'kayit-1', subject: 'Örnek konu', notes: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readExpenseInput(r)
  return { value, issues: r.issues }
}

describe('hr · Masraf talebi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'subject']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ExpenseMachine.states.map((s) => s.id) as string[]
    expect(ExpenseMachine.initial).toBe(ids[0])
    for (const t of ExpenseMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
