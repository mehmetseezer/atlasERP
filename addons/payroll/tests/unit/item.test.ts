/** Ödeme ve kesinti türleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readItemInput } from '../../application/item.ts'
import { DefaultItems } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', kind: 'earning', sgkSubject: true, gvSubject: true, dvSubject: true, isMeal: true, taxRelief: 'union', accountRole: 'Örnek muhasebe rolü', isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readItemInput(r)
  return { value, issues: r.issues }
}

describe('payroll · Ödeme ve kesinti türü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'kind']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultItems) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultItems.map((s) => s.code)).size).toBe(DefaultItems.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })
})
