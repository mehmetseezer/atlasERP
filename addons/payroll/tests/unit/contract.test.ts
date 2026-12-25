/** Ücret tanımları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readContractInput } from '../../application/contract.ts'

const VALID = { employeeId: 'kayit-1', validFrom: '2026-01-31', isMinimumWage: true, wageType: 'gross', wagePeriod: 'monthly', amount: '12,5', sgkStatus: 'normal', incentiveId: 'kayit-1', disabilityDegree: '1', besRate: '12,5', openingTaxBase: '12,5', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readContractInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Ücret tanımı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'validFrom', 'wageType', 'wagePeriod', 'sgkStatus']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, wageType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('wageType')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, besRate: '101' }).issues.map((i) => i.path)).toContain('besRate')
  })
})
