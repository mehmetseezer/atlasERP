/** Ekranlarda kullanılan sayı ve tarih biçimleri; müşteriye giden belge `printed` ile yazılır. */
import { dateText, decimalText, numberLocale, amountText } from '@atlas/kernel'
import type { MarginDto } from '../contracts/index.ts'

/** "1234.5" → "1.234,50" */
export function trMoney(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value
}
/** "12.5000" → "12,50"; ölçek 4'e kadar anlamlı haneler korunur. */
export function trPrice(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : value
}
export const trQty = (value: string) => decimalText(value)
export const dmy = (iso: string) => (iso ? dateText(iso) : '')
/** Müşteriye giden PDF ve e-posta: gönderenin biçiminden bağımsız, Türkçe düzendedir (ADR-0065). */
export const printed = {
  money: (value: string) => amountText(value, { format: 'comma' }),
  price: (value: string) => amountText(value, { max: 4, format: 'comma' }),
  qty: (value: string) => decimalText(value, 'comma'),
  day: (iso: string) => dateText(iso, 'dmy.'),
}
/** Revize edilmiş teklifin numarası sürümüyle yazılır: "TK-2026-00012 / R2" */
export const documentNo = (d: { readonly number: string; readonly revision?: number }) =>
  (d.revision ?? 1) > 1 ? `${d.number} / R${d.revision}` : d.number

/** Marj hücresi: tutar ve satışa oranı */
export const marginText = (m: MarginDto | null) => (m ? { cost: trMoney(m.cost), amount: trMoney(m.margin), percent: m.percent ? `%${trQty(m.percent)}` : '', negative: m.margin.startsWith('-') } : null)
