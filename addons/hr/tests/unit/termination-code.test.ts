/** Çıkış nedenleri (SGK) girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTerminationCodeInput } from '../../application/termination-code.ts'
import { DefaultTerminationCodes } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek açıklama', isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTerminationCodeInput(r)
  return { value, issues: r.issues }
}

describe('hr · Çıkış nedeni girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultTerminationCodes) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultTerminationCodes.map((s) => s.code)).size).toBe(DefaultTerminationCodes.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
