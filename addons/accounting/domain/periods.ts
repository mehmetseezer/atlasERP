/** Mali yıl ve aylık dönemler (takvim yılı). */
import { __, sourceText } from '@atlas/kernel'

export interface PeriodRange {
  readonly month: number
  readonly startDate: string
  readonly endDate: string
}

export function monthsOf(year: number): PeriodRange[] {
  return Array.from({ length: 12 }, (_, i) => {
    const mm = String(i + 1).padStart(2, '0')
    const last = new Date(Date.UTC(year, i + 1, 0)).getUTCDate()
    return { month: i + 1, startDate: `${year}-${mm}-01`, endDate: `${year}-${mm}-${String(last).padStart(2, '0')}` }
  })
}

/** "2026-02" → "2026-02-28" */
export const periodEnd = (month: string) => monthsOf(Number(month.slice(0, 4)))[Number(month.slice(5, 7)) - 1]!.endDate

const MONTHS = [sourceText('Ocak'), sourceText('Şubat'), sourceText('Mart'), sourceText('Nisan'), sourceText('Mayıs'), sourceText('Haziran'), sourceText('Temmuz'), sourceText('Ağustos'), sourceText('Eylül'), sourceText('Ekim'), sourceText('Kasım'), sourceText('Aralık')]
/** "2026-03-15" → "Mart 2026" */
export const periodName = (date: string) => `${__(MONTHS[Number(date.slice(5, 7)) - 1]!)} ${date.slice(0, 4)}`
/** Fiş açıklaması ve kayıt geçmişi gibi saklanan metinlerdeki dönem adı */
export const storedPeriodName = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]!} ${date.slice(0, 4)}`
/** Tarihin düştüğü dönemin ilk günü; dönem bu günle bulunur. */
export const periodStart = (date: string) => `${date.slice(0, 7)}-01`
