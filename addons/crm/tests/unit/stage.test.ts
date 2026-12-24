/** Aşamalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readStageInput } from '../../application/stage.ts'
import { DefaultStages } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', sequence: 3, probability: 3, requiresRevenue: true, requiresClose: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readStageInput(r)
  return { value, issues: r.issues }
}

describe('crm · Aşama girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'sequence', 'probability']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultStages) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultStages.map((s) => s.code)).size).toBe(DefaultStages.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
