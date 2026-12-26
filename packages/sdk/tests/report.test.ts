import { describe, expect, it } from 'vitest'
import { addDecimals, multiplyDecimals, subtractDecimals, sumDecimals, summarize } from '../src/report.ts'

describe('rapor hesabı', () => {
  it('ondalıkları kayan nokta hatası olmadan toplar', () => {
    expect(sumDecimals(['0.1', '0.2'])).toBe('0.3')
    expect(sumDecimals(['9999999999999.9999', '0.0001'])).toBe('10000000000000')
    expect(sumDecimals(['-1.5', 1, null, undefined, ''])).toBe('-0.5')
    expect(sumDecimals([])).toBe('0')
    expect(() => sumDecimals(['1,5'])).toThrow(RangeError)
  })

  it('iki alanı toplar ve çıkarır; boş değer boş kalır', () => {
    expect(addDecimals('0.1', '0.2')).toBe('0.3')
    expect(subtractDecimals('10', '2.5')).toBe('7.5')
    expect(subtractDecimals('0', '0.1')).toBe('-0.1')
    expect(subtractDecimals('5', null)).toBeNull()
    expect(addDecimals('', '5')).toBeNull()
  })

  it('iki alanı kayıpsız çarpar; yüzdede sonuç yüze bölünür, boş değer boş kalır', () => {
    expect(multiplyDecimals('12.5', 2)).toBe('25')
    expect(multiplyDecimals('100000.10', 35, { percent: true })).toBe('35000.035')
    expect(multiplyDecimals('9999999999999.9999', '0.0001')).toBe('999999999.99999999')
    expect(multiplyDecimals('-3', '0.5')).toBe('-1.5')
    expect(multiplyDecimals(null, 10)).toBeNull()
    expect(multiplyDecimals('10', '')).toBeNull()
    expect(() => multiplyDecimals('1,5', 1)).toThrow(RangeError)
    expect(sumDecimals([multiplyDecimals('0.0001', '33.3333', { percent: true }), '1'])).toBe('1.0000333333')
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
