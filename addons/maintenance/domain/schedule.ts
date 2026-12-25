/** Bakım planının sonraki hedefi (Modül Kitapçığı maintenance, kural 1 ve 2). Tarihler YYYY-AA-GG. */
import { format, parse, QTY } from './decimal.ts'

export type IntervalUnit = 'day' | 'week' | 'month' | 'year'
/** Aralık son bakımın bitişinden mi, plan tarihinden mi sayılır */
export type DueBasis = 'completion' | 'plan'

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Ay ve yılda gün korunur; ayda o gün yoksa ayın son günü (31 Ocak + 1 ay = 28 Şubat). */
export function addInterval(date: string, count: number, unit: IntervalUnit): string {
  if (unit === 'day') return addDays(date, count)
  if (unit === 'week') return addDays(date, count * 7)
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const month = m - 1 + count * (unit === 'year' ? 12 : 1)
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10)
}

/**
 * Bakım bittiğinde ya da atlandığında sonraki hedef tarih. Plan tarihinden sayımda her adım ilk hedefe göre
 * hesaplanır (31'i olan ay sonu kaymaz) ve geçmişte kalan hedefler atlanır.
 */
export function nextDueDate(plan: { due: string; count: number; unit: IntervalUnit }, finishedOn: string, basis: DueBasis): string {
  if (basis === 'completion') return addInterval(finishedOn, plan.count, plan.unit)
  for (let step = 1; ; step++) {
    const next = addInterval(plan.due, plan.count * step, plan.unit)
    if (next > finishedOn) return next
  }
}

/** Sayaç planında sonraki eşik (sayacın toplam çalışması üzerinden); her zaman bugünkü toplamın ilerisindedir. */
export function nextDueTotal(plan: { due: string; interval: string }, total: string, basis: DueBasis): string {
  const [due, interval, now] = [parse(plan.due, QTY), parse(plan.interval, QTY), parse(total, QTY)]
  if (basis === 'completion') return format(now + interval, QTY)
  const steps = now < due ? 1n : (now - due) / interval + 1n
  return format(due + steps * interval, QTY)
}

export const reached = (total: string, threshold: string): boolean => parse(total, QTY) >= parse(threshold, QTY)

/** Bugün iş emri açılır mı: hedefe `leadDays` gün ya da daha az kaldıysa evet */
export const isDue = (dueOn: string, today: string, leadDays: number): boolean => dueOn <= addDays(today, leadDays)
