/** Kasa tutarları: TL, kuruş hassasiyeti; float yok. */
import { Money } from '@atlas/kernel'

export const CURRENCY = 'TRY'
export const ZERO = Money.zero(CURRENCY)
export const money = (text: string | null | undefined): Money => Money.parse(text || '0', CURRENCY)
export const text = (value: Money): string => value.toDecimalString()
export const sum = (values: Iterable<string | null | undefined>): Money => {
  let total = ZERO
  for (const v of values) total = total.add(money(v))
  return total
}
