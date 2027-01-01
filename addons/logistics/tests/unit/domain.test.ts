import { describe, expect, it } from 'vitest'
import { normalizePlate } from '../../domain/plate.ts'
import { exceedsLimit, tripResult } from '../../domain/profit.ts'
import { documentCheck, latest } from '../../domain/readiness.ts'

describe('sefer kârı', () => {
  it('maliyet satış tutarı oranında bölünür ve kuruşu kuruşuna tutar', () => {
    const r = tripResult(['10000', '5000', '5000'], '14000', '0.01')
    expect(r).toMatchObject({ revenue: '20000.00', cost: '14000.01', profit: '5999.99' })
    expect(r.shares.reduce((sum, s) => sum + Math.round(Number(s.cost) * 100), 0)).toBe(1400001)
    expect(r.shares[1]).toEqual({ cost: '3500.00', profit: '1500.00' })
  })
  it('hiçbir işin fiyatı yoksa eşit bölünür; iş yoksa pay yoktur', () => {
    expect(tripResult([null, null], '1000', null)).toMatchObject({ profit: '-1000.00', shares: [{ cost: '500.00' }, { cost: '500.00' }] })
    expect(tripResult([], '1000', null).shares).toEqual([])
  })
  it('tevkifat sınırı KDV dahil tutara bakar', () => {
    expect(exceedsLimit('12500', 20, '15000')).toBe(false)
    expect(exceedsLimit('12500.01', 20, '15000')).toBe(true)
    expect(exceedsLimit('1', 20, null)).toBe(true)
  })
})

describe('belge denetimi', () => {
  const on = (validTo: string | null) => documentCheck('Muayene', { validTo }, '2026-12-01').state
  it('bitiş günü hâlâ geçerlidir; 30 gün kala uyarır', () => {
    expect([on('2026-11-30'), on('2026-12-01'), on('2026-12-31'), on('2027-01-01'), on(null)]).toEqual(['expired', 'soon', 'soon', 'ok', 'ok'])
    expect(documentCheck('Muayene', undefined, '2026-12-01').state).toBe('missing')
  })
  it('en geç biten belge geçerlidir; süresiz belge hepsinden sonradır', () => {
    expect(latest([{ validTo: '2026-01-01' }, { validTo: '2027-01-01' }])?.validTo).toBe('2027-01-01')
    expect(latest([{ validTo: null }, { validTo: '2027-01-01' }])?.validTo).toBeNull()
    expect(latest([])).toBeUndefined()
  })
})

it('plaka boşluksuz ve büyük harfle saklanır', () => {
  expect(normalizePlate(' 34 abc 123 ')).toBe('34ABC123')
  expect(normalizePlate(' - ')).toBe('')
})
