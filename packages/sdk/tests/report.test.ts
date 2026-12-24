import { describe, expect, it } from 'vitest'
import { sumDecimals, summarize } from '../src/report.ts'

describe('rapor hesabı', () => {
  it('ondalıkları kayan nokta hatası olmadan toplar', () => {
    expect(sumDecimals(['0.1', '0.2'])).toBe('0.3')
    expect(sumDecimals(['9999999999999.9999', '0.0001'])).toBe('10000000000000')
    expect(sumDecimals(['-1.5', 1, null, undefined, ''])).toBe('-0.5')
    expect(sumDecimals([])).toBe('0')
    expect(() => sumDecimals(['1,5'])).toThrow(RangeError)
  })

  it('gruplar ve genel toplam aynı kayıtları sayar', () => {
    const rows = [
      { city: 'Ankara', amount: '10.50' },
      { city: '', amount: null },
      { city: 'Ankara', amount: '2.25' },
    ]
    const r = summarize(rows, { group: (x) => x.city, totals: { amount: (x) => x.amount } })
    expect(r.groups).toEqual([
      { key: 'Ankara', count: 2, totals: { amount: '12.75' } },
      { key: '', count: 1, totals: { amount: '0' } },
    ])
    expect(r.total).toEqual({ count: 3, totals: { amount: '12.75' } })
    expect(summarize(rows, { totals: {} }).groups).toEqual([])
  })
})
