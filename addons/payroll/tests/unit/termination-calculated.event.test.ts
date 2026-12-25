/** payroll.termination-calculated.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTerminationCalculatedV1 } from '../../contracts/events/termination-calculated.v1.ts'

describe('payroll.termination-calculated.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTerminationCalculatedV1({ terminationId: 'Örnek Termination id', number: 'Örnek Number', employeeId: 'Örnek Employee id', lastDay: '2026-01-31', severance: '12.5', noticePay: '12.5', leavePay: '12.5', net: '12.5' })).toEqual({ terminationId: 'Örnek Termination id', number: 'Örnek Number', employeeId: 'Örnek Employee id', lastDay: '2026-01-31', severance: '12.5', noticePay: '12.5', leavePay: '12.5', net: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTerminationCalculatedV1({ ...{ terminationId: 'Örnek Termination id', number: 'Örnek Number', employeeId: 'Örnek Employee id', lastDay: '2026-01-31', severance: '12.5', noticePay: '12.5', leavePay: '12.5', net: '12.5' }, terminationId: undefined })).toThrow()
  })
})
