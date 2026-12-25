/** hr.employee-updated.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseEmployeeUpdatedV1 } from '../../contracts/events/employee-updated.v1.ts'

describe('hr.employee-updated.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseEmployeeUpdatedV1({ employeeId: 'Örnek Personel', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', managerId: 'Örnek Yönetici' })).toEqual({ employeeId: 'Örnek Personel', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', managerId: 'Örnek Yönetici' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseEmployeeUpdatedV1({ ...{ employeeId: 'Örnek Personel', departmentId: 'Örnek Departman', positionId: 'Örnek Pozisyon', managerId: 'Örnek Yönetici' }, employeeId: undefined })).toThrow()
  })
})
