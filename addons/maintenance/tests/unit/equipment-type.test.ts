/** Ekipman türleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readEquipmentTypeInput } from '../../application/equipment-type.ts'
import { DefaultEquipmentTypes } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readEquipmentTypeInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Ekipman türü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultEquipmentTypes) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultEquipmentTypes.map((s) => s.code)).size).toBe(DefaultEquipmentTypes.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
