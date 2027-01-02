/** Düzenli işler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readScheduleInput } from '../../application/schedule.ts'

const VALID = { name: 'Örnek ad', orderId: 'kayit-1', mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: true, leadDays: 3, startsOn: '2026-01-31', endsOn: '2026-01-31', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readScheduleInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Düzenli iş girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'orderId', 'leadDays', 'startsOn']))
  })
})
