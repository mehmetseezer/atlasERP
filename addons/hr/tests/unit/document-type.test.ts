/** Belge türleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDocumentTypeInput } from '../../application/document-type.ts'
import { DefaultDocumentTypes } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek belge türü', requirement: 'all', validityMonths: 3, active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDocumentTypeInput(r)
  return { value, issues: r.issues }
}

describe('hr · Belge türü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'requirement']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultDocumentTypes) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultDocumentTypes.map((s) => s.code)).size).toBe(DefaultDocumentTypes.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, requirement: 'listede-yok!' }).issues.map((i) => i.path)).toContain('requirement')
  })
})
