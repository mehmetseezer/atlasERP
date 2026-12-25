/** İzin türleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readLeaveTypeInput } from '../../application/leave-type.ts'
import { DefaultLeaveTypes } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', isPaid: true, affectsAnnual: true, requiresDocument: true, calendarDays: true, maxDays: 3, isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readLeaveTypeInput(r)
  return { value, issues: r.issues }
}

describe('hr · İzin türü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultLeaveTypes) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultLeaveTypes.map((s) => s.code)).size).toBe(DefaultLeaveTypes.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
