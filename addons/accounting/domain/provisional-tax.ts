/** Geçici verginin ve yıllık kurumlar vergisinin ön hesabı (ADR-0082). Asgari kurumlar vergisi hesaplanmaz. Saf TypeScript. */
import type { Money } from '@atlas/kernel'
import type { TaxpayerType } from './tax-calendar.ts'
import { ZERO } from './ledger.ts'
import { suggestedTax } from './year-end.ts'

/** Ayarda oran yoksa: kurumlar %25, gelir vergisi mükellefinin geçici vergisi %15 */
export const DEFAULT_RATE: Record<TaxpayerType, string> = { corporate: '25', income: '15' }

export interface TaxInputs {
  /** Kanunen kabul edilmeyen giderler ve diğer ilaveler */
  readonly additions: Money
  /** İstisna ve indirimler */
  readonly deductions: Money
  readonly losses: Money
  /** Yıl içinde kesilen stopaj gibi mahsup edilecek vergiler */
  readonly credits: Money
}
export interface TaxComputation {
  readonly base: Money
  readonly tax: Money
  readonly payable: Money
}
/** `profit` yıl başından dönem sonuna vergi öncesi kârdır; `previous` aynı yılın önceki dönemlerinde beyan edilen vergidir. */
export function provisionalTax(profit: Money, inputs: TaxInputs, rate: string, previous: Money): TaxComputation {
  const positive = (m: Money) => (m.isNegative() ? ZERO : m)
  const base = positive(profit.add(inputs.additions).subtract(inputs.deductions).subtract(inputs.losses))
  const tax = suggestedTax(base, rate)
  return { base, tax, payable: positive(tax.subtract(inputs.credits).subtract(previous)) }
}
