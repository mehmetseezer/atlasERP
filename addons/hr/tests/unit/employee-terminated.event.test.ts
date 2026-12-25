/** hr.employee-terminated.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseEmployeeTerminatedV1 } from '../../contracts/events/employee-terminated.v1.ts'

describe('hr.employee-terminated.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseEmployeeTerminatedV1({ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', terminationCode: 'Örnek Çıkış kodu', lastDay: '2026-01-31', remainingLeaveDays: '12.5' })).toEqual({ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', terminationCode: 'Örnek Çıkış kodu', lastDay: '2026-01-31', remainingLeaveDays: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseEmployeeTerminatedV1({ ...{ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', terminationCode: 'Örnek Çıkış kodu', lastDay: '2026-01-31', remainingLeaveDays: '12.5' }, employeeId: undefined })).toThrow()
  })
})
