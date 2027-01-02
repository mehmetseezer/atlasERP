/** Cariye giden belge ve e-posta ile saklanan metin: gönderenin biçiminden bağımsız, Türkçe düzendedir (ADR-0065). */
import { amountText, dateText } from '@atlas/kernel'

export const printed = {
  money: (value: string) => amountText(value, { format: 'comma' }),
  day: (iso: string) => (iso ? dateText(iso, 'dmy.') : ''),
}
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
