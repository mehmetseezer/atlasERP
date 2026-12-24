/** Defter ve mizan hesapları (kabul 4 ve 8). Bakiye her yerde borç eksi alacaktır. Saf TypeScript: I/O yok. */
import { Money } from '@atlas/kernel'
import { LOCAL_CURRENCY, type EntryType } from './entry.ts'

export const ZERO = Money.zero(LOCAL_CURRENCY)
export const local = (text: string) => Money.parse(text, LOCAL_CURRENCY)

/** Hesap ve bütün alt hesapları: 1 → sınıf, 12 → grup, 120 → 120 ve 120.01, 120.01 → 120.01 ve 120.01.0001 */
export const isUnder = (code: string, root: string): boolean =>
  code === root || code.startsWith(root.length < 3 ? root : `${root}.`)
export const mainCodeOf = (code: string) => code.slice(0, 3)

/** Yevmiye defteri sırası: tarih; aynı günde açılış önce, kapanış sonra; sonra fiş numarası (iş kuralı 3). */
const rank = (type: EntryType) => (type === 'opening' ? 0 : type === 'closing' ? 2 : 1)
export interface Sortable {
  readonly date: string
  readonly type: EntryType
  readonly number: string | null
}
export function compareEntries(a: Sortable, b: Sortable): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  const [x, y] = [a.number ?? '', b.number ?? '']
  return rank(a.type) - rank(b.type) || x.length - y.length || (x < y ? -1 : x > y ? 1 : 0)
}

export interface Movement {
  /** Dönem başından önce mi (devir) */
  readonly before: boolean
  readonly debit: Money
  readonly credit: Money
}
export interface Summary {
  readonly opening: Money
  readonly debit: Money
  readonly credit: Money
  /** Yıl başından dönem sonuna */
  readonly totalDebit: Money
  readonly totalCredit: Money
  readonly balance: Money
}

export function summarize(lines: Iterable<Movement>): Summary {
  let [openDebit, openCredit, debit, credit] = [ZERO, ZERO, ZERO, ZERO]
  for (const l of lines) {
    if (l.before) {
      openDebit = openDebit.add(l.debit)
      openCredit = openCredit.add(l.credit)
    } else {
      debit = debit.add(l.debit)
      credit = credit.add(l.credit)
    }
  }
  const totalDebit = openDebit.add(debit)
  const totalCredit = openCredit.add(credit)
  return {
    opening: openDebit.subtract(openCredit),
    debit,
    credit,
    totalDebit,
    totalCredit,
    balance: totalDebit.subtract(totalCredit),
  }
}

/** Bakiyenin mizandaki borç ve alacak sütunu */
export const sides = (balance: Money) => ({
  debit: balance.isNegative() ? ZERO : balance,
  credit: balance.isNegative() ? balance.negate() : ZERO,
})
