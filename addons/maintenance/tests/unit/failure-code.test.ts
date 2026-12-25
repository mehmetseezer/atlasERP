/** Arıza kodları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readFailureCodeInput } from '../../application/failure-code.ts'
import { DefaultFailureCodes } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', category: 'mechanical', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readFailureCodeInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Arıza kodu girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'category']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultFailureCodes) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultFailureCodes.map((s) => s.code)).size).toBe(DefaultFailureCodes.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, category: 'listede-yok!' }).issues.map((i) => i.path)).toContain('category')
  })
})
