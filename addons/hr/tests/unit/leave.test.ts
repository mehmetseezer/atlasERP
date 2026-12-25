import { describe, expect, it } from 'vitest'
import { addMonths, addYears, ageOn, annualLeaveDays, daysText, DEFAULT_ANNUAL_RULES, isDate, leaveDays, sumDays, workCalendar } from '../../domain/leave.ts'

const FIVE_DAYS = { saturday: false, sunday: false }
const WHOLE = { halfDay: false, calendarDays: false }

describe('izin hesabı', () => {
  it('kabul 1: 6. kıdem yılı 20 gün, 51 yaşındaki personelin 2. yılı 20 gün', () => {
    const at = (year: number, age = 30) => annualLeaveDays(DEFAULT_ANNUAL_RULES, year, age)
    expect([0, 1, 5, 6, 14, 15, 30].map((y) => at(y))).toEqual([0, 14, 14, 20, 20, 26, 26])
    expect([18, 19, 49, 50, 51].map((age) => at(2, age))).toEqual([20, 14, 14, 20, 20])
    expect(at(15, 51)).toBe(26)
  })

  it('hafta tatili ve resmî tatil düşülür, arife yarım gün sayılır', () => {
    const holidays = [
      { date: '2026-05-26', name: 'Arife', halfDay: true },
      ...['2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30'].map((date) => ({ date, name: 'Kurban Bayramı', halfDay: false })),
    ]
    const week = workCalendar('2026-05-25', '2026-05-31', FIVE_DAYS, holidays)
    expect(week.map((d) => d.work)).toEqual([100, 50, 0, 0, 0, 0, 0])
    expect(leaveDays(week, WHOLE)).toBe('1.5')
    expect(leaveDays(week, { halfDay: false, calendarDays: true })).toBe('7')
    expect(leaveDays(workCalendar('2026-06-01', '2026-06-07', { saturday: true, sunday: false }, []), WHOLE)).toBe('6')
    expect(leaveDays(week.slice(0, 1), { halfDay: true, calendarDays: false })).toBe('0.5')
  })

  it('ay sonu ve artık yıl taşmaz; yaş doğum gününde dolar', () => {
    expect([addMonths('2026-01-31', 1), addMonths('2026-12-15', 2), addYears('2024-02-29', 1)]).toEqual(['2026-02-28', '2027-02-15', '2025-02-28'])
    expect([ageOn('1975-06-15', '2025-06-14'), ageOn('1975-06-15', '2025-06-15')]).toEqual([49, 50])
    expect(['2026-02-28', '2026-02-31', '2026-13-01', 'dün'].map(isDate)).toEqual([true, false, false, false])
  })

  it('günler kayan nokta kullanmadan toplanır', () => {
    expect([daysText(sumDays(['14', '-0.5', '0.5', '-4'])), daysText(sumDays(['20', '-20'])), daysText(sumDays(['0.5']))]).toEqual(['10', '0', '0.5'])
  })
})
