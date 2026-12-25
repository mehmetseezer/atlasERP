/** Fiş ödemelerinin denetimi. */
import { ConflictError, ValidationError } from '@atlas/kernel'
import type { PaymentInput } from '../contracts/index.ts'
import { money, sum, text } from '../domain/money.ts'
import type { PaymentDraft } from './receipt-store.ts'

export const tl = (value: string) => `${Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2 })} TL`

/** Ödemeler fiş toplamını tam karşılar; para üstü yalnızca nakitten verilir. */
export function checkPayments(payments: readonly PaymentInput[], total: string, cardAccountId: string): void {
  const paid = sum(payments.map((p) => p.amount))
  if (!paid.equals(money(total))) throw new ValidationError(`Ödeme ${tl(text(paid))}, fiş toplamı ${tl(total)}. Ödemeyi fiş toplamına eşitleyin.`)
  for (const [i, p] of payments.entries()) {
    if (p.tendered && (p.method !== 'cash' || money(p.tendered).compare(money(p.amount)) < 0))
      throw new ValidationError('Geçersiz girdi', [{ path: `payments.${i}.tendered`, message: 'alınan nakit tutardan az olamaz' }])
    if (p.method === 'card' && !cardAccountId) throw new ConflictError('Kasaya POS banka hesabı tanımlanmamış; kartla ödeme alınamaz.')
  }
}

export const paymentDraft = (p: PaymentInput, giftCardId = ''): PaymentDraft => ({
  method: p.method,
  amount: text(money(p.amount)),
  tendered: p.tendered ? text(money(p.tendered)) : null,
  card_last4: p.cardLast4 ?? '',
  auth_code: p.authCode ?? '',
  gift_card_id: giftCardId,
})
