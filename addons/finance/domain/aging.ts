/**
 * Yaşlandırma dilimleri (Modül Kitapçığı finance, "Raporlar": 0–30, 31–60, 61–90, 90+).
 * Saf TypeScript: I/O yok. Vadesi bugün olan kalem gecikmiş sayılmaz; ilk dilim 1. günle başlar.
 */
export const AGING_BUCKETS = ['notDue', 'd30', 'd60', 'd90', 'over90'] as const
export type AgingBucket = (typeof AGING_BUCKETS)[number]

/** İki YYYY-AA-GG tarihi arasındaki gün sayısı. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export function bucketOf(dueDate: string, asOf: string): AgingBucket {
  const days = daysBetween(dueDate, asOf)
  if (days <= 0) return 'notDue'
  if (days <= 30) return 'd30'
  if (days <= 60) return 'd60'
  return days <= 90 ? 'd90' : 'over90'
}
