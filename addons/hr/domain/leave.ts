/**
 * İzin hesabı: hak edilen gün, izinden sayılan gün ve kıdem yıl dönümü. Süreler İş Kanunu md. 53'ten gelir;
 * `hr.annual-leave.rules` tarihli parametresinden okunur, buradaki değerler onun varsayılanıdır.
 */
import { Quantity } from '@atlas/kernel'

export interface AnnualLeaveRules {
  /** `fromYear` tamamlanan kıdem yılıdır; kişiye uyan en yüksek basamak geçerlidir. */
  readonly tiers: ReadonlyArray<{ readonly fromYear: number; readonly days: number }>
  /** `youngUntil` yaş ve altı ile `seniorFrom` yaş ve üstü en az `ageMinDays` gün alır. */
  readonly youngUntil: number
  readonly seniorFrom: number
  readonly ageMinDays: number
}

/** 4857 md. 53: beş yıl dahil 14, beş yıldan fazla 20, on beş yıl dahil ve üstü 26 gün; 18 ve altı ile 50 ve üstü en az 20. */
export const DEFAULT_ANNUAL_RULES: AnnualLeaveRules = {
  tiers: [
    { fromYear: 1, days: 14 },
    { fromYear: 6, days: 20 },
    { fromYear: 15, days: 26 },
  ],
  youngUntil: 18,
  seniorFrom: 50,
  ageMinDays: 20,
}

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (date: string, by: number): string => iso(Date.parse(date) + by * DAY)
/** İki uç dahil gün sayısı */
export const spanDays = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1

/** Takvimde olan gün: 2026-02-31 geçmez. */
export const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && iso(Date.parse(value)) === value

/** Ay sonuna taşan gün ayın son gününe çekilir: 31 Ocak + 1 ay = 28 Şubat. */
export function addMonths(date: string, by: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + by, 0)).getUTCDate()
  return iso(Date.UTC(y, m - 1 + by, Math.min(d, last)))
}
export const addYears = (date: string, by: number): string => addMonths(date, by * 12)

/** `on` günündeki tamamlanmış yaş */
export function ageOn(birthDate: string, on: string): number {
  const years = Number(on.slice(0, 4)) - Number(birthDate.slice(0, 4))
  return on.slice(5) < birthDate.slice(5) ? years - 1 : years
}

/** Tamamlanan `year`. kıdem yılının hak edişi; `age` hak ediş günündeki yaştır. */
export function annualLeaveDays(rules: AnnualLeaveRules, year: number, age: number): number {
  const base = Math.max(0, ...rules.tiers.filter((t) => year >= t.fromYear).map((t) => t.days))
  return base > 0 && (age <= rules.youngUntil || age >= rules.seniorFrom) ? Math.max(base, rules.ageMinDays) : base
}

/** Gün sayıları en çok iki ondalıklıdır (yarım gün 0,5). */
export const days = (value: string | number): Quantity => Quantity.parse(String(value), 'gun', 2)
/** "4.00" → "4", "0.50" → "0.5" */
export const daysText = (value: Quantity): string => value.toDecimalString().replace(/\.?0+$/, '')
export const sumDays = (values: readonly string[]): Quantity => values.reduce((total, v) => total.add(days(v)), days('0'))

export interface WorkWeek {
  readonly saturday: boolean
  readonly sunday: boolean
}
export interface CalendarDay {
  readonly date: string
  /** İş gününün yüzdesi: 0 tatil, 50 öğleden sonrası tatil, 100 iş günü */
  readonly work: number
  readonly holiday: string | null
}

/** Hafta tatili ve resmî tatillere göre çalışma takvimi. */
export function workCalendar(
  from: string,
  to: string,
  week: WorkWeek,
  holidays: ReadonlyArray<{ readonly date: string; readonly name: string; readonly halfDay: boolean }>
): CalendarDay[] {
  return Array.from({ length: Math.max(0, spanDays(from, to)) }, (_, i) => {
    const date = addDays(from, i)
    const weekday = new Date(date).getUTCDay()
    const off = (weekday === 6 && !week.saturday) || (weekday === 0 && !week.sunday)
    const today = holidays.filter((h) => h.date === date)
    const work = off || today.some((h) => !h.halfDay) ? 0 : today.length ? 50 : 100
    return { date, work, holiday: today.map((h) => h.name).join(', ') || null }
  })
}

/** İzinden düşülecek gün. Takvim günüyle verilen izinde (rapor, doğum) tatiller düşülmez. */
export function leaveDays(calendar: readonly CalendarDay[], o: { readonly halfDay: boolean; readonly calendarDays: boolean }): string {
  const percent = calendar.reduce((total, d) => total + (o.calendarDays ? 100 : d.work), 0)
  return daysText(Quantity.of(o.halfDay ? Math.min(percent, 50) : percent, 'gun', 2))
}
