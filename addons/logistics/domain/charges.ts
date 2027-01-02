/** Ek ücret ve avans hesapları. Saf TypeScript, I/O yok. Tutarlar KDV hariç TL'dir. */
import { Money } from '@atlas/kernel'
import { CURRENCY } from './profit.ts'

const DAY = 86_400_000
/** VUK 231/5: fatura, hizmetin yapıldığı günden başlayarak en geç yedi gün içinde düzenlenir */
export const INVOICE_DAYS = 7

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

export const sumMoney = (values: readonly string[]) => values.reduce((total, v) => total.add(Money.parse(v, CURRENCY)), Money.zero(CURRENCY)).toDecimalString()

/** Depoda geçen ücretli gün ve tutar; depoya girdiği gün çıkan yük ücretsizdir. */
export function storageFee(from: string, to: string, freeDays: number, pallets: number, price: string): { readonly days: number; readonly amount: string } {
  const days = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / DAY) - freeDays)
  return { days, amount: Money.parse(price, CURRENCY).multiply({ numerator: days * pallets, denominator: 1 }).toDecimalString() }
}
