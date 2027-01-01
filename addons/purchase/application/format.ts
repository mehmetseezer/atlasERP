/** Ekran biçimleri ve tedarikçiye giden belgenin biçimi. */
import { amountText, dateText, decimalText } from '@atlas/kernel'

/** Tedarikçiye giden PDF ve e-posta ile saklanan metin: gönderenin biçiminden bağımsız, Türkçe düzendedir (ADR-0065). */
export const printed = {
  money: (value: string) => amountText(value, { format: 'comma' }),
  price: (value: string) => amountText(value, { max: 4, format: 'comma' }),
  qty: (value: string) => decimalText(value, 'comma'),
  day: (iso: string) => (iso ? dateText(iso, 'dmy.') : ''),
}
