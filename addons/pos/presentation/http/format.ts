/** Ekranlarda ortak biçimler. Tarih ve saat İstanbul saatiyledir. */
const DATE_TIME = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })

export const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
export const moment = (iso: string) => (iso ? DATE_TIME.format(new Date(iso)) : '')
export const money = (v: string | null) => (v === null || v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const qty = (v: string) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 3 })
/** "1/5" → "%20" */
export const rate = (v: string) => {
  const [n = 0, d = 1] = v.split('/').map(Number)
  return `%${((n * 100) / d).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`
}
export const labelOf = (options: ReadonlyArray<{ readonly value: string; readonly label: string }>, value: string | null) => options.find((o) => o.value === value)?.label ?? ''
