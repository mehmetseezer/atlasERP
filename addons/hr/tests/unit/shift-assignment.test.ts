/** Vardiya atamaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readShiftAssignmentInput } from '../../application/shift-assignment.ts'

const VALID = { employeeId: 'kayit-1', shiftId: 'kayit-1', startDate: '2026-01-31', endDate: '2026-01-31', plannedByUserId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readShiftAssignmentInput(r)
  return { value, issues: r.issues }
}

describe('hr · Vardiya ataması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'shiftId', 'startDate']))
  })
})
