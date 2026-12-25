/** Ekipman göstergeleri (Modül Kitapçığı maintenance, Raporlar): MTBF, MTTR, duruş ve plan uyumu. Süreler dakika. */
import { minutesBetween } from './work.ts'

export interface Stop {
  readonly startedAt: string
  /** Sürüyorsa null */
  readonly endedAt: string | null
  readonly kind: 'breakdown' | 'maintenance'
}
export interface PlannedJob {
  readonly dueOn: string
  /** Bitiş günü; bitmediyse null */
  readonly doneOn: string | null
}
export interface Performance {
  readonly failures: number
  readonly breakdownMinutes: number
  readonly maintenanceMinutes: number
  /** Arızalar arası ortalama çalışma; arıza yoksa null */
  readonly mtbf: number | null
  /** Ortalama onarım süresi; arıza yoksa null */
  readonly mttr: number | null
  /** Zamanında biten planlı bakım yüzdesi; dönemde hedef yoksa null */
  readonly compliance: number | null
}

/** Dönem [from, to) anlarıdır; dönem dışına taşan duruşun yalnızca içerideki kısmı sayılır. */
export function performance(stops: readonly Stop[], jobs: readonly PlannedJob[], from: string, to: string): Performance {
  const inside = (s: Stop) => {
    const end = s.endedAt && s.endedAt < to ? s.endedAt : to
    return minutesBetween(s.startedAt > from ? s.startedAt : from, end)
  }
  const minutes = (kind: Stop['kind']) => stops.filter((s) => s.kind === kind && s.startedAt < to && (!s.endedAt || s.endedAt > from)).reduce((n, s) => n + inside(s), 0)
  const failures = stops.filter((s) => s.kind === 'breakdown' && s.startedAt >= from && s.startedAt < to).length
  const [breakdownMinutes, maintenanceMinutes] = [minutes('breakdown'), minutes('maintenance')]
  const running = Math.max(0, minutesBetween(from, to) - breakdownMinutes - maintenanceMinutes)
  const onTime = jobs.filter((j) => j.doneOn !== null && j.doneOn <= j.dueOn).length
  return {
    failures,
    breakdownMinutes,
    maintenanceMinutes,
    mtbf: failures ? Math.round(running / failures) : null,
    mttr: failures ? Math.round(breakdownMinutes / failures) : null,
    compliance: jobs.length ? Math.round((onTime * 100) / jobs.length) : null,
  }
}
