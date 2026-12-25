/** Kıdem ve ihbar hesabı girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTerminationInput } from '../../application/termination.ts'
import { TerminationMachine } from '../../contracts/index.ts'

const VALID = { employeeId: 'kayit-1', hiredOn: '2026-01-31', lastDay: '2026-01-31', monthlyWage: '12,5', benefits: '12,5', severanceDue: true, noticeDue: true, unusedLeaveDays: '12,5', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTerminationInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Çıkış hesabı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'hiredOn', 'lastDay']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, monthlyWage: '12,5' }).value.monthlyWage).toBe('12.5')
    expect(read({ ...VALID, monthlyWage: 'abc' }).issues.map((i) => i.path)).toContain('monthlyWage')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = TerminationMachine.states.map((s) => s.id) as string[]
    expect(TerminationMachine.initial).toBe(ids[0])
    for (const t of TerminationMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
