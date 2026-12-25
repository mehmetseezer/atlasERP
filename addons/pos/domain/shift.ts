/** Vardiya sayımı (Modül Kitapçığı pos, iş kuralı 6). Saf TypeScript: I/O yok. */
import type { Money } from '@atlas/kernel'
import { ZERO, money, sum, text } from './money.ts'

export type PaymentMethod = 'cash' | 'card' | 'gift'

export interface CountedPayment {
  readonly kind: 'sale' | 'return' | 'gift_card'
  readonly method: PaymentMethod
  readonly amount: string
}
export interface CashMove {
  readonly direction: 'in' | 'out'
  readonly amount: string
}

const signed = (p: CountedPayment): Money => (p.kind === 'return' ? money(p.amount).negate() : money(p.amount))

export interface ShiftCount {
  /** Satış − iade, yönteme göre */
  readonly cash: string
  readonly card: string
  readonly gift: string
  readonly expected: string
  readonly difference: string
}

/** Beklenen nakit = açılış + nakit satış − nakit iade + kasaya giriş − kasadan çıkış; fark = sayılan − beklenen. */
export function countShift(opening: string, payments: readonly CountedPayment[], moves: readonly CashMove[], counted: string): ShiftCount {
  const of = (method: PaymentMethod) => payments.filter((p) => p.method === method).reduce((s, p) => s.add(signed(p)), ZERO)
  const flow = (direction: CashMove['direction']) => sum(moves.filter((m) => m.direction === direction).map((m) => m.amount))
  const expected = money(opening).add(of('cash')).add(flow('in')).subtract(flow('out'))
  return { cash: text(of('cash')), card: text(of('card')), gift: text(of('gift')), expected: text(expected), difference: text(money(counted).subtract(expected)) }
}

export const exceeds = (difference: string, limit: string): boolean => {
  const d = money(difference)
  return (d.isNegative() ? d.negate() : d).compare(money(limit)) > 0
}
