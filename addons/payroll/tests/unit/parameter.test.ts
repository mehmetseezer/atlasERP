/** Yasal parametreler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readParameterInput } from '../../application/parameter.ts'

const VALID = { name: 'asgari_ucret_brut', validFrom: '2026-01-31', validTo: '2026-01-31', value: 'Örnek değer', source: 'Örnek dayanak' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readParameterInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Yasal parametre girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'validFrom', 'value']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, name: 'listede-yok!' }).issues.map((i) => i.path)).toContain('name')
  })
})
