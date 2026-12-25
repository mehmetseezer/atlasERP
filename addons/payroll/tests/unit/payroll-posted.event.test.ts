/** payroll.payroll-posted.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parsePayrollPostedV1 } from '../../contracts/events/payroll-posted.v1.ts'

const costCenter = {
  costCenter: 'Üretim', employees: 2, gross: '66060', sgkEmployee: '9248.4', unemploymentEmployee: '660.6', incomeTax: '0', stampTax: '0',
  deductions: '0', payable: '56151', sgkEmployer: '14368.05', unemploymentEmployer: '1321.2', incentive: '0', employerCost: '81749.25',
}
const payload = { periodId: 'Örnek Period id', number: 'Örnek Number', month: '2026-01', date: '2026-01-31', costCenters: [costCenter] }

describe('payroll.payroll-posted.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parsePayrollPostedV1(payload)).toEqual(payload)
  })

  it('eksik zorunlu alanı reddeder', () => {
    for (const key of Object.keys(payload)) expect(() => parsePayrollPostedV1({ ...payload, [key]: undefined }), key).toThrow(key)
  })

  it('masraf merkezinin eksik tutarını reddeder', () => {
    expect(() => parsePayrollPostedV1({ ...payload, costCenters: [{ ...costCenter, stampTax: undefined }] })).toThrow(/stampTax/)
  })

  it('kesinti dökümü isteğe bağlıdır; tanınmayan karşılığı reddeder', () => {
    const withLines = (account: string) => ({ ...payload, costCenters: [{ ...costCenter, deductionLines: [{ account, amount: '10.00' }] }] })
    expect(parsePayrollPostedV1(withLines('advance'))).toEqual(withLines('advance'))
    expect(() => parsePayrollPostedV1(withLines('maas'))).toThrow(/deductionLines/)
  })
})
