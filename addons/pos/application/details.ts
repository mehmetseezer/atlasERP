/** Fiş ve vardiya kayıtlarının ayrıntısı: satırlar, ödemeler, iadeler, kasa hareketleri. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetReceiptDetail, GetShiftDetail, type ReceiptDetailDto, type ShiftDetailDto } from '../contracts/index.ts'
import type { PosDeps } from './deps.ts'
import { linesOf, paymentsOf } from './receipt-store.ts'
import { toReceipt, visibleReceipt, type ReceiptTeams } from './receipt.ts'
import { fiscalMode } from './sale.ts'
import { countedPayments, countedReceipts } from './shift-count.ts'
import { countShift } from '../domain/shift.ts'
import { toShift, visibleShift } from './shift.ts'
import { sum, text } from '../domain/money.ts'

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function detailQueryHandlers({ t, s }: PosDeps, teams: ReceiptTeams) {
  const nameOf = async (storeId: string, userId: string) => (await t.cashiers.findOne({ store_id: storeId, user_id: userId }))?.user_name ?? ''
  const receipt: QueryHandlerRegistration<{ id: string }, ReceiptDetailDto> = {
    query: GetReceiptDetail,
    access: { permission: 'pos.receipt.read' },
    validate: readId,
    async handle({ id }, ctx) {
      const row = await t.receipts.findOne({ id })
      if (!row || !(await visibleReceipt(ctx, teams))(row)) throw new NotFoundError(__('Fiş bulunamadı.'))
      const [store, register, shift, original, returns, lines, payments] = await Promise.all([
        t.stores.findOne({ id: row.store_id }),
        t.registers.findOne({ id: row.register_id! }),
        t.shifts.findOne({ id: row.shift_id! }),
        row.original_id ? t.receipts.findOne({ id: row.original_id }) : undefined,
        t.receipts.find({ original_id: row.id, status: 'paid' }),
        linesOf(t, row.id),
        paymentsOf(t, row.id),
      ])
      return {
        ...toReceipt(row),
        partnerName: row.partner_id ? await s.partnerName(row.partner_id) : '',
        storeName: store?.name ?? '',
        storeAddress: store?.address ?? '',
        registerName: register?.name ?? '',
        cashierName: await nameOf(row.store_id, row.cashier_id),
        originalNumber: original?.number ?? '',
        lines: lines.map((l) => ({ id: l.id, variantId: l.variant_id, name: l.name, qty: l.qty, uomCode: l.uom_code, unitPrice: l.unit_price, discountRate: l.discount_rate, discount: l.discount, taxRate: l.tax_rate, total: l.total })),
        payments: payments.map((p) => ({ method: p.method, amount: p.amount, tendered: p.tendered, cardLast4: p.card_last4, authCode: p.auth_code })),
        returns: returns.map((r) => ({ id: r.id, number: r.number, total: r.total ?? '0.00' })),
        voidable: row.status === 'paid' && row.kind !== 'return' && shift?.status === 'open' && !returns.length,
      }
    },
  }
  const shift: QueryHandlerRegistration<{ id: string }, ShiftDetailDto> = {
    query: GetShiftDetail,
    access: { permission: 'pos.shift.read' },
    validate: readId,
    async handle({ id }, ctx) {
      const row = await t.shifts.findOne({ id })
      if (!row || !(await visibleShift(ctx, teams))(row)) throw new NotFoundError(__('Vardiya bulunamadı.'))
      const [store, register, moves] = await Promise.all([
        t.stores.findOne({ id: row.store_id }),
        t.registers.findOne({ id: row.register_id }),
        t.cashMoves.find({ shift_id: row.id }, { orderBy: [['created_at', 'asc']] }),
      ])
      let live = toShift(row)
      if (row.status === 'open') {
        const receipts = await countedReceipts(t, row.id)
        const count = countShift(row.opening_cash, await countedPayments(t, receipts), moves, '0')
        const totalOf = (kind: string) => text(sum(receipts.filter((r) => r.kind === kind).map((r) => r.total)))
        live = { ...live, receiptCount: receipts.length, salesTotal: totalOf('sale'), returnTotal: totalOf('return'), cashTotal: count.cash, cardTotal: count.card, giftTotal: count.gift, expectedCash: count.expected }
      }
      return {
        ...live,
        registerName: register?.name ?? '',
        storeName: store?.name ?? '',
        cashierName: await nameOf(row.store_id, row.cashier_id),
        moves: moves.map((m) => ({ direction: m.direction, amount: m.amount, reason: m.reason, at: m.created_at })),
        ecr: register && fiscalMode(register) === 'provider' ? { providerCode: register.ecr_provider, deviceId: register.ecr_device_id, model: register.ecr_model } : null,
      }
    },
  }
  return [receipt, shift]
}
