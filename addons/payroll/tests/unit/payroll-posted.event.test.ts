/** payroll.payroll-posted.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parsePayrollPostedV1 } from '../../contracts/events/payroll-posted.v1.ts'

describe('payroll.payroll-posted.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parsePayrollPostedV1({ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month' })).toEqual({ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parsePayrollPostedV1({ ...{ periodId: 'Örnek Period id', number: 'Örnek Number', month: 'Örnek Month' }, periodId: undefined })).toThrow()
  })
})
