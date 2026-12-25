/** Vardiyalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readShiftInput } from '../../application/shift.ts'

const VALID = { registerId: 'kayit-1', storeId: 'kayit-1', cashierId: 'kayit-1', openingCash: '12,5', note: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readShiftInput(r)
  return { value, issues: r.issues }
}

describe('pos · Vardiya girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['registerId', 'storeId', 'cashierId', 'openingCash']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, openingCash: '12,5' }).value.openingCash).toBe('12.5')
    expect(read({ ...VALID, openingCash: 'abc' }).issues.map((i) => i.path)).toContain('openingCash')
  })
})
