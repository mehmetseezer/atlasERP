/** Ekranlarda ortak biçimler. Tarih ve saat İstanbul saatiyledir. */
import { dateText, dateTimeText, numberLocale } from '@atlas/kernel'

export const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
export const moment = (iso: string) => (iso ? dateTimeText(iso) : '')
export const money = (v: string | null) => (v === null || v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const qty = (v: string) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 3 })
/** "1/5" → "%20" */
export const rate = (v: string) => {
  const [n = 0, d = 1] = v.split('/').map(Number)
  return `%${((n * 100) / d).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })}`
}
export const labelOf = (options: ReadonlyArray<{ readonly value: string; readonly label: string }>, value: string | null) => options.find((o) => o.value === value)?.label ?? ''
