/**
 * Kapatma, kasa bakiyesi ve ödeme yöntemi kuralları (Modül Kitapçığı finance, iş kuralları 8, 13).
 * Saf TypeScript: I/O yok.
 */
import { Money, convertMoney } from '@atlas/kernel'

export type PaymentDirection = 'in' | 'out'
export type DocumentStatus = 'draft' | 'posted' | 'cancelled'
export type EntryType = 'in' | 'out' | 'transfer'
export const BANK_ACCOUNT_TYPES = ['current', 'credit_card', 'pos', 'loan'] as const
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number]
/** Çek ve senet kendi bordrosuyla işlenir (ADR-0021); mahsup yöntemi kendi belgesiyle gelir. */
export const PAYMENT_METHODS = ['cash', 'bank', 'credit_card'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/**
 * Karşı kalemi kendisi kapatan hareket: tahsilat, ödeme, alınan ve verilen çek/senet. Diğerleri (fatura,
 * karşılıksız çekin geri yazılan borcu) vadeli açık kalemdir ve bunlarla kapanır.
 */
export const isSettling = (docType: string) => docType === 'payment' || docType === 'instrument'

/** Kapatılabilir açık kalem: fatura taksiti ya da dağıtılmamış tahsilat/ödeme. */
export interface OpenSlice {
  readonly entryId: string
  readonly installmentId: string | null
  readonly date: string
  readonly dueDate: string
  readonly docNo: string
  readonly residual: Money
}

export interface SliceMatch {
  readonly debit: OpenSlice
  readonly credit: OpenSlice
  readonly amount: Money
}

/** FIFO sırası (iş kuralı 8): vadesi, sonra belge tarihi en eski olan önce. */
export const oldestFirst = (a: OpenSlice, b: OpenSlice) =>
  a.dueDate.localeCompare(b.dueDate) || a.date.localeCompare(b.date) || a.docNo.localeCompare(b.docNo)

/** Borç ve alacak kalemlerini verilen sırayla, taraflardan biri (veya sınır) bitene kadar eşleştirir. */
export function matchSlices(debits: readonly OpenSlice[], credits: readonly OpenSlice[], limit?: Money): SliceMatch[] {
  const out: SliceMatch[] = []
  const min = (a: Money, b: Money) => (a.compare(b) <= 0 ? a : b)
  let budget = limit
  let d = 0
  let c = 0
  let debitLeft = debits[0]?.residual
  let creditLeft = credits[0]?.residual
  while (debitLeft && creditLeft) {
    let amount = min(debitLeft, creditLeft)
    if (budget) amount = min(amount, budget)
    if (!amount.isZero()) out.push({ debit: debits[d]!, credit: credits[c]!, amount })
    debitLeft = debitLeft.subtract(amount)
    creditLeft = creditLeft.subtract(amount)
    if (budget) {
      budget = budget.subtract(amount)
      if (budget.isZero()) break
    }
    if (debitLeft.isZero()) debitLeft = debits[++d]?.residual
    if (creditLeft.isZero()) creditLeft = credits[++c]?.residual
  }
  return out
}

/** Kapatılan tutarın yerel farkı (alacak kuru − borç kuru); pozitif kur farkı geliridir. */
export function fxDifference(amount: Money, debitRate: string, creditRate: string, local: string): Money {
  return convertMoney(amount, creditRate, local).subtract(convertMoney(amount, debitRate, local))
}

/** Tahsilat cariyi alacaklandırır, ödeme borçlandırır; iptal ters taraftır. */
export function paymentLedger(direction: PaymentDirection, amountLocal: string, reverse = false) {
  const credit = (direction === 'in') !== reverse
  return credit ? { debit: '0.00', credit: amountLocal } : { debit: amountLocal, credit: '0.00' }
}

/** Yöntem hesaptan türetilir: kasa nakit; POS hesabı yalnızca tahsilat, kredi kartı yalnızca ödeme alır. */
export function methodOf(
  account: { readonly kind: 'cashbox' } | { readonly kind: 'bank'; readonly type: BankAccountType },
  direction: PaymentDirection
): PaymentMethod | undefined {
  if (account.kind === 'cashbox') return 'cash'
  if (account.type === 'current') return 'bank'
  if (account.type === 'pos') return direction === 'in' ? 'credit_card' : undefined
  if (account.type === 'credit_card') return direction === 'out' ? 'credit_card' : undefined
  return undefined
}

/**
 * Verilen günden itibaren en düşük gün sonu bakiyesi (iş kuralı 13). Geçmiş tarihli bir çıkış
 * bugünkü bakiyeyi bozmasa bile ara günleri eksiye düşürebilir.
 */
export function lowestClosing(
  moves: ReadonlyArray<{ readonly date: string; readonly amount: Money }>,
  from: string,
  currency: string
): Money {
  let running = Money.zero(currency)
  const later = new Map<string, Money>()
  for (const m of moves) {
    if (m.date <= from) running = running.add(m.amount)
    else later.set(m.date, (later.get(m.date) ?? Money.zero(currency)).add(m.amount))
  }
  let lowest = running
  for (const date of [...later.keys()].sort()) {
    running = running.add(later.get(date)!)
    if (running.compare(lowest) < 0) lowest = running
  }
  return lowest
}
