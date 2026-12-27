/** Takvim günü hesapları (YYYY-AA-GG). */
import { dateText } from '@atlas/kernel'
const DAY = 86_400_000

export const addDays = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)
/** `from` gününden `to` gününe kaç gün var; geçmiş tarihte eksi */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY)

/** Ay ekler; hedef ayda o gün yoksa ayın son gününe iner: 31.08 + 6 ay → 28.02 */
export function addMonths(date: string, months: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10)
}

export const dmy = (date: string): string => dateText(date)
