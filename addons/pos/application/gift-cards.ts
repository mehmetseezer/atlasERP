/** Hediye çeki: satışı tahsilattır, harcanınca fişin ödemesine sayılır. Bakiye yalnızca buradan değişir. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { CheckGiftCard, SellGiftCard, type GiftCardSaleInput, type ReceiptDto } from '../contracts/index.ts'
import { money, text } from '../domain/money.ts'
import { stationOf } from './access.ts'
import { SELL, type PosDeps } from './deps.ts'
import type { PaymentRow } from './detail-rows.ts'
import type { GiftCardRow } from './gift-card.ts'
import { markPaid, openShiftOf, writeDraft } from './receipt-store.ts'
import { toReceipt } from './receipt.ts'
import { GIFT_CODE, amount, positive, readPayment, readRegister, readUuid } from './sale-input.ts'
import { checkPayments, paymentDraft } from './payments.ts'
import type { PosTables } from './tables.ts'

async function usable(t: PosTables, date: string, code: string): Promise<GiftCardRow> {
  const card = await t.giftCards.findOne({ code: code.toUpperCase() })
  if (!card) throw new NotFoundError(__('{code} kodlu hediye çeki bulunamadı.', { code }))
  if (card.active !== 1) throw new ConflictError(__('Hediye çeki kapatılmış.'))
  if (card.valid_to && card.valid_to < date) throw new ConflictError(__('Hediye çekinin süresi {reverse} tarihinde dolmuş.', { reverse: card.valid_to.split('-').reverse().join('.') }))
  return card
}
async function move(t: PosTables, ctx: HandlerContext, id: string, amountText: string, sign: 1 | -1): Promise<void> {
  const card = (await t.giftCards.lockForUpdate({ id }))!
  const change = money(amountText)
  const balance = sign === 1 ? money(card.balance).add(change) : money(card.balance).subtract(change)
  if (balance.isNegative()) throw new ConflictError(__('Hediye çekinde {replace} TL kaldı.', { replace: text(money(card.balance)).replace('.', ',') }))
  await t.giftCards.update({ id }, { balance: text(balance), version: card.version + 1, updated_at: ctx.now().toISOString() })
}

export const redeem = {
  async check(t: PosTables, date: string, code: string, amountText: string): Promise<GiftCardRow> {
    const card = await usable(t, date, code)
    if (money(card.balance).compare(money(amountText)) < 0) throw new ConflictError(__('Hediye çekinde {replace} TL var.', { replace: text(money(card.balance)).replace('.', ',') }))
    return card
  },
  async apply(t: PosTables, ctx: HandlerContext, payments: readonly PaymentRow[]): Promise<void> {
    for (const p of payments) if (p.method === 'gift') await move(t, ctx, p.gift_card_id, p.amount, -1)
  },
  async restore(t: PosTables, ctx: HandlerContext, payments: readonly PaymentRow[]): Promise<void> {
    for (const p of payments) if (p.method === 'gift') await move(t, ctx, p.gift_card_id, p.amount, 1)
  },
}

export function giftCardSaleHandlers({ t }: PosDeps) {
  const sell: CommandHandlerRegistration<GiftCardSaleInput, ReceiptDto> = {
    command: SellGiftCard,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const p = r.nested('payment')
      const payment = readPayment(p)
      r.absorb('payment', p)
      const validTo = r.text('validTo', { pattern: /^\d{4}-\d{2}-\d{2}$/ })
      const value = {
        uuid: readUuid(r),
        registerId: readRegister(r),
        code: (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase(),
        amount: positive(r, 'amount', amount(r, 'amount')),
        payment,
        ...(validTo ? { validTo } : {}),
      }
      if (value.code && !GIFT_CODE.test(value.code)) r.issues.push({ path: 'code', message: __('4-30 karakter: harf, rakam, -') })
      if (payment.method === 'gift') r.issues.push({ path: 'payment.method', message: __('hediye çeki başka çekle ödenemez') })
      r.done()
      return value
    },
    async handle(input, ctx) {
      const existing = await t.receipts.findOne({ offline_uuid: input.uuid })
      if (existing) return toReceipt(existing)
      const station = await stationOf(t, ctx, input.registerId)
      const shift = await openShiftOf(t, ctx, station)
      if (await t.giftCards.findOne({ code: input.code })) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kodla hediye çeki var') }])
      if (input.validTo && input.validTo < localDate(ctx.now())) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'validTo', message: __('geçmiş tarih olamaz') }])
      const total = text(money(input.amount))
      checkPayments([input.payment], total, station.register.card_account_id)
      const at = ctx.now()
      const cardId = ctx.newId()
      // KDV çek harcanınca, malın fişinde hesaplanır.
      const row = await writeDraft(t, ctx, { uuid: input.uuid, kind: 'gift_card', station, shift, at }, [], [paymentDraft(input.payment)], { total, subtotal: total, gift_card_id: cardId })
      await t.giftCards.insert({
        id: cardId,
        company_id: row.company_id,
        code: input.code,
        amount: total,
        balance: total,
        issued_on: row.sold_on,
        valid_to: input.validTo ?? null,
        receipt_id: row.id,
        active: 1,
        version: 1,
        created_at: at.toISOString(),
        updated_at: at.toISOString(),
      })
      ctx.audit.resource('pos.gift-card', cardId)
      return toReceipt(await markPaid(t, ctx, row, {}))
    },
  }
  const check: QueryHandlerRegistration<{ code: string }, { balance: string; validTo: string | null }> = {
    query: CheckGiftCard,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, max: 30 }) ?? ''
      r.done()
      return { code }
    },
    async handle({ code }, ctx) {
      const card = await usable(t, localDate(ctx.now()), code)
      return { balance: card.balance ?? '0.00', validTo: card.valid_to }
    },
  }
  return { commands: [sell], queries: [check] }
}
