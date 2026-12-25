/** Yasal takip girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readComplianceInput } from '../../application/compliance.ts'

const VALID = { vehicleId: 'kayit-1', type: 'inspection', validFrom: '2026-01-31', validTo: '2026-01-31', policyNo: 'Örnek poliçe no', insurer: 'Örnek sigorta şirketi', amount: '12,5', paidOn: '2026-01-31', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readComplianceInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Yasal takip girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'type', 'validFrom']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, type: 'listede-yok!' }).issues.map((i) => i.path)).toContain('type')
  })
})
