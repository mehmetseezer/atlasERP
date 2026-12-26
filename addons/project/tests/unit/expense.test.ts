/** Proje masrafları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readExpenseInput } from '../../application/expense.ts'
import { ExpenseMachine } from '../../contracts/index.ts'

const VALID = { projectId: 'kayit-1', spentOn: '2026-01-31', description: 'Örnek açıklama', documentNo: 'Örnek belge no', amount: '12,5', billable: true, markup: '12,5', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readExpenseInput(r)
  return { value, issues: r.issues }
}

describe('project · Proje masrafı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['projectId', 'spentOn', 'description', 'amount']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, markup: '1001' }).issues.map((i) => i.path)).toContain('markup')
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
