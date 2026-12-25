/** Satış tahminleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readForecastInput } from '../../application/forecast.ts'

const VALID = { variantId: 'kayit-1', warehouseId: 'kayit-1', active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readForecastInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · Satış tahmini girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['variantId', 'warehouseId']))
  })
})
