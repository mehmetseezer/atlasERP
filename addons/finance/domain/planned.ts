/** Düzenli ödemelerin günleri (ADR-0081). Saf TypeScript: I/O yok. */
export const PLANNED_FREQUENCIES = ['once', 'monthly', 'quarterly', 'yearly'] as const
export type PlannedFrequency = (typeof PLANNED_FREQUENCIES)[number]
export const PLANNED_KINDS = ['entry', 'partner', 'loan'] as const
export type PlannedKind = (typeof PLANNED_KINDS)[number]

const MONTHS: Record<PlannedFrequency, number> = { once: 0, monthly: 1, quarterly: 3, yearly: 12 }

export interface Plan {
  readonly frequency: PlannedFrequency
  readonly nextDate: string
  /** Ayın günü (1–31); kısa ayda ayın son günü olur */
  readonly anchorDay: number
  /** Boşsa süresiz */
  readonly endDate: string
}

/** Sonraki ödeme günü; tek seferlik ödemede ve bitiş gününden sonra yoktur. */
export function following(p: Plan): string | undefined {
  const step = MONTHS[p.frequency]
  if (!step) return undefined
  const [y, m] = p.nextDate.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m - 1 + step + 1, 0))
  last.setUTCDate(Math.min(p.anchorDay, last.getUTCDate()))
  const date = last.toISOString().slice(0, 10)
  return p.endDate && date > p.endDate ? undefined : date
}

/**
 * `until` gününe kadarki (dahil) ödeme günleri. `settled`: faturası o ay gelmiş dönemler (YYYY-AA); borç artık
 * faturada göründüğü için plan ikinci kez saymaz.
 */
export function occurrences(p: Plan, until: string, settled: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = []
  let date: string | undefined = p.nextDate
  while (date && date <= until && !(p.endDate && date > p.endDate)) {
    if (!settled.has(date.slice(0, 7))) out.push(date)
    date = following({ ...p, nextDate: date })
  }
  return out
}
