/** Dağıtım şablonu: peşin ödenen gider ya da peşin alınan gelir aylara eşit bölünür. Saf TypeScript. */
import { local } from './ledger.ts'
import { periodEnd } from './periods.ts'

export const RECURRING_KINDS = ['expense', 'income'] as const
export type RecurringKind = (typeof RECURRING_KINDS)[number]

export interface Installment {
  /** 1'den başlar */
  readonly no: number
  /** Ayın son günü */
  readonly date: string
  readonly amount: string
}

const addMonths = (month: string, n: number) => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** Taksitlerin toplamı kuruşu kuruşuna dağıtılan tutardır. */
export function installments(total: string, startMonth: string, months: number): Installment[] {
  return local(total)
    .allocate(Array.from({ length: months }, () => 1))
    .map((amount, i) => ({ no: i + 1, date: periodEnd(addMonths(startMonth, i)), amount: amount.toDecimalString() }))
}
