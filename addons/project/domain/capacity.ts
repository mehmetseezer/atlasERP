/** Haftalık doluluk: açık görevlerin kalan süresi iş günlerine eşit dağıtılır, kişinin kapasitesiyle karşılaştırılır. */
import { addDays, mondayOf } from './time.ts'

const WORKDAYS = 5
const isWeekday = (date: string) => ![0, 6].includes(new Date(date).getUTCDay())

export interface OpenWork {
  readonly userId: string
  /** Kalan süre, 1/10000 saat */
  readonly remaining: number
  readonly start: string | null
  readonly end: string | null
}
export interface CapacityInput {
  readonly today: string
  /** Gösterilen haftaların pazartesileri */
  readonly weeks: readonly string[]
  /** Kişinin haftalık kapasitesi, 1/10000 saat */
  readonly weekly: number
  /** İş gününün yüzdesi; bildirilmeyen hafta içi gün 100 sayılır */
  readonly work: ReadonlyMap<string, number>
  /** Gün → o gün izinli kullanıcılar */
  readonly absent: ReadonlyMap<string, readonly string[]>
}
export interface WeekLoad {
  readonly capacity: number
  readonly load: number
  readonly leaveDays: number
}

/** Bitişi geçmiş ya da girilmemiş görev bu haftanın işidir. */
function daysOf(work: OpenWork, input: CapacityInput): string[] {
  const from = work.start && work.start > input.today ? work.start : input.today
  const to = work.end && work.end >= from ? work.end : addDays(mondayOf(from), 6)
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWeekday(d) && (input.work.get(d) ?? 100) > 0) days.push(d)
  return days.length ? days : [from]
}

export function weekLoads(userId: string, works: readonly OpenWork[], input: CapacityInput): WeekLoad[] {
  const load = new Map<string, number>()
  for (const work of works.filter((w) => w.userId === userId && w.remaining > 0)) {
    const days = daysOf(work, input)
    const share = Math.floor(work.remaining / days.length)
    days.forEach((day, i) => {
      const week = mondayOf(day)
      load.set(week, (load.get(week) ?? 0) + share + (i === 0 ? work.remaining - share * days.length : 0))
    })
  }
  return input.weeks.map((week) => {
    const days = Array.from({ length: WORKDAYS }, (_, i) => addDays(week, i))
    const away = days.filter((d) => (input.work.get(d) ?? 100) > 0 && input.absent.get(d)?.includes(userId))
    const percent = days.reduce((sum, d) => sum + (away.includes(d) ? 0 : (input.work.get(d) ?? 100)), 0)
    return { capacity: Math.round((input.weekly * percent) / (WORKDAYS * 100)), load: load.get(week) ?? 0, leaveDays: away.length }
  })
}
