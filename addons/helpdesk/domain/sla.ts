/** SLA süresi: ekibin mesai saatlerinde ve çalışma günlerinde işleyen saat (Modül Kitapçığı helpdesk, kural 1-3). */

export interface WorkDay {
  /** YYYY-AA-GG */
  readonly date: string
  /** İş gününün yüzdesi: 0 tatil, 50 yarım gün, 100 iş günü */
  readonly work: number
}
export interface WorkHours {
  /** SS:DD */
  readonly start: string
  readonly end: string
}
export const DEFAULT_HOURS: WorkHours = { start: '09:00', end: '18:00' }
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Yarım gün: arife günlerinde resmî tatil 13.00'te başlar (2429 sayılı Kanun). */
const HALF_DAY_END = '13:00'
/** Türkiye 2016'dan beri yıl boyu UTC+3'tedir. */
const OFFSET = '+03:00'
/** Uyarı eşiği (kural 3) */
export const WARN_RATIO = 0.8

/** Günün mesai aralığı, epoch ms; mesai yoksa undefined */
function windowOf(day: WorkDay, hours: WorkHours): readonly [number, number] | undefined {
  if (day.work <= 0) return undefined
  const end = day.work < 100 && hours.end > HALF_DAY_END ? HALF_DAY_END : hours.end
  return end > hours.start ? [Date.parse(`${day.date}T${hours.start}:00${OFFSET}`), Date.parse(`${day.date}T${end}:00${OFFSET}`)] : undefined
}

/** `from` anından sonra `ms` kadar mesai geçince varılan an; günler yetmezse kalan süre. */
export function addWork(from: number, ms: number, days: readonly WorkDay[], hours: WorkHours): { readonly at: number } | { readonly left: number } {
  let left = ms
  for (const day of days) {
    const window = windowOf(day, hours)
    if (!window) continue
    const start = Math.max(window[0], from)
    const free = window[1] - start
    if (free <= 0) continue
    if (left <= free) return { at: start + left }
    left -= free
  }
  return { left }
}

/** İki an arasındaki mesai süresi, ms */
export function workBetween(from: number, to: number, days: readonly WorkDay[], hours: WorkHours): number {
  return days.reduce((total, day) => {
    const window = windowOf(day, hours)
    return window ? total + Math.max(0, Math.min(window[1], to) - Math.max(window[0], from)) : total
  }, 0)
}

/** hr kurulu değilse çalışma günleri: hafta içi, tatil bilinmez */
export function weekdays(from: string, to: string): WorkDay[] {
  const out: WorkDay[] = []
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) {
    const day = new Date(at)
    out.push({ date: day.toISOString().slice(0, 10), work: [0, 6].includes(day.getUTCDay()) ? 0 : 100 })
  }
  return out
}

export interface PolicyConditions {
  readonly priority: string | null
  readonly category_id: string | null
  readonly partner_group_id: string | null
}
/** Bilete uyan politikalardan koşulu en çok olan; eşitlikte listede önce gelen. */
export function pickPolicy<P extends PolicyConditions>(policies: readonly P[], ticket: PolicyConditions): P | undefined {
  const keys = ['priority', 'category_id', 'partner_group_id'] as const
  let best: { policy: P; score: number } | undefined
  for (const policy of policies) {
    if (keys.some((k) => policy[k] !== null && policy[k] !== ticket[k])) continue
    const score = keys.filter((k) => policy[k] !== null).length
    if (!best || score > best.score) best = { policy, score }
  }
  return best?.policy
}

export interface Clock {
  readonly first_response_due: string | null
  readonly first_response_warn_at: string | null
  readonly first_responded_at: string | null
  readonly first_response_warned: number
  readonly first_response_breached: number
  readonly resolution_due: string | null
  readonly resolution_warn_at: string | null
  readonly resolved_at: string | null
  readonly resolution_warned: number
  readonly resolution_breached: number
  readonly paused_at: string | null
}
export type SlaTarget = 'first_response' | 'resolution'
export interface SlaAlert {
  readonly target: SlaTarget
  readonly kind: 'warning' | 'breach'
  readonly dueAt: string
}
/** Şimdi verilmesi gereken uyarılar; duraklamış ya da tamamlanmış hedef uyarı vermez. */
export function alertsOf(clock: Clock, now: string): SlaAlert[] {
  if (clock.paused_at) return []
  return (['first_response', 'resolution'] as const).flatMap((target): SlaAlert[] => {
    const due = clock[`${target}_due`]
    const warnAt = clock[`${target}_warn_at`]
    if (!due || (target === 'first_response' ? clock.first_responded_at : clock.resolved_at)) return []
    if (now > due) return clock[`${target}_breached`] === 1 ? [] : [{ target, kind: 'breach', dueAt: due }]
    return warnAt && now >= warnAt && clock[`${target}_warned`] !== 1 ? [{ target, kind: 'warning', dueAt: due }] : []
  })
}
