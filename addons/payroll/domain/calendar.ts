/** Puantaj günleri (Modül Kitapçığı payroll, iş kuralları 2 ve 7). Tarihler YYYY-AA-GG metnidir. Saf TypeScript: I/O yok. */
import { DomainError, __ } from '@atlas/kernel'
import { MONTH_DAYS } from './slip.ts'

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const DAY_MS = 86_400_000
const at = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date: string, days: number): string => new Date(at(date) + days * DAY_MS).toISOString().slice(0, 10)
export const spanDays = (from: string, to: string): number => Math.max(0, Math.round((at(to) - at(from)) / DAY_MS) + 1)
export const monthStart = (month: string): string => `${month}-01`
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10)
}
/** Ayın ekli tarihi; hedef ayda o gün yoksa ayın son günü */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y!, m! - 1 + months, 1)).toISOString().slice(0, 7)
  const last = monthEnd(first)
  return Number(last.slice(8)) < d! ? last : `${first}-${String(d).padStart(2, '0')}`
}

export interface CalendarDay {
  readonly date: string
  /** İş gününün yüzdesi: 0 tatil, 50 yarım gün, 100 iş günü */
  readonly work: number
  readonly holiday: string | null
}
export interface Leave {
  readonly code: string
  readonly isPaid: boolean
  readonly startDate: string
  readonly endDate: string
  readonly halfDay: boolean
}
/** İK'nın hazır izin türleri: istirahat raporu ve doğum izni. İkisinde de ödeneği SGK verir. */
const SICK_LEAVE = 'RAPOR'
const MATERNITY: readonly string[] = ['DOGUM', 'DOGUM-COGUL']
/** İşverenin ödeyebileceği ilk rapor günleri (5510 md. 18: ödenek üçüncü günden başlar) */
const EMPLOYER_SICK_DAYS = 2
const MISSING = { sick: '01', unpaid: '21', several: '12' } as const

export interface Days {
  readonly employedDays: number
  readonly workedDays: number
  readonly weekendDays: number
  readonly holidayDays: number
  readonly paidLeaveDays: number
  readonly unpaidLeaveDays: number
  readonly sickDays: number
  readonly missingDayCode: string | null
  readonly note: string
}

/** Ayın puantajı istihdam dönemi, çalışma takvimi ve onaylı izinlerden doldurulur. */
export function fillDays(
  month: string,
  employments: ReadonlyArray<{ readonly startDate: string; readonly endDate: string | null }>,
  calendar: readonly CalendarDay[],
  leaves: readonly Leave[],
  paySickDays: boolean
): Days {
  const employed = (date: string) => employments.some((e) => e.startDate <= date && (e.endDate ?? date) >= date)
  let employedDays = 0
  const out = { worked: 0, weekend: 0, holiday: 0, paid: 0, unpaid: 0, sick: 0 }
  const codes = new Set<string>()
  let half = false
  const byDate = new Map(calendar.map((d) => [d.date, d]))
  for (let date = monthStart(month); date <= monthEnd(month); date = addDays(date, 1)) {
    if (!employed(date)) continue
    employedDays++
    const day = byDate.get(date)
    const leave = leaves.find((l) => l.startDate <= date && l.endDate >= date)
    const sick = leave?.code === SICK_LEAVE
    const covered = sick && paySickDays && spanDays(leave.startDate, date) <= EMPLOYER_SICK_DAYS
    if (leave && !leave.isPaid && leave.halfDay) half = true
    else if (sick && !covered) {
      out.sick++
      codes.add(MISSING.sick)
      continue
    } else if (leave && !sick && !leave.isPaid) {
      out.unpaid++
      codes.add(MATERNITY.includes(leave.code) ? MISSING.sick : MISSING.unpaid)
      continue
    }
    if (day?.holiday && day.work < 50) out.holiday++
    else if (day?.work === 0) out.weekend++
    else if (leave && !leave.halfDay) out.paid++
    else out.worked++
  }
  return {
    employedDays,
    workedDays: out.worked,
    weekendDays: out.weekend,
    holidayDays: out.holiday,
    paidLeaveDays: out.paid,
    unpaidLeaveDays: out.unpaid,
    sickDays: out.sick,
    missingDayCode: codes.size > 1 ? MISSING.several : ([...codes][0] ?? null),
    note: half ? __('Yarım gün ücretsiz izin var; kesilecekse puantajı elle düzeltin.') : '',
  }
}

/**
 * Prim ve ücret günü. Ay boyunca çalışan 30 gün sayılır; eksik gün `basis` tabanından düşülür. Ay içinde giren ya
 * da çıkan personelde taban, istihdam edildiği takvim günüdür.
 */
export function paidDays(month: string, d: Pick<Days, 'employedDays' | 'unpaidLeaveDays' | 'sickDays'>, basis: 'fixed' | 'calendar'): number {
  const length = Number(monthEnd(month).slice(8))
  if (d.employedDays > length) throw new DomainError(__('istihdam günü ayın {count} gününü aşamaz', { count: length }))
  const missing = d.unpaidLeaveDays + d.sickDays
  if (missing > d.employedDays) throw new DomainError(__('eksik gün, istihdam gününü aşamaz'))
  if (missing === d.employedDays) return 0
  const whole = d.employedDays === length
  const base = whole && (basis === 'fixed' || !missing) ? MONTH_DAYS : d.employedDays
  return Math.max(0, Math.min(MONTH_DAYS, base - missing))
}
