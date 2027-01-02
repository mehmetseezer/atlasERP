/** Düzenli işin yükleme günleri (ADR-0078). Saf TypeScript, I/O yok. */
import { addDays } from './charges.ts'

export interface SchedulePlan {
  /** Pazar 0, cumartesi 6 */
  readonly weekdays: ReadonlySet<number>
  readonly leadDays: number
  readonly startsOn: string
  readonly endsOn: string | null
  /** Açılan son yükleme günü */
  readonly openedUntil: string | null
}

/** Bugün açılması gereken yükleme günleri; geçmiş gün ve daha önce açılan gün yeniden açılmaz. */
export function dueDays(plan: SchedulePlan, today: string): string[] {
  const days: string[] = []
  for (let i = 0; i <= plan.leadDays; i++) {
    const day = addDays(today, i)
    if (day < plan.startsOn || (plan.endsOn && day > plan.endsOn) || (plan.openedUntil && day <= plan.openedUntil)) continue
    if (plan.weekdays.has(new Date(day).getUTCDay())) days.push(day)
  }
  return days
}
