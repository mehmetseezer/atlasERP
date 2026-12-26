/** Ekranlarda ve belge çıktısında kullanılan Türkçe sayı ve tarih biçimleri. */
import type { MarginDto } from '../contracts/index.ts'

/** "1234.5" → "1.234,50" */
export function trMoney(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value
}
/** "12.5000" → "12,50"; ölçek 4'e kadar anlamlı haneler korunur. */
export function trPrice(value: string): string {
  const [int, frac = ''] = value.split('.')
  return `${Number(int).toLocaleString('tr-TR')},${frac.replace(/0+$/, '').padEnd(2, '0')}`
}
export const trQty = (value: string) => value.replace('.', ',')
export const dmy = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
/** Revize edilmiş teklifin numarası sürümüyle yazılır: "TK-2026-00012 / R2" */
export const documentNo = (d: { readonly number: string; readonly revision?: number }) =>
  (d.revision ?? 1) > 1 ? `${d.number} / R${d.revision}` : d.number

/** Marj hücresi: tutar ve satışa oranı */
export const marginText = (m: MarginDto | null) => (m ? { cost: trMoney(m.cost), amount: trMoney(m.margin), percent: m.percent ? `%${trQty(m.percent)}` : '', negative: m.margin.startsWith('-') } : null)
