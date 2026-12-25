/** Kıymet sınıfları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAssetClassInput } from '../../application/asset-class.ts'
import { DefaultClasses } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', defaultLifeMonths: 3, defaultMethod: 'straight', accountRoleSet: 'Örnek muhasebe hesap grubu', isIntangible: true, notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readAssetClassInput(r)
  return { value, issues: r.issues }
}

describe('assets · Kıymet sınıfı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'defaultLifeMonths', 'defaultMethod']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultClasses) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultClasses.map((s) => s.code)).size).toBe(DefaultClasses.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, defaultMethod: 'listede-yok!' }).issues.map((i) => i.path)).toContain('defaultMethod')
  })
})
