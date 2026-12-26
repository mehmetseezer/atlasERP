/** Vardiya saatleri ve masraf satırı kuralları. */
import { describe, expect, it } from 'vitest'
import { expenseLineIssues, overLimit } from '../../domain/expense.ts'
import { overlaps, spanMinutes, weekdayOf, workHours } from '../../domain/shift.ts'

describe('vardiya', () => {
  it('gece yarısını aşan vardiyanın süresi ertesi günden sayılır, mola düşülür', () => {
    expect(spanMinutes({ startTime: '22:00', endTime: '06:00' })).toBe(480)
    expect(workHours({ startTime: '22:00', endTime: '06:00', breakMinutes: 30 })).toBe('7,5')
  })
  it('hafta pazartesiyle başlar', () => {
    expect(weekdayOf('2026-12-21')).toBe(0)
    expect(weekdayOf('2026-12-27')).toBe(6)
  })
  it('süresiz atama sonraki her günle çakışır, biten atamanın ertesi günü boştur', () => {
    expect(overlaps({ from: '2026-01-01', to: null }, { from: '2030-01-01', to: '2030-01-02' })).toBe(true)
    expect(overlaps({ from: '2026-01-01', to: '2026-01-31' }, { from: '2026-02-01', to: null })).toBe(false)
  })
})

describe('masraf satırları', () => {
  const line = (over: object = {}) => ({ spentOn: '2026-01-10', categoryId: 'yemek', amount: '100', ...over })
  const paths = (over: object) => expenseLineIssues([line(over)], '2026-01-15').map((i) => i.path)
  it('sıfır tutar, tutardan büyük KDV, gelecek tarih ve kuruş altı kabul edilmez', () => {
    expect(paths({ taxAmount: '10' })).toEqual([])
    expect(paths({ amount: '0' })).toEqual(['lines.0.amount'])
    expect(paths({ taxAmount: '100.01' })).toEqual(['lines.0.taxAmount'])
    expect(paths({ spentOn: '2026-01-16' })).toEqual(['lines.0.spentOn'])
    expect(paths({ amount: '10.005' })).toEqual(['lines.0.amount'])
  })
  it('günlük üst sınır aynı gün ve türün toplamına bakar', () => {
    const lines = [line({ amount: '300' }), line({ amount: '250.50' }), line({ amount: '400', spentOn: '2026-01-11' })]
    expect(overLimit(lines, () => '500')).toEqual([{ categoryId: 'yemek', spentOn: '2026-01-10', total: '550.50', limit: '500.00' }])
    expect(overLimit(lines, () => null)).toEqual([])
  })
})
