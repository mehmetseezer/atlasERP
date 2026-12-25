/** Puantajlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTimesheetInput } from '../../application/timesheet.ts'

const VALID = { periodId: 'kayit-1', employeeId: 'kayit-1', employedDays: 3, workedDays: 3, weekendDays: 3, holidayDays: 3, paidLeaveDays: 3, unpaidLeaveDays: 3, sickDays: 3, missingDayCode: '01', overtimeHours: '12,5', excessHours: '12,5', holidayWorkDays: '12,5', note: 'Örnek düzeltme gerekçesi' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTimesheetInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Puantaj girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['periodId', 'employeeId', 'employedDays']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, overtimeHours: '12,5' }).value.overtimeHours).toBe('12.5')
    expect(read({ ...VALID, overtimeHours: 'abc' }).issues.map((i) => i.path)).toContain('overtimeHours')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, missingDayCode: 'listede-yok!' }).issues.map((i) => i.path)).toContain('missingDayCode')
  })
})
