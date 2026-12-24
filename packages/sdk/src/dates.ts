/**
 * Belge tarihi: verilen anın yerel takvim günü (YYYY-AA-GG). UTC günü gece 00.00 ile 03.00 arasında
 * Türkiye'de bir gün geride kalır; belgeler, vadeler ve raporlar yerel güne göre açılır.
 */
export const localDate = (at: Date, timeZone = 'Europe/Istanbul'): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

/** "2026-12" + 1 → "2027-01" */
export function shiftMonth(month: string, by: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7)
}

/** Ayın takvim günleri: pazartesiden başlayan tam haftalar (YYYY-AA-GG); komşu ayların günleri de vardır. */
export function monthGrid(month: string): string[] {
  const day = 86_400_000
  const first = Date.parse(`${month}-01`)
  const last = Date.parse(`${shiftMonth(month, 1)}-01`) - day
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * day
  const end = last + ((7 - new Date(last).getUTCDay()) % 7) * day
  return Array.from({ length: Math.round((end - start) / day) + 1 }, (_, i) => new Date(start + i * day).toISOString().slice(0, 10))
}
