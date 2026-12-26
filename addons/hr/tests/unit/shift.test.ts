/** Vardiyalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readShiftInput } from '../../application/shift.ts'
import { DefaultShifts } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek vardiya adı', startTime: '08:30', endTime: '17:00', breakMinutes: 3, monday: true, tuesday: true, wednesday: true, thursday: true, friday: true, saturday: true, sunday: true, active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readShiftInput(r)
  return { value, issues: r.issues }
}

describe('hr · Vardiya girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'startTime', 'endTime', 'breakMinutes']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultShifts) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultShifts.map((s) => s.code)).size).toBe(DefaultShifts.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
