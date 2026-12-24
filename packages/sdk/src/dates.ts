/**
 * Belge tarihi: verilen anın yerel takvim günü (YYYY-AA-GG). UTC günü gece 00.00 ile 03.00 arasında
 * Türkiye'de bir gün geride kalır; belgeler, vadeler ve raporlar yerel güne göre açılır.
 */
export const localDate = (at: Date, timeZone = 'Europe/Istanbul'): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
