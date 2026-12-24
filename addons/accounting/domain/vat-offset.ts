/** KDV mahsubu (iş kuralı 8, kabul 6). Saf TypeScript: I/O yok. */
import type { Money } from '@atlas/kernel'
import { ZERO, sides } from './ledger.ts'

export const INPUT_VAT = '191'
export const OUTPUT_VAT = '391'
export const CARRIED_VAT = '190'
export const TAXES_PAYABLE = '360'

export interface VatBalance {
  readonly accountId: string
  /** Borç eksi alacak */
  readonly balance: Money
}
export interface OffsetLine {
  readonly accountId: string
  readonly debit: Money
  readonly credit: Money
}

/**
 * 191 ve 391 hesaplarının (alt hesaplarıyla) bakiyesini sıfırlar. Hesaplanan KDV fazlaysa fark önce önceki
 * aydan devreden KDV'den (190) düşülür, kalanı ödenecek vergiye (360) yazılır; indirilecek KDV fazlaysa fark
 * devredene eklenir.
 */
export function vatOffsetLines(
  vat: readonly VatBalance[],
  carried: VatBalance,
  payableAccountId: string
): OffsetLine[] {
  const closing = vat.filter((v) => !v.balance.isZero())
  const lines: OffsetLine[] = closing.map((v) => {
    const s = sides(v.balance)
    return { accountId: v.accountId, debit: s.credit, credit: s.debit }
  })
  const net = closing.reduce((sum, v) => sum.add(v.balance), ZERO)
  if (net.isNegative()) {
    const due = net.negate()
    const available = carried.balance.isNegative() ? ZERO : carried.balance
    const used = available.compare(due) < 0 ? available : due
    const payable = due.subtract(used)
    if (!used.isZero()) lines.push({ accountId: carried.accountId, debit: ZERO, credit: used })
    if (!payable.isZero()) lines.push({ accountId: payableAccountId, debit: ZERO, credit: payable })
  } else if (!net.isZero()) lines.push({ accountId: carried.accountId, debit: net, credit: ZERO })
  // Defter düzeni: önce borçlar.
  return lines.sort((a, b) => Number(a.debit.isZero()) - Number(b.debit.isZero()))
}
