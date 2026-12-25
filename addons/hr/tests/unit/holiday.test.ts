/** Resmî tatiller girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readHolidayInput } from '../../application/holiday.ts'
import { DefaultHolidays } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', date: '2026-01-31', halfDay: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readHolidayInput(r)
  return { value, issues: r.issues }
}

describe('hr · Resmî tatil girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'date']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultHolidays) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultHolidays.map((s) => s.code)).size).toBe(DefaultHolidays.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
