/** İstihdam dönemleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readEmploymentInput } from '../../application/employment.ts'
import { EmploymentMachine } from '../../contracts/index.ts'

const VALID = { employeeId: 'kayit-1', startDate: '2026-01-31', departmentId: 'kayit-1', positionId: 'kayit-1', managerId: 'kayit-1', contractType: 'indefinite', workType: 'full', probationEnd: '2026-01-31', sgkWorkplace: 'Örnek sGK işyeri sicil no', sgkNo: 'Örnek sGK sicil no', endDate: '2026-01-31', terminationCodeId: 'kayit-1', terminationReason: 'Örnek çıkış açıklaması' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readEmploymentInput(r)
  return { value, issues: r.issues }
}

describe('hr · İstihdam dönemi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'startDate', 'departmentId', 'positionId', 'contractType', 'workType']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, contractType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('contractType')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = EmploymentMachine.states.map((s) => s.id) as string[]
    expect(EmploymentMachine.initial).toBe(ids[0])
    for (const t of EmploymentMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
