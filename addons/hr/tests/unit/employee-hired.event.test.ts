/** hr.employee-hired.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseEmployeeHiredV1 } from '../../contracts/events/employee-hired.v1.ts'

describe('hr.employee-hired.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseEmployeeHiredV1({ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', startDate: '2026-01-31' })).toEqual({ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', startDate: '2026-01-31' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseEmployeeHiredV1({ ...{ employeeId: 'Örnek Personel', employmentId: 'Örnek İstihdam', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', startDate: '2026-01-31' }, employeeId: undefined })).toThrow()
  })
})
