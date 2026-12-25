/** Ölçüm aletleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readInstrumentInput } from '../../application/instrument.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', serialNo: 'Örnek seri no', location: 'Örnek yeri', intervalDays: 3, calibratedOn: '2026-01-31', certificateNo: 'Örnek sertifika no', responsibleId: 'kayit-1', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readInstrumentInput(r)
  return { value, issues: r.issues }
}

describe('quality · Ölçüm aleti girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'intervalDays']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
