/** SGK teşvikleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readIncentiveInput } from '../../application/incentive.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', lawNo: 'Örnek kanun numarası (bildirge)', documentType: 'Örnek belge türü (bildirge)', method: 'points', rate: '12,5', base: 'actual', validFrom: '2026-01-31', validTo: '2026-01-31', isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readIncentiveInput(r)
  return { value, issues: r.issues }
}

describe('payroll · SGK teşviki girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'method', 'rate', 'base', 'validFrom']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, rate: '12,5' }).value.rate).toBe('12.5')
    expect(read({ ...VALID, rate: 'abc' }).issues.map((i) => i.path)).toContain('rate')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, method: 'listede-yok!' }).issues.map((i) => i.path)).toContain('method')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, rate: '101' }).issues.map((i) => i.path)).toContain('rate')
  })
})
