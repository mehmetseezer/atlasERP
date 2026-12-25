/** payroll.payroll-reversed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parsePayrollReversedV1 } from '../../contracts/events/payroll-reversed.v1.ts'

describe('payroll.payroll-reversed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parsePayrollReversedV1({ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month', reason: 'Örnek Reason' })).toEqual({ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month', reason: 'Örnek Reason' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parsePayrollReversedV1({ ...{ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month', reason: 'Örnek Reason' }, periodId: undefined })).toThrow()
  })
})
