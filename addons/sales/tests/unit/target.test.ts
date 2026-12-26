/** Satış hedefleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTargetInput } from '../../application/target.ts'

const VALID = { scope: 'team', teamId: 'kayit-1', userId: 'kayit-1', year: 2000, annualRevenue: '12,5', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTargetInput(r)
  return { value, issues: r.issues }
}

describe('sales · Satış hedefi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['scope', 'year']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, annualRevenue: '12,5' }).value.annualRevenue).toBe('12.5')
    expect(read({ ...VALID, annualRevenue: 'abc' }).issues.map((i) => i.path)).toContain('annualRevenue')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, scope: 'listede-yok!' }).issues.map((i) => i.path)).toContain('scope')
  })
})
