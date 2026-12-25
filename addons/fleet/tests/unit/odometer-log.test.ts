/** Km okumaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOdometerLogInput } from '../../application/odometer-log.ts'

const VALID = { vehicleId: 'kayit-1', readOn: '2026-01-31', value: 3, replaced: true, note: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readOdometerLogInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Km okuması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'readOn', 'value']))
  })
})
