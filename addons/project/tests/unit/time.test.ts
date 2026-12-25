/** Zaman ve fatura hesabı. */
import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { amountOf, sumMoney, timeLines, usedPercent, type TimeEntry } from '../../domain/billing.ts'
import { addDays, fitsUnit, hours, hoursText, isDate, mondayOf, sumHours, weekDays } from '../../domain/time.ts'

const entry = (id: string, over: Partial<TimeEntry> = {}): TimeEntry => ({ id, userId: 'u1', taskId: 't1', workDate: '2026-03-02', hours: '1', rate: '1500', ...over })

describe('project · zaman hesabı', () => {
  it('hafta pazartesi başlar; pazar önceki haftadadır', () => {
    expect(mondayOf('2026-03-08')).toBe('2026-03-02')
    expect(mondayOf('2026-03-02')).toBe('2026-03-02')
    expect(weekDays('2026-02-23')).toEqual(['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01'])
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('takvimde olmayan günü reddeder', () => {
    expect(isDate('2028-02-29')).toBe(true)
    for (const bad of ['2026-02-29', '2026-2-1', '', 'abc']) expect(isDate(bad), bad).toBe(false)
  })

  it('süreyi kayıpsız toplar ve sade yazar', () => {
    expect(hoursText(sumHours(['0.1', '0.2']))).toBe('0.3')
    expect(['10', '100', '0', '1.50', '7.25'].map((v) => hoursText(hours(v)))).toEqual(['10', '100', '0', '1.5', '7.25'])
  })

  it('kayıt birimi: 15, 30 ve 60 dakikanın katları', () => {
    expect(fitsUnit(hours('0.25'), 15)).toBe(true)
    expect(fitsUnit(hours('0.25'), 30)).toBe(false)
    expect(fitsUnit(hours('1.5'), 60)).toBe(false)
    expect(fitsUnit(hours('2'), 60)).toBe(true)
    expect(fitsUnit(hours('0.1'), 15)).toBe(false)
  })
})

describe('project · zaman faturası', () => {
  it('kabul 1: 10 saat × 1.500 = 15.000', () => {
    const lines = timeLines([entry('a', { hours: '6' }), entry('b', { hours: '4', workDate: '2026-03-04' })], 'TRY')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ from: '2026-03-02', to: '2026-03-04' })
    expect(lines[0]!.amount.equals(Money.parse('15000', 'TRY'))).toBe(true)
  })

  it('görev, kişi ve ücret değişince satır ayrılır', () => {
    const lines = timeLines([entry('a'), entry('b', { taskId: 't2' }), entry('c', { userId: 'u2' }), entry('d', { rate: '1600' }), entry('e')], 'TRY')
    expect(lines.map((l) => hoursText(l.hours)).sort()).toEqual(['1', '1', '1', '2'])
    expect(sumMoney(lines.map((l) => l.amount), 'TRY').equals(Money.parse('7600', 'TRY'))).toBe(true)
  })

  it('küsuratlı tutarı kuruşa yuvarlar', () => {
    expect(amountOf(hours('0.25'), '333.33', 'TRY').equals(Money.parse('83.33', 'TRY'))).toBe(true)
  })

  it('bütçe yüzdesi: bütçe yoksa boş, aşılınca yüzün üstünde', () => {
    expect(usedPercent(40, 50)).toBe(80)
    expect(usedPercent(75, 50)).toBe(150)
    expect(usedPercent(5, 0)).toBeNull()
  })
})
