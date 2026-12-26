/**
 * Ekipman etkinliği (OEE) = kullanılabilirlik × performans × kalite. Süreler dakika, ölçek 2; miktarlar ölçek 3;
 * oranlar yüzde, ölçek 2. Saf fonksiyonlar.
 */
import { divRound } from './decimal.ts'
import { dayCapacity, type Holidays, type WorkWeek } from './schedule.ts'

export type StopKind = 'down' | 'maintenance'
export interface Stop {
  readonly kind: StopKind
  readonly from: string
  readonly to: string
}
export interface PlannedTime {
  /** Takvime göre çalışma süresi */
  readonly capacity: bigint
  readonly breakdown: bigint
  readonly maintenance: bigint
}

const HUNDRED = 10_000n
/** Şirket takvimi Türkiye saatine göredir. */
const dayStart = (date: string) => Date.parse(`${date}T00:00:00+03:00`)
const least = (a: bigint, b: bigint) => (a < b ? a : b)

/**
 * İş merkezinin iki gün arasındaki (dahil) süresi. Vardiya saatleri tutulmadığından duruş o günün kapasitesini aşamaz:
 * 8 saatlik günde 24 saat duran makine 8 saat durmuş sayılır, tatildeki duruş sayılmaz.
 */
export function plannedTime(center: { readonly capacity: bigint; readonly week: WorkWeek }, from: string, to: string, holidays: Holidays, stops: readonly Stop[]): PlannedTime {
  let [capacity, breakdown, maintenance] = [0n, 0n, 0n]
  for (let start = dayStart(from); start <= dayStart(to); start += 86_400_000) {
    const date = new Date(start + 3 * 3_600_000).toISOString().slice(0, 10)
    const day = dayCapacity(center, date, holidays)
    if (day === 0n) continue
    const stopped = (kind: StopKind) =>
      stops.reduce((sum, s) => {
        if (s.kind !== kind) return sum
        const ms = Math.min(Date.parse(s.to), start + 86_400_000) - Math.max(Date.parse(s.from), start)
        return ms > 0 ? sum + divRound(BigInt(ms), 600n) : sum
      }, 0n)
    const serviced = least(stopped('maintenance'), day)
    capacity += day
    maintenance += serviced
    breakdown += least(stopped('down'), day - serviced)
  }
  return { capacity, breakdown, maintenance }
}

export interface Oee {
  readonly availability: bigint | null
  readonly performance: bigint | null
  readonly quality: bigint | null
  readonly oee: bigint | null
  /** Çalışılan süre / planlı süre */
  readonly utilization: bigint | null
}

/** Paydası sıfır olan oran bilinmez; oranlardan biri bilinmiyorsa OEE de bilinmez. */
export function oee(time: PlannedTime, work: { readonly standard: bigint; readonly actual: bigint; readonly good: bigint; readonly scrap: bigint }): Oee {
  const share = (part: bigint, whole: bigint) => (whole > 0n ? divRound(part * HUNDRED, whole) : null)
  // Planlı bakım planlı süreden düşülür; kullanılabilirliği yalnız arıza azaltır.
  const planned = time.capacity - time.maintenance
  const total = work.good + work.scrap
  return {
    availability: share(planned - time.breakdown, planned),
    performance: share(work.standard, work.actual),
    quality: share(work.good, total),
    // Çarpım tek bölmede yuvarlanır.
    oee: planned > 0n && work.actual > 0n && total > 0n ? divRound((planned - time.breakdown) * work.standard * work.good * HUNDRED, planned * work.actual * total) : null,
    utilization: share(work.actual, planned),
  }
}
