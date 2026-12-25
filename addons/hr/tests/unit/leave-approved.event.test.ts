/** hr.leave-approved.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseLeaveApprovedV1 } from '../../contracts/events/leave-approved.v1.ts'

describe('hr.leave-approved.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseLeaveApprovedV1({ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5', documentNo: 'Örnek Belge no' })).toEqual({ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5', documentNo: 'Örnek Belge no' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseLeaveApprovedV1({ ...{ leaveRequestId: 'Örnek Talep', employeeId: 'Örnek Personel', leaveTypeCode: 'Örnek İzin türü', isPaid: true, startDate: '2026-01-31', endDate: '2026-01-31', days: '12.5', documentNo: 'Örnek Belge no' }, leaveRequestId: undefined })).toThrow()
  })
})
