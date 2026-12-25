/** hr.leave-cancelled.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseLeaveCancelledV1 } from '../../contracts/events/leave-cancelled.v1.ts'

describe('hr.leave-cancelled.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseLeaveCancelledV1({ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5' })).toEqual({ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseLeaveCancelledV1({ ...{ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5' }, leaveRequestId: undefined })).toThrow()
  })
})
