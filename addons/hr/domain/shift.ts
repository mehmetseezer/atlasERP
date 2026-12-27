/** Vardiya hesabı: süre, çalışma günü ve tarih aralıklarının çakışması. */
import { __, numberLocale } from '@atlas/kernel'

export interface ShiftTimes {
  readonly startTime: string
  readonly endTime: string
  readonly breakMinutes: number
}
/** Pazartesiden pazara çalışılan günler */
export type ShiftDays = readonly boolean[]

const MINUTES = 24 * 60
const minuteOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** Mola dahil süre (dakika); bitişi başlangıcından küçük vardiya ertesi gün biter. */
export const spanMinutes = (s: Pick<ShiftTimes, 'startTime' | 'endTime'>): number => (minuteOf(s.endTime) - minuteOf(s.startTime) + MINUTES) % MINUTES
/** Çalışılan süre: "7,5" */
export const workHours = (s: ShiftTimes): string => ((spanMinutes(s) - s.breakMinutes) / 60).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })
/** 0 pazartesi, 6 pazar */
export const weekdayOf = (date: string): number => (new Date(date).getUTCDay() + 6) % 7

export function shiftProblems(s: ShiftTimes & { readonly days: ShiftDays }): Array<{ path: string; message: string }> {
  const span = spanMinutes(s)
  if (!span) return [{ path: 'endTime', message: __('başlangıçla aynı olamaz') }]
  return [
    ...(s.breakMinutes >= span ? [{ path: 'breakMinutes', message: __('vardiya süresinden kısa olmalı') }] : []),
    ...(s.days.some(Boolean) ? [] : [{ path: 'monday', message: __('en az bir gün seçin') }]),
  ]
}

interface Range {
  readonly from: string
  /** Boşsa süresiz */
  readonly to: string | null
}
export const overlaps = (a: Range, b: Range): boolean => (b.to === null || a.from <= b.to) && (a.to === null || b.from <= a.to)
