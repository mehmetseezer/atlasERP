/** Araç giderinin para hesapları. */
import { Money } from '@atlas/kernel'
import { addDays, daysBetween } from './dates.ts'

export const CURRENCY = 'TRY'
export const tl = (value: string | null | undefined): Money => Money.parse(value || '0', CURRENCY)
export const total = (values: ReadonlyArray<string | null>): Money => values.reduce((sum, v) => sum.add(tl(v)), Money.zero(CURRENCY))
/** KDV dahil tutarın matrahı: 120 TL, %20 → 100 TL */
export const netOf = (gross: string, vatRate: number): string => tl(gross).multiply({ numerator: 100, denominator: 100 + vatRate }).toDecimalString()

export interface Rental {
  readonly monthlyRent: string | null
  readonly start: string | null
  readonly end: string | null
}
/** Dönem kirası: her ay, sözleşmenin geçerli olduğu gün oranında. */
export function rentBetween(r: Rental, from: string, to: string): Money {
  let sum = Money.zero(CURRENCY)
  if (!r.monthlyRent || !r.start) return sum
  const last = r.end && r.end < to ? r.end : to
  for (let day = r.start > from ? r.start : from; day <= last; ) {
    const [year = 0, month = 1] = day.split('-').map(Number)
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
    const until = monthEnd < last ? monthEnd : last
    sum = sum.add(tl(r.monthlyRent).multiply({ numerator: daysBetween(day, until) + 1, denominator: Number(monthEnd.slice(8)) }))
    day = addDays(until, 1)
  }
  return sum
}
