/** Yevmiye fişi kuralları: satır tutarı, toplam ve denge (iş kuralı 1). */
import { Money, __, decimalText } from '@atlas/kernel'

export const LOCAL_CURRENCY = 'TRY'
export type EntryType = 'general' | 'receipt' | 'payment' | 'opening' | 'closing' | 'adjustment'
export type EntryStatus = 'draft' | 'posted' | 'reversed'
export const DOCUMENT_TYPES = ['invoice', 'receipt', 'check', 'voucher', 'shipment', 'other'] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export interface Amounts {
  readonly debit: string
  readonly credit: string
}

export function totals(lines: readonly Amounts[]): { debit: Money; credit: Money } {
  let debit = Money.zero(LOCAL_CURRENCY)
  let credit = Money.zero(LOCAL_CURRENCY)
  for (const l of lines) {
    debit = debit.add(Money.parse(l.debit, LOCAL_CURRENCY))
    credit = credit.add(Money.parse(l.credit, LOCAL_CURRENCY))
  }
  return { debit, credit }
}

const tr = (m: Money) => decimalText(m.toDecimalString())

/**
 * Kesinleştirmeyi engelleyen sorunlar. Dengesizlik, eksik kalan taraftaki son satırda (o tarafta satır
 * yoksa son satırda) gösterilir; kullanıcı farkı nerede arayacağını görür.
 */
export function balanceIssues(lines: readonly Amounts[]): Array<{ path: string; message: string }> {
  if (lines.length < 2) return [{ path: 'lines', message: __('fişte en az iki satır olmalı') }]
  const { debit, credit } = totals(lines)
  const diff = debit.subtract(credit)
  if (diff.isZero()) return []
  const side = diff.isNegative() ? 'debit' : 'credit'
  let at = lines.length - 1
  for (const [i, l] of lines.entries()) if (!Money.parse(l[side], LOCAL_CURRENCY).isZero()) at = i
  const missing = tr(diff.isNegative() ? diff.negate() : diff)
  return [
    {
      path: `lines.${at}.${side}`,
      message: __('fiş dengesiz: {side} tarafı {missing} eksik', { side: side === 'debit' ? __('borç') : __('alacak'), missing }),
    },
    { path: 'lines', message: __('borç {debit}, alacak {credit}; fark {missing}', { debit: tr(debit), credit: tr(credit), missing }) },
  ]
}
