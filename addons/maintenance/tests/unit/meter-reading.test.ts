/** Sayaç okumaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMeterReadingInput } from '../../application/meter-reading.ts'

const VALID = { meterId: 'kayit-1', readOn: '2026-01-31', value: '12,5', replaced: true, note: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMeterReadingInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Sayaç okuması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['meterId', 'readOn', 'value']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, value: '12,5' }).value.value).toBe('12.5')
    expect(read({ ...VALID, value: 'abc' }).issues.map((i) => i.path)).toContain('value')
  })
})
