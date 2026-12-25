/**
 * Planlama tahtasının çizelgesi (ADR-0017): iş emrinin operasyonları iş merkezlerinin günlük kapasitesine dağıtılır.
 * Kapasite sonsuzdur; başka iş emirlerinin yükü hesaba girmez, aşım tahtada görünür. Süreler dakika, ölçek 2.
 */
import { fromDay, toDay } from './mrp.ts'
import { divCeil, max, min } from './decimal.ts'

export type WorkWeek = 'five' | 'six' | 'seven'
const LAST_DAY: Readonly<Record<WorkWeek, number>> = { five: 5, six: 6, seven: 7 }
/** Gün içindeki doluluk oranının paydası */
const WHOLE = 1_000_000n
/** Kapasitesi girilmemiş iş merkezi günde 8 saat çalışır (ihtiyaç planlamasıyla aynı). */
const DEFAULT_CAPACITY = 48_000n
const MAX_DAYS = 3_650

/** Tam gün ya da yarım gün (arife) tatiller */
export type Holidays = ReadonlyMap<string, 'full' | 'half'>

/** İş merkezinin o günkü kapasitesi (dakika, ölçek 2) */
export function dayCapacity(center: { readonly capacity: bigint; readonly week: WorkWeek }, date: string, holidays: Holidays): bigint {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7
  const holiday = holidays.get(date)
  if (weekday > LAST_DAY[center.week] || holiday === 'full') return 0n
  const whole = center.capacity > 0n ? center.capacity : DEFAULT_CAPACITY
  return holiday === 'half' ? whole / 2n : whole
}

export interface ScheduleStep {
  readonly sequence: number
  /** Kalan süre */
  readonly minutes: bigint
  /** Tarihteki kapasite; fasonda kullanılmaz */
  readonly capacity: (date: string) => bigint
  /** Fason: malzemenin gidip işin döndüğü takvim günü sayısı */
  readonly leadDays?: number
  /** Planlamacının sabitlediği başlangıç günü */
  readonly pinned?: string
}
export interface ScheduledStep {
  readonly sequence: number
  readonly days: ReadonlyArray<{ readonly date: string; readonly minutes: bigint }>
  /** Sabitlenen gün önceki operasyon bitmeden geldiği için uygulanamadı */
  readonly pushed: boolean
}
export interface ScheduleRequest {
  readonly steps: readonly ScheduleStep[]
  readonly start?: string
  readonly end?: string
  readonly today: string
}

/** Adımları `from` gününden başlayarak `direction` yönünde yerleştirir. */
function place(steps: readonly ScheduleStep[], from: number, direction: 1 | -1): ScheduledStep[] {
  let day = from
  /** Günün önceki adımlarda dolan oranı */
  let used = 0n
  const next = () => {
    day += direction
    used = 0n
  }
  const out: ScheduledStep[] = []
  for (const step of steps) {
    let pushed = false
    if (direction === 1 && step.pinned) {
      const pin = toDay(step.pinned)
      if (pin > day) {
        day = pin
        used = 0n
      } else pushed = pin < day
    }
    const days: Array<{ date: string; minutes: bigint }> = []
    if (step.leadDays !== undefined) {
      if (used > 0n) next()
      for (let i = 0; i < Math.max(1, step.leadDays); i++) {
        days.push({ date: fromDay(day), minutes: 0n })
        next()
      }
    } else {
      let left = step.minutes
      for (let guard = 0; guard < MAX_DAYS; guard++) {
        const capacity = step.capacity(fromDay(day))
        const free = (capacity * (WHOLE - used)) / WHOLE
        if (free <= 0n) {
          next()
          continue
        }
        const take = min(left, free)
        days.push({ date: fromDay(day), minutes: take })
        left -= take
        used = min(WHOLE, used + divCeil(take * WHOLE, capacity))
        if (left === 0n) break
        next()
      }
    }
    out.push({ sequence: step.sequence, days: direction === 1 ? days : days.reverse(), pushed })
  }
  return out
}

/** Tarihi olmayan iş emri çizelgelenmez (undefined). */
export function schedule(request: ScheduleRequest): ScheduledStep[] | undefined {
  const { steps, today } = request
  const pinned = steps.some((s) => s.pinned)
  if (!request.start && !request.end && !pinned) return undefined
  let start = request.start ? toDay(request.start) : undefined
  if (start === undefined && request.end) {
    const back = place([...steps].reverse(), toDay(request.end), -1)
    start = Math.min(toDay(request.end), ...back.flatMap((s) => s.days.map((d) => toDay(d.date))))
  }
  return place(steps, Math.max(start ?? toDay(today), toDay(today)), 1)
}

/** Kalan süre: standart süreden çalışılan düşülür; standardı aşan ama bitmemiş iş sıfır kalır. */
export const remainingMinutes = (standard: bigint, worked: bigint): bigint => max(standard - worked, 0n)
