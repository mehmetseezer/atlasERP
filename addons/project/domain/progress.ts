/** Hakediş hesabı (Modül Kitapçığı project, kabul 3): birikimli tutar − önceki hakedişler = bu hakediş. */
import { Money, Quantity } from '@atlas/kernel'

const SCALE = 4
const percent = (text: string) => Quantity.parse(text, 'P1', SCALE)

export interface ProgressAmounts {
  readonly cumulative: string
  readonly previous: string
  readonly current: string
}

/** Yüzde birikimlidir: işin başından bu yana tamamlanan oran. */
export function progressAmounts(contract: string, progressPercent: string, previous: string | null, currency: string): ProgressAmounts {
  const cumulative = Money.parse(contract, currency).multiply({ numerator: percent(progressPercent).value, denominator: 100 * 10 ** SCALE })
  const before = Money.parse(previous ?? '0', currency)
  return { cumulative: cumulative.toDecimalString(), previous: before.toDecimalString(), current: cumulative.subtract(before).toDecimalString() }
}

export const comparePercent = (a: string, b: string): number => percent(a).compare(percent(b))

/** Müşteriye yansıtılan masraf: tutar + yüzde kâr. */
export const withMarkup = (amount: string, markup: string | null, currency: string): Money => {
  const base = Money.parse(amount, currency)
  return markup ? base.add(base.multiply({ numerator: percent(markup).value, denominator: 100 * 10 ** SCALE })) : base
}
