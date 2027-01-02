/**
 * SGK bildirim süreleri ve ihbar süresi (ADR-0083). Saf TypeScript: I/O yok.
 * 5510 md. 8: giriş en geç bir gün önce (inşaat, balıkçılık ve tarımda aynı gün); md. 9: çıkış on gün içinde.
 * Raporda çalışılmadığı, istirahatin bittiği ayın muhtasar ve prim hizmet beyannamesi süresinde bildirilir.
 */
import { addDays, addMonths } from './leave.ts'

export type SgkFilingKind = 'entry' | 'exit' | 'absence'
/** İki güne kadar hastalık raporunda bildirim zorunlu değildir. */
export const MIN_ABSENCE_DAYS = 3
const EXIT_DAYS = 10
const RETURN_DAY = 26

export const entryDue = (startDate: string, sameDay: boolean): string => (sameDay ? startDate : addDays(startDate, -1))
export const exitDue = (lastDay: string): string => addDays(lastDay, EXIT_DAYS)
export const absenceDue = (endDate: string): string => addDays(addMonths(`${endDate.slice(0, 7)}-01`, 1), RETURN_DAY - 1)

export interface NoticeRules {
  /** Kıdem bu aya ulaşınca geçerli olan ihbar süresi, hafta */
  readonly tiers: ReadonlyArray<{ readonly fromMonths: number; readonly weeks: number }>
}
/** 4857 md. 17: altı aydan az 2, altı aydan bir buçuk yıla 4, üç yıla 6, üç yıldan fazla 8 hafta. */
export const DEFAULT_NOTICE_RULES: NoticeRules = {
  tiers: [
    { fromMonths: 0, weeks: 2 },
    { fromMonths: 6, weeks: 4 },
    { fromMonths: 18, weeks: 6 },
    { fromMonths: 36, weeks: 8 },
  ],
}
/** Alt sınır dahildir; "bir buçuk yıla kadar" ve "üç yıla kadar" sınırın kendisini de kapsar. */
export function noticeWeeks(rules: NoticeRules, startDate: string, noticeOn: string): number {
  const reached = rules.tiers.filter((t, i) => i === 0 || (i === 1 ? noticeOn >= addMonths(startDate, t.fromMonths) : noticeOn > addMonths(startDate, t.fromMonths)))
  return reached.at(-1)?.weeks ?? 0
}

/** Tamamlanan yıl, ay ve artan gün */
export function seniorityOf(startDate: string, until: string): { readonly years: number; readonly months: number; readonly days: number } {
  const end = addDays(until, 1)
  let months = 0
  while (addMonths(startDate, months + 1) <= end) months++
  const days = Math.round((Date.parse(end) - Date.parse(addMonths(startDate, months))) / 86_400_000)
  return { years: Math.floor(months / 12), months: months % 12, days }
}
